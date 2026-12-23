import { type BlockIssue, IssueList, isObj, joinPath } from './post-charts';

/**
 * Spec for the ```diagram interactive fence, mirroring the ```chart / ```terminal
 * / ```tabs systems. The body is JSON describing a clean, optionally animated
 * diagram: linear flows, loops, branches, infrastructure groups, or a small
 * node/edge graph.
 *
 * Parse failures fall back to a normal code block in the markdown renderer, so a
 * typo never breaks a post build.
 */

export type DiagramTone =
  | 'slate'
  | 'blue'
  | 'green'
  | 'violet'
  | 'red'
  | 'amber'
  | 'accent';

export type DiagramVariant = 'soft' | 'solid' | 'accent' | 'good' | 'bad' | 'line';

/** Health status shown as a small dot on the node. */
export type DiagramStatus = 'ok' | 'warn' | 'down';

export interface DiagramNode {
  id?: string;
  label: string;
  sub?: string;
  icon?: string;
  tone?: DiagramTone;
  variant?: DiagramVariant;
  /** Small status dot (ok = green, warn = amber, down = red). */
  status?: DiagramStatus;
  /** Extra text revealed when the node is hovered or tapped (graph mode). */
  detail?: string;
}

export interface DiagramGroup {
  label: string;
  sub?: string;
  icon?: string;
  tone?: DiagramTone;
  nodes?: DiagramNode[];
  groups?: DiagramGroup[];
}

/** A directed edge: [fromId, toId] with an optional short label (port, verb). */
export type DiagramEdge = [string, string, string?];

export type DiagramType = 'flow' | 'loop' | 'branch' | 'infra' | 'graph' | 'sequence' | 'timeline';
export const DIAGRAM_TYPES: DiagramType[] = ['flow', 'loop', 'branch', 'infra', 'graph', 'sequence', 'timeline'];

/** What a node color means, shown in the diagram's legend. */
export interface DiagramLegendItem {
  tone: DiagramTone;
  label: string;
}

interface DiagramBase {
  title?: string;
  /** flow / branch / graph: show the Trace button and packet animation (default true). */
  trace?: boolean;
  legend?: DiagramLegendItem[];
}

export interface FlowDiagramSpec extends DiagramBase {
  type: 'flow';
  nodes: DiagramNode[];
}

export interface LoopDiagramSpec extends DiagramBase {
  type: 'loop';
  nodes: DiagramNode[];
  /** A mono goal bar above the diagram. */
  goal?: string;
  /** Label over / under the loop-back arc. */
  loopTop?: string;
  loopBack?: string;
}

export interface BranchDiagramSpec extends DiagramBase {
  type: 'branch';
  nodes: DiagramNode[];
  /** The outcome nodes shown below the row. */
  branch: DiagramNode[];
}

export interface InfraDiagramSpec extends DiagramBase {
  type: 'infra';
  /** Nested host / cluster boxes. */
  groups: DiagramGroup[];
  /** An optional request path shown above the groups. */
  flow?: DiagramNode[];
}

export type GraphDirection = 'LR' | 'TB';

export interface ColumnsGraphSpec extends DiagramBase {
  type: 'graph';
  layout?: 'columns';
  /** Columns of nodes (each node needs an id). */
  columns: DiagramNode[][];
  /** Directed edges as [fromId, toId] or [fromId, toId, label]. */
  edges: DiagramEdge[];
}

/** Nodes and edges only; lib/diagram-layout.ts places them. */
export interface AutoGraphSpec extends DiagramBase {
  type: 'graph';
  layout: 'auto';
  /** LR (default) puts the layers left to right, TB top to bottom. */
  direction?: GraphDirection;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export type GraphDiagramSpec = ColumnsGraphSpec | AutoGraphSpec;

export type SequenceKind = 'request' | 'return' | 'error' | 'retry';
export const SEQUENCE_KINDS: SequenceKind[] = ['request', 'return', 'error', 'retry'];

export interface SequenceActor {
  id: string;
  label: string;
  sub?: string;
  tone?: DiagramTone;
}

export interface SequenceMessage {
  from: string;
  to: string;
  label: string;
  /** request (default), return, error or retry */
  kind?: SequenceKind;
  /** How long the step took, as text: "0.73 s", "p50 3.4 s" */
  duration?: string;
}

export interface SequenceDiagramSpec extends DiagramBase {
  type: 'sequence';
  actors: SequenceActor[];
  messages: SequenceMessage[];
}

export interface TimelineEvent {
  /** YYYY, YYYY-MM, YYYY-MM-DD or an ISO time (YYYY-MM-DDTHH:MMZ) */
  date: string;
  label: string;
  note?: string;
  tone?: DiagramTone;
}

export interface TimelineDiagramSpec extends DiagramBase {
  type: 'timeline';
  events: TimelineEvent[];
}

export type DiagramSpec =
  | FlowDiagramSpec
  | LoopDiagramSpec
  | BranchDiagramSpec
  | InfraDiagramSpec
  | GraphDiagramSpec
  | SequenceDiagramSpec
  | TimelineDiagramSpec;

/** Every node of a graph, whichever way it is laid out. */
export function graphNodes(spec: GraphDiagramSpec): DiagramNode[] {
  return spec.layout === 'auto' ? spec.nodes : spec.columns.flat();
}

const TIMELINE_DATE =
  /^(\d{4})(?:-(\d{2})(?:-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?)?)?$/;

/** Milliseconds for sorting and gaps, or NaN when `date` is not a valid timeline date. */
export function timelineTime(date: string): number {
  const m = TIMELINE_DATE.exec(date);
  if (!m) return NaN;
  const [, y, mo = '01', d = '01', hh, mm, ss, zone] = m;
  if (Number(mo) < 1 || Number(mo) > 12) return NaN;
  if (Number(hh ?? 0) > 23 || Number(mm ?? 0) > 59 || Number(ss ?? 0) > 59) return NaN;
  const iso = `${y}-${mo}-${d}T${hh ?? '00'}:${mm ?? '00'}:${ss ?? '00'}${zone ?? 'Z'}`;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return NaN;
  // Date.parse rolls 2026-02-31 over to March; reject it.
  if (new Date(Date.parse(`${y}-${mo}-${d}T00:00:00Z`)).getUTCDate() !== Number(d)) return NaN;
  return t;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "7 May 2026", "May 2026", "2026" or "7 May 2026, 14:05 UTC", as precise as the date was written. */
export function formatTimelineDate(date: string): string {
  const m = TIMELINE_DATE.exec(date);
  if (!m) return date;
  const [, y, mo, d, hh, mm, ss, zone] = m;
  if (!mo) return y;
  const month = MONTHS[Number(mo) - 1] ?? mo;
  if (!d) return `${month} ${y}`;
  const day = `${Number(d)} ${month} ${y}`;
  if (!hh) return day;
  const tz = !zone || zone === 'Z' ? 'UTC' : `UTC${zone}`;
  return `${day}, ${hh}:${mm}${ss ? `:${ss}` : ''} ${tz}`;
}

/** Built-in icon names; any other icon value must be an emoji or symbol, not a word. */
export const DIAGRAM_ICONS = [
  'globe', 'box', 'database', 'queue', 'cpu', 'server', 'net', 'branch', 'gear',
  'check', 'rocket', 'activity', 'pod', 'k8s', 'cloud', 'shield', 'lock',
];

const TONES: DiagramTone[] = ['slate', 'blue', 'green', 'violet', 'red', 'amber', 'accent'];
const VARIANTS: DiagramVariant[] = ['soft', 'solid', 'accent', 'good', 'bad', 'line'];
const STATUSES: DiagramStatus[] = ['ok', 'warn', 'down'];

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function node(v: unknown): DiagramNode | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.label !== 'string') return null;
  const tone = TONES.includes(o.tone as DiagramTone) ? (o.tone as DiagramTone) : undefined;
  const variant = VARIANTS.includes(o.variant as DiagramVariant)
    ? (o.variant as DiagramVariant)
    : undefined;
  return {
    id: str(o.id),
    label: o.label,
    sub: str(o.sub),
    icon: str(o.icon),
    tone,
    variant,
    status: STATUSES.includes(o.status as DiagramStatus) ? (o.status as DiagramStatus) : undefined,
    detail: str(o.detail),
  };
}

function nodes(v: unknown): DiagramNode[] {
  if (!Array.isArray(v)) return [];
  return v.map(node).filter((n): n is DiagramNode => n !== null);
}

function group(v: unknown): DiagramGroup | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.label !== 'string') return null;
  const g: DiagramGroup = {
    label: o.label,
    sub: str(o.sub),
    icon: str(o.icon),
    tone: TONES.includes(o.tone as DiagramTone) ? (o.tone as DiagramTone) : undefined,
  };
  if (Array.isArray(o.groups)) {
    g.groups = o.groups.map(group).filter((x): x is DiagramGroup => x !== null);
  } else {
    g.nodes = nodes(o.nodes);
  }
  return g;
}

function edges(v: unknown): DiagramEdge[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (e): e is unknown[] =>
        Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string'
    )
    .map((e) =>
      (typeof e[2] === 'string' ? [e[0], e[1], e[2]] : [e[0], e[1]]) as DiagramEdge
    );
}

const NODE_FIELDS = ['id', 'label', 'sub', 'icon', 'tone', 'variant', 'status', 'detail'];
const DIAGRAM_FIELDS: Record<DiagramType, string[]> = {
  flow: ['type', 'title', 'trace', 'nodes', 'legend'],
  loop: ['type', 'title', 'nodes', 'goal', 'loopTop', 'loopBack'],
  branch: ['type', 'title', 'trace', 'nodes', 'branch', 'legend'],
  infra: ['type', 'title', 'groups', 'flow', 'legend'],
  graph: ['type', 'title', 'trace', 'layout', 'direction', 'columns', 'nodes', 'edges', 'legend'],
  sequence: ['type', 'title', 'actors', 'messages', 'legend'],
  timeline: ['type', 'title', 'events'],
};

function checkEnum(o: Record<string, unknown>, key: string, allowed: readonly string[], path: string, list: IssueList) {
  if (o[key] !== undefined && !allowed.includes(o[key] as string)) {
    list.error(joinPath(path, key), `must be one of ${allowed.join(', ')}`);
  }
}

function checkNode(v: unknown, path: string, list: IssueList, inGraph: boolean): boolean {
  if (!isObj(v) || typeof v.label !== 'string') {
    list.error(path, 'must be a node object with a string "label"; the renderer drops it');
    return false;
  }
  list.known(v, inGraph ? NODE_FIELDS : NODE_FIELDS.filter((k) => k !== 'detail'), path);
  for (const key of ['id', 'sub', 'detail']) list.string(v, key, path);
  checkEnum(v, 'tone', TONES, path, list);
  checkEnum(v, 'variant', VARIANTS, path, list);
  checkEnum(v, 'status', STATUSES, path, list);
  checkIcon(v, path, list);
  return true;
}

function checkIcon(v: Record<string, unknown>, path: string, list: IssueList) {
  if (v.icon === undefined) return;
  if (typeof v.icon !== 'string') list.error(joinPath(path, 'icon'), 'must be a string');
  else if (/^[a-z0-9-]+$/i.test(v.icon) && !DIAGRAM_ICONS.includes(v.icon)) {
    list.error(joinPath(path, 'icon'), `"${v.icon}" is not a built-in icon (${DIAGRAM_ICONS.join(', ')}) or an emoji`);
  }
}

function checkNodeList(v: unknown, path: string, list: IssueList, required: boolean, inGraph = false) {
  if (v === undefined && !required) return;
  if (!Array.isArray(v) || (required && v.length === 0)) {
    list.fatal(path, 'must be a non-empty array of nodes');
    return;
  }
  v.forEach((n, i) => checkNode(n, joinPath(path, i), list, inGraph));
}

function checkGroup(v: unknown, path: string, list: IssueList) {
  if (!isObj(v) || typeof v.label !== 'string') {
    list.error(path, 'must be a group object with a string "label"; the renderer drops it');
    return;
  }
  list.known(v, ['label', 'sub', 'icon', 'tone', 'nodes', 'groups'], path);
  list.string(v, 'sub', path);
  checkEnum(v, 'tone', TONES, path, list);
  if (v.groups !== undefined && v.nodes !== undefined) {
    list.error(joinPath(path, 'nodes'), 'is ignored when the group also has "groups"; nest the nodes in a child group');
  }
  if (v.groups !== undefined) {
    if (!Array.isArray(v.groups)) list.error(joinPath(path, 'groups'), 'must be an array of groups');
    else v.groups.forEach((g, i) => checkGroup(g, joinPath(joinPath(path, 'groups'), i), list));
  } else {
    checkNodeList(v.nodes, joinPath(path, 'nodes'), list, false);
  }
}

function checkGraph(o: Record<string, unknown>, list: IssueList) {
  if (o.layout !== undefined && o.layout !== 'auto' && o.layout !== 'columns') {
    list.error('layout', 'must be "auto" or "columns"');
  }
  const auto = o.layout === 'auto';
  const ids = new Map<string, string>();
  const checkIdNode = (n: unknown, nodePath: string) => {
    if (!checkNode(n, nodePath, list, true)) return;
    const id = (n as DiagramNode).id;
    if (typeof id !== 'string' || id === '') list.error(joinPath(nodePath, 'id'), 'graph nodes need an id');
    else if (ids.has(id)) list.error(joinPath(nodePath, 'id'), `"${id}" duplicates ${ids.get(id)}.id`);
    else ids.set(id, nodePath);
  };
  if (auto) {
    if (o.columns !== undefined) list.error('columns', 'is not used with "layout": "auto"; list the nodes in "nodes"');
    if (o.direction !== undefined && o.direction !== 'LR' && o.direction !== 'TB') {
      list.error('direction', 'must be "LR" or "TB"');
    }
    if (!Array.isArray(o.nodes) || o.nodes.length === 0) {
      list.fatal('nodes', 'must be a non-empty array of nodes');
      return;
    }
    o.nodes.forEach((n, i) => checkIdNode(n, joinPath('nodes', i)));
  } else {
    if (o.nodes !== undefined) list.error('nodes', 'needs "layout": "auto"; without it a graph takes "columns"');
    if (o.direction !== undefined) list.error('direction', 'needs "layout": "auto"');
    if (!Array.isArray(o.columns) || o.columns.length === 0) {
      list.fatal('columns', 'must be a non-empty array of node columns');
      return;
    }
    o.columns.forEach((col, c) => {
      const path = joinPath('columns', c);
      if (!Array.isArray(col) || col.length === 0) {
        list.error(path, 'must be a non-empty array of nodes');
        return;
      }
      col.forEach((n, i) => checkIdNode(n, joinPath(path, i)));
    });
  }
  if (o.edges === undefined) return;
  if (!Array.isArray(o.edges)) {
    list.error('edges', 'must be an array of [fromId, toId, label?]');
    return;
  }
  o.edges.forEach((e, i) => {
    const path = joinPath('edges', i);
    if (!Array.isArray(e) || e.length < 2 || e.length > 3 || !e.every((x) => typeof x === 'string')) {
      list.error(path, 'must be [fromId, toId] or [fromId, toId, "label"]');
      return;
    }
    e.slice(0, 2).forEach((id, k) => {
      if (!ids.has(id)) list.error(joinPath(path, k), `"${id}" is not a node id`);
    });
    if (auto && e[0] === e[1]) list.error(path, 'connects a node to itself; the auto layout draws no loops');
    if (e.length === 3 && e[2].trim() === '') list.error(joinPath(path, 2), 'is an empty label; leave it out');
  });
}

function checkSequence(o: Record<string, unknown>, list: IssueList) {
  const ids = new Map<string, string>();
  if (!Array.isArray(o.actors) || o.actors.length < 2) {
    list.fatal('actors', 'must be an array of at least 2 actors { id, label }');
  } else {
    o.actors.forEach((a, i) => {
      const path = joinPath('actors', i);
      if (!isObj(a)) {
        list.fatal(path, 'must be an actor object { id, label }');
        return;
      }
      list.known(a, ['id', 'label', 'sub', 'tone'], path);
      list.string(a, 'label', path, true);
      list.string(a, 'sub', path);
      checkEnum(a, 'tone', TONES, path, list);
      if (typeof a.id !== 'string' || a.id.trim() === '') list.fatal(joinPath(path, 'id'), 'must be a non-empty string');
      else if (ids.has(a.id)) list.error(joinPath(path, 'id'), `"${a.id}" duplicates ${ids.get(a.id)}.id`);
      else ids.set(a.id, path);
    });
  }
  if (!Array.isArray(o.messages) || o.messages.length === 0) {
    list.fatal('messages', 'must be a non-empty array of { from, to, label }');
    return;
  }
  o.messages.forEach((m, i) => {
    const path = joinPath('messages', i);
    if (!isObj(m)) {
      list.fatal(path, 'must be a message object { from, to, label }');
      return;
    }
    list.known(m, ['from', 'to', 'label', 'kind', 'duration'], path);
    for (const key of ['from', 'to'] as const) {
      if (typeof m[key] !== 'string') list.fatal(joinPath(path, key), 'must be an actor id');
      else if (ids.size > 0 && !ids.has(m[key] as string)) {
        list.error(joinPath(path, key), `"${m[key]}" is not an actor id (${[...ids.keys()].join(', ')})`);
      }
    }
    list.string(m, 'label', path, true);
    list.string(m, 'duration', path);
    if (typeof m.duration === 'string' && m.duration.trim() === '') list.error(joinPath(path, 'duration'), 'is empty; leave it out');
    checkEnum(m, 'kind', SEQUENCE_KINDS, path, list);
  });
}

function checkTimeline(o: Record<string, unknown>, list: IssueList) {
  if (!Array.isArray(o.events) || o.events.length === 0) {
    list.fatal('events', 'must be a non-empty array of { date, label }');
    return;
  }
  let prev: { t: number; path: string; date: string } | null = null;
  o.events.forEach((e, i) => {
    const path = joinPath('events', i);
    if (!isObj(e)) {
      list.fatal(path, 'must be an event object { date, label }');
      return;
    }
    list.known(e, ['date', 'label', 'note', 'tone'], path);
    list.string(e, 'label', path, true);
    list.string(e, 'note', path);
    checkEnum(e, 'tone', TONES, path, list);
    if (typeof e.date !== 'string') {
      list.fatal(joinPath(path, 'date'), 'must be a date string like "2026-05-07"');
      return;
    }
    const t = timelineTime(e.date);
    if (Number.isNaN(t)) {
      list.error(joinPath(path, 'date'), `"${e.date}" is not YYYY, YYYY-MM, YYYY-MM-DD or YYYY-MM-DDTHH:MMZ`);
      return;
    }
    if (prev && t < prev.t) {
      list.error(joinPath(path, 'date'), `${e.date} is before ${prev.path}.date ${prev.date}; list events in date order`);
    }
    prev = { t, path, date: e.date };
  });
}

/** Every tone a legend may describe: the ones nodes or actors use. */
function usedTones(o: Record<string, unknown>): Set<string> {
  const tones = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isObj(v)) {
      if (typeof v.tone === 'string') tones.add(v.tone);
      for (const key of ['nodes', 'columns', 'branch', 'groups', 'flow', 'actors']) walk(v[key]);
    }
  };
  walk(o);
  return tones;
}

function checkLegend(o: Record<string, unknown>, list: IssueList) {
  if (o.legend === undefined) return;
  if (!Array.isArray(o.legend) || o.legend.length === 0) {
    list.error('legend', 'must be a non-empty array of { tone, label }');
    return;
  }
  const used = usedTones(o);
  const seen = new Set<string>();
  o.legend.forEach((item, i) => {
    const path = joinPath('legend', i);
    if (!isObj(item)) {
      list.error(path, 'must be an object { tone, label }');
      return;
    }
    list.known(item, ['tone', 'label'], path);
    list.string(item, 'label', path, true);
    if (!TONES.includes(item.tone as DiagramTone)) {
      list.error(joinPath(path, 'tone'), `must be one of ${TONES.join(', ')}`);
    } else if (seen.has(item.tone as string)) {
      list.error(joinPath(path, 'tone'), `"${item.tone}" is already in the legend`);
    } else if (!used.has(item.tone as string)) {
      list.error(joinPath(path, 'tone'), `no node uses tone "${item.tone}"`);
    }
    if (typeof item.tone === 'string') seen.add(item.tone);
  });
}

/** Every problem with a parsed diagram spec; an empty list means valid. */
export function diagramIssues(data: unknown): BlockIssue[] {
  const list = new IssueList();
  if (!isObj(data)) {
    list.fatal('', 'must be a JSON object');
    return list.items;
  }
  const type = data.type as DiagramType;
  if (!DIAGRAM_TYPES.includes(type)) {
    list.fatal('type', `must be one of ${DIAGRAM_TYPES.join(', ')}`);
    return list.items;
  }
  list.known(data, DIAGRAM_FIELDS[type], '');
  for (const key of ['title', 'goal', 'loopTop', 'loopBack']) list.string(data, key, '');
  if (data.trace !== undefined && typeof data.trace !== 'boolean') list.error('trace', 'must be true or false');

  checkLegend(data, list);
  if (type === 'graph') {
    checkGraph(data, list);
  } else if (type === 'sequence') {
    checkSequence(data, list);
  } else if (type === 'timeline') {
    checkTimeline(data, list);
  } else if (type === 'infra') {
    if (!Array.isArray(data.groups) || data.groups.length === 0) list.fatal('groups', 'must be a non-empty array of groups');
    else data.groups.forEach((g, i) => checkGroup(g, joinPath('groups', i), list));
    checkNodeList(data.flow, 'flow', list, false);
  } else {
    checkNodeList(data.nodes, 'nodes', list, true);
    if (type === 'branch') {
      if (!Array.isArray(data.branch) || data.branch.length === 0) {
        list.error('branch', 'a branch diagram needs a non-empty "branch" array of outcomes');
      } else checkNodeList(data.branch, 'branch', list, false);
    }
  }
  return list.items;
}

function legend(v: unknown): DiagramLegendItem[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const items = v.filter(
    (x): x is DiagramLegendItem =>
      isObj(x) && TONES.includes(x.tone as DiagramTone) && typeof x.label === 'string' && x.label.trim() !== ''
  );
  return items.length ? items.map((x) => ({ tone: x.tone, label: x.label })) : undefined;
}

function sequence(o: Record<string, unknown>): Omit<SequenceDiagramSpec, 'title' | 'trace' | 'legend'> | null {
  if (!Array.isArray(o.actors) || !Array.isArray(o.messages)) return null;
  const actors: SequenceActor[] = [];
  for (const a of o.actors) {
    if (!isObj(a) || typeof a.id !== 'string' || typeof a.label !== 'string') continue;
    if (actors.some((x) => x.id === a.id)) continue;
    actors.push({
      id: a.id,
      label: a.label,
      sub: str(a.sub),
      tone: TONES.includes(a.tone as DiagramTone) ? (a.tone as DiagramTone) : undefined,
    });
  }
  const ids = new Set(actors.map((a) => a.id));
  const messages: SequenceMessage[] = o.messages
    .filter(
      (m): m is Record<string, unknown> =>
        isObj(m) && ids.has(m.from as string) && ids.has(m.to as string) && typeof m.label === 'string'
    )
    .map((m) => ({
      from: m.from as string,
      to: m.to as string,
      label: m.label as string,
      kind: SEQUENCE_KINDS.includes(m.kind as SequenceKind) ? (m.kind as SequenceKind) : 'request',
      duration: str(m.duration)?.trim() || undefined,
    }));
  if (actors.length < 2 || messages.length === 0) return null;
  return { type: 'sequence', actors, messages };
}

function timeline(o: Record<string, unknown>): TimelineEvent[] | null {
  if (!Array.isArray(o.events)) return null;
  const events = o.events
    .filter(
      (e): e is Record<string, unknown> =>
        isObj(e) && typeof e.date === 'string' && !Number.isNaN(timelineTime(e.date)) && typeof e.label === 'string'
    )
    .map((e) => ({
      date: e.date as string,
      label: e.label as string,
      note: str(e.note),
      tone: TONES.includes(e.tone as DiagramTone) ? (e.tone as DiagramTone) : undefined,
    }));
  return events.length ? events : null;
}

export function parseDiagramSpec(raw: string): DiagramSpec | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const o = data as Record<string, unknown>;
  const type = o.type as DiagramType;
  if (!DIAGRAM_TYPES.includes(type)) return null;

  const title = str(o.title);
  const trace = o.trace !== false;
  const base = { title, trace, ...(legend(o.legend) ? { legend: legend(o.legend) } : {}) };

  if (type === 'graph') {
    if (o.layout === 'auto') {
      const list = nodes(o.nodes).filter((n) => n.id);
      if (list.length === 0) return null;
      const direction: GraphDirection = o.direction === 'TB' ? 'TB' : 'LR';
      return { type, layout: 'auto', direction, ...base, nodes: list, edges: edges(o.edges) };
    }
    if (!Array.isArray(o.columns)) return null;
    const columns = o.columns.map(nodes).filter((c) => c.length > 0);
    if (columns.length === 0) return null;
    return { type, ...base, columns, edges: edges(o.edges) };
  }

  if (type === 'sequence') {
    const seq = sequence(o);
    return seq ? { ...seq, ...base } : null;
  }

  if (type === 'timeline') {
    const events = timeline(o);
    return events ? { type, ...base, events } : null;
  }

  if (type === 'infra') {
    if (!Array.isArray(o.groups)) return null;
    const groups = o.groups.map(group).filter((g): g is DiagramGroup => g !== null);
    if (groups.length === 0) return null;
    return { type, ...base, groups, ...(Array.isArray(o.flow) ? { flow: nodes(o.flow) } : {}) };
  }

  // flow / loop / branch all need a nodes row
  const row = nodes(o.nodes);
  if (row.length === 0) return null;
  if (type === 'loop') {
    return { type, title, trace, nodes: row, goal: str(o.goal), loopTop: str(o.loopTop), loopBack: str(o.loopBack) };
  }
  if (type === 'branch') return { type, ...base, nodes: row, branch: nodes(o.branch) };
  return { type, ...base, nodes: row };
}
