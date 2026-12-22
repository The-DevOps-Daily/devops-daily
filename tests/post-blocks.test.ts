import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findBlocks, jsonPathLines, validateBlocks } from '@/lib/post-blocks';

const fence = (lang: string, body: string) => '```' + lang + '\n' + body + '\n```';

describe('findBlocks', () => {
  it('finds chart and diagram fences with their body line, skipping nested examples', () => {
    const md = [
      '# T',
      '',
      fence('chart', '{}'),
      '',
      '````text',
      fence('chart', '{"nested":true}'),
      '````',
      fence('diagram', '{}'),
    ].join('\n');
    expect(findBlocks(md)).toEqual([
      { kind: 'chart', line: 4, body: '{}' },
      { kind: 'diagram', line: 13, body: '{}' },
    ]);
  });
});

describe('jsonPathLines', () => {
  it('maps property paths to lines', () => {
    const lines = jsonPathLines('{\n  "a": 1,\n  "s": [\n    {"d": [1,\n 2]}\n  ]\n}');
    expect(lines.get('a')).toBe(1);
    expect(lines.get('s[0]')).toBe(3);
    expect(lines.get('s[0].d[1]')).toBe(4);
  });
});

describe('validateBlocks', () => {
  it('reports file lines and property paths', () => {
    const md = [
      'intro',
      '',
      fence(
        'chart',
        '{\n  "type": "line",\n  "x": [25, 50, 100],\n  "series": [\n    {"name": "p95", "data": [11, 18.1]}\n  ]\n}'
      ),
    ].join('\n');
    expect(validateBlocks(md)).toEqual([
      {
        kind: 'chart',
        line: 8,
        path: 'series[0].data',
        message: 'has 2 values, expected 3 to match x; use null where the series has no value',
      },
    ]);
  });

  it('reports the line of a JSON syntax error', () => {
    const [d] = validateBlocks(fence('diagram', '{\n  "type": "flow",\n  "nodes": [1 2]\n}'));
    expect(d.line).toBe(4);
    expect(d.message).toMatch(/^invalid JSON/);
  });

  it('accepts every example in the write-post guide', () => {
    const guide = readFileSync(join(process.cwd(), '.claude/commands/write-post.md'), 'utf8');
    expect(findBlocks(guide).length).toBeGreaterThanOrEqual(3);
    expect(validateBlocks(guide)).toEqual([]);
  });

  it('accepts every chart and diagram in content/', () => {
    const files = (readdirSync('content', { recursive: true }) as string[]).filter((f) =>
      /\.mdx?$/.test(f)
    );
    const problems = files.flatMap((f) =>
      validateBlocks(readFileSync(join('content', f), 'utf8')).map(
        (d) => `${f}:${d.line} ${d.path}: ${d.message}`
      )
    );
    expect(problems).toEqual([]);
  });
});
