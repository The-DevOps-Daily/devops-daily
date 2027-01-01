// What kubectl prints for the browser cluster: tables, describe, events and
// logs. Recorded output from the real cluster is chosen in kubectl.ts; this
// file is the fallback that follows the state.

import type { ClusterState, Json, KubeObject, SimPod } from './types';
import {
  CLUSTER_SCOPED,
  endpointSlice,
  findObject,
  nodeIp,
  nsOf,
  podIp,
  podView,
  pvcPhase,
  quotaBlocks,
  serviceEndpoints,
  serviceIp,
  templateHash,
} from './cluster';
import { jsonpath, suffix, toYaml } from './util';

export function table(header: string[], rows: string[][]): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]) =>
    cells
      .map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i] + 3)))
      .join('')
      .trimEnd();
  return [line(header), ...rows.map(line)].join('\n');
}

function age(state: ClusterState, seq?: number): string {
  if (seq === undefined) return '14m';
  return seq > state.bootSeq ? `${Math.max(2, (state.seq - seq) * 3 + 2)}s` : '3m12s';
}

const sel = (labels?: Record<string, string>) =>
  labels && Object.keys(labels).length
    ? Object.entries(labels)
        .map(([k, v]) => `${k}=${v}`)
        .join(',')
    : '<none>';

export function podFor(state: ClusterState, obj: KubeObject): SimPod | undefined {
  return state.pods.find(
    (p) => p.name === obj.metadata.name && p.namespace === obj.metadata.namespace
  );
}

function restartsText(n: number) {
  return n > 0 ? `${n} (${20 + n * 7}s ago)` : '0';
}

// --- Tables ---------------------------------------------------------------

export function formatTable(
  state: ClusterState,
  kind: string,
  objects: KubeObject[],
  opts: {
    wide?: boolean;
    showLabels?: boolean;
    allNs?: boolean;
    noHeaders?: boolean;
    prefix?: boolean;
  }
): string {
  let header: string[] = [];
  let rows: string[][] = [];
  const name = (o: KubeObject) =>
    opts.prefix
      ? `${kind.toLowerCase()}${kind === 'Deployment' || kind === 'ReplicaSet' || kind === 'StatefulSet' ? '.apps' : kind === 'CronJob' || kind === 'Job' ? '.batch' : kind === 'HorizontalPodAutoscaler' ? '.autoscaling' : ''}/${o.metadata.name}`
      : o.metadata.name;
  switch (kind) {
    case 'Pod':
      header = ['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'];
      if (opts.wide) header.push('IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES');
      rows = objects.map((o) => {
        const pod = podFor(state, o)!;
        const v = podView(state, pod);
        const row = [
          name(o),
          `${v.ready}/${v.total}`,
          v.status,
          restartsText(v.restarts),
          age(state, pod.seq),
        ];
        if (opts.wide)
          row.push(
            pod.node ? podIp(state, pod) : '<none>',
            pod.node ?? '<none>',
            '<none>',
            '<none>'
          );
        return row;
      });
      break;
    case 'Deployment':
      header = ['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'];
      if (opts.wide) header.push('CONTAINERS', 'IMAGES', 'SELECTOR');
      rows = objects.map((o) => {
        const s = o.status ?? {};
        const row = [
          name(o),
          `${s.readyReplicas ?? 0}/${o.spec.replicas ?? 1}`,
          String(s.updatedReplicas ?? 0),
          String(s.availableReplicas ?? 0),
          age(state),
        ];
        const cs = o.spec.template.spec.containers ?? [];
        if (opts.wide)
          row.push(
            cs.map((c: Json) => c.name).join(','),
            cs.map((c: Json) => c.image).join(','),
            sel(o.spec.selector?.matchLabels)
          );
        return row;
      });
      break;
    case 'ReplicaSet':
      header = ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'];
      rows = objects.map((o) => [
        name(o),
        String(o.spec.replicas),
        String(o.status.replicas ?? 0),
        String(o.status.readyReplicas ?? 0),
        age(state),
      ]);
      break;
    case 'StatefulSet':
      header = ['NAME', 'READY', 'AGE'];
      rows = objects.map((o) => [
        name(o),
        `${o.status.readyReplicas ?? 0}/${o.spec.replicas ?? 1}`,
        age(state),
      ]);
      break;
    case 'Service':
      header = ['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'];
      if (opts.wide) header.push('SELECTOR');
      rows = objects.map((o) => {
        const ports = (o.spec.ports ?? [])
          .map(
            (p: Json) =>
              `${p.port}${p.nodePort || o.spec.type === 'NodePort' ? `:${p.nodePort ?? 30000 + (p.port % 2000)}` : ''}/${p.protocol ?? 'TCP'}`
          )
          .join(',');
        const row = [
          name(o),
          o.spec.type ?? 'ClusterIP',
          o.spec.clusterIP,
          o.spec.type === 'LoadBalancer' ? '<pending>' : '<none>',
          ports || '<none>',
          age(state),
        ];
        if (opts.wide) row.push(sel(o.spec.selector));
        return row;
      });
      break;
    case 'EndpointSlice':
      header = ['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'];
      rows = objects.map((o) => [
        name(o),
        'IPv4',
        o.ports ? o.ports.map((p: Json) => p.port).join(',') : '<unset>',
        o.endpoints ? o.endpoints.map((e: Json) => e.addresses[0]).join(',') : '<unset>',
        age(state),
      ]);
      break;
    case 'Endpoints':
      header = ['NAME', 'ENDPOINTS', 'AGE'];
      rows = objects.map((o) => {
        const svc = findObject(state, 'Service', o.metadata.name, o.metadata.namespace ?? '');
        const slice = svc ? endpointSlice(state, svc) : null;
        const ready = (slice?.endpoints ?? []).filter((e: Json) => e.conditions.ready);
        const port = slice?.ports?.[0]?.port;
        return [
          name(o),
          ready.length ? ready.map((e: Json) => `${e.addresses[0]}:${port}`).join(',') : '<none>',
          age(state),
        ];
      });
      break;
    case 'ConfigMap':
      header = ['NAME', 'DATA', 'AGE'];
      rows = objects.map((o) => [name(o), String(Object.keys(o.data ?? {}).length), age(state)]);
      break;
    case 'Secret':
      header = ['NAME', 'TYPE', 'DATA', 'AGE'];
      rows = objects.map((o) => [
        name(o),
        o.type ?? 'Opaque',
        String(Object.keys({ ...(o.data ?? {}), ...(o.stringData ?? {}) }).length),
        age(state),
      ]);
      break;
    case 'ServiceAccount':
      header = ['NAME', 'SECRETS', 'AGE'];
      rows = objects.map((o) => [name(o), '0', age(state)]);
      break;
    case 'Role':
    case 'ClusterRole':
      header = ['NAME', 'CREATED AT'];
      rows = objects.map((o) => [name(o), '2027-01-18T07:00:00Z']);
      break;
    case 'RoleBinding':
    case 'ClusterRoleBinding':
      header = ['NAME', 'ROLE', 'AGE'];
      rows = objects.map((o) => [name(o), `${o.roleRef?.kind}/${o.roleRef?.name}`, age(state)]);
      break;
    case 'Node':
      header = ['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'];
      if (opts.wide) header.push('INTERNAL-IP');
      rows = objects.map((o) => {
        const row = [
          name(o),
          o.spec?.unschedulable ? 'Ready,SchedulingDisabled' : 'Ready',
          o.metadata.labels?.['node-role.kubernetes.io/control-plane'] !== undefined
            ? 'control-plane'
            : '<none>',
          '21m',
          'v1.33.4+k3s1',
        ];
        if (opts.wide) row.push(nodeIp(state, o.metadata.name));
        return row;
      });
      break;
    case 'PersistentVolumeClaim':
      header = [
        'NAME',
        'STATUS',
        'VOLUME',
        'CAPACITY',
        'ACCESS MODES',
        'STORAGECLASS',
        'VOLUMEATTRIBUTESCLASS',
        'AGE',
      ];
      rows = objects.map((o) => {
        const bound = o.status.phase === 'Bound';
        return [
          name(o),
          o.status.phase,
          bound ? o.spec.volumeName : '',
          bound ? (o.spec.resources?.requests?.storage ?? '') : '',
          bound ? 'RWO' : '',
          o.spec.storageClassName ?? '',
          '<unset>',
          age(state),
        ];
      });
      break;
    case 'StorageClass':
      header = [
        'NAME',
        'PROVISIONER',
        'RECLAIMPOLICY',
        'VOLUMEBINDINGMODE',
        'ALLOWVOLUMEEXPANSION',
        'AGE',
      ];
      rows = objects.map((o) => [
        `${name(o)}${o.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true' ? ' (default)' : ''}`,
        o.provisioner ?? '',
        o.reclaimPolicy ?? 'Delete',
        o.volumeBindingMode ?? 'Immediate',
        String(o.allowVolumeExpansion ?? false),
        age(state),
      ]);
      break;
    case 'Ingress':
      header = ['NAME', 'CLASS', 'HOSTS', 'ADDRESS', 'PORTS', 'AGE'];
      rows = objects.map((o) => [
        name(o),
        o.spec.ingressClassName ?? '<none>',
        (o.spec.rules ?? []).map((r: Json) => r.host ?? '*').join(','),
        '172.18.0.3',
        '80',
        age(state),
      ]);
      break;
    case 'NetworkPolicy':
      header = ['NAME', 'POD-SELECTOR', 'AGE'];
      rows = objects.map((o) => [name(o), sel(o.spec.podSelector?.matchLabels), age(state)]);
      break;
    case 'HorizontalPodAutoscaler':
      header = ['NAME', 'REFERENCE', 'TARGETS', 'MINPODS', 'MAXPODS', 'REPLICAS', 'AGE'];
      rows = objects.map((o) => {
        const active =
          o.status.conditions.find((c: Json) => c.type === 'ScalingActive')?.status === 'True';
        const target = o.spec.metrics?.[0]?.resource?.target?.averageUtilization ?? 80;
        return [
          name(o),
          `${o.spec.scaleTargetRef.kind}/${o.spec.scaleTargetRef.name}`,
          `cpu: ${active ? '2%' : '<unknown>'}/${target}%`,
          String(o.spec.minReplicas ?? 1),
          String(o.spec.maxReplicas),
          String(o.status.currentReplicas),
          age(state),
        ];
      });
      break;
    case 'PodDisruptionBudget':
      header = ['NAME', 'MIN AVAILABLE', 'MAX UNAVAILABLE', 'ALLOWED DISRUPTIONS', 'AGE'];
      rows = objects.map((o) => [
        name(o),
        o.spec.minAvailable === undefined ? 'N/A' : String(o.spec.minAvailable),
        o.spec.maxUnavailable === undefined ? 'N/A' : String(o.spec.maxUnavailable),
        String(o.status.disruptionsAllowed),
        age(state),
      ]);
      break;
    case 'ResourceQuota':
      header = ['NAME', 'REQUEST', 'LIMIT', 'AGE'];
      rows = objects.map((o) => {
        const parts = (prefix: (k: string) => boolean) =>
          Object.keys(o.status.hard)
            .filter(prefix)
            .map((k) => `${k}: ${o.status.used[k]}/${o.status.hard[k]}`)
            .join(', ');
        return [
          name(o),
          parts((k) => !k.startsWith('limits.')),
          parts((k) => k.startsWith('limits.')),
          age(state),
        ];
      });
      break;
    case 'CronJob':
      header = ['NAME', 'SCHEDULE', 'TIMEZONE', 'SUSPEND', 'ACTIVE', 'LAST SCHEDULE', 'AGE'];
      rows = objects.map((o) => [
        name(o),
        o.spec.schedule,
        '<none>',
        String(o.spec.suspend ?? false),
        String(o.status.active?.length ?? 0),
        '12s',
        age(state),
      ]);
      break;
    case 'Job':
      header = ['NAME', 'STATUS', 'COMPLETIONS', 'DURATION', 'AGE'];
      rows = objects.map((o, i) => {
        const t = `${(objects.length - 1 - i) * 60}s`;
        return [name(o), 'Running', '0/1', t, t];
      });
      break;
    case 'Event':
      header = ['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'];
      rows = objects.map((o) => [
        '12s',
        o.type,
        o.reason,
        `${o.involvedObject.kind.toLowerCase()}/${o.involvedObject.name}`,
        o.message,
      ]);
      break;
    case 'Namespace':
      header = ['NAME', 'STATUS', 'AGE'];
      rows = objects.map((o) => [name(o), 'Active', '22m']);
      break;
    default:
      header = ['NAME', 'AGE'];
      rows = objects.map((o) => [name(o), age(state)]);
  }
  if (opts.showLabels) {
    header.push('LABELS');
    rows = rows.map((r, i) => [...r, sel(objects[i].metadata.labels)]);
  }
  if (opts.allNs && !CLUSTER_SCOPED.has(kind)) {
    header = ['NAMESPACE', ...header];
    rows = rows.map((r, i) => [objects[i].metadata.namespace ?? '', ...r]);
  }
  if (opts.noHeaders) return table(header, rows).split('\n').slice(1).join('\n');
  return table(header, rows);
}

export function customColumns(objects: KubeObject[], spec: string, noHeaders = false): string {
  const cols = spec.split(',').map((part) => {
    const at = part.indexOf(':');
    return { title: part.slice(0, at), path: part.slice(at + 1) };
  });
  const rows = objects.map((o) =>
    cols.map((c) => {
      const out = jsonpath(o, `{${c.path}}`).split(' ').filter(Boolean).join(',');
      return out || '<none>';
    })
  );
  const t = table(
    cols.map((c) => c.title),
    rows
  );
  return noHeaders ? t.split('\n').slice(1).join('\n') : t;
}

// --- Events -----------------------------------------------------------------

export interface SimEvent {
  type: 'Normal' | 'Warning';
  reason: string;
  from: string;
  message: string;
  object: { kind: string; name: string };
  count?: number;
}

export function podEvents(state: ClusterState, pod: SimPod): SimEvent[] {
  const v = podView(state, pod);
  const object = { kind: 'Pod', name: pod.name };
  const ns = pod.namespace;
  const main = pod.template.spec?.containers?.[0];
  const events: SimEvent[] = [];
  if (pod.failed) {
    events.push({
      type: 'Warning',
      reason: 'Evicted',
      from: 'kubelet',
      message: evictionMessage(pod),
      object,
    });
    return events;
  }
  if (!pod.node) {
    events.push({
      type: 'Warning',
      reason: 'FailedScheduling',
      from: 'default-scheduler',
      message: v.reason?.message ?? '',
      object,
    });
    return events;
  }
  events.push({
    type: 'Normal',
    reason: 'Scheduled',
    from: 'default-scheduler',
    message: `Successfully assigned ${ns}/${pod.name} to ${pod.node}`,
    object,
  });
  if (v.reason?.type === 'mount') {
    events.push({
      type: 'Warning',
      reason: 'FailedMount',
      from: 'kubelet',
      message: v.reason.message,
      object,
      count: 6,
    });
    return events;
  }
  for (const init of pod.template.spec?.initContainers ?? []) {
    events.push({
      type: 'Normal',
      reason: 'Started',
      from: 'kubelet',
      message: `Started container ${init.name}`,
      object,
    });
  }
  if (v.status === 'ImagePullBackOff') {
    events.push({
      type: 'Normal',
      reason: 'Pulling',
      from: 'kubelet',
      message: `Pulling image "${main?.image}"`,
      object,
    });
    events.push({
      type: 'Warning',
      reason: 'Failed',
      from: 'kubelet',
      message: `Failed to pull image "${main?.image}": rpc error: code = NotFound desc = failed to pull and unpack image "docker.io/library/${main?.image}": failed to resolve reference "docker.io/library/${main?.image}": docker.io/library/${main?.image}: not found`,
      object,
    });
    events.push({
      type: 'Normal',
      reason: 'BackOff',
      from: 'kubelet',
      message: `Back-off pulling image "${main?.image}"`,
      object,
    });
    return events;
  }
  events.push({
    type: 'Normal',
    reason: 'Pulled',
    from: 'kubelet',
    message: `Container image "${main?.image}" already present on machine`,
    object,
  });
  if (v.reason?.type === 'config') {
    events.push({
      type: 'Warning',
      reason: 'Failed',
      from: 'kubelet',
      message: v.reason.message,
      object,
      count: 3,
    });
    return events;
  }
  if (v.status.startsWith('Init:')) return events;
  events.push({
    type: 'Normal',
    reason: 'Created',
    from: 'kubelet',
    message: `Created container: ${main?.name}`,
    object,
  });
  events.push({
    type: 'Normal',
    reason: 'Started',
    from: 'kubelet',
    message: `Started container ${main?.name}`,
    object,
  });
  if (v.status === 'CrashLoopBackOff')
    events.push({
      type: 'Warning',
      reason: 'BackOff',
      from: 'kubelet',
      message: `Back-off restarting failed container ${main?.name} in pod ${pod.name}_${ns}`,
      object,
      count: 4,
    });
  if (v.status === 'Running' && v.ready < v.total) {
    const probe = main?.readinessProbe?.httpGet;
    const ports = (main?.ports ?? []).map((p: Json) => String(p.containerPort));
    const refused = probe && ports.length > 0 && !ports.includes(String(probe.port));
    events.push({
      type: 'Warning',
      reason: 'Unhealthy',
      from: 'kubelet',
      message: !probe
        ? 'Readiness probe failed'
        : refused
          ? `Readiness probe failed: Get "http://${podIp(state, pod)}:${probe.port}${probe.path ?? '/'}": dial tcp ${podIp(state, pod)}:${probe.port}: connect: connection refused`
          : 'Readiness probe failed: HTTP probe failed with statuscode: 404',
      object,
      count: 8,
    });
  }
  if (v.flapping && main?.livenessProbe) {
    const probe = main.livenessProbe.httpGet;
    events.push(
      {
        type: 'Warning',
        reason: 'Unhealthy',
        from: 'kubelet',
        message: `Liveness probe failed: Get "http://${podIp(state, pod)}:${probe?.port ?? 8080}${probe?.path ?? '/'}": dial tcp ${podIp(state, pod)}:${probe?.port ?? 8080}: connect: connection refused`,
        object,
        count: 6,
      },
      {
        type: 'Normal',
        reason: 'Killing',
        from: 'kubelet',
        message: `Container ${main.name} failed liveness probe, will be restarted`,
        object,
        count: 2,
      }
    );
  }
  return events;
}

export function evictionMessage(pod: SimPod): string {
  const vol = (pod.template.spec?.volumes ?? []).find((v: Json) => v.emptyDir?.sizeLimit);
  return vol
    ? `Usage of EmptyDir volume "${vol.name}" exceeds the limit "${vol.emptyDir.sizeLimit}". `
    : 'The node was low on resource: ephemeral-storage. ';
}

export function objectEvents(state: ClusterState, obj: KubeObject): SimEvent[] {
  const object = { kind: obj.kind, name: obj.metadata.name };
  const ns = nsOf(state, obj);
  switch (obj.kind) {
    case 'Pod': {
      const pod = state.pods.find((p) => p.name === obj.metadata.name && p.namespace === ns);
      return pod ? podEvents(state, pod) : [];
    }
    case 'ReplicaSet': {
      const dep = findObject(
        state,
        'Deployment',
        obj.metadata.ownerReferences?.[0]?.name ?? '',
        ns
      );
      if (!dep) return [];
      const live = state.pods.filter(
        (p) =>
          p.namespace === ns &&
          p.owner.name === dep.metadata.name &&
          p.hash === obj.metadata.labels?.['pod-template-hash'] &&
          !p.deleting &&
          !p.failed
      ).length;
      const events: SimEvent[] = [];
      const hash = obj.metadata.labels?.['pod-template-hash'];
      for (const p of state.pods.filter(
        (x) => x.namespace === ns && x.hash === hash && !x.deleting && !x.failed
      ))
        events.push({
          type: 'Normal',
          reason: 'SuccessfulCreate',
          from: 'replicaset-controller',
          message: `Created pod: ${p.name}`,
          object,
        });
      if (live < obj.spec.replicas) {
        const err = quotaBlocks(state, ns, obj.spec.template);
        if (err)
          events.push({
            type: 'Warning',
            reason: 'FailedCreate',
            from: 'replicaset-controller',
            message: `Error creating: pods "${obj.metadata.name}-${suffix(obj.metadata.name, 5)}" is forbidden: ${err}`,
            object,
            count: 5,
          });
      }
      return events;
    }
    case 'Deployment':
      return [
        {
          type: 'Normal',
          reason: 'ScalingReplicaSet',
          from: 'deployment-controller',
          message: `Scaled up replica set ${obj.metadata.name}-${templateHash(state, state.rolled[`${ns}/${obj.metadata.name}`] ?? obj.spec.template)} from 0 to ${obj.spec.replicas ?? 1}`,
          object,
        },
      ];
    case 'PersistentVolumeClaim': {
      if (pvcPhase(state, obj) === 'Bound')
        return [
          {
            type: 'Normal',
            reason: 'ProvisioningSucceeded',
            from: 'rancher.io/local-path',
            message: `Successfully provisioned volume ${obj.spec.volumeName ?? 'pvc'}`,
            object,
          },
        ];
      const cls = obj.spec?.storageClassName;
      if (!cls)
        return [
          {
            type: 'Normal',
            reason: 'FailedBinding',
            from: 'persistentvolume-controller',
            message: 'no persistent volumes available for this claim and no storage class is set',
            object,
            count: 9,
          },
        ];
      return [
        {
          type: 'Warning',
          reason: 'ProvisioningFailed',
          from: 'persistentvolume-controller',
          message: `storageclass.storage.k8s.io "${cls}" not found`,
          object,
          count: 9,
        },
      ];
    }
    case 'HorizontalPodAutoscaler': {
      const c = obj.status.conditions.find((x: Json) => x.type === 'ScalingActive');
      return c.status === 'True'
        ? []
        : [
            {
              type: 'Warning',
              reason: 'FailedGetResourceMetric',
              from: 'horizontal-pod-autoscaler',
              message: c.message.replace('the HPA was unable to compute the replica count: ', ''),
              object,
              count: 7,
            },
          ];
    }
    default:
      return [];
  }
}

function eventsBlock(events: SimEvent[]): string {
  if (!events.length) return 'Events:  <none>';
  return `Events:\n${table(
    ['  Type', 'Reason', 'Age', 'From', 'Message'],
    [
      ['  ----', '------', '----', '----', '-------'],
      ...events.map((e) => [
        `  ${e.type}`,
        e.reason,
        e.count ? `10s (x${e.count} over 2m)` : '2m',
        e.from,
        e.message,
      ]),
    ]
  )}`;
}

// --- Describe ---------------------------------------------------------------

const indent = (text: string, n: number) =>
  text
    .split('\n')
    .map((l) => (l ? ' '.repeat(n) + l : l))
    .join('\n');

function labelBlock(title: string, labels?: Record<string, string>) {
  const entries = Object.entries(labels ?? {});
  if (!entries.length) return `${title}<none>`;
  return entries
    .map(([k, v], i) => `${i === 0 ? title : ' '.repeat(title.length)}${k}=${v}`)
    .join('\n');
}

function probeText(p: Json): string {
  const h = p.httpGet;
  const what = h
    ? `http-get http://:${h.port}${h.path ?? '/'}`
    : p.tcpSocket
      ? `tcp-socket :${p.tcpSocket.port}`
      : p.exec
        ? `exec [${(p.exec.command ?? []).join(' ')}]`
        : '';
  return `${what} delay=${p.initialDelaySeconds ?? 0}s timeout=${p.timeoutSeconds ?? 1}s period=${p.periodSeconds ?? 10}s #success=${p.successThreshold ?? 1} #failure=${p.failureThreshold ?? 3}`;
}

function containerBlock(
  c: Json,
  status: {
    state?: string;
    reason?: string;
    ready?: boolean;
    restarts?: number;
    last?: { reason: string; exitCode: number };
  } | null
): string {
  const lines = [`${c.name}:`, `  Image:         ${c.image}`];
  const ports = (c.ports ?? [])
    .map((p: Json) => `${p.containerPort}/${p.protocol ?? 'TCP'}`)
    .join(', ');
  lines.push(`  Port:          ${ports || '<none>'}`);
  if (c.command) lines.push('  Command:', ...c.command.map((x: string) => `    ${x}`));
  if (c.args) lines.push('  Args:', ...c.args.map((x: string) => `    ${x}`));
  if (status) {
    lines.push(`  State:          ${status.state}`);
    if (status.reason) lines.push(`    Reason:       ${status.reason}`);
    if (status.last)
      lines.push(
        '  Last State:     Terminated',
        `    Reason:       ${status.last.reason}`,
        `    Exit Code:    ${status.last.exitCode}`
      );
    lines.push(
      `  Ready:          ${status.ready ? 'True' : 'False'}`,
      `  Restart Count:  ${status.restarts ?? 0}`
    );
  }
  const res = c.resources ?? {};
  for (const kind of ['limits', 'requests']) {
    if (res[kind]) {
      lines.push(`  ${kind[0].toUpperCase()}${kind.slice(1)}:`);
      for (const [k, v] of Object.entries(res[kind]))
        lines.push(`    ${k}:${' '.repeat(Math.max(1, 8 - k.length))}${v}`);
    }
  }
  if (c.livenessProbe) lines.push(`  Liveness:       ${probeText(c.livenessProbe)}`);
  if (c.readinessProbe) lines.push(`  Readiness:      ${probeText(c.readinessProbe)}`);
  if (c.startupProbe) lines.push(`  Startup:        ${probeText(c.startupProbe)}`);
  const env = c.env ?? [];
  if (!env.length) lines.push('  Environment:    <none>');
  else {
    lines.push('  Environment:');
    for (const e of env) {
      if (e.valueFrom?.secretKeyRef)
        lines.push(
          `    ${e.name}:  <set to the key '${e.valueFrom.secretKeyRef.key}' in secret '${e.valueFrom.secretKeyRef.name}'>  Optional: false`
        );
      else if (e.valueFrom?.configMapKeyRef)
        lines.push(
          `    ${e.name}:  <set to the key '${e.valueFrom.configMapKeyRef.key}' of config map '${e.valueFrom.configMapKeyRef.name}'>  Optional: false`
        );
      else lines.push(`    ${e.name}:  ${e.value ?? ''}`);
    }
  }
  const mounts = c.volumeMounts ?? [];
  lines.push(mounts.length ? '  Mounts:' : '  Mounts:         <none>');
  for (const m of mounts)
    lines.push(`    ${m.mountPath} from ${m.name} (${m.readOnly ? 'ro' : 'rw'})`);
  return lines.join('\n');
}

function volumesBlock(volumes: Json[]): string {
  if (!volumes.length) return 'Volumes:  <none>';
  const lines = ['Volumes:'];
  for (const v of volumes) {
    lines.push(`  ${v.name}:`);
    if (v.configMap)
      lines.push(
        '    Type:      ConfigMap (a volume populated by a ConfigMap)',
        `    Name:      ${v.configMap.name}`,
        '    Optional:  false'
      );
    else if (v.secret)
      lines.push(
        '    Type:        Secret (a volume populated by a Secret)',
        `    SecretName:  ${v.secret.secretName}`,
        '    Optional:    false'
      );
    else if (v.persistentVolumeClaim)
      lines.push(
        '    Type:       PersistentVolumeClaim (a reference to a PersistentVolumeClaim in the same namespace)',
        `    ClaimName:  ${v.persistentVolumeClaim.claimName}`,
        '    ReadOnly:   false'
      );
    else if (v.emptyDir)
      lines.push(
        "    Type:       EmptyDir (a temporary directory that shares a pod's lifetime)",
        '    Medium:',
        `    SizeLimit:  ${v.emptyDir.sizeLimit ?? '<unset>'}`
      );
    else lines.push(`    ${toYaml(v).split('\n').join('\n    ')}`);
  }
  return lines.join('\n');
}

function describePod(state: ClusterState, obj: KubeObject): string {
  const pod = podFor(state, obj)!;
  const v = podView(state, pod);
  const ns = pod.namespace;
  const ready = v.ready === v.total && v.status === 'Running';
  const ownerRef = obj.metadata.ownerReferences?.[0];
  const lines = [
    `Name:             ${pod.name}`,
    `Namespace:        ${ns}`,
    'Priority:         0',
    `Service Account:  ${pod.template.spec?.serviceAccountName ?? 'default'}`,
    `Node:             ${pod.node ? `${pod.node}/${nodeIp(state, pod.node)}` : '<none>'}`,
    labelBlock('Labels:           ', obj.metadata.labels),
    labelBlock('Annotations:      ', obj.metadata.annotations),
    `Status:           ${pod.deleting ? `Terminating (lasts 2m)` : v.phase}`,
  ];
  if (pod.deleting) lines.push('Termination Grace Period:  30s');
  if (pod.failed)
    lines.push('Reason:           Evicted', `Message:          ${evictionMessage(pod)}`);
  if (pod.finalizers.length) lines.push(`Finalizers:       [${pod.finalizers.join(' ')}]`);
  lines.push(`IP:               ${pod.node ? podIp(state, pod) : ''}`);
  if (ownerRef) lines.push(`Controlled By:    ${ownerRef.kind}/${ownerRef.name}`);
  const inits = pod.template.spec?.initContainers ?? [];
  if (inits.length) {
    lines.push('Init Containers:');
    const initDone = !v.status.startsWith('Init:');
    for (const c of inits)
      lines.push(
        indent(
          containerBlock(
            c,
            pod.node
              ? {
                  state: initDone ? 'Terminated' : 'Running',
                  reason: initDone ? 'Completed' : undefined,
                  ready: initDone,
                  restarts: 0,
                }
              : null
          ),
          2
        )
      );
  }
  lines.push('Containers:');
  for (const c of pod.template.spec?.containers ?? []) {
    const waiting =
      v.waiting && !v.waiting.startsWith('Init:')
        ? v.waiting
        : v.status.startsWith('Init:')
          ? 'PodInitializing'
          : undefined;
    lines.push(
      indent(
        containerBlock(
          c,
          pod.node
            ? {
                state: waiting ? 'Waiting' : pod.failed ? 'Terminated' : 'Running',
                reason: waiting ?? (pod.failed ? pod.failed.status : undefined),
                ready,
                restarts: v.restarts,
                last: v.lastState,
              }
            : null
        ),
        2
      )
    );
  }
  lines.push(
    'Conditions:',
    '  Type                        Status',
    `  PodReadyToStartContainers   ${pod.node ? 'True' : 'False'}`,
    `  Initialized                 ${v.status.startsWith('Init:') ? 'False' : 'True'}`,
    `  Ready                       ${ready ? 'True' : 'False'}`,
    `  ContainersReady             ${ready ? 'True' : 'False'}`,
    `  PodScheduled                ${pod.node ? 'True' : 'False'}`,
    volumesBlock(pod.template.spec?.volumes ?? []),
    `QoS Class:                   ${(pod.template.spec?.containers ?? []).some((c: Json) => c.resources?.requests || c.resources?.limits) ? 'Burstable' : 'BestEffort'}`,
    `Node-Selectors:              ${sel(pod.template.spec?.nodeSelector)}`,
    `Tolerations:                 ${(pod.template.spec?.tolerations ?? []).map((t: Json) => `${t.key ?? ''}${t.operator === 'Exists' ? ' op=Exists' : `=${t.value ?? ''}`}:${t.effect ?? ''}`).join('\n                             ') || 'node.kubernetes.io/not-ready:NoExecute op=Exists for 300s'}`,
    eventsBlock(podEvents(state, pod))
  );
  return lines.join('\n');
}

function describeDeployment(state: ClusterState, obj: KubeObject): string {
  const s = obj.status;
  const replicas = obj.spec.replicas ?? 1;
  const ns = obj.metadata.namespace ?? '';
  const key = `${ns}/${obj.metadata.name}`;
  const rsName = `${obj.metadata.name}-${templateHash(state, state.rolled[key] ?? obj.spec.template)}`;
  const tpl = obj.spec.template;
  const lines = [
    `Name:                   ${obj.metadata.name}`,
    `Namespace:              ${ns}`,
    labelBlock('Labels:                 ', obj.metadata.labels),
    `Selector:               ${sel(obj.spec.selector?.matchLabels)}`,
    `Replicas:               ${replicas} desired | ${s.updatedReplicas ?? 0} updated | ${s.replicas ?? 0} total | ${s.availableReplicas ?? 0} available | ${s.unavailableReplicas ?? 0} unavailable`,
    `StrategyType:           ${obj.spec.strategy?.type ?? 'RollingUpdate'}`,
    'RollingUpdateStrategy:  25% max unavailable, 25% max surge',
    'Pod Template:',
    labelBlock('  Labels:  ', tpl.metadata?.labels),
  ];
  if (tpl.metadata?.annotations)
    lines.push(labelBlock('  Annotations:  ', tpl.metadata.annotations));
  if (tpl.spec.serviceAccountName) lines.push(`  Service Account:  ${tpl.spec.serviceAccountName}`);
  if (tpl.spec.initContainers?.length) {
    lines.push('  Init Containers:');
    for (const c of tpl.spec.initContainers) lines.push(indent(containerBlock(c, null), 3));
  }
  lines.push('  Containers:');
  for (const c of tpl.spec.containers ?? []) lines.push(indent(containerBlock(c, null), 3));
  lines.push(indent(volumesBlock(tpl.spec.volumes ?? []), 2));
  lines.push('Conditions:', '  Type           Status  Reason', '  ----           ------  ------');
  for (const c of s.conditions ?? [])
    lines.push(`  ${c.type.padEnd(15)}${c.status.padEnd(8)}${c.reason}`);
  lines.push(
    `OldReplicaSets:  <none>`,
    `NewReplicaSet:   ${rsName} (${s.updatedReplicas ?? 0}/${replicas} replicas created)`
  );
  lines.push(eventsBlock(objectEvents(state, obj)));
  return lines.join('\n');
}

function describeService(state: ClusterState, obj: KubeObject): string {
  const ns = obj.metadata.namespace ?? '';
  const ready = serviceEndpoints(state, obj).filter((e) => e.ready);
  const slice = endpointSlice(state, obj);
  const port = obj.spec.ports?.[0] ?? {};
  return [
    `Name:                     ${obj.metadata.name}`,
    `Namespace:                ${ns}`,
    labelBlock('Labels:                   ', obj.metadata.labels),
    'Annotations:              <none>',
    `Selector:                 ${sel(obj.spec.selector)}`,
    `Type:                     ${obj.spec.type ?? 'ClusterIP'}`,
    'IP Family Policy:         SingleStack',
    'IP Families:              IPv4',
    `IP:                       ${serviceIp(state, obj)}`,
    `IPs:                      ${serviceIp(state, obj)}`,
    `Port:                     ${port.name ?? '<unset>'}  ${port.port}/${port.protocol ?? 'TCP'}`,
    `TargetPort:               ${port.targetPort ?? port.port}/${port.protocol ?? 'TCP'}`,
    `Endpoints:                ${ready.map((e) => `${podIp(state, e.pod)}:${slice.ports?.[0]?.port ?? port.targetPort}`).join(',')}`,
    'Session Affinity:         None',
    'Internal Traffic Policy:  Cluster',
    'Events:                   <none>',
  ].join('\n');
}

function describeConfigMap(obj: KubeObject): string {
  const data = Object.entries<string>(obj.data ?? {});
  return [
    `Name:         ${obj.metadata.name}`,
    `Namespace:    ${obj.metadata.namespace}`,
    labelBlock('Labels:       ', obj.metadata.labels),
    'Annotations:  <none>',
    '',
    'Data',
    '====',
    ...data.flatMap(([k, v]) => [`${k}:`, '----', `${v}`, '']),
    '',
    'BinaryData',
    '====',
    '',
    'Events:  <none>',
  ].join('\n');
}

function describeNetworkPolicy(obj: KubeObject): string {
  const lines = [
    `Name:         ${obj.metadata.name}`,
    `Namespace:    ${obj.metadata.namespace}`,
    'Created on:   2027-01-18 07:00:00 +0000 UTC',
    'Labels:       <none>',
    'Annotations:  <none>',
    'Spec:',
    `  PodSelector:     ${sel(obj.spec.podSelector?.matchLabels)}`,
  ];
  const ingress = obj.spec.ingress ?? [];
  if (!ingress.length)
    lines.push(
      '  Allowing ingress traffic:',
      '    <none> (Selected pods are isolated for ingress connectivity)'
    );
  for (const rule of ingress) {
    lines.push('  Allowing ingress traffic:');
    for (const p of rule.ports ?? []) lines.push(`    To Port: ${p.port}/${p.protocol ?? 'TCP'}`);
    lines.push('    From:');
    for (const f of rule.from ?? []) {
      if (f.podSelector) lines.push(`      PodSelector: ${sel(f.podSelector.matchLabels)}`);
      if (f.namespaceSelector)
        lines.push(`      NamespaceSelector: ${sel(f.namespaceSelector.matchLabels)}`);
    }
  }
  lines.push(
    '  Not affecting egress traffic',
    `  Policy Types: ${(obj.spec.policyTypes ?? ['Ingress']).join(', ')}`
  );
  return lines.join('\n');
}

function describeRole(obj: KubeObject): string {
  const rows = (obj.rules ?? []).map((r: Json) => {
    const groups: string[] = r.apiGroups ?? [''];
    const resources = (r.resources ?? []).flatMap((res: string) =>
      groups.map((g) => (g ? `${res}.${g}` : res))
    );
    return [
      `  ${resources.join(', ')}`,
      (r.resourceNames ?? []).length ? `[${r.resourceNames.join(' ')}]` : '[]',
      '[]',
      `[${(r.verbs ?? []).join(' ')}]`,
    ];
  });
  return [
    `Name:         ${obj.metadata.name}`,
    'Labels:       <none>',
    'Annotations:  <none>',
    'PolicyRule:',
    table(
      ['  Resources', 'Non-Resource URLs', 'Resource Names', 'Verbs'],
      [['  ---------', '-----------------', '--------------', '-----'], ...rows]
    ),
  ].join('\n');
}

function describeGeneric(state: ClusterState, obj: KubeObject): string {
  const lines = [`Name:         ${obj.metadata.name}`];
  if (!CLUSTER_SCOPED.has(obj.kind)) lines.push(`Namespace:    ${obj.metadata.namespace}`);
  lines.push(
    labelBlock('Labels:       ', obj.metadata.labels),
    labelBlock('Annotations:  ', obj.metadata.annotations)
  );
  const body: Json = { ...obj };
  delete body.apiVersion;
  delete body.kind;
  delete body.metadata;
  for (const [k, v] of Object.entries<Json>(body)) {
    if (v === undefined || v === null) continue;
    lines.push(`${k[0].toUpperCase()}${k.slice(1)}:`, indent(toYaml(v), 2));
  }
  lines.push(eventsBlock(objectEvents(state, obj)));
  return lines.join('\n');
}

function describeIngress(state: ClusterState, obj: KubeObject): string {
  const ns = obj.metadata.namespace ?? '';
  const rows: string[] = [];
  for (const rule of obj.spec.rules ?? []) {
    rows.push(`  ${rule.host ?? '*'}`);
    for (const p of rule.http?.paths ?? []) {
      const b = p.backend?.service;
      const svc = b ? findObject(state, 'Service', b.name, ns) : undefined;
      const eps = svc ? serviceEndpoints(state, svc).filter((e) => e.ready) : [];
      const slice = svc ? endpointSlice(state, svc) : null;
      const target = eps
        .map((e) => `${podIp(state, e.pod)}:${slice?.ports?.[0]?.port ?? ''}`)
        .join(',');
      rows.push(
        `                    ${p.path ?? '/'}   ${b?.name}:${b?.port?.number ?? b?.port?.name} (${target || '<error: endpoints "' + b?.name + '" not found>'})`
      );
    }
  }
  return [
    `Name:             ${obj.metadata.name}`,
    labelBlock('Labels:           ', obj.metadata.labels),
    `Namespace:        ${ns}`,
    'Address:          172.18.0.3,172.18.0.4,172.18.0.5',
    `Ingress Class:    ${obj.spec.ingressClassName ?? '<none>'}`,
    'Default backend:  <default>',
    'Rules:',
    '  Host              Path  Backends',
    '  ----              ----  --------',
    ...rows,
    labelBlock('Annotations:        ', obj.metadata.annotations),
    'Events:             <none>',
  ].join('\n');
}

function describePdb(obj: KubeObject): string {
  const s = obj.status;
  return [
    `Name:           ${obj.metadata.name}`,
    `Namespace:      ${obj.metadata.namespace}`,
    obj.spec.minAvailable !== undefined
      ? `Min available:  ${obj.spec.minAvailable}`
      : `Max unavailable:  ${obj.spec.maxUnavailable}`,
    `Selector:       ${sel(obj.spec.selector?.matchLabels)}`,
    'Status:',
    `    Allowed disruptions:  ${s.disruptionsAllowed}`,
    `    Current:              ${s.currentHealthy}`,
    `    Desired:              ${s.desiredHealthy}`,
    `    Total:                ${s.expectedPods}`,
    'Events:                   <none>',
  ].join('\n');
}

function describeCronJob(state: ClusterState, obj: KubeObject): string {
  const tpl = obj.spec.jobTemplate.spec.template;
  const active = (obj.status.active ?? []).map((j: Json) => j.name);
  return [
    `Name:                          ${obj.metadata.name}`,
    `Namespace:                     ${obj.metadata.namespace}`,
    labelBlock('Labels:                        ', obj.metadata.labels),
    'Annotations:                   <none>',
    `Schedule:                      ${obj.spec.schedule}`,
    `Concurrency Policy:            ${obj.spec.concurrencyPolicy ?? 'Allow'}`,
    `Suspend:                       ${obj.spec.suspend ? 'True' : 'False'}`,
    'Successful Job History Limit:  3',
    'Failed Job History Limit:      1',
    'Pod Template:',
    labelBlock('  Labels:  ', tpl.metadata?.labels),
    '  Containers:',
    ...(tpl.spec.containers ?? []).map((c: Json) => indent(containerBlock(c, null), 3)),
    'Last Schedule Time:  Mon, 18 Jan 2027 07:00:00 +0000',
    `Active Jobs:         ${active.join(', ') || '<none>'}`,
    eventsBlock(
      active.map((name: string) => ({
        type: 'Normal' as const,
        reason: 'SuccessfulCreate',
        from: 'cronjob-controller',
        message: `Created job ${name}`,
        object: { kind: 'CronJob', name: obj.metadata.name },
      }))
    ),
  ].join('\n');
}

function describeHpa(state: ClusterState, obj: KubeObject): string {
  const s = obj.status;
  const active = s.conditions.find((c: Json) => c.type === 'ScalingActive')?.status === 'True';
  const target = obj.spec.metrics?.[0]?.resource?.target?.averageUtilization ?? 80;
  return [
    `Name:                                                  ${obj.metadata.name}`,
    `Namespace:                                             ${obj.metadata.namespace}`,
    'Labels:                                                <none>',
    `Reference:                                             ${obj.spec.scaleTargetRef.kind}/${obj.spec.scaleTargetRef.name}`,
    'Metrics:                                               ( current / target )',
    `  resource cpu on pods  (as a percentage of request):  ${active ? '2% (2m)' : '<unknown>'} / ${target}%`,
    `Min replicas:                                          ${obj.spec.minReplicas ?? 1}`,
    `Max replicas:                                          ${obj.spec.maxReplicas}`,
    `Deployment pods:                                       ${s.currentReplicas} current / ${active ? s.desiredReplicas : 0} desired`,
    'Conditions:',
    table(
      ['  Type', 'Status', 'Reason', 'Message'],
      [
        ['  ----', '------', '------', '-------'],
        ...s.conditions.map((c: Json) => [`  ${c.type}`, c.status, c.reason, c.message ?? '']),
      ]
    ),
    eventsBlock(objectEvents(state, obj)),
  ].join('\n');
}

function describeReplicaSet(state: ClusterState, obj: KubeObject): string {
  const ns = obj.metadata.namespace ?? '';
  const pods = state.pods.filter(
    (p) =>
      p.namespace === ns && p.hash === obj.metadata.labels?.['pod-template-hash'] && !p.deleting
  );
  const running = pods.filter((p) => podView(state, p).phase === 'Running').length;
  const failing = objectEvents(state, obj).some((e) => e.reason === 'FailedCreate');
  return [
    `Name:           ${obj.metadata.name}`,
    `Namespace:      ${ns}`,
    `Selector:       ${sel(obj.metadata.labels)}`,
    labelBlock('Labels:         ', obj.metadata.labels),
    labelBlock('Annotations:    ', obj.metadata.annotations),
    `Controlled By:  Deployment/${obj.metadata.ownerReferences?.[0]?.name}`,
    `Replicas:       ${pods.length} current / ${obj.spec.replicas} desired`,
    `Pods Status:    ${running} Running / ${pods.length - running} Waiting / 0 Succeeded / 0 Failed`,
    'Pod Template:',
    labelBlock('  Labels:  ', obj.spec.template.metadata?.labels),
    '  Containers:',
    ...(obj.spec.template.spec.containers ?? []).map((c: Json) =>
      indent(containerBlock(c, null), 3)
    ),
    ...(failing
      ? [
          'Conditions:',
          '  Type             Status  Reason',
          '  ----             ------  ------',
          '  ReplicaFailure   True    FailedCreate',
        ]
      : []),
    eventsBlock(objectEvents(state, obj)),
  ].join('\n');
}

export function describe(state: ClusterState, obj: KubeObject): string {
  switch (obj.kind) {
    case 'Ingress':
      return describeIngress(state, obj);
    case 'PodDisruptionBudget':
      return describePdb(obj);
    case 'CronJob':
      return describeCronJob(state, obj);
    case 'HorizontalPodAutoscaler':
      return describeHpa(state, obj);
    case 'ReplicaSet':
      return describeReplicaSet(state, obj);
    case 'Pod':
      return describePod(state, obj);
    case 'Deployment':
      return describeDeployment(state, obj);
    case 'Service':
      return describeService(state, obj);
    case 'ConfigMap':
      return describeConfigMap(obj);
    case 'NetworkPolicy':
      return describeNetworkPolicy(obj);
    case 'Role':
    case 'ClusterRole':
      return describeRole(obj);
    case 'Secret':
      return [
        `Name:         ${obj.metadata.name}`,
        `Namespace:    ${obj.metadata.namespace}`,
        'Labels:       <none>',
        'Annotations:  <none>',
        '',
        `Type:  ${obj.type ?? 'Opaque'}`,
        '',
        'Data',
        '====',
        ...Object.entries<string>({ ...(obj.data ?? {}), ...(obj.stringData ?? {}) }).map(
          ([k, v]) => `${k}:  ${v.length} bytes`
        ),
      ].join('\n');
    default:
      return describeGeneric(state, obj);
  }
}

// --- Logs -------------------------------------------------------------------

/** What a healthy container prints, by image. */
export function healthyLogs(state: ClusterState, pod: SimPod, container: Json): string {
  const image = String(container?.image ?? '');
  if (image.startsWith('nginx'))
    return [
      '/docker-entrypoint.sh: Configuration complete; ready for start up',
      '2027/01/18 07:00:01 [notice] 1#1: nginx/1.27.4',
      '2027/01/18 07:00:01 [notice] 1#1: start worker processes',
    ].join('\n');
  if (image.startsWith('redis'))
    return '1:M 18 Jan 2027 07:00:01.204 * Ready to accept connections tcp';
  if (image.startsWith('postgres')) return 'LOG:  database system is ready to accept connections';
  const cmd = [...(container?.command ?? []), ...(container?.args ?? [])].join(' ');
  const http = /http\.server\s+(\d+)/.exec(cmd);
  if (http) return `Serving HTTP on 0.0.0.0 port ${http[1]} (http://0.0.0.0:${http[1]}/) ...`;
  if (pod.owner.kind === 'Job') return 'waiting for the supplier API';
  return '';
}
