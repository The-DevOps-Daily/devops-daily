// kubectl for the browser cluster. createCluster builds a scenario's broken
// cluster; runCommand runs one line and returns the next state. Output that
// was recorded on a real cluster is shown while the cluster is still in the
// state it was recorded in; after that the model answers.

import type {
  ClusterState,
  Json,
  K8sScenario,
  KubeObject,
  PassCheck,
  RunResult,
  SimPod,
} from './types';
import {
  CLUSTER_SCOPED,
  MAX_REPLICAS,
  allFaultsResolved,
  compareCheck,
  computeStage,
  findObject,
  kindOf,
  listObjects,
  nsOf,
  pdbStatus,
  podReady,
  podView,
  reconcile,
  removePod,
  resourceName,
  serviceIp,
  serviceEndpoints,
  tick,
  typeName,
  viewObject,
} from './cluster';
import {
  customColumns,
  describe,
  formatTable,
  healthyLogs,
  objectEvents as objectEventsOf,
  table,
} from './output';
import {
  clone,
  jsonPatch,
  jsonpath,
  matchLabels,
  mergePatch,
  shellWords,
  strategicPatch,
  suffix,
  toYaml,
} from './util';

// --- Arguments ----------------------------------------------------------------

interface Args {
  verb: string;
  pos: string[];
  flags: Record<string, string | true>;
  /** Words after "--" (exec). */
  rest: string[];
}

const VALUE_FLAGS = new Set([
  'namespace',
  'output',
  'selector',
  'field-selector',
  'container',
  'patch',
  'type',
  'image',
  'replicas',
  'port',
  'target-port',
  'from-literal',
  'from-file',
  'as',
  'role',
  'clusterrole',
  'serviceaccount',
  'user',
  'group',
  'docker-server',
  'docker-username',
  'docker-password',
  'docker-email',
  'timeout',
  'for',
  'grace-period',
  'limits',
  'requests',
  'api-group',
  'containers',
  'tail',
  'since',
  'filename',
  'to-revision',
  'context',
  'cluster',
  'cert',
  'key',
  'sort-by',
  'overrides',
  'restart',
  'dry-run',
  'cascade',
  'name',
  'schedule',
  'env',
  'protocol',
  'labels',
]);

const SHORT: Record<string, string> = {
  n: 'namespace',
  o: 'output',
  l: 'selector',
  c: 'container',
  f: 'filename',
  A: 'all-namespaces',
  i: 'stdin',
  t: 'tty',
  w: 'watch',
};

function parseArgs(words: string[]): Args {
  const verb = words[0] ?? '';
  const pos: string[] = [];
  const flags: Record<string, string | true> = {};
  const rest: string[] = [];
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (w === '--') {
      rest.push(...words.slice(i + 1));
      break;
    }
    if (w.startsWith('--')) {
      const eq = w.indexOf('=');
      if (eq > 0) flags[w.slice(2, eq)] = w.slice(eq + 1);
      else if (VALUE_FLAGS.has(w.slice(2)) && i + 1 < words.length) flags[w.slice(2)] = words[++i];
      else flags[w.slice(2)] = true;
      continue;
    }
    if (w.startsWith('-') && w.length > 1 && !/^-\d/.test(w)) {
      const letter = w[1];
      // logs -p is --previous, logs -f is --follow; elsewhere -p is --patch.
      if (letter === 'p' && verb === 'logs') {
        flags.previous = true;
        continue;
      }
      if (letter === 'f' && verb === 'logs') {
        flags.follow = true;
        continue;
      }
      if (letter === 'p') {
        const value = w.length > 2 ? w.slice(w[2] === '=' ? 3 : 2) : words[++i];
        flags.patch = value ?? '';
        continue;
      }
      const long = SHORT[letter];
      if (long && ['namespace', 'output', 'selector', 'container', 'filename'].includes(long)) {
        const value = w.length > 2 ? w.slice(w[2] === '=' ? 3 : 2) : words[++i];
        flags[long] = value ?? '';
        continue;
      }
      for (const ch of w.slice(1)) flags[SHORT[ch] ?? ch] = true;
      continue;
    }
    pos.push(w);
  }
  return { verb, pos, flags, rest };
}

const flag = (a: Args, name: string): string | undefined => {
  const v = a.flags[name];
  return typeof v === 'string' ? v : undefined;
};

function namespaceOf(state: ClusterState, a: Args): string {
  return flag(a, 'namespace') ?? state.namespace;
}

/** "pods", "pod/x", "deploy x y", "deploy,svc" -> [{kind, name?}] */
function targets(a: Args): { kind: string; name?: string; raw: string }[] | string {
  const out: { kind: string; name?: string; raw: string }[] = [];
  const pos = a.pos;
  if (!pos.length) return 'error: You must specify the type of resource to get.';
  if (pos[0].includes('/')) {
    for (const p of pos) {
      const [k, n] = p.split('/');
      const kind = kindOf(k);
      if (!kind) return `error: the server doesn't have a resource type "${k}"`;
      out.push({ kind, name: n, raw: k });
    }
    return out;
  }
  const kinds = pos[0].split(',');
  for (const k of kinds) {
    if (k === 'all') {
      for (const kind of [
        'Pod',
        'Service',
        'Deployment',
        'ReplicaSet',
        'StatefulSet',
        'HorizontalPodAutoscaler',
        'CronJob',
        'Job',
      ])
        out.push({ kind, raw: 'all' });
      continue;
    }
    const kind = kindOf(k);
    if (!kind) return `error: the server doesn't have a resource type "${k}"`;
    if (pos.length > 1) for (const n of pos.slice(1)) out.push({ kind, name: n, raw: k });
    else out.push({ kind, raw: k });
  }
  return out;
}

function fieldMatches(obj: KubeObject, selector: string): boolean {
  return selector.split(',').every((part) => {
    const m = /^([\w.]+)(!=|==|=)(.*)$/.exec(part.trim());
    if (!m) return true;
    const value = jsonpath(obj, `{.${m[1]}}`);
    return m[2] === '!=' ? value !== m[3] : value === m[3];
  });
}

/** Objects for a kind with -l / --field-selector applied. */
function select(state: ClusterState, kind: string, ns: string, a: Args): KubeObject[] {
  let list = kind === 'Event' ? eventObjects(state, ns) : listObjects(state, kind, ns);
  const labels = flag(a, 'selector');
  if (labels) list = list.filter((o) => matchLabels(o.metadata.labels, labels));
  const fields = flag(a, 'field-selector');
  if (fields) list = list.filter((o) => fieldMatches(o, fields));
  return list;
}

function eventObjects(state: ClusterState, ns: string): KubeObject[] {
  // Lazy import keeps output.ts free of kubectl.ts.
  const out: KubeObject[] = [];
  const all = [
    ...listObjects(state, 'Pod', ns),
    ...listObjects(state, 'ReplicaSet', ns),
    ...listObjects(state, 'PersistentVolumeClaim', ns),
    ...listObjects(state, 'HorizontalPodAutoscaler', ns),
  ];
  for (const obj of all) {
    for (const e of objectEventsOf(state, obj)) {
      out.push({
        apiVersion: 'v1',
        kind: 'Event',
        metadata: {
          name: `${obj.metadata.name}.${suffix(e.reason + e.message, 8)}`,
          namespace: obj.metadata.namespace,
        },
        type: e.type,
        reason: e.reason,
        message: e.message,
        involvedObject: { kind: obj.kind, name: obj.metadata.name },
      });
    }
  }
  return out;
}

function notFound(kind: string, name: string) {
  return `Error from server (NotFound): ${resourceName(kind)} "${name}" not found`;
}

// --- RBAC ---------------------------------------------------------------------

const GROUPS: Record<string, string> = {
  deployments: 'apps',
  replicasets: 'apps',
  statefulsets: 'apps',
  daemonsets: 'apps',
  jobs: 'batch',
  cronjobs: 'batch',
  ingresses: 'networking.k8s.io',
  networkpolicies: 'networking.k8s.io',
  roles: 'rbac.authorization.k8s.io',
  rolebindings: 'rbac.authorization.k8s.io',
  horizontalpodautoscalers: 'autoscaling',
  poddisruptionbudgets: 'policy',
  storageclasses: 'storage.k8s.io',
};

const BUILTIN_ROLES: Record<string, Json[]> = {
  'cluster-admin': [{ apiGroups: ['*'], resources: ['*'], verbs: ['*'] }],
  admin: [
    {
      apiGroups: [
        '',
        'apps',
        'batch',
        'autoscaling',
        'policy',
        'networking.k8s.io',
        'rbac.authorization.k8s.io',
      ],
      resources: ['*'],
      verbs: ['*'],
    },
  ],
  edit: [
    {
      apiGroups: ['', 'apps', 'batch', 'autoscaling', 'policy', 'networking.k8s.io'],
      resources: ['*'],
      verbs: ['get', 'list', 'watch', 'create', 'update', 'patch', 'delete'],
    },
  ],
  view: [
    {
      apiGroups: ['', 'apps', 'batch', 'autoscaling', 'policy', 'networking.k8s.io'],
      resources: ['*'],
      verbs: ['get', 'list', 'watch'],
    },
  ],
};

function can(
  state: ClusterState,
  user: string,
  verb: string,
  resource: string,
  ns: string
): boolean {
  const m = /^system:serviceaccount:([^:]+):(.+)$/.exec(user);
  const clusterScoped = [
    'nodes',
    'namespaces',
    'storageclasses',
    'persistentvolumes',
    'clusterroles',
  ].includes(resource);
  const [res, groupFromName] = resource.includes('.')
    ? [resource.split('.')[0], resource.split('.').slice(1).join('.')]
    : [resource, undefined];
  const group = groupFromName ?? GROUPS[res] ?? '';
  const subjectMatches = (s: Json) =>
    m
      ? s.kind === 'ServiceAccount' && s.name === m[2] && (s.namespace ?? '') === m[1]
      : s.kind === 'User' && s.name === user;
  const ruleAllows = (rules: Json[]) =>
    rules.some(
      (r) =>
        (r.apiGroups ?? []).some((g: string) => g === '*' || g === group) &&
        (r.resources ?? []).some((x: string) => x === '*' || x === res) &&
        (r.verbs ?? []).some((v: string) => v === '*' || v === verb)
    );
  const rulesOf = (ref: Json, bindingNs: string) => {
    if (ref.kind === 'ClusterRole') {
      const own = state.objects.find(
        (o) => o.kind === 'ClusterRole' && o.metadata.name === ref.name
      );
      return own?.rules ?? BUILTIN_ROLES[ref.name] ?? [];
    }
    return findObject(state, 'Role', ref.name, bindingNs)?.rules ?? [];
  };
  for (const b of state.objects) {
    if (
      b.kind === 'RoleBinding' &&
      !clusterScoped &&
      nsOf(state, b) === ns &&
      (b.subjects ?? []).some(subjectMatches)
    )
      if (ruleAllows(rulesOf(b.roleRef, nsOf(state, b)))) return true;
    if (b.kind === 'ClusterRoleBinding' && (b.subjects ?? []).some(subjectMatches))
      if (ruleAllows(rulesOf(b.roleRef, ''))) return true;
  }
  return false;
}

function forbidden(user: string, verb: string, kind: string, ns: string): string {
  const plural = resourceName(kind);
  const [res, ...group] = plural.split('.');
  return `Error from server (Forbidden): ${plural} is forbidden: User "${user}" cannot ${verb} resource "${res}" in API group "${group.join('.')}"${CLUSTER_SCOPED.has(kind) ? ' at the cluster scope' : ` in the namespace "${ns}"`}`;
}

// --- Reading ------------------------------------------------------------------

function printObjects(
  state: ClusterState,
  kind: string,
  objects: KubeObject[],
  a: Args,
  prefix = false
): string {
  const out = flag(a, 'output');
  const single =
    (objects.length === 1 && !!a.pos[1]) || (objects.length === 1 && a.pos[0]?.includes('/'));
  const value: Json = single
    ? objects[0]
    : { apiVersion: 'v1', kind: 'List', items: objects, metadata: { resourceVersion: '' } };
  if (out === 'yaml') return toYaml(value);
  if (out === 'json') return JSON.stringify(value, null, 4);
  if (out === 'name') return objects.map((o) => `${typeName(kind)}/${o.metadata.name}`).join('\n');
  if (out?.startsWith('jsonpath=') || out?.startsWith('jsonpath-as-json='))
    return jsonpath(value, out.slice(out.indexOf('=') + 1));
  if (out?.startsWith('custom-columns='))
    return customColumns(objects, out.slice('custom-columns='.length), !!a.flags['no-headers']);
  return formatTable(state, kind, objects, {
    wide: out === 'wide',
    showLabels: !!a.flags['show-labels'],
    allNs: !!a.flags['all-namespaces'],
    noHeaders: !!a.flags['no-headers'],
    prefix,
  });
}

function cmdGet(state: ClusterState, a: Args): string {
  const t = targets(a);
  if (typeof t === 'string') return t;
  const ns = a.flags['all-namespaces'] ? '' : namespaceOf(state, a);
  const as = flag(a, 'as');
  const all = a.pos[0]?.split(',').includes('all');
  const sections: string[] = [];
  const errors: string[] = [];
  const byKind = new Map<string, KubeObject[]>();
  for (const { kind, name } of t) {
    if (as && !can(state, as, name ? 'get' : 'list', resourceName(kind), ns))
      return forbidden(as, name ? 'get' : 'list', kind, ns);
    const list = select(state, kind, ns, a);
    if (name) {
      const found = list.find((o) => o.metadata.name === name);
      if (!found) errors.push(notFound(kind, name));
      else byKind.set(kind, [...(byKind.get(kind) ?? []), found]);
    } else {
      byKind.set(kind, list);
    }
  }
  const out = flag(a, 'output');
  if (out && !['wide'].includes(out) && byKind.size === 1) {
    const [[kind, objects]] = [...byKind.entries()];
    return [
      objects.length || !errors.length ? printObjects(state, kind, objects, a) : '',
      ...errors,
    ]
      .filter(Boolean)
      .join('\n');
  }
  for (const [kind, objects] of byKind) {
    if (!objects.length) continue;
    sections.push(printObjects(state, kind, objects, a, all || byKind.size > 1));
  }
  if (!sections.length && !errors.length)
    return ns ? `No resources found in ${ns} namespace.` : 'No resources found';
  return [...sections.join('\n\n').split('\n'), ...errors]
    .filter((l, i, arr) => l || i < arr.length - 1)
    .join('\n');
}

function cmdDescribe(state: ClusterState, a: Args): string {
  const t = targets(a);
  if (typeof t === 'string') return t.replace('to get', 'to describe');
  const ns = namespaceOf(state, a);
  const blocks: string[] = [];
  for (const { kind, name } of t) {
    const list = select(state, kind, ns, a);
    if (name) {
      const found =
        list.find((o) => o.metadata.name === name) ??
        list.find((o) => o.metadata.name.startsWith(name));
      if (!found) return notFound(kind, name);
      blocks.push(describe(state, found));
    } else {
      if (!list.length) return `No resources found in ${ns} namespace.`;
      blocks.push(...list.map((o) => describe(state, o)));
    }
  }
  return blocks.join('\n\n\n');
}

/** The pod a logs/exec target names: pod name, deploy/x, sts/x, job/x or -l. */
function targetPod(state: ClusterState, a: Args, ns: string): SimPod | string {
  const target = a.pos[0];
  const sel = flag(a, 'selector');
  const pods = state.pods.filter((p) => p.namespace === ns && !p.failed);
  const firstOf = (list: SimPod[]) =>
    [...list].sort(
      (x, y) => Number(podReady(state, y)) - Number(podReady(state, x)) || x.seq - y.seq
    )[0];
  if (!target && sel) {
    const list = pods.filter((p) => matchLabels(p.template.metadata?.labels, sel));
    return firstOf(list) ?? `No resources found in ${ns} namespace.`;
  }
  if (!target) return 'error: expected POD or TYPE/NAME';
  if (target.includes('/')) {
    const [k, n] = target.split('/');
    const kind = kindOf(k);
    if (kind === 'Pod') return pods.find((p) => p.name === n) ?? notFound('Pod', n);
    const ownerKind =
      kind === 'Deployment'
        ? 'Deployment'
        : kind === 'StatefulSet'
          ? 'StatefulSet'
          : kind === 'Job'
            ? 'Job'
            : null;
    if (!ownerKind) return `error: cannot attach to ${k}: selector for ${k} not implemented`;
    const exists =
      ownerKind === 'Job'
        ? state.jobs.some((j) => j.name === n && j.namespace === ns)
        : !!findObject(state, ownerKind, n, ns);
    if (!exists) return notFound(ownerKind, n);
    const list = pods.filter(
      (p) => p.owner.kind === ownerKind && p.owner.name === n && !p.deleting
    );
    return firstOf(list) ?? `error: no pods found for ${k}/${n}`;
  }
  return pods.find((p) => p.name === target) ?? notFound('Pod', target);
}

function containerOf(pod: SimPod, a: Args): Json | string {
  const want = flag(a, 'container');
  const all = [
    ...(pod.template.spec?.containers ?? []),
    ...(pod.template.spec?.initContainers ?? []),
  ];
  if (!want) return pod.template.spec?.containers?.[0];
  return (
    all.find((c: Json) => c.name === want) ??
    `error: container ${want} is not valid for pod ${pod.name}`
  );
}

function cmdLogs(state: ClusterState, a: Args): { output: string; pod?: SimPod } {
  const ns = namespaceOf(state, a);
  const pod = targetPod(state, a, ns);
  if (typeof pod === 'string') return { output: pod };
  const c = containerOf(pod, a);
  if (typeof c === 'string') return { output: c, pod };
  const v = podView(state, pod);
  const isInit = (pod.template.spec?.initContainers ?? []).some((x: Json) => x.name === c.name);
  if (!pod.node || v.reason?.type === 'mount' || v.reason?.type === 'config')
    return {
      output: `Error from server (BadRequest): container "${c.name}" in pod "${pod.name}" is waiting to start: ${v.status === 'Pending' ? 'ContainerCreating' : v.status}`,
      pod,
    };
  if (!isInit && v.status.startsWith('Init:'))
    return {
      output: `Error from server (BadRequest): container "${c.name}" in pod "${pod.name}" is waiting to start: PodInitializing`,
      pod,
    };
  if (v.status === 'ImagePullBackOff')
    return {
      output: `Error from server (BadRequest): container "${c.name}" in pod "${pod.name}" is waiting to start: trying and failing to pull image`,
      pod,
    };
  if (a.flags.previous && v.restarts === 0)
    return {
      output: `Error from server (BadRequest): previous terminated container "${c.name}" in pod "${pod.name}" not found`,
      pod,
    };
  return { output: healthyLogs(state, pod, c), pod };
}

function cmdTop(state: ClusterState, a: Args): string {
  const what = kindOf(a.pos[0] ?? '');
  const ns = namespaceOf(state, a);
  if (what === 'Node')
    return table(
      ['NAME', 'CPU(cores)', 'CPU(%)', 'MEMORY(bytes)', 'MEMORY(%)'],
      state.nodes.map((n, i) => [
        n.metadata.name,
        `${120 + i * 37}m`,
        `${3 + i}%`,
        `${900 + i * 140}Mi`,
        `${11 + i * 2}%`,
      ])
    );
  if (what !== 'Pod') return 'error: unknown command "top ' + (a.pos[0] ?? '') + '"';
  const pods = state.pods.filter(
    (p) => p.namespace === ns && podView(state, p).phase === 'Running' && p.node
  );
  if (!pods.length) return `No resources found in ${ns} namespace.`;
  return table(
    ['NAME', 'CPU(cores)', 'MEMORY(bytes)'],
    pods.map((p) => [p.name, `${1 + (p.seq % 3)}m`, `${8 + (p.seq % 9)}Mi`])
  );
}

const API_RESOURCES: [string, string, string, boolean, string][] = [
  ['pods', 'po', 'v1', true, 'Pod'],
  ['services', 'svc', 'v1', true, 'Service'],
  ['configmaps', 'cm', 'v1', true, 'ConfigMap'],
  ['secrets', '', 'v1', true, 'Secret'],
  ['serviceaccounts', 'sa', 'v1', true, 'ServiceAccount'],
  ['nodes', 'no', 'v1', false, 'Node'],
  ['persistentvolumeclaims', 'pvc', 'v1', true, 'PersistentVolumeClaim'],
  ['resourcequotas', 'quota', 'v1', true, 'ResourceQuota'],
  ['controllerrevisions', '', 'apps/v1', true, 'ControllerRevision'],
  ['daemonsets', 'ds', 'apps/v1', true, 'DaemonSet'],
  ['deployments', 'deploy', 'apps/v1', true, 'Deployment'],
  ['replicasets', 'rs', 'apps/v1', true, 'ReplicaSet'],
  ['statefulsets', 'sts', 'apps/v1', true, 'StatefulSet'],
  ['horizontalpodautoscalers', 'hpa', 'autoscaling/v2', true, 'HorizontalPodAutoscaler'],
  ['cronjobs', 'cj', 'batch/v1', true, 'CronJob'],
  ['jobs', '', 'batch/v1', true, 'Job'],
  ['ingresses', 'ing', 'networking.k8s.io/v1', true, 'Ingress'],
  ['networkpolicies', 'netpol', 'networking.k8s.io/v1', true, 'NetworkPolicy'],
  ['poddisruptionbudgets', 'pdb', 'policy/v1', true, 'PodDisruptionBudget'],
  ['roles', '', 'rbac.authorization.k8s.io/v1', true, 'Role'],
  ['rolebindings', '', 'rbac.authorization.k8s.io/v1', true, 'RoleBinding'],
  ['storageclasses', 'sc', 'storage.k8s.io/v1', false, 'StorageClass'],
];

function cmdApiResources(a: Args): string {
  const group = flag(a, 'api-group');
  const rows = API_RESOURCES.filter(
    ([, , v]) =>
      group === undefined || (group === '' ? !v.includes('/') : v.startsWith(`${group}/`))
  );
  return table(
    ['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND'],
    rows.map(([n, s, v, nsd, k]) => [n, s, v, String(nsd), k])
  );
}

function cmdAuth(state: ClusterState, a: Args): string {
  if (a.pos[0] !== 'can-i') return 'error: unknown command "auth ' + (a.pos[0] ?? '') + '"';
  const verb = a.pos[1];
  let resource = a.pos[2] ?? '';
  if (!verb || !resource)
    return 'error: you must specify two arguments: verb resource or a nonResourceURL';
  if (resource.includes('/')) resource = resource.split('/')[0];
  const kind = kindOf(resource);
  const plural = kind ? resourceName(kind).split('.')[0] : resource;
  const group = resource.includes('.') ? resource.split('.').slice(1).join('.') : undefined;
  const as = flag(a, 'as');
  if (!as) return 'yes';
  return can(state, as, verb, group ? `${plural}.${group}` : plural, namespaceOf(state, a))
    ? 'yes'
    : 'no';
}

function cmdRolloutRead(state: ClusterState, a: Args, action: string): string {
  const ns = namespaceOf(state, a);
  const [k, n] = (a.pos[1] ?? '').includes('/') ? a.pos[1].split('/') : [a.pos[1], a.pos[2]];
  const kind = kindOf(k ?? '') ?? 'Deployment';
  if (kind !== 'Deployment')
    return `error: ${action === 'history' ? 'rollout history' : 'rollout status'} is only modelled for Deployments here`;
  const obj = n ? viewObject(state, kind, n, ns) : undefined;
  if (!obj) return notFound(kind, n ?? '');
  if (action === 'history') {
    const revs = state.revisions[`${ns}/${n}`] ?? [];
    return `${typeName(kind)}/${n} \n${table(
      ['REVISION', 'CHANGE-CAUSE'],
      revs.map((r) => [String(r.revision), '<none>'])
    )}`;
  }
  const s = obj.status ?? {};
  const want = obj.spec.replicas ?? 1;
  if (obj.spec.paused)
    return `Waiting for deployment "${n}" rollout to finish: ${s.updatedReplicas ?? 0} out of ${want} new replicas have been updated...\n${a.flags.timeout ? 'error: timed out waiting for the condition' : ''}`.trim();
  if (
    (s.updatedReplicas ?? 0) >= want &&
    (s.readyReplicas ?? 0) >= want &&
    (s.replicas ?? 0) === want
  )
    return `deployment "${n}" successfully rolled out`;
  // The model settles at once, so a rollout that has not finished never will.
  if ((s.updatedReplicas ?? 0) < want)
    return `Waiting for deployment "${n}" rollout to finish: ${s.updatedReplicas} out of ${want} new replicas have been updated...\nerror: deployment "${n}" exceeded its progress deadline`;
  const lines =
    (s.updatedReplicas ?? 0) < want
      ? `Waiting for deployment "${n}" rollout to finish: ${s.updatedReplicas ?? 0} out of ${want} new replicas have been updated...`
      : (s.replicas ?? 0) > want
        ? `Waiting for deployment "${n}" rollout to finish: ${(s.replicas ?? 0) - want} old replicas are pending termination...`
        : `Waiting for deployment "${n}" rollout to finish: ${s.readyReplicas ?? 0} of ${want} updated replicas are available...`;
  return `${lines}\nerror: timed out waiting for the condition`;
}

// --- Network (exec wget/curl and curl from the laptop) ------------------------

function podEnv(pod: SimPod | null, container?: Json): Record<string, string> {
  const env: Record<string, string> = {};
  const c = container ?? pod?.template.spec?.containers?.[0];
  for (const e of c?.env ?? []) if (typeof e.value === 'string') env[e.name] = e.value;
  return env;
}

const expand = (text: string, env: Record<string, string>) =>
  text.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (_, name) => env[name] ?? '');

function urlOf(words: string[]): string | null {
  const url = words.find(
    (w) =>
      /^https?:\/\//.test(w) ||
      (/^[\w.-]+(:\d+)?(\/.*)?$/.test(w) && !w.startsWith('-') && w.includes('.'))
  );
  if (url) return url;
  const tool = words[0];
  if (tool === 'wget' || tool === 'curl') {
    const last = words[words.length - 1];
    return last && !last.startsWith('-') ? last : null;
  }
  return null;
}

function normUrl(url: string): string {
  let u = url.trim();
  if (!/^https?:\/\//.test(u)) u = `http://${u}`;
  u = u.replace(/\/$/, '');
  return u.replace(/^http:\/\/([^/:]+):80(\/|$)/, 'http://$1$2');
}

/** The verify command's network call: who calls which URL. */
function verifyCall(
  state: ClusterState,
  command: string
): { from: string | null; url: string; container?: string } | null {
  const words = shellWords(command);
  if (words[0] === 'curl') {
    const u = urlOf(words.slice(1));
    return u ? { from: null, url: normUrl(u) } : null;
  }
  if (words[0] !== 'kubectl' || words[1] !== 'exec') return null;
  const a = parseArgs(words.slice(1));
  const ns = namespaceOf(state, a);
  const pod = targetPod(state, a, ns);
  if (typeof pod === 'string') return null;
  const inner = innerWords(a.rest);
  const u = urlOf(inner.map((w) => expand(w, podEnv(pod))));
  return u ? { from: `${pod.namespace}/${pod.owner.name}`, url: normUrl(u) } : null;
}

function innerWords(rest: string[]): string[] {
  if ((rest[0] === 'sh' || rest[0] === 'bash' || rest[0] === '/bin/sh') && rest[1] === '-c')
    return shellWords(rest.slice(2).join(' '));
  return rest;
}

function networkFailure(state: ClusterState, from: string | null): string {
  if (from) {
    const owner = from.split('/')[1];
    const logs = state.scenario.reveal
      .filter(
        (r) =>
          r.stage <= Math.max(0, state.stage) &&
          /^kubectl logs /.test(r.command) &&
          r.command.includes(owner)
      )
      .sort((x, y) => y.stage - x.stage)[0];
    if (logs) return logs.output.trim().split('\n').pop() ?? '';
  }
  const reveal = state.scenario.reveal.find((r) => r.command.startsWith('curl'));
  if (reveal && !from) return reveal.output;
  return 'wget: download timed out';
}

function callUrl(state: ClusterState, from: SimPod | null, url: string): string {
  const fromKey = from ? `${from.namespace}/${from.owner.name}` : null;
  const target = normUrl(url);
  for (const v of state.scenario.verify) {
    const call = verifyCall(state, v.command);
    if (!call || call.url !== target || call.from !== fromKey) continue;
    if (allFaultsResolved(state)) return v.output ?? v.expect;
    return networkFailure(state, fromKey);
  }
  // A Service in the cluster: answer from its endpoints.
  const host = /^https?:\/\/([^/:]+)/.exec(target)?.[1] ?? '';
  const [svcName, svcNs] = host.split('.');
  const svc = findObject(
    state,
    'Service',
    svcName,
    svcNs && svcNs !== 'svc' ? svcNs : (from?.namespace ?? state.namespace)
  );
  if (!svc)
    return from ? `wget: bad address '${host}'` : `curl: (6) Could not resolve host: ${host}`;
  if (!serviceEndpoints(state, svc).some((e) => e.ready))
    return "wget: can't connect to remote host: Connection refused";
  if (!allFaultsResolved(state)) return networkFailure(state, fromKey);
  const any = state.scenario.verify.find((v) => v.output);
  return any?.output ?? 'OK';
}

function execInPod(state: ClusterState, pod: SimPod, words: string[], container: Json): string {
  const env = podEnv(pod, container);
  const w = words.map((x) => expand(x, env));
  const tool = w[0];
  if (!tool) return 'error: you must specify at least one command for the container';
  switch (tool) {
    case 'sh':
    case 'bash':
    case '/bin/sh':
      if (w[1] === '-c')
        return execInPod(state, pod, shellWords(words.slice(2).join(' ')), container);
      return 'Unable to use a TTY - input is not a terminal or the right kind of file\n(this browser lab runs one command at a time: kubectl exec POD -- COMMAND)';
    case 'printenv':
    case 'env': {
      const all: Record<string, string> = {
        ...env,
        HOSTNAME: pod.name,
        KUBERNETES_SERVICE_HOST: '10.43.0.1',
        KUBERNETES_SERVICE_PORT: '443',
      };
      if (w[1]) return all[w[1]] ?? '';
      return Object.entries(all)
        .map(([k, v]) => `${k}=${v}`)
        .join('\n');
    }
    case 'hostname':
      return pod.name;
    case 'cat':
      if (w[1] === '/etc/resolv.conf')
        return `search ${pod.namespace}.svc.cluster.local svc.cluster.local cluster.local\nnameserver 10.43.0.10\noptions ndots:5`;
      if (w[1] === '/etc/hostname') return pod.name;
      return `cat: can't open '${w[1] ?? ''}': No such file or directory`;
    case 'nslookup': {
      const host = w[1] ?? '';
      const parts = host.replace(/\.$/, '').split('.');
      const ns = parts[1] && parts[1] !== 'svc' ? parts[1] : pod.namespace;
      const svc = findObject(state, 'Service', parts[0], ns);
      const head = 'Server:\t\t10.43.0.10\nAddress:\t10.43.0.10:53\n';
      if (!svc)
        return `${head}\n** server can't find ${host}.${pod.namespace}.svc.cluster.local: NXDOMAIN\n\ncommand terminated with exit code 1`;
      const fqdn = `${parts[0]}.${ns}.svc.cluster.local`;
      const ips =
        svc.spec?.clusterIP === 'None'
          ? serviceEndpoints(state, svc).map((e) => `10.42.0.${e.pod.seq}`)
          : [serviceIp(state, svc)];
      return `${head}\n${ips.map((ip) => `Name:\t${fqdn}\nAddress: ${ip}`).join('\n')}`;
    }
    case 'wget':
    case 'curl': {
      const url = urlOf(w.slice(1));
      if (!url) return `${tool}: missing URL`;
      return callUrl(state, pod, url);
    }
    case 'ls':
      return 'bin\ndev\netc\nhome\nproc\nroot\nsys\ntmp\nusr\nvar';
    case 'date':
      return 'Mon Jan 18 07:00:00 UTC 2027';
    default:
      return `(this lab does not model "${tool}" inside the container; try printenv, cat /etc/resolv.conf, nslookup or wget)`;
  }
}

function cmdExec(state: ClusterState, a: Args): string {
  const ns = namespaceOf(state, a);
  const pod = targetPod(state, a, ns);
  if (typeof pod === 'string') return pod;
  const c = containerOf(pod, a);
  if (typeof c === 'string') return c;
  const v = podView(state, pod);
  if (!pod.node || v.phase !== 'Running' || v.waiting === 'CrashLoopBackOff')
    return `error: Internal error occurred: unable to upgrade connection: container not found ("${c.name}")`;
  const words = a.rest.length ? a.rest : a.pos.slice(1);
  return execInPod(state, pod, words, c);
}

// --- Writing --------------------------------------------------------------------

interface Mutation {
  output: string;
  error?: boolean;
}

function resolveOne(
  state: ClusterState,
  a: Args,
  at = 0
): { kind: string; name: string; obj: KubeObject; ns: string } | string {
  const first = a.pos[at] ?? '';
  const [k, n] = first.includes('/') ? first.split('/') : [first, a.pos[at + 1]];
  const kind = kindOf(k ?? '');
  if (!kind) return `error: the server doesn't have a resource type "${k ?? ''}"`;
  if (!n) return 'error: resource name may not be empty';
  const ns = namespaceOf(state, a);
  const obj = findObject(state, kind, n, ns);
  if (!obj) {
    if (kind === 'Pod') {
      const pod = state.pods.find((p) => p.name === n && p.namespace === ns);
      if (pod) return { kind, name: n, obj: podAsObject(state, pod), ns };
    }
    return notFound(kind, n);
  }
  return { kind, name: n, obj, ns };
}

function podAsObject(state: ClusterState, pod: SimPod): KubeObject {
  const meta: Json = {
    name: pod.name,
    namespace: pod.namespace,
    labels: { ...(pod.template.metadata?.labels ?? {}) },
  };
  if (pod.finalizers.length) meta.finalizers = [...pod.finalizers];
  return { apiVersion: 'v1', kind: 'Pod', metadata: meta, spec: clone(pod.template.spec) };
}

function storePod(state: ClusterState, pod: SimPod, obj: KubeObject): string | null {
  if (JSON.stringify(obj.spec) !== JSON.stringify(pod.template.spec)) {
    const changedImageOnly =
      JSON.stringify({ ...obj.spec, containers: undefined }) ===
      JSON.stringify({ ...pod.template.spec, containers: undefined });
    if (!changedImageOnly)
      return `The Pod "${pod.name}" is invalid: spec: Forbidden: pod updates may not change fields other than \`spec.containers[*].image\`,\`spec.initContainers[*].image\`,\`spec.activeDeadlineSeconds\`,\`spec.tolerations\` (only additions to existing tolerations),\`spec.terminationGracePeriodSeconds\` (allow it to be set to 1 if it was previously negative)`;
    pod.template.spec = obj.spec;
  }
  pod.finalizers = [...(obj.metadata.finalizers ?? [])];
  pod.template.metadata = { ...(pod.template.metadata ?? {}), labels: obj.metadata.labels ?? {} };
  return null;
}

/** Validation the API server does on update; null when the update is allowed. */
function validateUpdate(state: ClusterState, before: KubeObject, after: KubeObject): string | null {
  if (before.kind === 'Service') {
    const was = before.spec?.clusterIP;
    if (was && after.spec?.clusterIP !== was)
      return `The Service "${before.metadata.name}" is invalid: spec.clusterIPs[0]: Invalid value: []string{"${after.spec?.clusterIP}"}: may not change once set`;
  }
  if (before.kind === 'PersistentVolumeClaim') {
    const a = { ...before.spec, resources: undefined };
    const b = { ...after.spec, resources: undefined, volumeName: undefined };
    delete (a as Json).volumeName;
    if (JSON.stringify(a) !== JSON.stringify(b))
      return `The PersistentVolumeClaim "${before.metadata.name}" is invalid: spec: Forbidden: spec is immutable after creation except resources.requests and volumeAttributesClassName for bound claims`;
  }
  if (
    before.kind === 'Deployment' &&
    JSON.stringify(before.spec?.selector) !== JSON.stringify(after.spec?.selector)
  )
    return `The Deployment "${before.metadata.name}" is invalid: spec.selector: Invalid value: ${JSON.stringify(after.spec?.selector)}: field is immutable`;
  return null;
}

function replaceObject(state: ClusterState, before: KubeObject, after: KubeObject): string | null {
  // Like the API server: spec.paused is omitted when false.
  if (after.kind === 'Deployment' && after.spec?.paused === false) delete after.spec.paused;
  if (before.kind === 'Pod') {
    const pod = state.pods.find(
      (p) => p.name === before.metadata.name && p.namespace === before.metadata.namespace
    );
    return pod ? storePod(state, pod, after) : null;
  }
  const error = validateUpdate(state, before, after);
  if (error) return error;
  const list = before.kind === 'Node' ? state.nodes : state.objects;
  const at = list.indexOf(before);
  if (at >= 0) list[at] = after;
  return null;
}

function parseJson(text: string | undefined): Json | string {
  if (text === undefined)
    return 'error: must specify --patch or --patch-file containing the contents of the patch';
  try {
    return JSON.parse(text);
  } catch {
    return `error: unable to parse "${text}": yaml: did not find expected node content`;
  }
}

function cmdPatch(state: ClusterState, a: Args): Mutation {
  const r = resolveOne(state, a);
  if (typeof r === 'string') return { output: r, error: true };
  const patch = parseJson(flag(a, 'patch'));
  if (typeof patch === 'string') return { output: patch, error: true };
  const type = flag(a, 'type') ?? 'strategic';
  let next: KubeObject;
  try {
    if (type === 'json') next = jsonPatch(r.obj, patch);
    else if (type === 'merge') next = mergePatch(r.obj, patch);
    else next = strategicPatch(r.obj, patch);
  } catch (e) {
    return { output: `error: ${(e as Error).message}`, error: true };
  }
  const label = `${typeName(r.kind)}/${r.name}`;
  if (JSON.stringify(next) === JSON.stringify(r.obj))
    return { output: `${label} patched (no change)` };
  const err = replaceObject(state, r.obj, next);
  if (err) return { output: err, error: true };
  return { output: `${label} patched` };
}

function containersFor(spec: Json, name: string | undefined, includeInit: boolean): Json[] {
  const main = spec.containers ?? [];
  const init = spec.initContainers ?? [];
  if (!name || name === '*') return includeInit && name === '*' ? [...main, ...init] : main;
  return [...main, ...init].filter((c: Json) => c.name === name);
}

function podSpecOf(obj: KubeObject): Json | null {
  if (obj.kind === 'Deployment' || obj.kind === 'StatefulSet' || obj.kind === 'DaemonSet')
    return obj.spec.template.spec;
  if (obj.kind === 'CronJob') return obj.spec.jobTemplate.spec.template.spec;
  if (obj.kind === 'Pod') return obj.spec;
  return null;
}

function cmdSet(state: ClusterState, a: Args): Mutation {
  const what = a.pos[0];
  const sub: Args = { ...a, pos: a.pos.slice(1) };
  const r = resolveOne(state, sub);
  if (typeof r === 'string') return { output: r, error: true };
  const next = clone(r.obj);
  const label = `${typeName(r.kind)}/${r.name}`;
  const rest = sub.pos.slice(sub.pos[0]?.includes('/') ? 1 : 2);
  if (what === 'selector') {
    if (r.kind !== 'Service')
      return { output: `error: selector is not supported on ${r.kind}`, error: true };
    const selector: Record<string, string> = {};
    for (const part of (rest[0] ?? '').split(',')) {
      const [k, v] = part.split('=');
      if (k) selector[k] = v ?? '';
    }
    next.spec.selector = selector;
    const err = replaceObject(state, r.obj, next);
    return err ? { output: err, error: true } : { output: `${label} selector updated` };
  }
  const spec = podSpecOf(next);
  if (!spec) return { output: `error: ${label} does not have a pod template`, error: true };
  const cname = flag(a, 'container') ?? flag(a, 'containers');
  if (what === 'image') {
    if (!rest.length)
      return { output: 'error: at least one image update is required', error: true };
    for (const pair of rest) {
      const [c, img] = pair.split('=');
      const list =
        c === '*'
          ? [...(spec.containers ?? []), ...(spec.initContainers ?? [])]
          : containersFor(spec, c, true);
      if (!list.length)
        return { output: `error: unable to find container named "${c}"`, error: true };
      for (const x of list) x.image = img;
    }
    const err = replaceObject(state, r.obj, next);
    return err ? { output: err, error: true } : { output: `${label} image updated` };
  }
  if (what === 'env') {
    const list = containersFor(spec, cname, false);
    if (!list.length)
      return { output: `error: unable to find container named ${cname}`, error: true };
    const pairs = [...rest, ...(typeof a.flags.env === 'string' ? [a.flags.env] : [])];
    if (!pairs.length)
      return { output: 'error: at least one environment variable must be provided', error: true };
    for (const c of list) {
      c.env = c.env ?? [];
      for (const pair of pairs) {
        if (pair.endsWith('-') && !pair.includes('=')) {
          c.env = c.env.filter((e: Json) => e.name !== pair.slice(0, -1));
          continue;
        }
        const eq = pair.indexOf('=');
        const key = pair.slice(0, eq);
        const value = pair.slice(eq + 1);
        const existing = c.env.find((e: Json) => e.name === key);
        if (existing) {
          delete existing.valueFrom;
          existing.value = value;
        } else c.env.push({ name: key, value });
      }
    }
    if (JSON.stringify(next) === JSON.stringify(r.obj))
      return { output: `${label} env updated (no change)` };
    const err = replaceObject(state, r.obj, next);
    return err ? { output: err, error: true } : { output: `${label} env updated` };
  }
  if (what === 'resources') {
    const list = containersFor(spec, cname, false);
    if (!list.length)
      return { output: `error: unable to find container named ${cname}`, error: true };
    for (const c of list) {
      c.resources = c.resources ?? {};
      for (const kind of ['limits', 'requests']) {
        const value = flag(a, kind);
        if (!value) continue;
        c.resources[kind] = c.resources[kind] ?? {};
        for (const part of value.split(',')) {
          const [k, v] = part.split('=');
          if (k && v !== undefined) c.resources[kind][k] = v;
        }
      }
    }
    const err = replaceObject(state, r.obj, next);
    return err
      ? { output: err, error: true }
      : { output: `${label} resource requirements updated` };
  }
  return { output: `error: unknown command "set ${what ?? ''}"`, error: true };
}

function cmdScale(state: ClusterState, a: Args): Mutation {
  const r = resolveOne(state, a);
  if (typeof r === 'string') return { output: r, error: true };
  const n = Number(flag(a, 'replicas'));
  if (!Number.isInteger(n) || n < 0)
    return {
      output:
        'error: The --replicas=COUNT flag is required, and COUNT must be greater than or equal to 0',
      error: true,
    };
  if (n > MAX_REPLICAS)
    return {
      output: `error: this lab runs at most ${MAX_REPLICAS} replicas per workload`,
      error: true,
    };
  if (
    !('replicas' in (r.obj.spec ?? {})) &&
    !['Deployment', 'StatefulSet', 'ReplicaSet'].includes(r.kind)
  )
    return { output: `error: no objects passed to scale`, error: true };
  const next = clone(r.obj);
  next.spec.replicas = n;
  replaceObject(state, r.obj, next);
  return { output: `${typeName(r.kind)}/${r.name} scaled` };
}

function cmdMeta(state: ClusterState, a: Args, field: 'annotations' | 'labels'): Mutation {
  const r = resolveOne(state, a);
  if (typeof r === 'string') return { output: r, error: true };
  const pairs = a.pos.slice(a.pos[0].includes('/') ? 1 : 2);
  if (!pairs.length)
    return {
      output: `error: at least one ${field === 'labels' ? 'label' : 'annotation'} update is required`,
      error: true,
    };
  const next = clone(r.obj);
  const map: Record<string, string> = { ...(next.metadata[field] ?? {}) };
  for (const pair of pairs) {
    if (pair.endsWith('-') && !pair.includes('=')) {
      delete map[pair.slice(0, -1)];
      continue;
    }
    const eq = pair.indexOf('=');
    const k = pair.slice(0, eq);
    const v = pair.slice(eq + 1);
    if (k in map && map[k] !== v && !a.flags.overwrite)
      return {
        output: `error: --overwrite is false but found the following declared ${field === 'labels' ? 'label' : 'annotation'}(s): '${k}' already has a value (${map[k]})`,
        error: true,
      };
    map[k] = v;
  }
  next.metadata[field] = map;
  if (r.kind === 'Pod') {
    const pod = state.pods.find((p) => p.name === r.name && p.namespace === r.ns);
    if (pod) pod.template.metadata = { ...(pod.template.metadata ?? {}), [field]: map };
  } else replaceObject(state, r.obj, next);
  return {
    output: `${typeName(r.kind)}/${r.name} ${field === 'labels' ? 'labeled' : 'annotated'}`,
  };
}

function parseTaint(text: string): {
  key: string;
  value?: string;
  effect?: string;
  remove: boolean;
} {
  const remove = text.endsWith('-');
  const body = remove ? text.slice(0, -1) : text;
  const [kv, effect] = body.split(':');
  const [key, value] = kv.split('=');
  return { key, value, effect, remove };
}

function cmdTaint(state: ClusterState, a: Args): Mutation {
  const pos =
    a.pos[0] === 'nodes' || a.pos[0] === 'node' || a.pos[0] === 'no' ? a.pos.slice(1) : a.pos;
  const nodeNames = pos.filter((p) => !p.includes('=') && !p.includes(':') && !p.endsWith('-'));
  const specs = pos.filter((p) => !nodeNames.includes(p)).map(parseTaint);
  if (!nodeNames.length || !specs.length)
    return { output: 'error: at least one taint update is required', error: true };
  const lines: string[] = [];
  for (const name of nodeNames) {
    const node = state.nodes.find((n) => n.metadata.name === name);
    if (!node) return { output: notFound('Node', name), error: true };
    let taints: Json[] = [...(node.spec?.taints ?? [])];
    let changed = false;
    for (const t of specs) {
      if (t.remove) {
        const keep = taints.filter(
          (x) => !(x.key === t.key && (!t.effect || x.effect === t.effect))
        );
        if (keep.length === taints.length)
          return {
            output: `error: taint "${t.key}${t.effect ? `:${t.effect}` : ''}" not found`,
            error: true,
          };
        taints = keep;
        changed = true;
      } else {
        if (!t.effect)
          return {
            output: `error: invalid taint spec: ${t.key}, unknown taint effect`,
            error: true,
          };
        const at = taints.findIndex((x) => x.key === t.key && x.effect === t.effect);
        const taint = {
          key: t.key,
          ...(t.value !== undefined ? { value: t.value } : {}),
          effect: t.effect,
        };
        if (at >= 0) {
          if (!a.flags.overwrite)
            return {
              output: `error: node ${name} already has ${t.key} taint(s) with same effect(s) and --overwrite is false`,
              error: true,
            };
          taints[at] = taint;
        } else taints.push(taint);
        changed = true;
      }
    }
    node.spec = { ...(node.spec ?? {}), taints };
    if (!taints.length) delete node.spec.taints;
    lines.push(
      `node/${name} ${specs.every((s) => s.remove) ? 'untainted' : changed ? 'tainted' : 'modified'}`
    );
  }
  return { output: lines.join('\n') };
}

function cmdCordon(state: ClusterState, a: Args, on: boolean): Mutation {
  const names = a.pos.filter((p) => !['node', 'nodes'].includes(p));
  const lines: string[] = [];
  for (const name of names) {
    const node = state.nodes.find((n) => n.metadata.name === name);
    if (!node) return { output: notFound('Node', name), error: true };
    const was = !!node.spec?.unschedulable;
    node.spec = { ...(node.spec ?? {}) };
    if (on) node.spec.unschedulable = true;
    else delete node.spec.unschedulable;
    lines.push(`node/${name} ${was === on ? 'already ' : ''}${on ? 'cordoned' : 'uncordoned'}`);
  }
  return { output: lines.join('\n') || 'error: USAGE: cordon NODE [flags]', error: !lines.length };
}

function cmdDrain(state: ClusterState, a: Args): Mutation {
  const name = a.pos[0];
  const node = state.nodes.find((n) => n.metadata.name === name);
  if (!node) return { output: notFound('Node', name ?? ''), error: true };
  const lines = [`node/${name} ${node.spec?.unschedulable ? 'already cordoned' : 'cordoned'}`];
  node.spec = { ...(node.spec ?? {}), unschedulable: true };
  const failures: string[] = [];
  for (let round = 0; round < 20; round++) {
    const onNode = state.pods.filter(
      (p) => p.node === name && !p.deleting && !p.failed && !failures.includes(p.name)
    );
    if (!onNode.length) break;
    const pod = onNode[0];
    lines.push(`evicting pod ${pod.namespace}/${pod.name}`);
    const pdbs = state.objects.filter(
      (o) =>
        o.kind === 'PodDisruptionBudget' &&
        nsOf(state, o) === pod.namespace &&
        Object.entries<string>(o.spec.selector?.matchLabels ?? {}).every(
          ([k, v]) => pod.template.metadata?.labels?.[k] === v
        )
    );
    if (pdbs.some((p) => pdbStatus(state, p).disruptionsAllowed < 1)) {
      lines.push(
        `error when evicting pods/"${pod.name}" -n "${pod.namespace}" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.`
      );
      failures.push(pod.name);
      continue;
    }
    removePod(state, pod);
    lines.push(`pod/${pod.name} evicted`);
    reconcile(state);
  }
  if (failures.length) {
    const t = flag(a, 'timeout') ?? '0s';
    lines.push(
      `There are pending pods in node "${name}" when an error occurred: error when evicting pods/"${failures[0]}" -n "${state.namespace}": global timeout reached: ${t}`,
      `error: unable to drain node "${name}" due to error: error when evicting pods/"${failures[0]}" -n "${state.namespace}": global timeout reached: ${t}, continuing command...`,
      'There are pending nodes to be drained:',
      ` ${name}`
    );
    return { output: lines.join('\n'), error: true };
  }
  lines.push(`node/${name} drained`);
  return { output: lines.join('\n') };
}

function deleteOne(
  state: ClusterState,
  kind: string,
  name: string,
  ns: string,
  a: Args
): string | null {
  if (kind === 'Pod') {
    const pod = state.pods.find((p) => p.name === name && p.namespace === ns);
    if (!pod) return null;
    const force = !!a.flags.force;
    if (pod.finalizers.length) {
      pod.deleting = true;
      const lines = [`pod "${name}" ${force ? 'force ' : ''}deleted`];
      if (force)
        lines.unshift(
          'Warning: Immediate deletion does not wait for confirmation that the running resource has been terminated. The resource may continue to run on the cluster indefinitely.'
        );
      if (a.flags.timeout || a.flags.wait === undefined)
        lines.push(`error: timed out waiting for the condition on pods/${name}`);
      return lines.join('\n');
    }
    state.pods = state.pods.filter((p) => p !== pod);
    return `pod "${name}" ${force ? 'force ' : ''}deleted`;
  }
  if (kind === 'Job') {
    const job = state.jobs.find((j) => j.name === name && j.namespace === ns);
    if (!job) return null;
    state.jobs = state.jobs.filter((j) => j !== job);
    state.pods = state.pods.filter((p) => !(p.owner.kind === 'Job' && p.owner.name === name));
    return `job.batch "${name}" deleted`;
  }
  if (kind === 'Node') return 'error: deleting a node is not part of this lab';
  const obj = findObject(state, kind, name, ns);
  if (!obj) return null;
  state.objects = state.objects.filter((o) => o !== obj);
  if (kind === 'CronJob') {
    const gone = state.jobs
      .filter((j) => j.cronJob === name && j.namespace === ns)
      .map((j) => j.name);
    state.jobs = state.jobs.filter((j) => !gone.includes(j.name));
  }
  if (kind === 'Deployment') {
    delete state.rolled[`${ns}/${name}`];
    delete state.revisions[`${ns}/${name}`];
  }
  return `${typeName(kind)} "${name}" deleted`;
}

function cmdDelete(state: ClusterState, a: Args): Mutation {
  const file = flag(a, 'filename');
  if (file) {
    const objects = fileObjects(state, file);
    if (typeof objects === 'string') return { output: objects, error: true };
    const lines = objects.map(
      (o) =>
        deleteOne(state, o.kind, o.metadata.name, o.metadata.namespace ?? state.namespace, a) ??
        notFound(o.kind, o.metadata.name)
    );
    return { output: lines.join('\n') };
  }
  const t = targets(a);
  if (typeof t === 'string') return { output: t.replace('to get', 'to delete'), error: true };
  const ns = namespaceOf(state, a);
  const lines: string[] = [];
  for (const { kind, name } of t) {
    if (name) {
      const out = deleteOne(state, kind, name, ns, a);
      lines.push(out ?? notFound(kind, name));
      continue;
    }
    if (!flag(a, 'selector') && !flag(a, 'field-selector') && !a.flags.all)
      return { output: 'error: resource(s) were provided, but no name was specified', error: true };
    const list = select(state, kind, ns, a);
    if (!list.length) {
      lines.push(`No resources found`);
      continue;
    }
    for (const o of list) lines.push(deleteOne(state, kind, o.metadata.name, ns, a) ?? '');
  }
  return { output: lines.filter(Boolean).join('\n') };
}

function parseYamlDoc(text: string): Json {
  // The scenario files are small block YAML: maps, lists and [a, b] flows.
  const lines = text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
  let i = 0;
  const scalar = (v: string): Json => {
    const s = v.trim();
    if (s.startsWith('[') && s.endsWith(']'))
      return s
        .slice(1, -1)
        .split(',')
        .map((x) => scalar(x))
        .filter((x) => x !== '');
    if (/^-?\d+$/.test(s)) return Number(s);
    if (s === 'true' || s === 'false') return s === 'true';
    if (/^["'].*["']$/.test(s)) return s.slice(1, -1);
    return s;
  };
  const indentOf = (l: string) => l.length - l.trimStart().length;
  function block(level: number): Json {
    if (lines[i]?.trimStart().startsWith('- ')) {
      const arr: Json[] = [];
      while (
        i < lines.length &&
        indentOf(lines[i]) === level &&
        lines[i].trimStart().startsWith('- ')
      ) {
        const content = lines[i].trimStart().slice(2);
        if (content.includes(': ') || content.endsWith(':')) {
          lines[i] = ' '.repeat(level + 2) + content;
          arr.push(block(level + 2));
        } else {
          arr.push(scalar(content));
          i++;
        }
      }
      return arr;
    }
    const obj: Record<string, Json> = {};
    while (i < lines.length && indentOf(lines[i]) === level) {
      const l = lines[i].trim();
      const at = l.indexOf(':');
      const key = l.slice(0, at);
      const rest = l.slice(at + 1).trim();
      i++;
      if (rest) obj[key] = scalar(rest);
      else if (i < lines.length && indentOf(lines[i]) > level) obj[key] = block(indentOf(lines[i]));
      else if (
        i < lines.length &&
        indentOf(lines[i]) === level &&
        lines[i].trimStart().startsWith('- ')
      )
        obj[key] = block(level);
      else obj[key] = null;
    }
    return obj;
  }
  return block(0);
}

function fileObjects(state: ClusterState, file: string): KubeObject[] | string {
  const name = file.replace(/^\.\//, '');
  const text = state.files[name];
  if (text === undefined) return `error: the path "${file}" does not exist`;
  return text
    .split(/^---$/m)
    .filter((d) => d.trim())
    .map((d) => parseYamlDoc(d) as KubeObject);
}

function cmdApply(state: ClusterState, a: Args): Mutation {
  const file = flag(a, 'filename');
  if (!file) return { output: 'error: must specify one of -f and -k', error: true };
  const objects = fileObjects(state, file);
  if (typeof objects === 'string') return { output: objects, error: true };
  const lines: string[] = [];
  for (const obj of objects) {
    const ns = obj.metadata.namespace ?? namespaceOf(state, a);
    const existing = findObject(state, obj.kind, obj.metadata.name, ns);
    const label = `${typeName(obj.kind)}/${obj.metadata.name}`;
    if (!existing) {
      state.objects.push({
        ...obj,
        metadata: { ...obj.metadata, namespace: CLUSTER_SCOPED.has(obj.kind) ? undefined : ns },
      });
      lines.push(`${label} created`);
      continue;
    }
    const next = clone(existing);
    for (const [k, v] of Object.entries(obj))
      if (k !== 'metadata' && k !== 'status') next[k] = clone(v);
    next.metadata = { ...next.metadata, labels: obj.metadata.labels ?? next.metadata.labels };
    if (JSON.stringify(next) === JSON.stringify(existing)) {
      lines.push(`${label} unchanged`);
      continue;
    }
    const err = replaceObject(state, existing, next);
    if (err) return { output: err, error: true };
    lines.push(`${label} configured`);
  }
  return { output: lines.join('\n') };
}

function cmdCreate(state: ClusterState, a: Args): Mutation {
  const what = a.pos[0];
  const ns = namespaceOf(state, a);
  const add = (obj: KubeObject, label: string): Mutation => {
    if (findObject(state, obj.kind, obj.metadata.name, ns))
      return {
        output: `error: failed to create ${obj.kind.toLowerCase()}: ${resourceName(obj.kind)} "${obj.metadata.name}" already exists`,
        error: true,
      };
    state.objects.push(obj);
    return { output: `${label} created` };
  };
  if (a.flags.filename) return cmdApply(state, a);
  if (what === 'secret') {
    const type = a.pos[1];
    const name = a.pos[2];
    if (!name) return { output: 'error: exactly one NAME is required, got 0', error: true };
    const data: Record<string, string> = {};
    const lit = flag(a, 'from-literal');
    if (lit) data[lit.split('=')[0]] = lit.split('=').slice(1).join('=');
    if (type === 'docker-registry') data['.dockerconfigjson'] = '{}';
    if (type === 'tls') Object.assign(data, { 'tls.crt': 'LS0t', 'tls.key': 'LS0t' });
    const secretType =
      type === 'docker-registry'
        ? 'kubernetes.io/dockerconfigjson'
        : type === 'tls'
          ? 'kubernetes.io/tls'
          : 'Opaque';
    return add(
      {
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: { name, namespace: ns },
        type: secretType,
        data,
      },
      `secret/${name}`
    );
  }
  if (what === 'configmap' || what === 'cm') {
    const name = a.pos[1];
    const lit = flag(a, 'from-literal');
    const data: Record<string, string> = {};
    if (lit) data[lit.split('=')[0]] = lit.split('=').slice(1).join('=');
    return add(
      { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name, namespace: ns }, data },
      `configmap/${name}`
    );
  }
  if (what === 'rolebinding' || what === 'clusterrolebinding') {
    const name = a.pos[1];
    const role = flag(a, 'role');
    const clusterrole = flag(a, 'clusterrole');
    const sa = flag(a, 'serviceaccount');
    const user = flag(a, 'user');
    const subjects: Json[] = [];
    if (sa)
      subjects.push({
        kind: 'ServiceAccount',
        namespace: sa.split(':')[0],
        name: sa.split(':')[1],
      });
    if (user) subjects.push({ apiGroup: 'rbac.authorization.k8s.io', kind: 'User', name: user });
    const kind = what === 'rolebinding' ? 'RoleBinding' : 'ClusterRoleBinding';
    return add(
      {
        apiVersion: 'rbac.authorization.k8s.io/v1',
        kind,
        metadata: { name, ...(kind === 'RoleBinding' ? { namespace: ns } : {}) },
        roleRef: {
          apiGroup: 'rbac.authorization.k8s.io',
          kind: role ? 'Role' : 'ClusterRole',
          name: role ?? clusterrole,
        },
        subjects,
      },
      `${typeName(kind)}/${name}`
    );
  }
  if (what === 'deployment' || what === 'deploy') {
    const name = a.pos[1];
    const image = flag(a, 'image');
    if (!name || !image) return { output: 'error: required flag(s) "image" not set', error: true };
    return add(
      {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name, namespace: ns, labels: { app: name } },
        spec: {
          replicas: Number(flag(a, 'replicas') ?? 1),
          selector: { matchLabels: { app: name } },
          template: {
            metadata: { labels: { app: name } },
            spec: { containers: [{ name: image.split(':')[0].split('/').pop(), image }] },
          },
        },
      },
      `deployment.apps/${name}`
    );
  }
  if (what === 'namespace' || what === 'ns') return { output: `namespace/${a.pos[1]} created` };
  return {
    output: `error: this lab cannot create "${what ?? ''}"; use kubectl apply -f with a file from ls`,
    error: true,
  };
}

function cmdRollout(state: ClusterState, a: Args): Mutation {
  const action = a.pos[0];
  if (action === 'status' || action === 'history')
    return { output: cmdRolloutRead(state, a, action) };
  const sub: Args = { ...a, pos: a.pos.slice(1) };
  const r = resolveOne(state, sub);
  if (typeof r === 'string') return { output: r, error: true };
  const label = `${typeName(r.kind)}/${r.name}`;
  if (!['Deployment', 'StatefulSet'].includes(r.kind))
    return {
      output: `error: ${resourceName(r.kind)} "${r.name}" ${action === 'undo' ? 'rollback' : action === 'restart' ? 'restarting' : action === 'pause' ? 'pausing' : 'resuming'} is not supported`,
      error: true,
    };
  const next = clone(r.obj);
  if (action === 'restart') {
    if (r.obj.spec.paused)
      return {
        output: `error: ${resourceName(r.kind)} "${r.name}" can't restart paused deployment (run rollout resume first)`,
        error: true,
      };
    state.seq += 1;
    next.spec.template.metadata = next.spec.template.metadata ?? {};
    next.spec.template.metadata.annotations = {
      ...(next.spec.template.metadata.annotations ?? {}),
      'kubectl.kubernetes.io/restartedAt': `2027-01-18T07:${String(10 + (state.seq % 50)).padStart(2, '0')}:00Z`,
    };
    replaceObject(state, r.obj, next);
    return { output: `${label} restarted` };
  }
  if (action === 'pause' || action === 'resume') {
    const paused = !!r.obj.spec.paused;
    if (action === 'pause' && paused)
      return { output: `error: ${label} is already paused`, error: true };
    if (action === 'resume' && !paused)
      return { output: `error: ${label} is not paused`, error: true };
    if (action === 'pause') next.spec.paused = true;
    else delete next.spec.paused;
    replaceObject(state, r.obj, next);
    return { output: `${label} ${action === 'pause' ? 'paused' : 'resumed'}` };
  }
  if (action === 'undo') {
    if (r.kind !== 'Deployment')
      return { output: `error: rollout undo is only modelled for Deployments here`, error: true };
    const revs = state.revisions[`${r.ns}/${r.name}`] ?? [];
    const want = flag(a, 'to-revision');
    let target = want ? revs.find((x) => String(x.revision) === want) : revs[revs.length - 2];
    if (want && !target)
      return { output: `error: unable to find specified revision ${want} in history`, error: true };
    if (!target)
      return { output: `error: no rollout history found for deployment "${r.name}"`, error: true };
    if (r.obj.spec.paused)
      return {
        output: `error: you cannot rollback a paused deployment; resume it first with 'kubectl rollout resume' and try again`,
        error: true,
      };
    target = clone(target);
    next.spec.template = target.template;
    if (JSON.stringify(next) === JSON.stringify(r.obj))
      return {
        output: `${label} skipped rollback (current template already matches revision ${target.revision})`,
      };
    replaceObject(state, r.obj, next);
    return { output: `${label} rolled back` };
  }
  return { output: `error: unknown command "rollout ${action ?? ''}"`, error: true };
}

function cmdWait(state: ClusterState, a: Args): Mutation {
  const r = resolveOne(state, a);
  if (typeof r === 'string') return { output: r, error: true };
  const cond = flag(a, 'for') ?? '';
  const obj = viewObject(state, r.kind, r.name, r.ns) ?? r.obj;
  let met = false;
  const jp = /^jsonpath=(.+?)=(.*)$/.exec(cond);
  if (jp) met = jsonpath(obj, jp[1].replace(/^'|'$/g, '')) === jp[2];
  else if (cond.startsWith('condition=')) {
    const name = cond.slice('condition='.length).toLowerCase();
    met = (obj.status?.conditions ?? []).some(
      (c: Json) => c.type.toLowerCase() === name && c.status === 'True'
    );
  } else if (cond === 'delete') met = false;
  const label = `${typeName(r.kind)}/${r.name}`;
  return met
    ? { output: `${label} condition met` }
    : {
        output: `error: timed out waiting for the condition on ${resourceName(r.kind).split('.')[0]}/${r.name}`,
        error: true,
      };
}

// --- Recorded output ---------------------------------------------------------

/** A stable key for "the same question": resolved targets, not spelling. */
function commandKey(state: ClusterState, line: string): string | null {
  const words = shellWords(line.trim());
  if (!words.length) return null;
  if (words[0] === 'k') words[0] = 'kubectl';
  if (words[0] !== 'kubectl') return words.join(' ');
  const a = parseArgs(words.slice(1));
  const ns = namespaceOf(state, a);
  const out = flag(a, 'output') ?? '';
  switch (a.verb) {
    case 'get':
    case 'describe': {
      const t = targets(a);
      if (typeof t === 'string') return null;
      const names = new Set<string>();
      for (const { kind, name } of t) {
        if (name) names.add(`${kind}/${name}`);
        else for (const o of select(state, kind, ns, a)) names.add(`${kind}/${o.metadata.name}`);
        if (!name && !select(state, kind, ns, a).length) names.add(`${kind}/-`);
      }
      return [
        a.verb,
        ns,
        [...names].sort().join(','),
        out.replace(/['"]/g, ''),
        a.flags['show-labels'] ? 'L' : '',
        flag(a, 'as') ?? '',
      ].join('|');
    }
    case 'logs':
    case 'exec': {
      const pod = targetPod(state, a, ns);
      if (typeof pod === 'string') return null;
      const c = flag(a, 'container') ?? pod.template.spec?.containers?.[0]?.name;
      const tail =
        a.verb === 'exec' ? innerWords(a.rest).join(' ') : a.flags.previous ? 'previous' : '';
      return [a.verb, ns, pod.name, c, tail].join('|');
    }
    default:
      return [
        'kubectl',
        a.verb,
        ...a.pos,
        ...Object.entries(a.flags)
          .filter(([k]) => k !== 'namespace' || ns !== state.namespace)
          .map(([k, v]) => `--${k}=${v}`)
          .sort(),
        a.rest.join(' '),
      ].join(' ');
  }
}

const OBJECT_VIEWS = new Set([
  'get',
  'describe',
  'rollout',
  'top',
  'auth',
  'api-resources',
  'drain',
  'wait',
]);

/** Recorded output for this command, when the cluster is still as it was recorded. */
function recorded(
  state: ClusterState,
  line: string,
  cleanBefore: boolean,
  stageBefore: number
): string | null {
  const key = commandKey(state, line);
  if (!key) return null;
  const words = shellWords(line.trim());
  const verb = words[0] === 'curl' ? 'curl' : words[1];
  const matches = state.scenario.reveal.filter((r) => commandKey(state, r.command) === key);
  if (!matches.length) return null;
  if (OBJECT_VIEWS.has(verb)) {
    if (!cleanBefore) return null;
    return matches.find((r) => r.stage === stageBefore)?.output ?? null;
  }
  // Logs, exec and curl show behaviour: true until a later fix step changes it.
  if (stageBefore < 0 || allFaultsResolved(state)) return null;
  const best = matches.filter((r) => r.stage <= stageBefore).sort((x, y) => y.stage - x.stage)[0];
  return best?.output ?? null;
}

/** Recorded logs of the same workload, when nothing better is known. */
function recordedLogsFor(state: ClusterState, pod: SimPod): string | null {
  if (state.stage < 0 || allFaultsResolved(state)) return null;
  const owner = pod.owner.name;
  const best = state.scenario.reveal
    .filter((r) => /^kubectl logs /.test(r.command) && r.stage <= state.stage)
    .filter((r) => {
      const words = shellWords(r.command).slice(1);
      const a = parseArgs(words);
      const p = targetPod(state, a, namespaceOf(state, a));
      return typeof p !== 'string' && p.owner.name === owner;
    })
    .sort((x, y) => y.stage - x.stage)[0];
  return best?.output ?? null;
}

// --- Running a line -----------------------------------------------------------

const HELP = `This is a Kubernetes cluster in your browser. Useful commands:
  kubectl get pods | deploy | svc | events | all [-o wide|yaml|jsonpath=...]
  kubectl describe pod|deploy|svc|pvc|... NAME   (or -l app=NAME)
  kubectl logs deploy/NAME [--previous] [-c CONTAINER]
  kubectl exec deploy/NAME -- COMMAND
  kubectl patch | set image | set env | set resources | scale | rollout ...
  kubectl apply -f FILE, kubectl delete, kubectl taint, kubectl annotate
  ls, cat FILE, clear`;

function isMutating(verb: string, a: Args): boolean {
  if (
    [
      'patch',
      'set',
      'scale',
      'annotate',
      'label',
      'taint',
      'cordon',
      'uncordon',
      'drain',
      'delete',
      'apply',
      'create',
      'replace',
    ].includes(verb)
  )
    return true;
  if (verb === 'rollout') return ['restart', 'undo', 'pause', 'resume'].includes(a.pos[0] ?? '');
  return false;
}

function snapshot(state: ClusterState): string {
  return JSON.stringify([
    state.objects,
    state.nodes,
    state.pods.map((p) => [p.name, p.finalizers, p.deleting, p.template]),
    state.jobs.map((j) => j.name),
  ]);
}

function runKubectl(
  state: ClusterState,
  words: string[]
): { output: string; error: boolean; pod?: SimPod } {
  const a = parseArgs(words);
  const asErr = (output: string) => ({
    output,
    error: /^(error|Error)/.test(output) || output.includes('\nerror:'),
  });
  switch (a.verb) {
    case '':
      return { output: HELP, error: false };
    case 'version':
      return {
        output: 'Client Version: v1.33.4\nKustomize Version: v5.6.0\nServer Version: v1.33.4+k3s1',
        error: false,
      };
    case 'cluster-info':
      return {
        output:
          'Kubernetes control plane is running at https://127.0.0.1:6443\nCoreDNS is running at https://127.0.0.1:6443/api/v1/namespaces/kube-system/services/kube-dns:dns/proxy',
        error: false,
      };
    case 'config': {
      if (a.pos[0] === 'current-context') return { output: 'fix-the-cluster', error: false };
      if (a.pos[0] === 'get-contexts')
        return {
          output: table(
            ['CURRENT', 'NAME', 'CLUSTER', 'AUTHINFO', 'NAMESPACE'],
            [['*', 'fix-the-cluster', 'fix-the-cluster', 'admin', state.namespace]]
          ),
          error: false,
        };
      if (a.pos[0] === 'set-context' && flag(a, 'namespace')) {
        state.namespace = flag(a, 'namespace')!;
        return { output: 'Context "fix-the-cluster" modified.', error: false };
      }
      if (a.pos[0] === 'view')
        return {
          output: `apiVersion: v1\nkind: Config\ncurrent-context: fix-the-cluster\ncontexts:\n- name: fix-the-cluster\n  context:\n    cluster: fix-the-cluster\n    namespace: ${state.namespace}\n    user: admin`,
          error: false,
        };
      return {
        output:
          'error: this lab models config current-context, get-contexts, view and set-context --current --namespace=NS',
        error: true,
      };
    }
    case 'get':
      return asErr(cmdGet(state, a));
    case 'describe':
      return asErr(cmdDescribe(state, a));
    case 'logs': {
      const r = cmdLogs(state, a);
      return { ...asErr(r.output), pod: r.pod };
    }
    case 'exec':
      return asErr(cmdExec(state, a));
    case 'top':
      return asErr(cmdTop(state, a));
    case 'api-resources':
      return asErr(cmdApiResources(a));
    case 'auth':
      return asErr(cmdAuth(state, a));
    case 'explain':
      return {
        output: `KIND: ${kindOf(a.pos[0]?.split('.')[0] ?? '') ?? a.pos[0]}\n(the field docs are at https://kubernetes.io/docs/reference/kubernetes-api/)`,
        error: false,
      };
    case 'edit':
      return {
        output:
          'error: kubectl edit opens a text editor, which this browser lab does not have. Make the same change with kubectl patch, kubectl set or kubectl apply -f.',
        error: true,
      };
    case 'patch':
      return mut(cmdPatch(state, a));
    case 'set':
      return mut(cmdSet(state, a));
    case 'scale':
      return mut(cmdScale(state, a));
    case 'annotate':
      return mut(cmdMeta(state, a, 'annotations'));
    case 'label':
      return mut(cmdMeta(state, a, 'labels'));
    case 'taint':
      return mut(cmdTaint(state, a));
    case 'cordon':
      return mut(cmdCordon(state, a, true));
    case 'uncordon':
      return mut(cmdCordon(state, a, false));
    case 'drain':
      return mut(cmdDrain(state, a));
    case 'delete':
      return mut(cmdDelete(state, a));
    case 'apply':
    case 'replace':
      return mut(cmdApply(state, a));
    case 'create':
      return mut(cmdCreate(state, a));
    case 'rollout':
      return mut(cmdRollout(state, a));
    case 'wait':
      return mut(cmdWait(state, a));
    case 'expose':
    case 'run':
    case 'port-forward':
    case 'debug':
    case 'cp':
    case 'attach':
    case 'proxy':
      return {
        output: `error: "kubectl ${a.verb}" is not part of this lab. Use get, describe, logs, exec, patch, set, scale, rollout, apply, delete, taint and annotate.`,
        error: true,
      };
    default:
      return {
        output: `error: unknown command "${a.verb}" for "kubectl"\n\nDid you mean this?\n\tget\n\tdescribe`,
        error: true,
      };
  }
}

const mut = (m: Mutation) => ({ output: m.output, error: !!m.error });

function sameCommand(a: string, b: string): boolean {
  const norm = (s: string) =>
    shellWords(s.trim())
      .map((w) => w.replace(/^k$/, 'kubectl'))
      .join(' ');
  return norm(a) === norm(b);
}

/**
 * Runs one line. The state passed in is not changed. A visitor can type
 * anything: a command the model cannot handle leaves the cluster as it was.
 */
export function runCommand(
  input: ClusterState,
  line: string,
  opts: { tick?: boolean } = {}
): RunResult {
  try {
    const result = runLine(input, line, opts);
    // Everything the page reads from the new state must work before it is kept.
    for (const pod of result.state.pods) podView(result.state, pod);
    evaluatePass(result.state);
    return result;
  } catch {
    return {
      state: input,
      output:
        'error: the lab could not apply that. The cluster is unchanged; try kubectl patch, set or apply.',
      error: true,
    };
  }
}

function runLine(input: ClusterState, line: string, opts: { tick?: boolean }): RunResult {
  const text = line.trim();
  if (!text) return { state: input, output: '', error: false };
  if (text === 'clear') return { state: input, output: '', error: false, clear: true };
  const state = clone(input);
  const words = shellWords(text);
  const program = words[0];
  if (program === 'help') return { state, output: HELP, error: false };
  if (program === 'ls') {
    const files = Object.keys(state.files);
    return { state, output: files.length ? files.join('  ') : '', error: false };
  }
  if (program === 'pwd') return { state, output: '/home/oncall', error: false };
  if (program === 'cat') {
    const f = (words[1] ?? '').replace(/^\.\//, '');
    const body = state.files[f];
    return body === undefined
      ? { state, output: `cat: ${words[1] ?? ''}: No such file or directory`, error: true }
      : { state, output: body.replace(/\n$/, ''), error: false };
  }
  if (program === 'curl') {
    const rec = recorded(state, text, state.clean, state.stage);
    if (rec !== null) return { state, output: rec, error: false };
    const url = urlOf(words.slice(1));
    return {
      state,
      output: url ? callUrl(state, null, url) : "curl: try 'curl --help' for more information",
      error: false,
    };
  }
  if (program !== 'kubectl' && program !== 'k')
    return {
      state,
      output: `${program}: command not found (this lab runs kubectl, curl, ls and cat)`,
      error: true,
    };

  const a = parseArgs(words.slice(1));
  const dryRun = a.flags['dry-run'];
  if (dryRun !== undefined && dryRun !== 'none' && isMutating(a.verb, a)) {
    // Validated and printed, never stored.
    const scratch = clone(state);
    const r = runKubectl(scratch, words.slice(1));
    const tag = dryRun === 'server' ? ' (server dry run)' : ' (dry run)';
    const output = r.error
      ? r.output
      : r.output
          .split('\n')
          .map((l) => (l ? `${l}${tag}` : l))
          .join('\n');
    return { state, output, error: r.error };
  }
  const mutating = isMutating(a.verb, a);
  const before = snapshot(state);
  const cleanBefore = state.clean;
  const stageBefore = state.stage;
  const trap = state.scenario.trap;
  const isTrap = sameCommand(text, trap.command);

  const result = runKubectl(state, words.slice(1));
  if (mutating) {
    if (opts.tick !== false && snapshot(state) !== before) tick(state);
    reconcile(state);
    const changed = snapshot(state) !== before;
    const stage = computeStage(state);
    if (stage !== stageBefore) state.clean = cleanBefore && stage > stageBefore;
    else if (changed) state.clean = false;
    state.stage = stage;
  }

  let output = result.output;
  // Show what the real cluster printed, while it still describes this cluster.
  if (isTrap && trap.output && cleanBefore && stageBefore === 0) output = trap.output;
  else {
    const rec = recorded(input, text, cleanBefore, stageBefore);
    if (rec !== null) output = rec;
    else if (a.verb === 'logs' && result.pod && !result.error && !result.output) {
      output = recordedLogsFor(state, result.pod) ?? output;
    } else if (a.verb === 'logs' && result.pod && !result.error) {
      const logs = recordedLogsFor(state, result.pod);
      const v = podView(state, result.pod);
      if (
        logs &&
        (v.status !== 'Running' || v.ready < v.total || v.restarts > 0 || !allFaultsResolved(state))
      )
        output = logs;
    }
    for (const v of state.scenario.verify) {
      if (!v.output || a.verb !== 'logs' || !allFaultsResolved(state)) continue;
      if (sameCommand(text, v.command)) output = v.output;
      else if (result.pod && !result.error && !output.trim()) {
        const call = verifyCall(state, v.command);
        if (call?.from === `${result.pod.namespace}/${result.pod.owner.name}`) output = v.output;
      }
    }
  }
  const error = result.error || /^(error|Error from server)/.test(output);
  const note =
    isTrap && !evaluatePass(state).passed && state.stage <= Math.max(0, stageBefore)
      ? trap.note
      : undefined;
  return { state, output, error, note };
}

// --- Creating a cluster -----------------------------------------------------

function parseTable(text: string): Record<string, string>[] {
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length < 2) return [];
  const header = lines[0];
  const cols: { name: string; start: number }[] = [];
  const re = /\S+(?: \S+)*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(header))) cols.push({ name: m[0], start: m.index });
  return lines.slice(1).map((line) => {
    const row: Record<string, string> = {};
    cols.forEach((c, i) => {
      const end = i + 1 < cols.length ? cols[i + 1].start : undefined;
      row[c.name] = line.slice(c.start, end).trim();
    });
    return row;
  });
}

function ageSeconds(text: string | undefined): number {
  if (!text) return 0;
  let total = 0;
  for (const [, n, unit] of text.matchAll(/(\d+)([smhd])/g))
    total += Number(n) * { s: 1, m: 60, h: 3600, d: 86400 }[unit as 's']!;
  return total;
}

/** The recorded pod list, grouped by the workload that owns each pod. */
function recordedPods(
  state: ClusterState,
  objects: KubeObject[]
): Map<string, Record<string, string>[]> {
  const ns = state.scenario.namespace;
  const byOwner = new Map<string, Record<string, string>[]>();
  const source = state.scenario.reveal.find(
    (r) =>
      r.stage === 0 && /^kubectl get (pods|po)\b/.test(r.command) && !r.command.includes(' -n ')
  );
  if (!source) return byOwner;
  const owners = objects
    .filter((o) => (o.kind === 'Deployment' || o.kind === 'StatefulSet') && nsOf(state, o) === ns)
    .sort((x, y) => y.metadata.name.length - x.metadata.name.length);
  for (const row of parseTable(source.output).filter((r) => r.NAME)) {
    const owner = owners.find((o) => row.NAME.startsWith(`${o.metadata.name}-`));
    if (owner) byOwner.set(owner.metadata.name, [...(byOwner.get(owner.metadata.name) ?? []), row]);
  }
  return byOwner;
}

/** How each workload's broken pods looked, known before setup breaks them. */
function learnLooks(state: ClusterState, objects: KubeObject[]) {
  for (const [owner, rows] of recordedPods(state, objects)) {
    for (const row of rows) {
      if (!row.STATUS || /^(Error|Evicted|Completed|ContainerStatusUnknown)$/.test(row.STATUS))
        continue;
      const [r, t] = (row.READY ?? '1/1').split('/').map(Number);
      const look = { status: row.STATUS, ready: r === t };
      const key = `${state.scenario.namespace}/${owner}`;
      const healthy = look.ready && look.status === 'Running';
      const held = state.seedLooks[key];
      if (!held || (held.ready && held.status === 'Running' && !healthy))
        state.seedLooks[key] = look;
    }
  }
}

/** Gives the model's pods the names the recorded cluster had. */
function adoptSeeds(state: ClusterState) {
  const ns = state.scenario.namespace;
  const owners = state.objects.filter(
    (o) => (o.kind === 'Deployment' || o.kind === 'StatefulSet') && nsOf(state, o) === ns
  );
  const byOwner = recordedPods(state, state.objects);
  {
    for (const owner of owners) {
      const seeds = byOwner.get(owner.metadata.name);
      if (!seeds) continue;
      const name = owner.metadata.name;
      const pods = state.pods.filter(
        (p) => p.namespace === ns && p.owner.name === name && !p.failed
      );
      if (owner.kind === 'StatefulSet') {
        for (const s of seeds) {
          const pod = pods.find((p) => p.name === s.NAME);
          if (pod) attachSeed(pod, s);
        }
        continue;
      }
      // Group both sides by template, oldest first, and pair the groups from the newest.
      const seedGroups = groupBy(seeds, (s) => s.NAME.slice(name.length + 1).split('-')[0]);
      const sortedSeeds = [...seedGroups.entries()].sort(
        (x, y) =>
          Math.max(...y[1].map((s) => ageSeconds(s.AGE))) -
          Math.max(...x[1].map((s) => ageSeconds(s.AGE)))
      );
      const podGroups = [...groupBy(pods, (p) => p.hash).entries()].sort(
        (x, y) => Math.min(...x[1].map((p) => p.seq)) - Math.min(...y[1].map((p) => p.seq))
      );
      const pairs = Math.min(sortedSeeds.length, podGroups.length);
      for (let i = 1; i <= pairs; i++) {
        const [seedHash, seedRows] = sortedSeeds[sortedSeeds.length - i];
        const [, group] = podGroups[podGroups.length - i];
        const template = group[0].template;
        const key = JSON.stringify(template);
        if (!Object.entries(state.hashes).some(([k, h]) => h === seedHash && k !== key))
          state.hashes[key] = seedHash;
        group.sort((x, y) => x.seq - y.seq);
        const live = seedRows.filter(
          (s) => !/^(Error|Evicted|Completed|ContainerStatusUnknown)$/.test(s.STATUS ?? '')
        );
        const ended = seedRows.filter((s) => !live.includes(s));
        const ordered = [...live, ...ended];
        group.forEach((pod, j) => {
          pod.hash = seedHash;
          const s = ordered[j];
          if (s) {
            pod.name = s.NAME;
            attachSeed(pod, s);
          } else {
            pod.name = `${name}-${seedHash}-${pod.name.split('-').pop()}`;
          }
        });
        for (const s of ordered.slice(group.length)) {
          state.seq += 1;
          state.pods.push({
            ...clone(group[0]),
            name: s.NAME,
            seq: state.seq,
            restarts: 0,
            failed: { status: s.STATUS ?? 'Error' },
            seed: undefined,
            node: group[0].node ?? 'worker-1',
          });
        }
      }
    }
  }
  // Pod names that appear in other recorded output (drain, describe, trap).
  const text = [
    state.scenario.trap.output ?? '',
    ...state.scenario.reveal.filter((r) => r.stage === 0).map((r) => r.output),
  ].join('\n');
  for (const owner of owners.filter((o) => o.kind === 'Deployment')) {
    const name = owner.metadata.name;
    const re = new RegExp(
      `\\b${name.replace(/[-.]/g, '\\$&')}-([a-z0-9]{8,10})-([a-z0-9]{5})\\b`,
      'g'
    );
    const seen = [...new Set([...text.matchAll(re)].map((m) => m[0]))];
    const pods = state.pods.filter(
      (p) =>
        p.namespace === ns && p.owner.kind === 'Deployment' && p.owner.name === name && !p.failed
    );
    const hashes = new Set(seen.map((n) => n.slice(name.length + 1).split('-')[0]));
    const groups = groupBy(pods, (p) => p.hash);
    if (!seen.length || hashes.size !== 1 || groups.size !== 1 || pods.some((p) => p.seed))
      continue;
    const [hash] = [...hashes];
    const key = JSON.stringify(pods[0].template);
    if (Object.entries(state.hashes).some(([k, h]) => h === hash && k !== key)) continue;
    state.hashes[key] = hash;
    const missing = seen.filter((n) => !state.pods.some((p) => p.name === n));
    pods
      .sort((x, y) => x.seq - y.seq)
      .forEach((pod, i) => {
        pod.hash = hash;
        pod.name = missing[i] ?? `${name}-${hash}-${pod.name.split('-').pop()}`;
      });
  }
  // Jobs and their pods, from the recorded job list and trap output.
  const jobsSource = state.scenario.reveal.find(
    (r) => r.stage === 0 && /^kubectl get jobs\b/.test(r.command)
  );
  if (jobsSource) {
    const names = parseTable(jobsSource.output)
      .map((r) => r.NAME)
      .filter(Boolean);
    const crons = state.objects.filter((o) => o.kind === 'CronJob');
    state.jobs = [];
    for (const n of names) {
      const cron = crons.find((c) => n.startsWith(`${c.metadata.name}-`));
      if (cron)
        state.jobs.push({
          name: n,
          namespace: nsOf(state, cron),
          cronJob: cron.metadata.name,
          template: clone(cron.spec.jobTemplate.spec.template),
          labels: { ...(cron.spec.jobTemplate.metadata?.labels ?? {}) },
        });
    }
    state.pods = state.pods.filter((p) => p.owner.kind !== 'Job');
    reconcile(state);
  }
  const named = [
    state.scenario.trap.output ?? '',
    ...state.scenario.reveal.map((r) => r.output),
  ].join('\n');
  for (const [, podName] of named.matchAll(/pod "([a-z0-9-]+)" (?:force )?deleted/g)) {
    if (state.pods.some((p) => p.name === podName)) continue;
    const pod = state.pods.find(
      (p) => p.owner.kind === 'Job' && podName.startsWith(`${p.owner.name}-`) && !p.seed
    );
    if (pod) {
      pod.name = podName;
      pod.seed = { ready: '1/1', status: 'Running', restarts: 0 };
    }
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return map;
}

function attachSeed(pod: SimPod, row: Record<string, string>) {
  const restarts = Number((row.RESTARTS ?? '0').split(' ')[0]) || 0;
  pod.restarts = restarts;
  pod.seed = { ready: row.READY ?? '', status: row.STATUS ?? 'Running', restarts };
}

function nodeObject(n: {
  name: string;
  taints?: string[];
  cpu?: string;
  memory?: string;
}): KubeObject {
  const taints = (n.taints ?? []).map((t) => {
    const parsed = parseTaint(t);
    return {
      key: parsed.key,
      ...(parsed.value !== undefined ? { value: parsed.value } : {}),
      effect: parsed.effect,
    };
  });
  const controlPlane =
    taints.some((t) => t.key === 'node-role.kubernetes.io/control-plane') ||
    n.name.includes('control');
  return {
    apiVersion: 'v1',
    kind: 'Node',
    metadata: {
      name: n.name,
      labels: {
        'kubernetes.io/hostname': n.name,
        'kubernetes.io/os': 'linux',
        ...(controlPlane ? { 'node-role.kubernetes.io/control-plane': 'true' } : {}),
      },
    },
    spec: taints.length ? { taints } : {},
    status: {
      allocatable: { cpu: n.cpu ?? '4', memory: n.memory ?? '8Gi', pods: '110' },
      capacity: { cpu: n.cpu ?? '4', memory: n.memory ?? '8Gi', pods: '110' },
    },
  };
}

function systemObjects(): KubeObject[] {
  const dep = (name: string, image: string): KubeObject => ({
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name, namespace: 'kube-system', labels: { 'k8s-app': name } },
    spec: {
      replicas: 1,
      selector: { matchLabels: { 'k8s-app': name } },
      template: {
        metadata: { labels: { 'k8s-app': name } },
        spec: {
          containers: [{ name, image }],
          nodeSelector: { 'node-role.kubernetes.io/control-plane': 'true' },
          tolerations: [
            {
              key: 'node-role.kubernetes.io/control-plane',
              operator: 'Exists',
              effect: 'NoSchedule',
            },
            { operator: 'Exists' },
          ],
        },
      },
    },
  });
  return [
    dep('coredns', 'rancher/mirrored-coredns-coredns:1.12.1'),
    dep('metrics-server', 'rancher/mirrored-metrics-server:v0.7.2'),
  ];
}

/** The scenario's broken cluster, as it was when the output was recorded. */
export function createCluster(scenario: K8sScenario): ClusterState {
  const objects = clone(scenario.objects).map((o) => {
    if (!CLUSTER_SCOPED.has(o.kind) && !o.metadata.namespace)
      o.metadata.namespace = scenario.namespace;
    return o;
  });
  let state: ClusterState = {
    scenario,
    namespace: scenario.namespace,
    nodes: scenario.nodes.map(nodeObject),
    objects: systemObjects(),
    pods: [],
    jobs: [],
    revisions: {},
    rolled: {},
    hashes: {},
    seq: 0,
    bootSeq: 0,
    seedLooks: {},
    clean: true,
    stage: 0,
    minute: 0,
    files: { ...(scenario.files ?? {}) },
  };
  const setup = (lines: string[] | undefined) => {
    for (const line of lines ?? []) {
      if (/\brollout status\b|\bkubectl wait\b/.test(line)) continue;
      state = runCommand(state, line, { tick: false }).state;
    }
  };
  learnLooks(state, objects);
  reconcile(state);
  setup(scenario.setupBefore);
  state.objects.push(...objects);
  reconcile(state);
  setup(scenario.setup);
  adoptSeeds(state);
  reconcile(state);
  state.bootSeq = state.seq;
  state.clean = true;
  state.stage = computeStage(state);
  return state;
}

// --- Pass check ---------------------------------------------------------------

export interface CheckResult {
  check: PassCheck;
  actual: string;
  ok: boolean;
}

function resourceFor(state: ClusterState, resource: string): Json {
  const words = shellWords(resource);
  const a = parseArgs(['get', ...words]);
  // The scenario's namespace, whatever the visitor switched kubectl to.
  const ns = flag(a, 'namespace') ?? state.scenario.namespace;
  const first = a.pos[0] ?? '';
  if (first.includes('/')) {
    const [k, n] = first.split('/');
    const kind = kindOf(k);
    return kind ? (viewObject(state, kind, n, ns) ?? null) : null;
  }
  const kind = kindOf(first);
  if (!kind) return null;
  return { kind: 'List', items: select(state, kind, ns, a) };
}

export function evaluatePass(state: ClusterState): { passed: boolean; results: CheckResult[] } {
  const results = state.scenario.pass.checks.map((check) => {
    const obj = resourceFor(state, check.resource);
    const actual = obj ? jsonpath(obj, check.jsonpath) : '';
    return { check, actual, ok: compareCheck(actual, check) };
  });
  // Permissions are checked as the API server would answer them, not only the Role.
  for (const v of state.scenario.verify) {
    const words = shellWords(v.command);
    if (words[1] !== 'auth' || words[2] !== 'can-i') continue;
    const a = parseArgs(words.slice(1));
    const actual = cmdAuth({ ...state, namespace: state.scenario.namespace }, a);
    const check = { resource: 'kubectl auth can-i', jsonpath: v.command, equals: v.expect };
    results.push({ check, actual, ok: actual === v.expect });
  }
  return { passed: results.every((r) => r.ok), results };
}
