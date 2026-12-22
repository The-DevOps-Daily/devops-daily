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

export type DiagramType = 'flow' | 'loop' | 'branch' | 'infra' | 'graph';
export const DIAGRAM_TYPES: DiagramType[] = ['flow', 'loop', 'branch', 'infra', 'graph'];

interface DiagramBase {
  title?: string;
  /** flow / branch / graph: show the Trace button and packet animation (default true). */
  trace?: boolean;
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

export interface GraphDiagramSpec extends DiagramBase {
  type: 'graph';
  /** Columns of nodes (each node needs an id). */
  columns: DiagramNode[][];
  /** Directed edges as [fromId, toId] or [fromId, toId, label]. */
  edges: DiagramEdge[];
}

export type DiagramSpec =
  | FlowDiagramSpec
  | LoopDiagramSpec
  | BranchDiagramSpec
  | InfraDiagramSpec
  | GraphDiagramSpec;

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
  flow: ['type', 'title', 'trace', 'nodes'],
  loop: ['type', 'title', 'nodes', 'goal', 'loopTop', 'loopBack'],
  branch: ['type', 'title', 'trace', 'nodes', 'branch'],
  infra: ['type', 'title', 'groups', 'flow'],
  graph: ['type', 'title', 'trace', 'columns', 'edges'],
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
  if (v.icon !== undefined) {
    if (typeof v.icon !== 'string') list.error(joinPath(path, 'icon'), 'must be a string');
    else if (/^[a-z0-9-]+$/i.test(v.icon) && !DIAGRAM_ICONS.includes(v.icon)) {
      list.error(joinPath(path, 'icon'), `"${v.icon}" is not a built-in icon (${DIAGRAM_ICONS.join(', ')}) or an emoji`);
    }
  }
  return true;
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
  if (!Array.isArray(o.columns) || o.columns.length === 0) {
    list.fatal('columns', 'must be a non-empty array of node columns');
    return;
  }
  const ids = new Map<string, string>();
  o.columns.forEach((col, c) => {
    const path = joinPath('columns', c);
    if (!Array.isArray(col) || col.length === 0) {
      list.error(path, 'must be a non-empty array of nodes');
      return;
    }
    col.forEach((n, i) => {
      const nodePath = joinPath(path, i);
      if (!checkNode(n, nodePath, list, true)) return;
      const id = (n as DiagramNode).id;
      if (typeof id !== 'string' || id === '') list.error(joinPath(nodePath, 'id'), 'graph nodes need an id');
      else if (ids.has(id)) list.error(joinPath(nodePath, 'id'), `"${id}" duplicates ${ids.get(id)}.id`);
      else ids.set(id, nodePath);
    });
  });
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

  if (type === 'graph') {
    checkGraph(data, list);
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
  if (!['flow', 'loop', 'branch', 'infra', 'graph'].includes(type)) return null;

  const title = str(o.title);
  const trace = o.trace !== false;

  if (type === 'graph') {
    if (!Array.isArray(o.columns)) return null;
    const columns = o.columns.map(nodes).filter((c) => c.length > 0);
    if (columns.length === 0) return null;
    return { type, title, trace, columns, edges: edges(o.edges) };
  }

  if (type === 'infra') {
    if (!Array.isArray(o.groups)) return null;
    const groups = o.groups.map(group).filter((g): g is DiagramGroup => g !== null);
    if (groups.length === 0) return null;
    return { type, title, trace, groups, ...(Array.isArray(o.flow) ? { flow: nodes(o.flow) } : {}) };
  }

  // flow / loop / branch all need a nodes row
  const row = nodes(o.nodes);
  if (row.length === 0) return null;
  if (type === 'loop') {
    return { type, title, trace, nodes: row, goal: str(o.goal), loopTop: str(o.loopTop), loopBack: str(o.loopBack) };
  }
  if (type === 'branch') return { type, title, trace, nodes: row, branch: nodes(o.branch) };
  return { type, title, trace, nodes: row };
}
