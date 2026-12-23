import { describe, it, expect } from 'vitest';
import { layoutGraph, routePath, wrapText, type Rect } from '@/lib/diagram-layout';

const box = { width: 150, height: 54 };
const sizes = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, box]));
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function check(layout: ReturnType<typeof layoutGraph>) {
  const nodes = Object.values(layout.nodes);
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) expect(overlap(nodes[i], nodes[j])).toBe(false);
  for (const e of layout.edges) {
    // Orthogonal: every segment is horizontal or vertical.
    e.points.slice(1).forEach(([x, y], k) => {
      const [px, py] = e.points[k];
      expect(Math.abs(x - px) < 0.01 || Math.abs(y - py) < 0.01).toBe(true);
    });
    if (e.label)
      for (const n of nodes) expect(overlap(e.label, n), `${e.from}->${e.to} label`).toBe(false);
    for (const [x, y] of e.points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(layout.width);
      expect(y).toBeLessThanOrEqual(layout.height);
    }
  }
}

describe('layoutGraph', () => {
  const ids = ['art', 'dc', 'plan', 'dns'];
  const edges = [
    { from: 'art', to: 'dc', label: { width: 40, height: 16 } },
    { from: 'dc', to: 'dns', label: { width: 30, height: 16 } },
    { from: 'plan', to: 'dns', label: { width: 56, height: 16 } },
  ];

  it('layers left to right, pulls sources next to their target and keeps boxes and labels apart', () => {
    const l = layoutGraph(ids, sizes(ids), edges, 'LR');
    expect([l.nodes.art.rank, l.nodes.dc.rank, l.nodes.plan.rank, l.nodes.dns.rank]).toEqual([
      0, 1, 1, 2,
    ]);
    expect(l.nodes.art.x).toBeLessThan(l.nodes.dc.x);
    expect(l.nodes.dc.x).toBeLessThan(l.nodes.dns.x);
    check(l);
    // Labels do not overlap each other either.
    const labels = l.edges.flatMap((e) => (e.label ? [e.label] : []));
    expect(labels).toHaveLength(3);
    expect(overlap(labels[1], labels[2])).toBe(false);
  });

  it('lays out top to bottom and ends edges on the target side', () => {
    const l = layoutGraph(ids, sizes(ids), edges, 'TB');
    expect(l.nodes.art.y).toBeLessThan(l.nodes.dc.y);
    check(l);
    for (const e of l.edges) {
      const end = e.points.at(-1)!;
      expect(end[1]).toBeCloseTo(l.nodes[e.to].y, 5);
    }
    expect(l.width).toBeLessThan(layoutGraph(ids, sizes(ids), edges, 'LR').width);
  });

  it('breaks cycles and routes long edges around the layer between', () => {
    const ids2 = ['a', 'b', 'c'];
    const l = layoutGraph(ids2, sizes(ids2), [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a', label: { width: 40, height: 16 } },
      { from: 'a', to: 'c' },
    ]);
    check(l);
    const back = l.edges.find((e) => e.from === 'c' && e.to === 'a')!;
    // Starts at c and ends at a, after passing the middle layer.
    expect(back.points[0][0]).toBeCloseTo(l.nodes.c.x, 5);
    expect(back.points.at(-1)![0]).toBeCloseTo(l.nodes.a.x + l.nodes.a.width, 5);
    const long = l.edges.find((e) => e.from === 'a' && e.to === 'c')!;
    expect(long.points.length).toBeGreaterThan(2);
  });

  it('reduces crossings', () => {
    const ids3 = ['a', 'b', 'x', 'y'];
    // Listed crossed: a->y, b->x.
    const l = layoutGraph(ids3, sizes(ids3), [
      { from: 'a', to: 'y' },
      { from: 'b', to: 'x' },
    ]);
    const aBelowB = l.nodes.a.y > l.nodes.b.y;
    const yBelowX = l.nodes.y.y > l.nodes.x.y;
    expect(aBelowB).toBe(yBelowX);
  });

  it('ignores self loops and unknown ids', () => {
    const l = layoutGraph(['a'], sizes(['a']), [
      { from: 'a', to: 'a' },
      { from: 'a', to: 'zz' },
    ]);
    expect(l.edges).toEqual([]);
    expect(l.width).toBeGreaterThan(150);
  });
});

describe('routePath and wrapText', () => {
  it('rounds corners of an orthogonal route', () => {
    expect(
      routePath([
        [0, 0],
        [20, 0],
        [20, 20],
        [40, 20],
      ])
    ).toBe('M0.0 0.0 L14.0 0.0 Q20.0 0.0 20.0 6.0 L20.0 14.0 Q20.0 20.0 26.0 20.0 L40.0 20.0');
  });

  it('wraps words and breaks long identifiers after a separator', () => {
    expect(wrapText('Retrieve the top three chunks', 12)).toEqual([
      'Retrieve the',
      'top three',
      'chunks',
    ]);
    expect(wrapText('scripts/drift_check_powerdns.py', 12)).toEqual([
      'scripts/',
      'drift_check_',
      'powerdns.py',
    ]);
  });
});
