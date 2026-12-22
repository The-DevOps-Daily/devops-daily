import { SCARY_LEVELS, type ScaryLevel } from './types';

/** EPSS probability as a percentage with sensible precision. */
export function formatEpss(e: number): string {
  const p = e * 100;
  // 0.996 is not a certainty: never round up to 100%.
  if (p >= 10) return `${e < 1 ? Math.min(Math.round(p), 99) : 100}%`;
  if (p >= 1) return `${p.toFixed(1)}%`;
  return `${p.toFixed(2)}%`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function scaryIndex(level: string | null | undefined): number {
  return Math.max(
    0,
    SCARY_LEVELS.findIndex((l) => l.id === level)
  );
}

export function scaryLabel(level: ScaryLevel): string {
  return SCARY_LEVELS[scaryIndex(level)]!.label;
}

/** Tailwind classes per CVSS severity, light and dark. */
export const SEVERITY_CLASS: Record<string, string> = {
  critical: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
  high: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
  medium: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-800 dark:text-yellow-300',
  low: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
};

/** Left strip of a list row, per CVSS severity. */
export const SEVERITY_STRIP: Record<string, string> = {
  critical: 'bg-red-600',
  high: 'bg-orange-500',
  medium: 'bg-yellow-500',
  low: 'bg-sky-500',
};

/** Severity word colour in list rows. */
export const SEVERITY_TEXT: Record<string, string> = {
  critical: 'text-red-700 dark:text-red-400',
  high: 'text-orange-700 dark:text-orange-400',
  medium: 'text-yellow-700 dark:text-yellow-400',
  low: 'text-sky-700 dark:text-sky-400',
};

/** Meter segment colours, from Low to Act now; each segment keeps its own. */
export const SCARY_CLASS: Record<ScaryLevel, string> = {
  low: 'bg-slate-400 dark:bg-slate-500',
  routine: 'bg-yellow-400',
  'patch-soon': 'bg-orange-500',
  'act-now': 'bg-red-600',
};

// Long CWE names in KEV-style titles and the short words people search for.
const SHORT_WEAKNESS: [RegExp, string][] = [
  [/Improper Neutralization of [^()]*?\(['"]?([^()'"]+?)['"]?\)/g, '$1'],
  [/Improper Neutralization of Directives in Dynamically Evaluated Code/g, 'Code Injection'],
  [/Improper Limitation of a Pathname to a Restricted Directory/g, 'Path Traversal'],
  [/Unrestricted Upload of File with Dangerous Type/g, 'Unrestricted File Upload'],
  [/Use of Hard-coded Credentials/g, 'Hard-coded Credentials'],
  [/Authentication Bypass Using an Alternate Path or Channel/g, 'Authentication Bypass'],
  [/Authorization Bypass Through User-Controlled Key/g, 'Authorization Bypass'],
  [/Initialization of a Resource with an Insecure Default/g, 'Insecure Default'],
];

/**
 * A short form of a CVE title for page titles and list rows: KEV names like
 * "Microsoft Exchange Server Improper Neutralization of Input During Web Page
 * Generation (Cross-site Scripting) Vulnerability" become "Microsoft Exchange
 * Server Cross-site Scripting". Cut at a word boundary past `max`.
 */
export function shortTitle(title: string, max = 80): string {
  let t = title.replace(/\s+/g, ' ').trim();
  for (const [re, to] of SHORT_WEAKNESS) t = t.replace(re, to);
  t = t
    .replace(/\s+Vulnerabilit(y|ies)$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!t) return title.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:(-]+$/, '')}…`;
}

export interface VectorChip {
  label: string;
  /** The raw metric, e.g. AV:N. */
  raw: string;
  /** Makes the CVE easier to exploit or worse when it is. */
  bad: boolean;
}

const IMPACT = { H: 2, L: 1, N: 0 } as const;

/**
 * A CVSS v3 or v4 base vector in plain words: where the attacker has to be,
 * whether a login or a user action is needed, and the worst impact. Returns
 * [] for vectors it does not know.
 */
export function cvssChips(vector: string | null | undefined): VectorChip[] {
  if (!vector || !/^CVSS:(3\.[01]|4\.0)\//.test(vector)) return [];
  const m = new Map(
    vector
      .split('/')
      .slice(1)
      .map((part) => part.split(':') as [string, string])
  );
  const chips: VectorChip[] = [];
  const add = (key: string, labels: Record<string, [string, boolean]>) => {
    const v = m.get(key);
    const hit = v ? labels[v] : undefined;
    if (hit) chips.push({ label: hit[0], raw: `${key}:${v}`, bad: hit[1] });
  };
  add('AV', {
    N: ['Network', true],
    A: ['Same network', false],
    L: ['Local access', false],
    P: ['Physical access', false],
  });
  add('AC', { H: ['Hard to pull off', false] });
  add('AT', { P: ['Needs special conditions', false] });
  add('PR', {
    N: ['No login needed', true],
    L: ['Needs a login', false],
    H: ['Needs admin', false],
  });
  add('UI', {
    N: ['No user action', true],
    R: ['Needs a user action', false],
    P: ['Needs a user action', false],
    A: ['Needs a user action', false],
  });
  const keys = vector.startsWith('CVSS:4') ? ['VC', 'VI', 'VA'] : ['C', 'I', 'A'];
  const levels = keys
    .map((k) => [k, m.get(k)] as const)
    .filter((x): x is readonly [string, 'H' | 'L' | 'N'] => !!x[1] && x[1] in IMPACT);
  if (levels.length) {
    const worst = levels.reduce((a, b) => (IMPACT[b[1]] > IMPACT[a[1]] ? b : a));
    const raw = levels.map(([k, v]) => `${k}:${v}`).join('/');
    const word = { H: 'High impact', L: 'Low impact', N: 'No impact' }[worst[1]];
    chips.push({ label: word, raw, bad: worst[1] === 'H' });
  }
  if (m.get('S') === 'C') chips.push({ label: 'Reaches other systems', raw: 'S:C', bad: true });
  return chips;
}

/** The date `days` before `iso`, as YYYY-MM-DD (UTC). */
export function daysBefore(iso: string, days: number): string {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
