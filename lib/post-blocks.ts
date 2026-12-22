import { marked, type Tokens } from 'marked';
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

/**
 * Every ```chart and ```diagram fence as the site's Markdown parser sees it:
 * nested in lists, blockquotes and callouts, unclosed at the end of the file,
 * but not inside other code blocks.
 */
export function findBlocks(markdown: string): FencedBlock[] {
  const blocks: FencedBlock[] = [];
  let cursor = 0;
  marked.walkTokens(marked.lexer(markdown, { gfm: true }), (token) => {
    if (token.type !== 'code') return;
    const code = token as Tokens.Code;
    const start = markdown.indexOf(code.raw.split('\n')[0].trim(), cursor);
    if (start >= 0) cursor = start + 1;
    if (code.codeBlockStyle === 'indented' || (code.lang !== 'chart' && code.lang !== 'diagram'))
      return;
    const line = start >= 0 ? markdown.slice(0, start).split('\n').length + 1 : 1;
    blocks.push({ kind: code.lang, line, body: code.text });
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
          const keyPath = joinPath(path, key);
          // JSON.parse keeps the last duplicate key, so forget the earlier one's lines.
          for (const p of [...map.keys()]) {
            if (p.startsWith(`${keyPath}.`) || p.startsWith(`${keyPath}[`)) map.delete(p);
          }
          map.set(keyPath, keyLine);
          ws();
          i++;
          value(keyPath);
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

function parentPath(path: string): string {
  const m = /^(.*)(\.[^.[\]]+|\[\d+\])$/.exec(path);
  return m ? m[1] : '';
}

function lineOf(lines: Map<string, number>, path: string): number {
  for (let p = path; ; p = parentPath(p)) {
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
