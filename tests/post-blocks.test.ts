import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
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
  it('finds fences in blockquotes and lists, unclosed fences, but not indented code', () => {
    const md = [
      'Intro.',
      '',
      '    ```chart',
      '    {}',
      '    ```',
      '',
      '> ```chart',
      '> {"a": 1}',
      '> ```',
      '',
      '- item',
      '',
      '  ``` diagram',
      '  {}',
      '  ```',
      '',
      '```chart',
      '{"open": true}',
    ].join('\n');
    expect(findBlocks(md).map((b) => [b.kind, b.line, b.body])).toEqual([
      ['chart', 8, '{"a": 1}'],
      ['diagram', 14, '{}'],
      ['chart', 18, '{"open": true}'],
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

  it('uses the last of duplicate keys, as JSON.parse does', () => {
    const lines = jsonPathLines('{\n"s": [1,\n2],\n"s": [\n3]\n}');
    expect(lines.get('s[0]')).toBe(4);
    expect(lines.has('s[1]')).toBe(false);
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

  it('reports a missing top-level field on the opening line', () => {
    expect(validateBlocks(fence('diagram', '{"type":"branch","nodes":[{"label":"ok"}]}'))).toEqual([
      {
        kind: 'diagram',
        line: 2,
        path: 'branch',
        message: 'a branch diagram needs a non-empty "branch" array of outcomes',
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
});
