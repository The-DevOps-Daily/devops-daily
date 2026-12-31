// The browser cluster's model: controllers (Deployment, StatefulSet, CronJob),
// the scheduler (taints, cordons, CPU), quotas, volumes, and the status every
// object shows. Real mechanics where they are cheap to model; the scenario's
// faults decide the rest (a pod whose template still has the fault looks
// like it did on the recorded cluster).

import type {
  ClusterState,
  Json,
  KubeObject,
  PassCheck,
  PodTemplate,
  ScenarioFault,
  SimPod,
} from './types';
import {
  clone,
  formatCpu,
  isPlainObject,
  jsonpath,
  parseQuantity,
  selectPath,
  selectorMatches,
  suffix,
} from './util';

export const CLUSTER_SCOPED = new Set([
  'Node',
  'StorageClass',
  'ClusterRole',
  'ClusterRoleBinding',
  'Namespace',
  'PersistentVolume',
]);

/** Resource names and short names kubectl accepts -> kind. */
const KINDS: Record<string, string> = {
  pod: 'Pod',
  pods: 'Pod',
  po: 'Pod',
  deployment: 'Deployment',
  deployments: 'Deployment',
  deploy: 'Deployment',
  replicaset: 'ReplicaSet',
  replicasets: 'ReplicaSet',
  rs: 'ReplicaSet',
  statefulset: 'StatefulSet',
  statefulsets: 'StatefulSet',
  sts: 'StatefulSet',
  service: 'Service',
  services: 'Service',
  svc: 'Service',
  endpointslice: 'EndpointSlice',
  endpointslices: 'EndpointSlice',
  endpoints: 'Endpoints',
  ep: 'Endpoints',
  configmap: 'ConfigMap',
  configmaps: 'ConfigMap',
  cm: 'ConfigMap',
  secret: 'Secret',
  secrets: 'Secret',
  serviceaccount: 'ServiceAccount',
  serviceaccounts: 'ServiceAccount',
  sa: 'ServiceAccount',
  role: 'Role',
  roles: 'Role',
  rolebinding: 'RoleBinding',
  rolebindings: 'RoleBinding',
  clusterrole: 'ClusterRole',
  clusterroles: 'ClusterRole',
  clusterrolebinding: 'ClusterRoleBinding',
  clusterrolebindings: 'ClusterRoleBinding',
  node: 'Node',
  nodes: 'Node',
  no: 'Node',
  persistentvolumeclaim: 'PersistentVolumeClaim',
  persistentvolumeclaims: 'PersistentVolumeClaim',
  pvc: 'PersistentVolumeClaim',
  persistentvolume: 'PersistentVolume',
  persistentvolumes: 'PersistentVolume',
  pv: 'PersistentVolume',
  storageclass: 'StorageClass',
  storageclasses: 'StorageClass',
  sc: 'StorageClass',
  ingress: 'Ingress',
  ingresses: 'Ingress',
  ing: 'Ingress',
  networkpolicy: 'NetworkPolicy',
  networkpolicies: 'NetworkPolicy',
  netpol: 'NetworkPolicy',
  horizontalpodautoscaler: 'HorizontalPodAutoscaler',
  horizontalpodautoscalers: 'HorizontalPodAutoscaler',
  hpa: 'HorizontalPodAutoscaler',
  poddisruptionbudget: 'PodDisruptionBudget',
  poddisruptionbudgets: 'PodDisruptionBudget',
  pdb: 'PodDisruptionBudget',
  resourcequota: 'ResourceQuota',
  resourcequotas: 'ResourceQuota',
  quota: 'ResourceQuota',
  cronjob: 'CronJob',
  cronjobs: 'CronJob',
  cj: 'CronJob',
  job: 'Job',
  jobs: 'Job',
  event: 'Event',
  events: 'Event',
  ev: 'Event',
  namespace: 'Namespace',
  namespaces: 'Namespace',
  ns: 'Namespace',
};

/** "deployments.apps", "deploy", "Deployment" -> "Deployment"; undefined when unknown. */
export function kindOf(resource: string): string | undefined {
  const base = resource.toLowerCase().split('.')[0];
  return KINDS[base];
}

/** The plural resource name kubectl prints in messages: "deployments.apps". */
export function resourceName(kind: string): string {
  const map: Record<string, string> = {
    Deployment: 'deployments.apps',
    ReplicaSet: 'replicasets.apps',
    StatefulSet: 'statefulsets.apps',
    Ingress: 'ingresses.networking.k8s.io',
    NetworkPolicy: 'networkpolicies.networking.k8s.io',
    HorizontalPodAutoscaler: 'horizontalpodautoscalers.autoscaling',
    PodDisruptionBudget: 'poddisruptionbudgets.policy',
    CronJob: 'cronjobs.batch',
    Job: 'jobs.batch',
    StorageClass: 'storageclasses.storage.k8s.io',
    Role: 'roles.rbac.authorization.k8s.io',
    RoleBinding: 'rolebindings.rbac.authorization.k8s.io',
    ClusterRole: 'clusterroles.rbac.authorization.k8s.io',
    ClusterRoleBinding: 'clusterrolebindings.rbac.authorization.k8s.io',
    EndpointSlice: 'endpointslices.discovery.k8s.io',
    PersistentVolumeClaim: 'persistentvolumeclaims',
    PersistentVolume: 'persistentvolumes',
    ServiceAccount: 'serviceaccounts',
    ResourceQuota: 'resourcequotas',
    ConfigMap: 'configmaps',
  };
  return map[kind] ?? `${kind.toLowerCase()}s`;
}

/** The prefix of "deployment.apps/web created". */
export function typeName(kind: string): string {
  const plural = resourceName(kind);
  const dot = plural.indexOf('.');
  const singular = kind.toLowerCase();
  return dot < 0 ? singular : `${singular}${plural.slice(dot)}`;
}

export const nsOf = (state: ClusterState, obj: KubeObject) =>
  CLUSTER_SCOPED.has(obj.kind) ? '' : (obj.metadata.namespace ?? state.scenario.namespace);

export function findObject(
  state: ClusterState,
  kind: string,
  name: string,
  namespace: string
): KubeObject | undefined {
  if (kind === 'Node') return state.nodes.find((n) => n.metadata.name === name);
  return state.objects.find(
    (o) =>
      o.kind === kind &&
      o.metadata.name === name &&
      (CLUSTER_SCOPED.has(kind) || nsOf(state, o) === namespace)
  );
}

const depKey = (ns: string, name: string) => `${ns}/${name}`;

// --- Templates and hashes ---------------------------------------------------

export function templateHash(state: ClusterState, template: PodTemplate): string {
  const key = JSON.stringify(template);
  if (!state.hashes[key]) {
    let hash = suffix(key, 10);
    // Two templates never share a hash.
    while (Object.values(state.hashes).includes(hash)) hash = suffix(`${key}+${hash}`, 10);
    state.hashes[key] = hash;
  }
  return state.hashes[key];
}

function podCpu(template: PodTemplate): number {
  let total = 0;
  for (const c of template.spec?.containers ?? []) {
    const cpu = c.resources?.requests?.cpu ?? c.resources?.limits?.cpu;
    const q = parseQuantity(cpu);
    if (Number.isFinite(q)) total += q;
  }
  return total;
}

function podRequest(template: PodTemplate, resource: string): number | null {
  // "requests.cpu" / "limits.memory" / "cpu"
  const [kind, name] = resource.includes('.') ? resource.split('.') : ['requests', resource];
  let total = 0;
  for (const c of template.spec?.containers ?? []) {
    const value =
      c.resources?.[kind]?.[name] ??
      (kind === 'requests' ? c.resources?.limits?.[name] : undefined);
    if (value === undefined) return null;
    total += parseQuantity(value);
  }
  return total;
}

/** More replicas than this would only slow the browser down. */
export const MAX_REPLICAS = 20;
const replicasOf = (obj: KubeObject) =>
  Math.max(0, Math.min(MAX_REPLICAS, Number(obj.spec?.replicas ?? 1) || 0));

export const livePods = (state: ClusterState) => state.pods.filter((p) => !p.deleting && !p.failed);

// --- Faults ---------------------------------------------------------------

const normPath = (path: string) =>
  path
    .replace(/^\{|\}$/g, '')
    .replace(/\[\*\]/g, '[0]')
    .replace(/(\[0\])+$/, '');

/** Pass checks that judge the same field as a fault ("atLeast 192Mi" for a 64Mi limit). */
export function checksForFault(state: ClusterState, fault: ScenarioFault): PassCheck[] {
  const target = refKey(fault.object);
  const fp = normPath(fault.path);
  return state.scenario.pass.checks.filter((check) => {
    if (refKey(check.resource) !== target) return false;
    const cp = normPath(check.jsonpath);
    return (
      cp === fp ||
      cp.startsWith(`${fp}.`) ||
      cp.startsWith(`${fp}[`) ||
      fp.startsWith(`${cp}.`) ||
      fp.startsWith(`${cp}[`)
    );
  });
}

function refKey(resource: string): string {
  const [kindPart, name] = resource.trim().split('/');
  return `${kindOf(kindPart ?? '') ?? kindPart}/${name ?? ''}`;
}

/** "host[:port]" of a URL, for checks such as "contains payments-api.finance". */
function urlAuthority(token: string): { host: string; port: string } | null {
  const m = /^[a-z]+:\/\/([^/:?#]+)(?::(\d+))?/i.exec(token);
  return m ? { host: m[1], port: m[2] ?? '' } : null;
}

/**
 * "contains" matches a whole value, never part of one: "storefront" is not in
 * "storefront-old". In a URL it matches the host and port, so
 * "payments-api.finance" matches http://payments-api.finance and its FQDN.
 */
function containsValue(actual: string, want: string): boolean {
  const [wantHost, wantPort = ''] = want.split(':');
  return actual.split(/\s+/).some((token) => {
    if (token === want) return true;
    const url = urlAuthority(token);
    if (!url) return false;
    const hostOk = url.host === wantHost || url.host.startsWith(`${wantHost}.`);
    return hostOk && (!wantPort || url.port === wantPort);
  });
}

function probeSeconds(text: string): number {
  try {
    const p = JSON.parse(text);
    return (p.initialDelaySeconds ?? 0) + (p.failureThreshold ?? 3) * (p.periodSeconds ?? 10);
  } catch {
    return NaN;
  }
}

export function compareCheck(
  actual: string,
  check: Pick<PassCheck, 'equals' | 'atLeast' | 'contains' | 'atMostItems' | 'probeSecondsAtLeast'>
): boolean {
  const value = actual.trim();
  if (check.equals !== undefined) return value === check.equals;
  if (check.contains !== undefined) return containsValue(value, check.contains);
  if (check.atLeast !== undefined) {
    const a = parseQuantity(value);
    const b = parseQuantity(check.atLeast);
    return Number.isFinite(a) && Number.isFinite(b) && a >= b;
  }
  if (check.atMostItems !== undefined)
    return (value ? value.split(/\s+/).length : 0) <= check.atMostItems;
  if (check.probeSecondsAtLeast !== undefined)
    return probeSeconds(value) >= check.probeSecondsAtLeast;
  return false;
}

/** Is the fault gone from this object (or from this pod template, for a workload)? */
export function faultResolvedOn(state: ClusterState, fault: ScenarioFault, obj: Json): boolean {
  const checks = checksForFault(state, fault);
  if (checks.length > 0) return checks.every((c) => compareCheck(jsonpath(obj, c.jsonpath), c));
  const actual = jsonpath(obj, fault.path).trim();
  if (fault.correct === '') return actual === '' || actual === '[]' || actual === '{}';
  if (fault.correct.startsWith('{')) {
    try {
      const want = JSON.parse(fault.correct);
      const have = selectPath(obj, fault.path.replace(/^\{|\}$/g, ''))[0];
      return have !== undefined && subset(want, have);
    } catch {
      return false;
    }
  }
  return actual === fault.correct;
}

function subset(want: Json, have: Json): boolean {
  if (isPlainObject(want))
    return isPlainObject(have) && Object.entries(want).every(([k, v]) => subset(v, have[k]));
  return String(want) === String(have);
}

export function faultObject(state: ClusterState, fault: ScenarioFault): Json {
  const [kindPart, name] = fault.object.split('/');
  const kind = kindOf(kindPart) ?? kindPart;
  return viewObject(state, kind, name, state.scenario.namespace) ?? {};
}

export function faultResolved(state: ClusterState, fault: ScenarioFault): boolean {
  return faultResolvedOn(state, fault, faultObject(state, fault));
}

/** How many fix steps are done, in order; -1 when they were done out of order. */
export function computeStage(state: ClusterState): number {
  const faults = state.scenario.faults;
  const done = faults.map((f) => faultResolved(state, f));
  const steps = state.scenario.fix.length;
  let stage = 0;
  while (stage < steps) {
    const step = faults.filter((f) => f.step === stage);
    if (step.length && !step.every((f) => done[faults.indexOf(f)])) break;
    stage++;
  }
  // Anything resolved beyond the prefix means another order.
  if (faults.some((f, i) => done[i] && f.step >= stage)) return -1;
  return stage;
}

export const allFaultsResolved = (state: ClusterState) =>
  state.scenario.faults.every((f) => faultResolved(state, f));

// --- Pod status -------------------------------------------------------------

export interface PodView {
  phase: 'Pending' | 'Running' | 'Succeeded' | 'Failed';
  status: string;
  ready: number;
  total: number;
  restarts: number;
  /** Why it is not running, for events and describe. */
  reason?: { type: 'schedule' | 'mount' | 'config' | 'app' | 'pvc'; message: string };
  /** The container state for describe. */
  waiting?: string;
  /** How the last run ended, for a container that restarts. */
  lastState?: { reason: string; exitCode: number };
  /** Killed by a probe before it is up, again and again. */
  flapping?: boolean;
}

const APP_LOOKS = /^(CrashLoopBackOff|ImagePullBackOff|ErrImagePull|Init:|Error|OOMKilled|Running)/;

interface Look {
  status: string;
  ready: boolean;
}

/** The look a pod has while its template still carries a scenario fault. */
function appLook(state: ClusterState, pod: SimPod, fault: ScenarioFault): Look | null {
  const seed = state.seedLooks[`${pod.namespace}/${pod.owner.name}`];
  if (!seed) return null;
  const path = fault.path;
  if (APP_LOOKS.test(seed.status) && !(seed.status === 'Running' && seed.ready)) {
    if (!/requests|volumes|secretKeyRef|configMapKeyRef|tolerations|nodeSelector/.test(path))
      return seed;
  }
  if (/requests|volumes|secretKeyRef|configMapKeyRef|tolerations|nodeSelector/.test(path))
    return null;
  if (seed.status === 'Running' && seed.ready) return null;
  if (/readinessProbe/.test(path)) return { status: 'Running', ready: false };
  if (/\.image\b/.test(path)) return { status: 'ImagePullBackOff', ready: false };
  if (/initContainers/.test(path)) return { status: 'Init:0/1', ready: false };
  return { status: 'CrashLoopBackOff', ready: false };
}

/** The pod's own owner object, with the template the pod was made from. */
function ownerWithTemplate(state: ClusterState, pod: SimPod): Json | null {
  if (pod.owner.kind === 'Job') return null;
  const owner = findObject(state, pod.owner.kind, pod.owner.name, pod.namespace);
  if (!owner) return null;
  const copy = clone(owner);
  copy.spec = { ...copy.spec, template: pod.template };
  return copy;
}

function scheduleFailure(state: ClusterState, pod: SimPod): string | null {
  const unbound = pvcProblem(state, pod);
  if (unbound) return unbound;
  return pickNode(state, pod).error ?? null;
}

function pvcProblem(state: ClusterState, pod: SimPod): string | null {
  for (const v of pod.template.spec?.volumes ?? []) {
    const claim = v.persistentVolumeClaim?.claimName;
    if (!claim) continue;
    const pvc = findObject(state, 'PersistentVolumeClaim', claim, pod.namespace);
    if (!pvc)
      return `0/${state.nodes.length} nodes are available: persistentvolumeclaim "${claim}" not found. preemption: 0/${state.nodes.length} nodes are available: ${state.nodes.length} Preemption is not helpful for scheduling.`;
    if (pvcPhase(state, pvc) !== 'Bound')
      return `0/${state.nodes.length} nodes are available: pod has unbound immediate PersistentVolumeClaims. preemption: 0/${state.nodes.length} nodes are available: ${state.nodes.length} Preemption is not helpful for scheduling.`;
  }
  return null;
}

function tolerates(template: PodTemplate, taint: { key: string; value?: string; effect: string }) {
  return (template.spec?.tolerations ?? []).some(
    (t: Json) =>
      (t.operator === 'Exists' && (!t.key || t.key === taint.key)) ||
      (t.key === taint.key &&
        (t.value ?? '') === (taint.value ?? '') &&
        (!t.effect || t.effect === taint.effect))
  );
}

export function pickNode(state: ClusterState, pod: SimPod): { node?: string; error?: string } {
  const need = podCpu(pod.template);
  const reasons: Record<string, number> = {};
  const fits: { name: string; count: number }[] = [];
  const live = livePods(state);
  for (const node of state.nodes) {
    const name = node.metadata.name;
    if (node.spec?.unschedulable) {
      reasons['node(s) were unschedulable'] = (reasons['node(s) were unschedulable'] ?? 0) + 1;
      continue;
    }
    const taint = (node.spec?.taints ?? []).find(
      (t: Json) =>
        (t.effect === 'NoSchedule' || t.effect === 'NoExecute') && !tolerates(pod.template, t)
    );
    if (taint) {
      const label = `node(s) had untolerated taint {${taint.key}: ${taint.value ?? ''}}`;
      reasons[label] = (reasons[label] ?? 0) + 1;
      continue;
    }
    const selector = pod.template.spec?.nodeSelector;
    if (selector && !selectorMatches(node.metadata.labels, selector)) {
      reasons["node(s) didn't match Pod's node affinity/selector"] =
        (reasons["node(s) didn't match Pod's node affinity/selector"] ?? 0) + 1;
      continue;
    }
    const used = live
      .filter((p) => p.node === name && p !== pod)
      .reduce((sum, p) => sum + podCpu(p.template), 0);
    const cap = parseQuantity(node.status?.allocatable?.cpu ?? '4');
    if (need > 0 && used + need > cap) {
      reasons['Insufficient cpu'] = (reasons['Insufficient cpu'] ?? 0) + 1;
      continue;
    }
    fits.push({ name, count: live.filter((p) => p.node === name).length });
  }
  if (fits.length) {
    fits.sort((a, b) => a.count - b.count || a.name.localeCompare(b.name));
    return { node: fits[0].name };
  }
  const total = state.nodes.length;
  const parts = Object.entries(reasons).map(([reason, n]) => `${n} ${reason}`);
  return {
    error: `0/${total} nodes are available: ${parts.join(', ')}. preemption: 0/${total} nodes are available: ${total} Preemption is not helpful for scheduling.`,
  };
}

export function pvcPhase(state: ClusterState, pvc: KubeObject): 'Bound' | 'Pending' {
  const className = pvc.spec?.storageClassName;
  if (!className) return 'Pending';
  return state.objects.some((o) => o.kind === 'StorageClass' && o.metadata.name === className)
    ? 'Bound'
    : 'Pending';
}

function configProblem(state: ClusterState, pod: SimPod): PodView['reason'] | null {
  const ns = pod.namespace;
  for (const v of pod.template.spec?.volumes ?? []) {
    if (
      v.secret?.secretName &&
      !v.secret.optional &&
      !findObject(state, 'Secret', v.secret.secretName, ns)
    )
      return {
        type: 'mount',
        message: `MountVolume.SetUp failed for volume "${v.name}" : secret "${v.secret.secretName}" not found`,
      };
    if (
      v.configMap?.name &&
      !v.configMap.optional &&
      !findObject(state, 'ConfigMap', v.configMap.name, ns)
    )
      return {
        type: 'mount',
        message: `MountVolume.SetUp failed for volume "${v.name}" : configmap "${v.configMap.name}" not found`,
      };
  }
  const containers = [
    ...(pod.template.spec?.initContainers ?? []),
    ...(pod.template.spec?.containers ?? []),
  ];
  for (const c of containers) {
    for (const e of c.env ?? []) {
      const s = e.valueFrom?.secretKeyRef;
      if (s && !s.optional) {
        const secret = findObject(state, 'Secret', s.name, ns);
        if (!secret) return { type: 'config', message: `Error: secret "${s.name}" not found` };
        if (!(s.key in (secret.data ?? {})) && !(s.key in (secret.stringData ?? {})))
          return {
            type: 'config',
            message: `Error: couldn't find key ${s.key} in Secret ${ns}/${s.name}`,
          };
      }
      const m = e.valueFrom?.configMapKeyRef;
      if (m && !m.optional) {
        const cm = findObject(state, 'ConfigMap', m.name, ns);
        if (!cm) return { type: 'config', message: `Error: configmap "${m.name}" not found` };
        if (!(m.key in (cm.data ?? {})))
          return {
            type: 'config',
            message: `Error: couldn't find key ${m.key} in ConfigMap ${ns}/${m.name}`,
          };
      }
    }
    for (const from of c.envFrom ?? []) {
      if (
        from.configMapRef?.name &&
        !from.configMapRef.optional &&
        !findObject(state, 'ConfigMap', from.configMapRef.name, ns)
      )
        return {
          type: 'config',
          message: `Error: configmap "${from.configMapRef.name}" not found`,
        };
      if (
        from.secretRef?.name &&
        !from.secretRef.optional &&
        !findObject(state, 'Secret', from.secretRef.name, ns)
      )
        return { type: 'config', message: `Error: secret "${from.secretRef.name}" not found` };
    }
  }
  return null;
}

export function podView(state: ClusterState, pod: SimPod): PodView {
  const total = pod.template.spec?.containers?.length ?? 1;
  const base = { total, restarts: pod.restarts };
  if (pod.failed) return { ...base, phase: 'Failed', status: pod.failed.status, ready: 0 };
  if (pod.owner.kind === 'Job' && !state.jobs.some((j) => j.name === pod.owner.name))
    return { ...base, phase: 'Running', status: 'Terminating', ready: 0 };
  if (pod.deleting)
    return { ...base, phase: 'Running', status: pod.seed?.status ?? 'Terminating', ready: 0 };
  if (!pod.node) {
    const message = scheduleFailure(state, pod) ?? 'waiting to be scheduled';
    return {
      ...base,
      phase: 'Pending',
      status: 'Pending',
      ready: 0,
      reason: { type: 'schedule', message },
    };
  }
  const config = configProblem(state, pod);
  if (config) {
    const status = config.type === 'mount' ? 'ContainerCreating' : 'CreateContainerConfigError';
    return { ...base, phase: 'Pending', status, ready: 0, reason: config, waiting: status };
  }
  const owner = ownerWithTemplate(state, pod);
  if (owner) {
    const ownerRef = `${pod.owner.kind.toLowerCase()}/${pod.owner.name}`;
    for (const fault of state.scenario.faults) {
      const [k, n] = fault.object.split('/');
      if ((kindOf(k) ?? k) !== pod.owner.kind || n !== pod.owner.name) continue;
      if (!fault.path.startsWith('{.spec.template')) continue;
      if (faultResolvedOn(state, fault, owner)) continue;
      const look = appLook(state, pod, fault);
      if (!look) {
        // Running, but killed now and then: a probe that gives up too early.
        if (/startupProbe|livenessProbe/.test(fault.path))
          return {
            ...base,
            phase: 'Running',
            status: 'Running',
            ready: total,
            flapping: true,
            lastState: pod.restarts > 0 ? { reason: 'Error', exitCode: 137 } : undefined,
          };
        continue;
      }
      const phase = look.status.startsWith('Init:') ? 'Pending' : 'Running';
      return {
        ...base,
        phase,
        status: look.status,
        ready: look.ready ? total : 0,
        reason: { type: 'app', message: ownerRef },
        waiting: look.status === 'Running' ? undefined : look.status,
        lastState:
          look.status === 'CrashLoopBackOff'
            ? /limits\.memory/.test(fault.path)
              ? { reason: 'OOMKilled', exitCode: 137 }
              : { reason: 'Error', exitCode: 1 }
            : undefined,
      };
    }
  }
  return { ...base, phase: 'Running', status: 'Running', ready: total };
}

export const podReady = (state: ClusterState, pod: SimPod) => {
  const v = podView(state, pod);
  return v.phase === 'Running' && v.ready === v.total && v.status === 'Running';
};

// --- Controllers ------------------------------------------------------------

function newPod(
  state: ClusterState,
  owner: SimPod['owner'],
  namespace: string,
  template: PodTemplate,
  name?: string
): SimPod | null {
  const hash = owner.kind === 'Deployment' ? templateHash(state, template) : '';
  const quotaError = quotaBlocks(state, namespace, template);
  if (quotaError) return null;
  state.seq += 1;
  const podName =
    name ??
    (owner.kind === 'Deployment'
      ? `${owner.name}-${hash}-${suffix(`${namespace}/${owner.name}/${hash}/${state.seq}`, 5)}`
      : `${owner.name}-${suffix(`${namespace}/${owner.name}/${state.seq}`, 5)}`);
  const pod: SimPod = {
    name: podName,
    namespace,
    owner,
    template: clone(template),
    hash,
    node: null,
    restarts: 0,
    seq: state.seq,
    deleting: false,
    finalizers: [],
  };
  state.pods.push(pod);
  return pod;
}

/** Why a new pod would be forbidden by a ResourceQuota, or null. */
export function quotaBlocks(
  state: ClusterState,
  namespace: string,
  template: PodTemplate
): string | null {
  const quotas = state.objects.filter(
    (o) => o.kind === 'ResourceQuota' && nsOf(state, o) === namespace
  );
  for (const quota of quotas) {
    for (const [resource, hardText] of Object.entries<string>(quota.spec?.hard ?? {})) {
      const hard = parseQuantity(hardText);
      if (resource === 'pods') {
        const used = livePods(state).filter((p) => p.namespace === namespace).length;
        if (used + 1 > hard)
          return `exceeded quota: ${quota.metadata.name}, requested: pods=1, used: pods=${used}, limited: pods=${hardText}`;
        continue;
      }
      const need = podRequest(template, resource);
      if (need === null) return `failed quota: ${quota.metadata.name}: must specify ${resource}`;
      const used = livePods(state)
        .filter((p) => p.namespace === namespace)
        .reduce((sum, p) => sum + (podRequest(p.template, resource) ?? 0), 0);
      if (used + need > hard + 1e-9) {
        const fmt = resource.endsWith('cpu')
          ? formatCpu
          : (n: number) => `${Math.round(n / 1024 ** 2)}Mi`;
        return `exceeded quota: ${quota.metadata.name}, requested: ${resource}=${fmt(need)}, used: ${resource}=${fmt(used)}, limited: ${resource}=${hardText}`;
      }
    }
  }
  return null;
}

function recordRevision(state: ClusterState, key: string, template: PodTemplate) {
  const list = state.revisions[key] ?? [];
  const json = JSON.stringify(template);
  const max = list.reduce((m, r) => Math.max(m, r.revision), 0);
  const at = list.findIndex((r) => JSON.stringify(r.template) === json);
  if (at === list.length - 1 && at >= 0) return;
  if (at >= 0) list.splice(at, 1);
  list.push({ revision: max + 1, template: clone(template) });
  state.revisions[key] = list;
}

function reconcileDeployment(state: ClusterState, dep: KubeObject): boolean {
  const ns = nsOf(state, dep);
  const key = depKey(ns, dep.metadata.name);
  const before = JSON.stringify(state.pods);
  if (!dep.spec.paused || !state.rolled[key]) {
    if (JSON.stringify(state.rolled[key]) !== JSON.stringify(dep.spec.template)) {
      state.rolled[key] = clone(dep.spec.template);
    }
    recordRevision(state, key, state.rolled[key]);
  }
  const template = state.rolled[key];
  const hash = templateHash(state, template);
  const replicas = replicasOf(dep);
  const owner = { kind: 'Deployment' as const, name: dep.metadata.name };
  const mine = () =>
    state.pods.filter(
      (p) =>
        p.owner.kind === 'Deployment' &&
        p.owner.name === owner.name &&
        p.namespace === ns &&
        !p.deleting &&
        !p.failed
    );
  for (let round = 0; round < 40; round++) {
    const live = mine();
    const fresh = live.filter((p) => p.hash === hash);
    const old = live.filter((p) => p.hash !== hash);
    let changed = false;
    if (old.length === 0) {
      if (fresh.length < replicas) {
        changed = !!newPod(state, owner, ns, template);
      } else if (fresh.length > replicas) {
        const drop = [...fresh].sort(
          (a, b) => Number(podReady(state, a)) - Number(podReady(state, b)) || b.seq - a.seq
        )[0];
        removePod(state, drop);
        changed = true;
      }
    } else {
      const surge = Math.max(1, Math.ceil(replicas * 0.25));
      const maxUnavailable = Math.floor(replicas * 0.25);
      if (fresh.length < replicas && live.length < replicas + surge) {
        changed = !!newPod(state, owner, ns, template);
      }
      if (!changed) {
        const readyFresh = fresh.filter((p) => podReady(state, p)).length;
        const notReadyOld = old.filter((p) => !podReady(state, p));
        if (notReadyOld.length) {
          removePod(state, notReadyOld[0]);
          changed = true;
        } else {
          const available = readyFresh + old.length;
          if (available - 1 >= replicas - maxUnavailable && old.length) {
            const drop = [...old].sort((a, b) => a.seq - b.seq)[0];
            removePod(state, drop);
            changed = true;
          }
        }
      }
    }
    schedule(state);
    if (!changed) break;
  }
  return before !== JSON.stringify(state.pods);
}

function reconcileStatefulSet(state: ClusterState, sts: KubeObject): boolean {
  const ns = nsOf(state, sts);
  const replicas = replicasOf(sts);
  const template = sts.spec.template;
  const owner = { kind: 'StatefulSet' as const, name: sts.metadata.name };
  let changed = false;
  for (let i = 0; i < replicas; i++) {
    const name = `${owner.name}-${i}`;
    const existing = state.pods.find((p) => p.name === name && p.namespace === ns);
    if (
      existing &&
      !existing.deleting &&
      JSON.stringify(existing.template) !== JSON.stringify(template)
    ) {
      state.pods = state.pods.filter((p) => p !== existing);
      changed = true;
    }
    if (!state.pods.some((p) => p.name === name && p.namespace === ns)) {
      changed = !!newPod(state, owner, ns, template, name) || changed;
    }
  }
  const extra = state.pods.filter(
    (p) =>
      p.owner.kind === 'StatefulSet' &&
      p.owner.name === owner.name &&
      p.namespace === ns &&
      Number(p.name.slice(owner.name.length + 1)) >= replicas
  );
  for (const pod of extra) {
    if (pod.deleting) continue;
    removePod(state, pod);
    changed = true;
  }
  return changed;
}

/** Deletes a pod; one with finalizers stays, Terminating, until they are removed. */
export function removePod(state: ClusterState, pod: SimPod) {
  if (pod.finalizers.length) pod.deleting = true;
  else state.pods = state.pods.filter((p) => p !== pod);
}

function jobTemplate(cron: KubeObject): PodTemplate {
  return clone(cron.spec.jobTemplate.spec.template);
}

function reconcileJobs(state: ClusterState): boolean {
  let changed = false;
  for (const job of state.jobs) {
    const has = state.pods.some(
      (p) =>
        p.owner.kind === 'Job' &&
        p.owner.name === job.name &&
        p.namespace === job.namespace &&
        !p.deleting
    );
    if (!has) {
      newPod(state, { kind: 'Job', name: job.name }, job.namespace, job.template);
      changed = true;
    }
  }
  return changed;
}

/** One minute passes: CronJobs start their Jobs. */
export function tick(state: ClusterState) {
  state.minute += 1;
  for (const cron of state.objects.filter((o) => o.kind === 'CronJob')) {
    if (cron.spec.suspend) continue;
    const ns = nsOf(state, cron);
    const active = state.jobs.filter((j) => j.cronJob === cron.metadata.name && j.namespace === ns);
    const policy = cron.spec.concurrencyPolicy ?? 'Allow';
    if (policy === 'Forbid' && active.length > 0) continue;
    if (policy === 'Replace') state.jobs = state.jobs.filter((j) => !active.includes(j));
    if (active.length >= 30) continue;
    const last = state.jobs
      .filter((j) => j.cronJob === cron.metadata.name)
      .map((j) => Number(j.name.slice(cron.metadata.name.length + 1)))
      .filter(Number.isFinite);
    const n = last.length ? Math.max(...last) + 1 : 29977733 + state.minute;
    const template = jobTemplate(cron);
    state.jobs.push({
      name: `${cron.metadata.name}-${n}`,
      namespace: ns,
      cronJob: cron.metadata.name,
      template,
      labels: { ...(cron.spec.jobTemplate.metadata?.labels ?? {}) },
    });
  }
  for (const pod of state.pods) {
    const v = podView(state, pod);
    if (v.status === 'CrashLoopBackOff' || v.flapping) pod.restarts += 1;
  }
}

function schedule(state: ClusterState) {
  for (const pod of state.pods) {
    if (pod.node || pod.deleting || pod.failed) continue;
    if (pvcProblem(state, pod)) continue;
    const pick = pickNode(state, pod);
    if (pick.node) pod.node = pick.node;
  }
}

/** Runs the controllers until nothing changes. */
export function reconcile(state: ClusterState) {
  for (let round = 0; round < 10; round++) {
    let changed = false;
    // Finalizers gone: the object is deleted.
    const gone = state.pods.filter((p) => p.deleting && p.finalizers.length === 0);
    if (gone.length) {
      state.pods = state.pods.filter((p) => !gone.includes(p));
      changed = true;
    }
    // A default StorageClass is given to claims without one (Kubernetes 1.28+).
    const def = state.objects.find(
      (o) =>
        o.kind === 'StorageClass' &&
        o.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true'
    );
    for (const pvc of state.objects.filter((o) => o.kind === 'PersistentVolumeClaim')) {
      if (def && pvc.spec && !pvc.spec.storageClassName) {
        pvc.spec.storageClassName = def.metadata.name;
        changed = true;
      }
    }
    // Pods whose owner is gone.
    const owners = new Set(
      state.objects
        .filter((o) => o.kind === 'Deployment' || o.kind === 'StatefulSet')
        .map((o) => `${o.kind}/${nsOf(state, o)}/${o.metadata.name}`)
    );
    for (const j of state.jobs) owners.add(`Job/${j.namespace}/${j.name}`);
    const orphans = state.pods.filter(
      (p) => !owners.has(`${p.owner.kind}/${p.namespace}/${p.owner.name}`)
    );
    if (orphans.length) {
      state.pods = state.pods.filter((p) => !orphans.includes(p));
      changed = true;
    }
    for (const obj of state.objects) {
      if (obj.kind === 'Deployment') changed = reconcileDeployment(state, obj) || changed;
      if (obj.kind === 'StatefulSet') changed = reconcileStatefulSet(state, obj) || changed;
    }
    changed = reconcileJobs(state) || changed;
    schedule(state);
    if (!changed) break;
  }
}

// --- Object views (objects with the status kubectl shows) -----------------

const BASE_TIME = '2027-01-18T07:00:00Z';

export function nodeIp(state: ClusterState, name: string): string {
  const at = state.nodes.findIndex((n) => n.metadata.name === name);
  return `172.18.0.${at + 3}`;
}

export function podIp(state: ClusterState, pod: SimPod): string {
  if (!pod.node) return '';
  const at = state.nodes.findIndex((n) => n.metadata.name === pod.node);
  return `10.42.${at}.${((pod.seq * 7) % 200) + 10}`;
}

export function podObject(state: ClusterState, pod: SimPod): KubeObject {
  const view = podView(state, pod);
  const labels = { ...(pod.template.metadata?.labels ?? {}) };
  if (pod.owner.kind === 'Deployment') labels['pod-template-hash'] = pod.hash;
  if (pod.owner.kind === 'StatefulSet') labels['statefulset.kubernetes.io/pod-name'] = pod.name;
  if (pod.owner.kind === 'Job') labels['job-name'] = pod.owner.name;
  const ownerKind = pod.owner.kind === 'Deployment' ? 'ReplicaSet' : pod.owner.kind;
  const ownerName =
    pod.owner.kind === 'Deployment' ? `${pod.owner.name}-${pod.hash}` : pod.owner.name;
  const metadata: Json = {
    name: pod.name,
    namespace: pod.namespace,
    labels,
    ownerReferences: [
      {
        apiVersion: pod.owner.kind === 'Job' ? 'batch/v1' : 'apps/v1',
        kind: ownerKind,
        name: ownerName,
        controller: true,
      },
    ],
  };
  if (pod.template.metadata?.annotations)
    metadata.annotations = { ...pod.template.metadata.annotations };
  if (pod.finalizers.length) metadata.finalizers = [...pod.finalizers];
  if (pod.deleting) metadata.deletionTimestamp = BASE_TIME;
  const ready = view.ready === view.total && view.status === 'Running';
  const containers = pod.template.spec?.containers ?? [];
  return {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata,
    spec: { ...clone(pod.template.spec), ...(pod.node ? { nodeName: pod.node } : {}) },
    status: {
      phase: view.phase,
      conditions: [
        { type: 'PodScheduled', status: pod.node ? 'True' : 'False' },
        { type: 'Ready', status: ready ? 'True' : 'False' },
      ],
      ...(pod.node ? { hostIP: nodeIp(state, pod.node), podIP: podIp(state, pod) } : {}),
      containerStatuses: pod.node
        ? containers.map((c: Json) => ({
            name: c.name,
            image: c.image,
            ready,
            restartCount: view.restarts,
            state: view.waiting
              ? { waiting: { reason: view.waiting } }
              : { running: { startedAt: BASE_TIME } },
          }))
        : undefined,
      ...(pod.failed ? { reason: pod.failed.status } : {}),
    },
  };
}

function podsOf(state: ClusterState, kind: SimPod['owner']['kind'], name: string, ns: string) {
  return state.pods.filter(
    (p) => p.owner.kind === kind && p.owner.name === name && p.namespace === ns && !p.failed
  );
}

function deploymentStatus(state: ClusterState, dep: KubeObject): Json {
  const ns = nsOf(state, dep);
  const key = depKey(ns, dep.metadata.name);
  const pods = podsOf(state, 'Deployment', dep.metadata.name, ns).filter((p) => !p.deleting);
  const hash = templateHash(state, dep.spec.template);
  const ready = pods.filter((p) => podReady(state, p)).length;
  const updated = pods.filter((p) => p.hash === hash).length;
  const replicas = dep.spec.replicas ?? 1;
  const status: Json = { observedGeneration: 1, replicas: pods.length };
  if (updated) status.updatedReplicas = updated;
  if (ready) {
    status.readyReplicas = ready;
    status.availableReplicas = ready;
  }
  if (replicas - ready > 0) status.unavailableReplicas = replicas - ready;
  const rolledOut = ready >= replicas && updated >= replicas && pods.length === replicas;
  status.conditions = [
    {
      type: 'Available',
      status: ready >= replicas - Math.floor(replicas * 0.25) ? 'True' : 'False',
      reason:
        ready >= replicas - Math.floor(replicas * 0.25)
          ? 'MinimumReplicasAvailable'
          : 'MinimumReplicasUnavailable',
    },
    {
      type: 'Progressing',
      status: dep.spec.paused ? 'Unknown' : 'True',
      reason: dep.spec.paused
        ? 'DeploymentPaused'
        : rolledOut
          ? 'NewReplicaSetAvailable'
          : 'ReplicaSetUpdated',
    },
  ];
  const quota =
    pods.length < replicas ? quotaBlocks(state, ns, state.rolled[key] ?? dep.spec.template) : null;
  if (quota)
    status.conditions.push({ type: 'ReplicaFailure', status: 'True', reason: 'FailedCreate' });
  return status;
}

function statefulSetStatus(state: ClusterState, sts: KubeObject): Json {
  const ns = nsOf(state, sts);
  const pods = podsOf(state, 'StatefulSet', sts.metadata.name, ns);
  const ready = pods.filter((p) => podReady(state, p)).length;
  const status: Json = {
    replicas: pods.length,
    currentReplicas: pods.length,
    updatedReplicas: pods.length,
  };
  if (ready) {
    status.readyReplicas = ready;
    status.availableReplicas = ready;
  }
  return status;
}

export function hpaStatus(state: ClusterState, hpa: KubeObject): Json {
  const ns = nsOf(state, hpa);
  const target = findObject(
    state,
    hpa.spec.scaleTargetRef?.kind ?? 'Deployment',
    hpa.spec.scaleTargetRef?.name ?? '',
    ns
  );
  const containers = target?.spec?.template?.spec?.containers ?? [];
  // Utilization is measured on the running pods, so their requests count.
  const pods = target
    ? state.pods.filter(
        (p) =>
          p.owner.name === target.metadata.name && p.namespace === ns && !p.deleting && !p.failed
      )
    : [];
  const hasRequests =
    pods.length > 0 &&
    pods.every((p) =>
      (p.template.spec?.containers ?? []).every((c: Json) => c.resources?.requests?.cpu)
    );
  const replicas = target ? (target.spec.replicas ?? 1) : 0;
  return {
    currentReplicas: replicas,
    desiredReplicas: Math.max(hpa.spec.minReplicas ?? 1, replicas),
    currentMetrics: hasRequests
      ? [
          {
            type: 'Resource',
            resource: { name: 'cpu', current: { averageUtilization: 2, averageValue: '2m' } },
          },
        ]
      : [{ type: '' }],
    conditions: [
      {
        type: 'AbleToScale',
        status: 'True',
        reason: hasRequests ? 'ReadyForNewScale' : 'SucceededGetScale',
      },
      hasRequests
        ? {
            type: 'ScalingActive',
            status: 'True',
            reason: 'ValidMetricFound',
            message:
              'the HPA was able to successfully calculate a replica count from cpu resource utilization (percentage of request)',
          }
        : {
            type: 'ScalingActive',
            status: 'False',
            reason: 'FailedGetResourceMetric',
            message: `the HPA was unable to compute the replica count: failed to get cpu utilization: missing request for cpu in container ${containers[0]?.name ?? 'app'} of Pod ${firstPodName(state, target)}`,
          },
    ],
  };
}

function firstPodName(state: ClusterState, target: KubeObject | undefined): string {
  if (!target) return '';
  return (
    podsOf(state, 'Deployment', target.metadata.name, nsOf(state, target))[0]?.name ??
    target.metadata.name
  );
}

function labelsOfPod(pod: SimPod): Record<string, string> {
  return pod.template.metadata?.labels ?? {};
}

export function pdbStatus(state: ClusterState, pdb: KubeObject): Json {
  const ns = nsOf(state, pdb);
  const sel = pdb.spec.selector?.matchLabels;
  const pods = livePods(state).filter(
    (p) => p.namespace === ns && selectorMatches(labelsOfPod(p), sel)
  );
  const healthy = pods.filter((p) => podReady(state, p)).length;
  const owners = new Set(pods.map((p) => `${p.owner.kind}/${p.owner.name}`));
  let expected = 0;
  for (const o of owners) {
    const [kind, name] = o.split('/');
    expected += findObject(state, kind, name, ns)?.spec?.replicas ?? 0;
  }
  if (!expected) expected = pods.length;
  const amount = (v: Json) =>
    typeof v === 'string' && v.endsWith('%')
      ? Math.ceil((expected * parseFloat(v)) / 100)
      : Number(v);
  let desired = expected;
  if (pdb.spec.minAvailable !== undefined && pdb.spec.minAvailable !== null)
    desired = amount(pdb.spec.minAvailable);
  else if (pdb.spec.maxUnavailable !== undefined && pdb.spec.maxUnavailable !== null)
    desired = expected - amount(pdb.spec.maxUnavailable);
  return {
    currentHealthy: healthy,
    desiredHealthy: desired,
    disruptionsAllowed: Math.max(0, healthy - desired),
    expectedPods: expected,
  };
}

function quotaStatus(state: ClusterState, quota: KubeObject): Json {
  const ns = nsOf(state, quota);
  const used: Record<string, string> = {};
  for (const resource of Object.keys(quota.spec?.hard ?? {})) {
    if (resource === 'pods') {
      used.pods = String(livePods(state).filter((p) => p.namespace === ns).length);
      continue;
    }
    const total = livePods(state)
      .filter((p) => p.namespace === ns)
      .reduce((sum, p) => sum + (podRequest(p.template, resource) ?? 0), 0);
    used[resource] = resource.endsWith('cpu')
      ? formatCpu(total)
      : `${Math.round(total / 1024 ** 2)}Mi`;
  }
  return { hard: { ...(quota.spec?.hard ?? {}) }, used };
}

function cronStatus(state: ClusterState, cron: KubeObject): Json {
  const ns = nsOf(state, cron);
  const active = state.jobs.filter((j) => j.cronJob === cron.metadata.name && j.namespace === ns);
  return active.length
    ? {
        active: active.map((j) => ({
          apiVersion: 'batch/v1',
          kind: 'Job',
          name: j.name,
          namespace: ns,
        })),
        lastScheduleTime: BASE_TIME,
      }
    : { lastScheduleTime: BASE_TIME };
}

export function serviceIp(state: ClusterState, svc: KubeObject): string {
  if (svc.spec?.clusterIP) return svc.spec.clusterIP;
  const at = state.objects.filter((o) => o.kind === 'Service').indexOf(svc);
  return `10.43.${(at * 37 + 120) % 250}.${(at * 53 + 81) % 250}`;
}

function resolveTargetPort(state: ClusterState, port: Json, pods: SimPod[]): number | string {
  const target = port.targetPort ?? port.port;
  if (typeof target === 'number' || /^\d+$/.test(String(target))) return Number(target);
  for (const pod of pods) {
    for (const c of pod.template.spec?.containers ?? []) {
      const found = (c.ports ?? []).find((p: Json) => p.name === target);
      if (found) return found.containerPort;
    }
  }
  return target;
}

export function serviceEndpoints(
  state: ClusterState,
  svc: KubeObject
): { pod: SimPod; ready: boolean }[] {
  const ns = nsOf(state, svc);
  const sel = svc.spec?.selector;
  return state.pods
    .filter(
      (p) =>
        p.namespace === ns &&
        p.node &&
        !p.failed &&
        !p.deleting &&
        selectorMatches(labelsOfPod(p), sel)
    )
    .filter((p) => {
      const v = podView(state, p);
      return v.phase === 'Running' && !v.waiting?.startsWith('Init');
    })
    .map((pod) => ({ pod, ready: podReady(state, pod) }));
}

export function endpointSlice(state: ClusterState, svc: KubeObject): KubeObject {
  const ns = nsOf(state, svc);
  const endpoints = serviceEndpoints(state, svc);
  const slice: KubeObject = {
    apiVersion: 'discovery.k8s.io/v1',
    kind: 'EndpointSlice',
    addressType: 'IPv4',
    metadata: {
      name: `${svc.metadata.name}-${suffix(`slice/${ns}/${svc.metadata.name}`, 5)}`,
      namespace: ns,
      labels: {
        'kubernetes.io/service-name': svc.metadata.name,
        'endpointslice.kubernetes.io/managed-by': 'endpointslice-controller.k8s.io',
      },
    },
    endpoints: endpoints.length
      ? endpoints.map(({ pod, ready }) => ({
          addresses: [podIp(state, pod)],
          conditions: { ready, serving: ready, terminating: false },
          nodeName: pod.node,
          targetRef: { kind: 'Pod', name: pod.name, namespace: ns },
        }))
      : null,
  };
  if (endpoints.length) {
    slice.ports = (svc.spec?.ports ?? []).map((p: Json) => ({
      name: p.name ?? '',
      port: resolveTargetPort(
        state,
        p,
        endpoints.map((e) => e.pod)
      ),
      protocol: p.protocol ?? 'TCP',
    }));
  } else {
    slice.ports = null;
  }
  return slice;
}

function nodeObject(state: ClusterState, node: KubeObject): KubeObject {
  const copy = clone(node);
  copy.status = {
    ...(copy.status ?? {}),
    conditions: [{ type: 'Ready', status: 'True', reason: 'KubeletReady' }],
    addresses: [{ type: 'InternalIP', address: nodeIp(state, node.metadata.name) }],
    nodeInfo: { kubeletVersion: 'v1.33.4+k3s1' },
  };
  return copy;
}

/** An object as kubectl get shows it: stored fields plus status. */
export function withStatus(state: ClusterState, obj: KubeObject): KubeObject {
  const copy = clone(obj);
  if (!CLUSTER_SCOPED.has(obj.kind)) copy.metadata.namespace = nsOf(state, obj);
  switch (obj.kind) {
    case 'Deployment':
      for (const c of copy.spec?.template?.spec?.containers ?? []) c.resources = c.resources ?? {};
      copy.status = deploymentStatus(state, obj);
      break;
    case 'StatefulSet':
      copy.status = statefulSetStatus(state, obj);
      break;
    case 'HorizontalPodAutoscaler':
      copy.status = hpaStatus(state, obj);
      break;
    case 'PodDisruptionBudget':
      copy.status = pdbStatus(state, obj);
      break;
    case 'ResourceQuota':
      copy.status = quotaStatus(state, obj);
      break;
    case 'CronJob':
      copy.status = cronStatus(state, obj);
      break;
    case 'PersistentVolumeClaim': {
      const phase = pvcPhase(state, obj);
      copy.status =
        phase === 'Bound'
          ? {
              phase,
              accessModes: obj.spec?.accessModes,
              capacity: { storage: obj.spec?.resources?.requests?.storage },
            }
          : { phase };
      if (phase === 'Bound')
        copy.spec = {
          ...copy.spec,
          volumeName: `pvc-${suffix(`pv/${obj.metadata.name}/${obj.spec?.storageClassName}`, 8)}`,
        };
      break;
    }
    case 'Service':
      copy.spec = {
        ...copy.spec,
        clusterIP: serviceIp(state, obj),
        type: obj.spec?.type ?? 'ClusterIP',
      };
      break;
    case 'Node':
      return nodeObject(state, obj);
  }
  return copy;
}

export function viewObject(
  state: ClusterState,
  kind: string,
  name: string,
  ns: string
): KubeObject | undefined {
  return listObjects(state, kind, ns).find((o) => o.metadata.name === name);
}

/** Every object of a kind in a namespace ('' for all namespaces), with status, by name like etcd. */
export function listObjects(state: ClusterState, kind: string, ns: string): KubeObject[] {
  return unsortedObjects(state, kind, ns).sort(
    (a, b) =>
      (a.metadata.namespace ?? '').localeCompare(b.metadata.namespace ?? '') ||
      a.metadata.name.localeCompare(b.metadata.name)
  );
}

function unsortedObjects(state: ClusterState, kind: string, ns: string): KubeObject[] {
  const inNs = (o: { namespace?: string }) => !ns || o.namespace === ns;
  switch (kind) {
    case 'Pod':
      return state.pods.filter((p) => inNs(p)).map((p) => podObject(state, p));
    case 'Node':
      return state.nodes.map((n) => nodeObject(state, n));
    case 'ReplicaSet':
      return replicaSets(state).filter((o) => inNs(o.metadata));
    case 'EndpointSlice':
      return state.objects
        .filter((o) => o.kind === 'Service' && (!ns || nsOf(state, o) === ns) && o.spec?.selector)
        .map((s) => endpointSlice(state, s));
    case 'Endpoints':
      return state.objects
        .filter((o) => o.kind === 'Service' && (!ns || nsOf(state, o) === ns))
        .map((s) => ({
          apiVersion: 'v1',
          kind: 'Endpoints',
          metadata: { name: s.metadata.name, namespace: nsOf(state, s) },
          subsets: serviceEndpoints(state, s)
            .filter((e) => e.ready)
            .map((e) => ({ addresses: [{ ip: podIp(state, e.pod) }] })),
        }));
    case 'Job':
      return state.jobs
        .filter((j) => inNs(j))
        .map((j) => ({
          apiVersion: 'batch/v1',
          kind: 'Job',
          metadata: { name: j.name, namespace: j.namespace, labels: { ...j.labels } },
          spec: { template: clone(j.template) },
          status: { active: 1, ready: 1 },
        }));
    case 'Namespace': {
      const names = new Set(['default', 'kube-system', state.scenario.namespace]);
      for (const o of state.objects) if (!CLUSTER_SCOPED.has(o.kind)) names.add(nsOf(state, o));
      return [...names].sort().map((name) => ({
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: { name },
        status: { phase: 'Active' },
      }));
    }
    default:
      return state.objects
        .filter(
          (o) => o.kind === kind && (CLUSTER_SCOPED.has(kind) || !ns || nsOf(state, o) === ns)
        )
        .map((o) => withStatus(state, o));
  }
}

export function replicaSets(state: ClusterState): KubeObject[] {
  const out: KubeObject[] = [];
  for (const dep of state.objects.filter((o) => o.kind === 'Deployment')) {
    const ns = nsOf(state, dep);
    const key = depKey(ns, dep.metadata.name);
    const current = templateHash(state, state.rolled[key] ?? dep.spec.template);
    const revs = state.revisions[key] ?? [];
    const hashes = new Set<string>([current]);
    for (const r of revs) hashes.add(templateHash(state, r.template));
    for (const hash of hashes) {
      const rev = revs.find((r) => templateHash(state, r.template) === hash);
      const pods = podsOf(state, 'Deployment', dep.metadata.name, ns).filter(
        (p) => p.hash === hash && !p.deleting
      );
      const desired = hash === current ? (dep.spec.replicas ?? 1) : pods.length;
      const ready = pods.filter((p) => podReady(state, p)).length;
      out.push({
        apiVersion: 'apps/v1',
        kind: 'ReplicaSet',
        metadata: {
          name: `${dep.metadata.name}-${hash}`,
          namespace: ns,
          labels: {
            ...(rev?.template.metadata?.labels ?? dep.spec.template.metadata?.labels ?? {}),
            'pod-template-hash': hash,
          },
          annotations: { 'deployment.kubernetes.io/revision': String(rev?.revision ?? 1) },
          ownerReferences: [{ kind: 'Deployment', name: dep.metadata.name }],
        },
        spec: { replicas: desired, template: clone(rev?.template ?? dep.spec.template) },
        status: {
          replicas: pods.length,
          readyReplicas: ready || undefined,
          availableReplicas: ready || undefined,
        },
      });
    }
  }
  return out;
}
