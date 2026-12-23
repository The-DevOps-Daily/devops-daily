/**
 * Layered layout for ```diagram graphs with "layout": "auto": cycle breaking,
 * longest-path layers, barycenter ordering with dummy nodes for long edges,
 * orthogonal edge routes with one channel per edge in each gap, and edge
 * labels placed where they hit no node and no other label.
 *
 * Coordinates are worked out on a rank axis (layer after layer) and an order
 * axis (nodes within a layer), then mapped to x/y: LR puts ranks on x, TB on y.
 */

export type LayoutDirection = 'LR' | 'TB';

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

export interface LayoutEdgeInput {
  from: string;
  to: string;
  /** Size of the (already wrapped) label box */
  label?: Size;
}

export interface LayoutNode extends Rect {
  rank: number;
}

export interface LayoutEdge {
  from: string;
  to: string;
  /** Orthogonal polyline from the source side to the target side */
  points: Array<[number, number]>;
  label?: Rect;
  /** Index of the edge in the input, which may hold edges the layout skipped */
  index: number;
}

export interface GraphLayout extends Size {
  direction: LayoutDirection;
  nodes: Record<string, LayoutNode>;
  edges: LayoutEdge[];
}

const NODE_GAP = 18;
const MIN_RANK_GAP = 56;
const CHANNEL = 10;
const PORT = 10;
const DUMMY = 8;
const PAD = 6;

interface Item {
  id: string;
  dummy: boolean;
  /** extent along the rank axis */
  rs: number;
  /** extent along the order axis */
  os: number;
  rank: number;
  /** center on the order axis */
  o: number;
}

interface Seg {
  /** index into the input edges */
  edge: number;
  from: string;
  to: string;
}

/** Wraps `text` into lines of at most `max` characters, breaking long words. */
export function wrapText(text: string, limit: number): string[] {
  const max = Math.max(1, Math.floor(limit));
  const lines: string[] = [];
  let line = '';
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    let word = raw;
    while (word.length > max) {
      if (line) {
        lines.push(line);
        line = '';
      }
      // Break identifiers after a separator when there is one.
      const cut = Math.max(
        word.lastIndexOf('/', max - 1),
        word.lastIndexOf('_', max - 1),
        word.lastIndexOf('.', max - 1),
        word.lastIndexOf('-', max - 1)
      );
      const at = cut > max / 2 ? cut + 1 : max;
      lines.push(word.slice(0, at));
      word = word.slice(at);
    }
    if (line && line.length + 1 + word.length > max) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function overlaps(a: Rect, b: Rect, gap = 3): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

function crossings(
  layers: string[][],
  segs: Seg[],
  pos: Map<string, number>,
  rankOf: Map<string, number>
): number {
  let n = 0;
  for (let r = 0; r < layers.length - 1; r++) {
    const between = segs.filter((s) => rankOf.get(s.from) === r);
    for (let i = 0; i < between.length; i++) {
      for (let j = i + 1; j < between.length; j++) {
        const a = between[i];
        const b = between[j];
        const d1 = pos.get(a.from)! - pos.get(b.from)!;
        const d2 = pos.get(a.to)! - pos.get(b.to)!;
        if (d1 * d2 < 0) n++;
      }
    }
  }
  return n;
}

export function layoutGraph(
  ids: string[],
  sizes: Record<string, Size>,
  input: LayoutEdgeInput[],
  direction: LayoutDirection = 'LR'
): GraphLayout {
  const LR = direction === 'LR';
  const known = new Set(ids);
  const edges = input
    .map((e, i) => ({ ...e, i }))
    .filter((e) => known.has(e.from) && known.has(e.to) && e.from !== e.to);

  // 1. Break cycles: an edge back to a node on the DFS stack is laid out reversed.
  const out = new Map<string, typeof edges>(ids.map((id) => [id, []]));
  for (const e of edges) out.get(e.from)!.push(e);
  const reversed = new Set<number>();
  const state = new Map<string, 1 | 2>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const e of out.get(id)!) {
      const s = state.get(e.to);
      if (s === 1) reversed.add(e.i);
      else if (!s) visit(e.to);
    }
    state.set(id, 2);
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  const dag = edges.map((e) => (reversed.has(e.i) ? { ...e, from: e.to, to: e.from } : e));

  // 2. Longest-path layers, then sources pulled next to their first target.
  const preds = new Map<string, string[]>(ids.map((id) => [id, []]));
  const succs = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of dag) {
    preds.get(e.to)!.push(e.from);
    succs.get(e.from)!.push(e.to);
  }
  const rank = new Map<string, number>();
  const indeg = new Map(ids.map((id) => [id, preds.get(id)!.length]));
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const topo: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    topo.push(id);
    rank.set(id, Math.max(0, ...preds.get(id)!.map((p) => rank.get(p)! + 1)));
    for (const s of succs.get(id)!) {
      indeg.set(s, indeg.get(s)! - 1);
      if (indeg.get(s) === 0) queue.push(s);
    }
  }
  for (const id of [...topo].reverse()) {
    if (preds.get(id)!.length === 0 && succs.get(id)!.length > 0) {
      rank.set(id, Math.min(...succs.get(id)!.map((s) => rank.get(s)!)) - 1);
    }
  }
  const maxRank = Math.max(0, ...rank.values());

  // 3. Items per layer, with a dummy wherever an edge skips a layer.
  const rs = (s: Size) => (LR ? s.width : s.height);
  const os = (s: Size) => (LR ? s.height : s.width);
  const items = new Map<string, Item>();
  const layers: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of ids) {
    const r = rank.get(id)!;
    items.set(id, { id, dummy: false, rs: rs(sizes[id]), os: os(sizes[id]), rank: r, o: 0 });
    layers[r].push(id);
  }
  const segs: Seg[] = [];
  const chains: string[][] = [];
  dag.forEach((e) => {
    const chain = [e.from];
    for (let r = rank.get(e.from)! + 1; r < rank.get(e.to)!; r++) {
      const id = `\u0000${e.i}:${r}`;
      items.set(id, { id, dummy: true, rs: 0, os: DUMMY, rank: r, o: 0 });
      layers[r].push(id);
      chain.push(id);
    }
    chain.push(e.to);
    chains[e.i] = chain;
    for (let k = 0; k < chain.length - 1; k++)
      segs.push({ edge: e.i, from: chain[k], to: chain[k + 1] });
  });
  const rankOf = new Map([...items.values()].map((it) => [it.id, it.rank]));
  const up = new Map<string, string[]>();
  const down = new Map<string, string[]>();
  for (const s of segs) {
    up.set(s.to, [...(up.get(s.to) ?? []), s.from]);
    down.set(s.from, [...(down.get(s.from) ?? []), s.to]);
  }

  // 4. Order: barycenter sweeps plus adjacent swaps, keeping the best seen.
  const posOf = (ls: string[][]) =>
    new Map(ls.flatMap((l) => l.map((id, i) => [id, i] as [string, number])));
  let best = layers.map((l) => [...l]);
  let bestCross = crossings(best, segs, posOf(best), rankOf);
  const cur = layers.map((l) => [...l]);
  for (let iter = 0; iter < 12 && bestCross > 0; iter++) {
    const downward = iter % 2 === 0;
    const order = downward ? [...cur.keys()].slice(1) : [...cur.keys()].reverse().slice(1);
    for (const r of order) {
      const pos = posOf(cur);
      const bary = new Map(
        cur[r].map((id, i) => {
          const nb = (downward ? up.get(id) : down.get(id)) ?? [];
          return [id, nb.length ? nb.reduce((a, n) => a + pos.get(n)!, 0) / nb.length : i] as [
            string,
            number,
          ];
        })
      );
      cur[r] = [...cur[r]].sort((a, b) => bary.get(a)! - bary.get(b)!);
    }
    for (let r = 0; r < cur.length && segs.length <= 80; r++) {
      for (let improved = true, guard = 0; improved && guard < 8; guard++) {
        improved = false;
        for (let i = 0; i < cur[r].length - 1; i++) {
          const before = crossings(cur, segs, posOf(cur), rankOf);
          [cur[r][i], cur[r][i + 1]] = [cur[r][i + 1], cur[r][i]];
          if (crossings(cur, segs, posOf(cur), rankOf) < before) improved = true;
          else [cur[r][i], cur[r][i + 1]] = [cur[r][i + 1], cur[r][i]];
        }
      }
    }
    const c = crossings(cur, segs, posOf(cur), rankOf);
    if (c < bestCross) {
      best = cur.map((l) => [...l]);
      bestCross = c;
    }
  }

  // 5. Order-axis positions: start packed, then pull each item towards the
  //    mean of its neighbours while keeping the gaps (a forward and a
  //    backward pass, averaged, both keep them).
  const sep = (a: Item, b: Item) =>
    (a.os + b.os) / 2 + (a.dummy || b.dummy ? NODE_GAP / 2 : NODE_GAP);
  for (const layer of best) {
    let at = 0;
    layer.forEach((id, i) => {
      const it = items.get(id)!;
      if (i > 0) at += sep(items.get(layer[i - 1])!, it);
      it.o = at;
    });
    const mid = at / 2;
    layer.forEach((id) => (items.get(id)!.o -= mid));
  }
  const place = (layer: string[], desired: number[]) => {
    const its = layer.map((id) => items.get(id)!);
    const f = [...desired];
    for (let i = 1; i < f.length; i++) f[i] = Math.max(f[i], f[i - 1] + sep(its[i - 1], its[i]));
    const b = [...desired];
    for (let i = b.length - 2; i >= 0; i--)
      b[i] = Math.min(b[i], b[i + 1] - sep(its[i], its[i + 1]));
    its.forEach((it, i) => (it.o = (f[i] + b[i]) / 2));
  };
  for (let pass = 0; pass < 6; pass++) {
    const downward = pass % 2 === 0;
    const order = downward ? [...best.keys()] : [...best.keys()].reverse();
    for (const r of order) {
      const desired = best[r].map((id) => {
        const nb = [
          ...((downward ? up.get(id) : down.get(id)) ?? []),
          ...(pass > 3 ? ((downward ? down.get(id) : up.get(id)) ?? []) : []),
        ];
        const it = items.get(id)!;
        return nb.length ? nb.reduce((a, n) => a + items.get(n)!.o, 0) / nb.length : it.o;
      });
      place(best[r], desired);
    }
  }

  // 6. Rank-axis positions. Each gap fits its channels and its widest label.
  const thick = best.map((l) => Math.max(0, ...l.map((id) => items.get(id)!.rs)));
  const firstGap = new Map<number, number>();
  for (const e of dag) firstGap.set(e.i, rank.get(e.from)!);
  const labelNeed = (gap: number) =>
    Math.max(
      0,
      ...dag
        .filter((e) => firstGap.get(e.i) === gap && e.label)
        .map((e) => (LR ? e.label!.width : e.label!.height) + 2 * PAD + 24)
    );
  const channelsIn = (gap: number) => segs.filter((s) => rankOf.get(s.from) === gap).length;
  const gaps = best
    .slice(0, -1)
    .map((_, g) =>
      Math.max(
        MIN_RANK_GAP,
        labelNeed(g) + Math.max(0, channelsIn(g) - 1) * CHANNEL,
        channelsIn(g) * CHANNEL + 24
      )
    );
  const start: number[] = [];
  best.forEach((_, r) => (start[r] = r === 0 ? 0 : start[r - 1] + thick[r - 1] + gaps[r - 1]));

  // Node boxes, centered in their layer.
  const toXY = (r: number, o: number): [number, number] => (LR ? [r, o] : [o, r]);
  const box = (it: Item): Rect => {
    const r0 = start[it.rank] + (thick[it.rank] - it.rs) / 2;
    const [x, y] = toXY(r0, it.o - it.os / 2);
    return { x, y, width: LR ? it.rs : it.os, height: LR ? it.os : it.rs };
  };

  // 7. Ports: edges leaving or entering one side of a node are spread along it.
  const portO = new Map<string, number>();
  const spread = (nodeId: string, list: Seg[], end: 'from' | 'to') => {
    const it = items.get(nodeId)!;
    if (it.dummy) return;
    const other = end === 'from' ? 'to' : 'from';
    const sorted = [...list].sort((a, b) => items.get(a[other])!.o - items.get(b[other])!.o);
    const step = Math.min(PORT, (it.os - 8) / Math.max(1, sorted.length));
    sorted.forEach((s, k) =>
      portO.set(`${end}:${s.edge}:${s.from}>${s.to}`, it.o + (k - (sorted.length - 1) / 2) * step)
    );
  };
  for (const id of ids) {
    spread(
      id,
      segs.filter((s) => s.from === id),
      'from'
    );
    spread(
      id,
      segs.filter((s) => s.to === id),
      'to'
    );
  }
  const segO = (s: Seg, end: 'from' | 'to') =>
    portO.get(`${end}:${s.edge}:${s.from}>${s.to}`) ?? items.get(s[end])!.o;

  // 8. Routes: each bent segment gets its own channel in its gap.
  const channel = new Map<Seg, number>();
  for (let g = 0; g < gaps.length; g++) {
    const bent = segs.filter(
      (s) => rankOf.get(s.from) === g && Math.abs(segO(s, 'from') - segO(s, 'to')) > 0.5
    );
    // Segments going down the order axis first take the channels nearest the source, so they nest instead of crossing.
    bent.sort((a, b) => segO(a, 'to') - segO(a, 'from') - (segO(b, 'to') - segO(b, 'from')));
    const mid = start[g] + thick[g] + gaps[g] / 2;
    bent.forEach((s, k) => channel.set(s, mid + (k - (bent.length - 1) / 2) * CHANNEL));
  }
  const rEnd = (it: Item) => start[it.rank] + (thick[it.rank] + it.rs) / 2;
  const rStart = (it: Item) => start[it.rank] + (thick[it.rank] - it.rs) / 2;

  const placed: Rect[] = ids.map((id) => box(items.get(id)!));
  const result: LayoutEdge[] = [];
  for (const e of dag) {
    const chain = chains[e.i];
    const pts: Array<[number, number]> = [];
    let middle: { a: [number, number]; b: [number, number] } | null = null;
    for (let k = 0; k < chain.length - 1; k++) {
      const s = segs.find((x) => x.edge === e.i && x.from === chain[k] && x.to === chain[k + 1])!;
      const a = items.get(s.from)!;
      const b = items.get(s.to)!;
      const o1 = segO(s, 'from');
      const o2 = segO(s, 'to');
      const r1 = rEnd(a);
      const r2 = rStart(b);
      pts.push([r1, o1]);
      const c = channel.get(s);
      if (c === undefined) {
        if (k === 0) middle = { a: [r1, o1], b: [r2, o2] };
      } else {
        pts.push([c, o1], [c, o2]);
        if (k === 0) middle = { a: [c, o1], b: [c, o2] };
      }
      pts.push([r2, o2]);
    }
    // Drop repeated points where a dummy's entry and exit meet.
    // Ports and dummies a fraction of a pixel apart count as one line: keep every segment axis-aligned.
    for (let i = 1; i < pts.length; i++) {
      const [pr, po] = pts[i - 1];
      if (Math.abs(pts[i][0] - pr) > 0.01 && Math.abs(pts[i][1] - po) > 0.01) {
        if (Math.abs(pts[i][1] - po) < 1) pts[i] = [pts[i][0], po];
        else if (Math.abs(pts[i][0] - pr) < 1) pts[i] = [pr, pts[i][1]];
      }
    }
    const clean = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
    let xy = clean.map(([r, o]) => toXY(r, o));
    const original = input[e.i];
    if (reversed.has(e.i)) xy = xy.reverse();
    let label: Rect | undefined;
    if (original.label && middle) {
      const { width: w, height: h } = original.label;
      const [ma, mb] = [toXY(...middle.a), toXY(...middle.b)];
      const cx = (ma[0] + mb[0]) / 2;
      const cy = (ma[1] + mb[1]) / 2;
      const vertical = Math.abs(ma[0] - mb[0]) < 0.5;
      const along = vertical ? Math.abs(mb[1] - ma[1]) : Math.abs(mb[0] - ma[0]);
      const candidates: Array<[number, number]> = [[cx, cy]];
      for (const step of [1, -1, 2, -2, 3, -3]) {
        const d = step * (vertical ? h * 0.75 : w * 0.4);
        if (Math.abs(d) < along / 2) candidates.push(vertical ? [cx, cy + d] : [cx + d, cy]);
      }
      // Then beside the line, further out each time, for parallel edges.
      for (const step of [1, -1, 2, -2, 3, -3, 4, -4]) {
        candidates.push(vertical ? [cx + step * (w / 2 + 6), cy] : [cx, cy + step * (h / 2 + 6)]);
      }
      const rectAt = ([x, y]: [number, number]): Rect => ({
        x: x - w / 2,
        y: y - h / 2,
        width: w,
        height: h,
      });
      const score = (r: Rect) => placed.filter((p) => overlaps(r, p)).length;
      let pick = rectAt(candidates[0]);
      let pickScore = score(pick);
      for (const c of candidates.slice(1)) {
        if (pickScore === 0) break;
        const r = rectAt(c);
        const sc = score(r);
        if (sc < pickScore) {
          pick = r;
          pickScore = sc;
        }
      }
      label = pick;
      placed.push(pick);
    }
    result.push({
      from: original.from,
      to: original.to,
      points: xy,
      index: e.i,
      ...(label ? { label } : {}),
    });
  }

  // 9. Shift everything to start at PAD.
  const allX: number[] = [];
  const allY: number[] = [];
  // No prototype: a node may be called __proto__.
  const nodesOut: Record<string, LayoutNode> = Object.create(null);
  for (const id of ids) {
    const b = box(items.get(id)!);
    nodesOut[id] = { ...b, rank: rank.get(id)! };
    allX.push(b.x, b.x + b.width);
    allY.push(b.y, b.y + b.height);
  }
  for (const e of result) {
    for (const [x, y] of e.points) {
      allX.push(x);
      allY.push(y);
    }
    if (e.label) {
      allX.push(e.label.x, e.label.x + e.label.width);
      allY.push(e.label.y, e.label.y + e.label.height);
    }
  }
  const dx = PAD - Math.min(...allX);
  const dy = PAD - Math.min(...allY);
  for (const n of Object.values(nodesOut)) {
    n.x += dx;
    n.y += dy;
  }
  for (const e of result) {
    e.points = e.points.map(([x, y]) => [x + dx, y + dy]);
    if (e.label) e.label = { ...e.label, x: e.label.x + dx, y: e.label.y + dy };
  }
  return {
    direction,
    width: Math.ceil(Math.max(...allX) + dx + PAD),
    height: Math.ceil(Math.max(...allY) + dy + PAD),
    nodes: nodesOut,
    edges: result,
  };
}

/** SVG path for an orthogonal route, with small rounded corners. */
export function routePath(points: Array<[number, number]>, radius = 6): string {
  if (points.length === 0) return '';
  let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i];
    const next = points[i + 1];
    if (!next) {
      d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
      break;
    }
    const [px, py] = points[i - 1];
    const r = Math.min(
      radius,
      Math.hypot(x - px, y - py) / 2,
      Math.hypot(next[0] - x, next[1] - y) / 2
    );
    const ax = x - Math.sign(x - px) * r;
    const ay = y - Math.sign(y - py) * r;
    const bx = x + Math.sign(next[0] - x) * r;
    const by = y + Math.sign(next[1] - y) * r;
    d += ` L${ax.toFixed(1)} ${ay.toFixed(1)} Q${x.toFixed(1)} ${y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  return d;
}
