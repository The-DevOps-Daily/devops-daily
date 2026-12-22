import { describe, it, expect } from 'vitest';
import { diagramIssues, parseDiagramSpec } from '@/lib/post-diagram';

const messages = (spec: unknown) => diagramIssues(spec).map((i) => `${i.path}: ${i.message}`);

describe('diagramIssues', () => {
  it('accepts a valid graph', () => {
    expect(
      diagramIssues({
        type: 'graph',
        columns: [
          [{ id: 'a', label: 'A', detail: 'more' }],
          [{ id: 'b', label: 'B', icon: 'database' }],
        ],
        edges: [['a', 'b', 'SQL']],
      })
    ).toEqual([]);
  });

  it('reports graph edges to unknown nodes and duplicate or missing ids', () => {
    expect(
      messages({
        type: 'graph',
        columns: [
          [
            { id: 'a', label: 'A' },
            { id: 'a', label: 'A again' },
          ],
          [{ label: 'no id' }],
        ],
        edges: [['a', 'zz'], ['a']],
      })
    ).toEqual([
      'columns[0][1].id: "a" duplicates columns[0][0].id',
      'columns[1][0].id: graph nodes need an id',
      'edges[0][1]: "zz" is not a node id',
      'edges[1]: must be [fromId, toId] or [fromId, toId, "label"]',
    ]);
  });

  it('reports a branch without outcomes', () => {
    expect(messages({ type: 'branch', nodes: [{ label: 'a' }] })).toEqual([
      'branch: a branch diagram needs a non-empty "branch" array of outcomes',
    ]);
  });

  it('reports nodes the renderer would drop or restyle silently', () => {
    expect(
      messages({
        type: 'flow',
        nodes: [
          { label: 'a', tone: 'pink', icon: 'databse', detail: 'x' },
          { sub: 'no label' },
          'text',
        ],
      })
    ).toEqual([
      'nodes[0].detail: unknown field "detail"; allowed: id, label, sub, icon, tone, variant, status',
      'nodes[0].tone: must be one of slate, blue, green, violet, red, amber, accent',
      expect.stringMatching(/^nodes\[0\]\.icon: "databse" is not a built-in icon/),
      'nodes[1]: must be a node object with a string "label"; the renderer drops it',
      'nodes[2]: must be a node object with a string "label"; the renderer drops it',
    ]);
    expect(diagramIssues({ type: 'flow', nodes: [{ label: 'a', icon: '🚀' }] })).toEqual([]);
  });

  it('reports fields a type does not use and nodes hidden by nested groups', () => {
    expect(
      messages({
        type: 'infra',
        goal: 'x',
        groups: [{ label: 'host', groups: [{ label: 'vm' }], nodes: [{ label: 'lost' }] }],
      })
    ).toEqual([
      'goal: unknown field "goal"; allowed: type, title, groups, flow',
      'groups[0].nodes: is ignored when the group also has "groups"; nest the nodes in a child group',
    ]);
  });

  it('marks unrenderable specs fatal, matching the parser', () => {
    for (const spec of [
      { type: 'pie' },
      { type: 'flow', nodes: [] },
      { type: 'graph' },
      { type: 'infra', groups: [] },
    ]) {
      expect(diagramIssues(spec).some((i) => i.fatal)).toBe(true);
      expect(parseDiagramSpec(JSON.stringify(spec))).toBeNull();
    }
  });
});
