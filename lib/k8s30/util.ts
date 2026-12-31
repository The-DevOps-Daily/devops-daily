// Small pure helpers for the browser cluster: JSONPath (the subset kubectl
// users type), quantities, YAML output, names and patches.

import type { Json } from './types';

const isObject = (value: unknown): value is Record<string, Json> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export const clone = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

// --- JSONPath ---------------------------------------------------------------

type Step =
  | { field: string }
  | { index: number }
  | { all: true }
  | { filter: { path: string[]; value: string } };

function parsePath(expr: string): Step[] {
  let s = expr.trim();
  if (s.startsWith('$')) s = s.slice(1);
  const steps: Step[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '.') {
      i++;
      let name = '';
      while (i < s.length && s[i] !== '.' && s[i] !== '[') {
        if (s[i] === '\\' && i + 1 < s.length) {
          name += s[i + 1];
          i += 2;
        } else {
          name += s[i++];
        }
      }
      if (name === '*') steps.push({ all: true });
      else if (name) steps.push({ field: name });
    } else if (ch === '[') {
      const end = s.indexOf(']', i);
      if (end < 0) break;
      const inner = s.slice(i + 1, end).trim();
      i = end + 1;
      if (inner === '*') steps.push({ all: true });
      else if (/^-?\d+$/.test(inner)) steps.push({ index: Number(inner) });
      else if (/^['"].*['"]$/.test(inner)) steps.push({ field: inner.slice(1, -1) });
      else if (inner.startsWith('?(')) {
        const m = /^\?\(@\.([\w.]+)\s*==\s*["']?([^"')]*)["']?\)$/.exec(inner);
        if (m) steps.push({ filter: { path: m[1].split('.'), value: m[2] } });
      }
    } else {
      i++;
    }
  }
  return steps;
}

function walk(values: Json[], steps: Step[]): Json[] {
  let current = values;
  for (const step of steps) {
    const next: Json[] = [];
    for (const value of current) {
      if ('field' in step) {
        if (isObject(value) && step.field in value && value[step.field] !== undefined)
          next.push(value[step.field]);
      } else if ('index' in step) {
        if (Array.isArray(value)) {
          const at = step.index < 0 ? value.length + step.index : step.index;
          if (at >= 0 && at < value.length) next.push(value[at]);
        }
      } else if ('all' in step) {
        if (Array.isArray(value)) next.push(...value);
        else if (isObject(value)) next.push(...Object.values(value));
      } else {
        if (Array.isArray(value)) {
          for (const item of value) {
            let v: Json = item;
            for (const key of step.filter.path) v = isObject(v) ? v[key] : undefined;
            if (v !== undefined && String(v) === step.filter.value) next.push(item);
          }
        }
      }
    }
    current = next;
  }
  return current;
}

/** The values a path selects ("" path selects the value itself). */
export function selectPath(value: Json, expr: string): Json[] {
  return walk([value], parsePath(expr));
}

export function printValue(value: Json): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** A kubectl -o jsonpath template: literal text and {expressions}. Missing keys print nothing. */
export function jsonpath(value: Json, template: string): string {
  let t = template.trim();
  if (!t.includes('{')) t = `{${t}}`;
  let out = '';
  let i = 0;
  while (i < t.length) {
    const open = t.indexOf('{', i);
    if (open < 0) {
      out += unescapeText(t.slice(i));
      break;
    }
    out += unescapeText(t.slice(i, open));
    const close = t.indexOf('}', open);
    if (close < 0) break;
    const expr = t.slice(open + 1, close);
    if (expr.startsWith('"') || expr.startsWith("'")) out += unescapeText(expr.slice(1, -1));
    else out += selectPath(value, expr).map(printValue).join(' ');
    i = close + 1;
  }
  return out;
}

const unescapeText = (text: string) => text.replace(/\\n/g, '\n').replace(/\\t/g, '\t');

// --- Quantities -------------------------------------------------------------

const SUFFIX: Record<string, number> = {
  m: 1e-3,
  '': 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
};

/** "100m" -> 0.1, "64Mi" -> 67108864, "2" -> 2. NaN when it is not a quantity. */
export function parseQuantity(text: unknown): number {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(m|k|M|G|T|Ki|Mi|Gi|Ti)?\s*$/.exec(String(text ?? ''));
  if (!m) return NaN;
  return Number(m[1]) * SUFFIX[m[2] ?? ''];
}

export function formatCpu(cores: number): string {
  return Number.isInteger(cores) ? String(cores) : `${Math.round(cores * 1000)}m`;
}

// --- Names ------------------------------------------------------------------

const ALPHABET = 'bcdfghjklmnpqrstvwxz2456789';

function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A Kubernetes-looking random suffix, the same for the same seed. */
export function suffix(seed: string, length: number): string {
  let out = '';
  let h = fnv(seed);
  for (let i = 0; i < length; i++) {
    out += ALPHABET[h % ALPHABET.length];
    h = fnv(`${seed}:${i}:${h}`);
  }
  return out;
}

// --- YAML -------------------------------------------------------------------

const PLAIN = /^[A-Za-z0-9_/.@=+-][A-Za-z0-9_ /.@=+,:-]*$/;

function scalar(value: Json): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const s = String(value);
  if (s === '') return '""';
  const reserved = /^(true|false|null|yes|no|on|off|~|-?\d+(\.\d+)?)$/i.test(s);
  if (!reserved && PLAIN.test(s) && !s.includes(': ') && !s.endsWith(':') && !s.endsWith(' '))
    return s;
  return JSON.stringify(s);
}

function block(s: string, pad: string): string {
  const chomp = s.endsWith('\n') ? '|' : '|-';
  const body = s.replace(/\n$/, '');
  return `${chomp}\n${body
    .split('\n')
    .map((line) => (line ? pad + line : ''))
    .join('\n')}`;
}

function yamlLines(value: Json, indent: number): string[] {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`];
    const lines: string[] = [];
    for (const item of value) {
      if (isObject(item) && Object.keys(item).length > 0) {
        const inner = yamlLines(item, indent + 2);
        lines.push(`${pad}- ${inner[0].trimStart()}`, ...inner.slice(1));
      } else if (Array.isArray(item) && item.length > 0) {
        lines.push(`${pad}-`, ...yamlLines(item, indent + 2));
      } else {
        lines.push(`${pad}- ${isObject(item) ? '{}' : Array.isArray(item) ? '[]' : scalar(item)}`);
      }
    }
    return lines;
  }
  if (isObject(value)) {
    const lines: string[] = [];
    for (const [key, v] of Object.entries(value)) {
      if (v === undefined) continue;
      const k = scalar(key);
      if (isObject(v) && Object.keys(v).length > 0) {
        lines.push(`${pad}${k}:`, ...yamlLines(v, indent + 2));
      } else if (Array.isArray(v) && v.length > 0) {
        lines.push(`${pad}${k}:`, ...yamlLines(v, indent));
      } else if (typeof v === 'string' && v.includes('\n')) {
        lines.push(`${pad}${k}: ${block(v, ' '.repeat(indent + 2))}`);
      } else {
        lines.push(`${pad}${k}: ${isObject(v) ? '{}' : Array.isArray(v) ? '[]' : scalar(v)}`);
      }
    }
    return lines;
  }
  return [`${pad}${scalar(value)}`];
}

export function toYaml(value: Json): string {
  return yamlLines(value, 0).join('\n');
}

// --- Patches ----------------------------------------------------------------

/** RFC 7386 merge patch: objects merge, null deletes, anything else replaces. */
export function mergePatch(target: Json, patch: Json): Json {
  if (!isObject(patch)) return clone(patch);
  const out: Record<string, Json> = isObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = mergePatch(out[key], value);
  }
  return out;
}

// Lists that a strategic merge patch merges by a key, as kubectl does.
const MERGE_KEYS: Record<string, string> = {
  containers: 'name',
  initContainers: 'name',
  ephemeralContainers: 'name',
  volumes: 'name',
  env: 'name',
  volumeMounts: 'mountPath',
  imagePullSecrets: 'name',
  ports: 'containerPort',
};

/** kubectl patch's default type: like a merge patch, but named lists merge item by item. */
export function strategicPatch(target: Json, patch: Json, key?: string): Json {
  if (key && Array.isArray(patch) && MERGE_KEYS[key] && Array.isArray(target)) {
    const by = MERGE_KEYS[key];
    const out = target.map((item) => clone(item));
    for (const item of patch) {
      if (!isObject(item)) continue;
      if (item.$patch === 'delete') {
        const at = out.findIndex((o) => isObject(o) && o[by] === item[by]);
        if (at >= 0) out.splice(at, 1);
        continue;
      }
      const at = out.findIndex((o) => isObject(o) && o[by] === item[by]);
      if (at >= 0) out[at] = strategicPatch(out[at], item);
      else out.push(clone(item));
    }
    return out;
  }
  if (!isObject(patch)) return clone(patch);
  const out: Record<string, Json> = isObject(target) ? { ...target } : {};
  for (const [k, value] of Object.entries(patch)) {
    if (value === null) delete out[k];
    else out[k] = strategicPatch(out[k], value, k);
  }
  return out;
}

const unpointer = (part: string) => part.replace(/~1/g, '/').replace(/~0/g, '~');

/** RFC 6902 JSON patch (add, replace, remove, test). Throws with kubectl's wording. */
export function jsonPatch(target: Json, ops: Json): Json {
  if (!Array.isArray(ops))
    throw new Error('unable to parse patch: a JSON patch is a list of operations');
  let doc = clone(target);
  for (const op of ops) {
    if (!isObject(op) || typeof op.path !== 'string')
      throw new Error('unable to parse patch: every operation needs an "op" and a "path"');
    const parts = op.path.split('/').slice(1).map(unpointer);
    if (parts.length === 0) {
      if (op.op === 'replace' || op.op === 'add') doc = clone(op.value);
      continue;
    }
    let parent: Json = doc;
    for (const part of parts.slice(0, -1)) {
      const next = Array.isArray(parent)
        ? parent[Number(part)]
        : isObject(parent)
          ? parent[part]
          : undefined;
      if (next === undefined || next === null || typeof next !== 'object')
        throw new Error(
          `jsonpatch ${op.op} operation does not apply: doc is missing path: "${op.path}"`
        );
      parent = next;
    }
    const last = parts[parts.length - 1];
    if (Array.isArray(parent)) {
      const at = last === '-' ? parent.length : Number(last);
      const exists = at >= 0 && at < parent.length;
      if (op.op === 'add') parent.splice(at, 0, clone(op.value));
      else if (op.op === 'replace' || op.op === 'remove') {
        if (!exists)
          throw new Error(
            `jsonpatch ${op.op} operation does not apply: doc is missing key: ${op.path}`
          );
        if (op.op === 'replace') parent[at] = clone(op.value);
        else parent.splice(at, 1);
      } else if (op.op === 'test') {
        if (JSON.stringify(parent[at]) !== JSON.stringify(op.value))
          throw new Error(`testing value ${op.path} failed`);
      }
    } else if (isObject(parent)) {
      const exists = last in parent;
      if (op.op === 'add') parent[last] = clone(op.value);
      else if (op.op === 'replace' || op.op === 'remove') {
        if (!exists)
          throw new Error(
            `jsonpatch ${op.op} operation does not apply: doc is missing key: ${op.path}`
          );
        if (op.op === 'replace') parent[last] = clone(op.value);
        else delete parent[last];
      } else if (op.op === 'test') {
        if (JSON.stringify(parent[last]) !== JSON.stringify(op.value))
          throw new Error(`testing value ${op.path} failed`);
      }
    }
  }
  return doc;
}

// --- Shell words ------------------------------------------------------------

/** Splits a command line like a POSIX shell: quotes group words and are removed. */
export function shellWords(input: string): string[] {
  const words: string[] = [];
  let word = '';
  let inWord = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && (input[i + 1] === '"' || input[i + 1] === '\\'))
        word += input[++i];
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      inWord = true;
    } else if (ch === '\\' && i + 1 < input.length) {
      word += input[++i];
      inWord = true;
    } else if (/\s/.test(ch)) {
      if (inWord) words.push(word);
      word = '';
      inWord = false;
    } else {
      word += ch;
      inWord = true;
    }
  }
  if (inWord) words.push(word);
  return words;
}

export function matchLabels(labels: Record<string, string> | undefined, selector: string): boolean {
  const have = labels ?? {};
  return selector
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .every((part) => {
      const ne = /^([^!=]+)!=(.*)$/.exec(part);
      if (ne) return have[ne[1].trim()] !== ne[2].trim();
      const eq = /^([^=]+)==?(.*)$/.exec(part);
      if (eq) return have[eq[1].trim()] === eq[2].trim();
      if (part.startsWith('!')) return !(part.slice(1) in have);
      return part in have;
    });
}

export function selectorMatches(
  labels: Record<string, string> | undefined,
  selector: Record<string, string> | undefined
): boolean {
  if (!selector || Object.keys(selector).length === 0) return false;
  return Object.entries(selector).every(([k, v]) => labels?.[k] === v);
}

export const isPlainObject = isObject;
