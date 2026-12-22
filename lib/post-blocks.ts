import { chartIssues, joinPath } from './post-charts';
import { diagramIssues } from './post-diagram';

export type BlockKind = 'chart' | 'diagram';

export interface FencedBlock {
  kind: BlockKind;
  /** 1-based line of the first body line */
  line: number;
  body: string;
}

export interface BlockDiagnostic {
  kind: BlockKind;
  /** 1-based line in the Markdown file */
  line: number;
  path: string;
  message: string;
}

const OPEN_RE = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)/;

/** Every ```chart and ```diagram fence, skipping ones nested in other code blocks. */
export function findBlocks(markdown: string): FencedBlock[] {
  const lines = markdown.split('\n');
  const blocks: FencedBlock[] = [];
  let open: { marker: string; indent: number; lang: string; start: number } | null = null;
  let body: string[] = [];
  lines.forEach((text, i) => {
    if (!open) {
      const m = OPEN_RE.exec(text);
      if (m) {
        open = { marker: m[2], indent: m[1].length, lang: m[3], start: i + 2 };
        body = [];
      }
      return;
    }
    const close = /^\s*(`{3,}|~{3,})\s*$/.exec(text);
    if (close && close[1][0] === open.marker[0] && close[1].length >= open.marker.length) {
      if (open.lang === 'chart' || open.lang === 'diagram') {
        blocks.push({ kind: open.lang, line: open.start, body: body.join('\n') });
      }
      open = null;
      return;
    }
    const indent = open.indent;
    body.push(text.replace(new RegExp(`^ {0,${indent}}`), ''));
  });
  return blocks;
}

/** Maps each JSON property path to the 0-based line its key (or value) starts on. Input must be valid JSON. */
export function jsonPathLines(text: string): Map<string, number> {
  const map = new Map<string, number>();
  let i = 0;
  let line = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) {
      if (text[i] === '\n') line++;
      i++;
    }
  };
  const str = (): string => {
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const value = (path: string) => {
    ws();
    if (!map.has(path)) map.set(path, line);
    const c = text[i];
    if (c === '{' || c === '[') {
      const end = c === '{' ? '}' : ']';
      i++;
      ws();
      if (text[i] === end) {
        i++;
        return;
      }
      for (let k = 0; ; k++) {
        ws();
        if (c === '{') {
          const keyLine = line;
          const key = str();
          map.set(joinPath(path, key), keyLine);
          ws();
          i++;
          value(joinPath(path, key));
        } else {
          value(joinPath(path, k));
        }
        ws();
        if (text[i++] !== ',') return;
      }
    } else if (c === '"') {
      str();
    } else {
      while (i < text.length && !/[,\]}\s]/.test(text[i])) i++;
    }
  };
  value('');
  return map;
}

function lineOf(lines: Map<string, number>, path: string): number {
  for (let p = path; ; p = p.replace(/(\.[^.[\]]+|\[\d+\])$/, '')) {
    if (lines.has(p)) return lines.get(p)!;
    if (p === '') return 0;
  }
}

/** Semantic and syntax problems in every chart and diagram fence of one Markdown file. */
export function validateBlocks(markdown: string): BlockDiagnostic[] {
  const out: BlockDiagnostic[] = [];
  for (const block of findBlocks(markdown)) {
    let data: unknown;
    try {
      data = JSON.parse(block.body);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const lineCol = /line (\d+) column/.exec(message);
      const pos = /position (\d+)/.exec(message);
      const offset = lineCol
        ? Number(lineCol[1]) - 1
        : pos
          ? block.body.slice(0, Number(pos[1])).split('\n').length - 1
          : 0;
      out.push({
        kind: block.kind,
        line: block.line + offset,
        path: '',
        message: `invalid JSON: ${message}`,
      });
      continue;
    }
    const issues = block.kind === 'chart' ? chartIssues(data) : diagramIssues(data);
    if (issues.length === 0) continue;
    const lines = jsonPathLines(block.body);
    for (const issue of issues) {
      out.push({
        kind: block.kind,
        line: block.line + lineOf(lines, issue.path),
        path: issue.path,
        message: issue.message,
      });
    }
  }
  return out;
}
