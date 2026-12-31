'use client';

import type { ReactNode } from 'react';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { BookOpen, Boxes, Cloud, FileText, Network, Play, Server, Terminal } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  LAB_SHELL_HEIGHT,
  SIM_TONE,
  SimComplete,
  SimFrame,
  SimLabTop,
  SimLabMain,
  SimLabPanel,
  SimTerminal,
  labLines,
  labStats,
  useSimLab,
} from '@/components/games/sim';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { ScenarioSkeleton } from '@/components/games/k8s30/scenario-frame';
import { parseDayId } from '@/lib/k8s30/schedule';
import { cn } from '@/lib/utils';
import {
  useTerminalSimulator,
  type ExecuteResult,
  type TerminalLine,
} from '@/hooks/use-terminal-simulator';

type PodPhase = 'Running' | 'Pending' | 'CrashLoopBackOff';

interface KubeNode {
  name: string;
  status: 'Ready' | 'NotReady';
  role: 'control-plane' | 'worker';
  version: string;
  cpu: string;
  memory: string;
}

interface KubePod {
  name: string;
  app: string;
  image: string;
  status: PodPhase;
  restarts: number;
  age: string;
  node: string;
  logs: string[];
}

interface KubeDeployment {
  name: string;
  image: string;
  replicas: number;
  readyReplicas: number;
  generation: number;
  strategy: 'RollingUpdate' | 'Recreate';
}

interface KubeService {
  name: string;
  type: 'ClusterIP' | 'NodePort' | 'LoadBalancer';
  selector: string;
  port: number;
  targetPort: number;
  clusterIP: string;
}

interface KubeConfigMap {
  name: string;
  data: Record<string, string>;
}

interface KubeEvent {
  type: 'Normal' | 'Warning';
  reason: string;
  object: string;
  message: string;
}

interface KubeClusterState {
  context: string;
  namespace: string;
  nodes: KubeNode[];
  deployments: KubeDeployment[];
  pods: KubePod[];
  services: KubeService[];
  configMaps: KubeConfigMap[];
  events: KubeEvent[];
}

interface Lesson {
  id: string;
  title: string;
  description: string;
  icon: ReactNode;
  commands: LessonCommand[];
}

interface LessonCommand {
  instruction: string;
  hint: string;
  expectedCommand: string | string[];
  explanation: string;
}

const SAMPLE_DEPLOYMENT = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: nginx
          image: nginx:1.27
          ports:
            - containerPort: 80`;

const SAMPLE_SERVICE = `apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  type: ClusterIP
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 80`;

export const LESSONS: Lesson[] = [
  {
    id: 'cluster',
    title: 'Cluster Basics',
    description: 'Inspect the current context, API server, and nodes',
    icon: <Cloud className="h-5 w-5" />,
    commands: [
      {
        instruction: 'Start by checking the kubectl client and cluster version.',
        hint: 'Use "kubectl version". The old --short flag was removed in kubectl 1.28.',
        expectedCommand: 'kubectl version',
        explanation:
          'kubectl talks to the Kubernetes API server. Version checks confirm the client can reach the cluster.',
      },
      {
        instruction: 'Show the active kubeconfig context.',
        hint: 'Use "kubectl config current-context".',
        expectedCommand: 'kubectl config current-context',
        explanation:
          'Your context decides which cluster and namespace kubectl targets. Always check it before touching production.',
      },
      {
        instruction: 'Show the cluster control plane endpoints.',
        hint: 'Use "kubectl cluster-info".',
        expectedCommand: 'kubectl cluster-info',
        explanation:
          'cluster-info is a quick API reachability check and shows where the control plane services live.',
      },
      {
        instruction: 'List all worker and control-plane nodes.',
        hint: 'Use "kubectl get nodes".',
        expectedCommand: 'kubectl get nodes',
        explanation:
          'Nodes are the machines that run Pods. Node readiness is the first signal for cluster capacity.',
      },
    ],
  },
  {
    id: 'workloads',
    title: 'Pods & Deployments',
    description: 'Create a Deployment and inspect the Pods it manages',
    icon: <Boxes className="h-5 w-5" />,
    commands: [
      {
        instruction: 'Read the sample Deployment manifest.',
        hint: 'Use "cat deployment.yaml".',
        expectedCommand: 'cat deployment.yaml',
        explanation:
          'A Deployment describes desired state: replica count, labels, Pod template, and rollout strategy.',
      },
      {
        instruction: 'Create a web Deployment from the command line.',
        hint: 'Use "kubectl create deployment web --image=nginx:1.27".',
        expectedCommand: [
          'kubectl create deployment web --image=nginx:1.27',
          'kubectl create deployment web --image nginx:1.27',
        ],
        explanation:
          'The Deployment controller creates a ReplicaSet, and the ReplicaSet creates Pods until desired state is met.',
      },
      {
        instruction: 'List Deployments in the default namespace.',
        hint: 'Use "kubectl get deployments".',
        expectedCommand: ['kubectl get deployments', 'kubectl get deploy'],
        explanation:
          'Deployments show desired replicas, available replicas, and whether a rollout has completed.',
      },
      {
        instruction: 'List the Pods created by the Deployment.',
        hint: 'Use "kubectl get pods".',
        expectedCommand: ['kubectl get pods', 'kubectl get po'],
        explanation:
          'Pods are the smallest schedulable unit. Deployments own ReplicaSets, and ReplicaSets own Pods.',
      },
    ],
  },
  {
    id: 'services',
    title: 'Services & Networking',
    description: 'Expose Pods with a stable virtual IP and selector',
    icon: <Network className="h-5 w-5" />,
    commands: [
      {
        instruction: 'Read the sample Service manifest.',
        hint: 'Use "cat service.yaml".',
        expectedCommand: 'cat service.yaml',
        explanation:
          'Services select Pods by labels and provide a stable endpoint even when Pods are replaced.',
      },
      {
        instruction: 'Expose the web Deployment on port 80.',
        hint: 'Use "kubectl expose deployment web --port=80 --target-port=80".',
        expectedCommand: [
          'kubectl expose deployment web --port=80 --target-port=80',
          'kubectl expose deployment web --port 80 --target-port 80',
        ],
        explanation:
          'A ClusterIP Service gives the Deployment a stable internal DNS name and virtual IP.',
      },
      {
        instruction: 'List Services in the namespace.',
        hint: 'Use "kubectl get svc".',
        expectedCommand: ['kubectl get svc', 'kubectl get services'],
        explanation:
          'Services are the normal way other workloads find your Pods without knowing Pod IPs.',
      },
      {
        instruction: 'Describe the web Service and inspect its selector.',
        hint: 'Use "kubectl describe svc web".',
        expectedCommand: ['kubectl describe svc web', 'kubectl describe service web'],
        explanation:
          'describe shows selectors, ports, endpoints, and events. It is one of the fastest networking debug commands.',
      },
    ],
  },
  {
    id: 'rollouts',
    title: 'Scaling & Rollouts',
    description: 'Scale replicas and perform a rolling image update',
    icon: <Play className="h-5 w-5" />,
    commands: [
      {
        instruction: 'Scale the web Deployment to four replicas.',
        hint: 'Use "kubectl scale deployment web --replicas=4".',
        expectedCommand: [
          'kubectl scale deployment web --replicas=4',
          'kubectl scale deployment/web --replicas=4',
          'kubectl scale deployment web --replicas 4',
          'kubectl scale deployment/web --replicas 4',
        ],
        explanation:
          'Scaling changes desired state. The Deployment controller creates or removes Pods until reality matches.',
      },
      {
        instruction: 'Watch the rollout status for the Deployment.',
        hint: 'Use "kubectl rollout status deployment/web".',
        expectedCommand: 'kubectl rollout status deployment/web',
        explanation:
          'rollout status blocks until the Deployment has the expected number of available Pods.',
      },
      {
        instruction: 'Update the nginx container image to a newer tag.',
        hint: 'Use "kubectl set image deployment/web nginx=nginx:1.28".',
        expectedCommand: 'kubectl set image deployment/web nginx=nginx:1.28',
        explanation:
          'Changing the Pod template starts a new rollout. Kubernetes replaces Pods gradually with the new image.',
      },
      {
        instruction: 'Show the Deployment rollout history.',
        hint: 'Use "kubectl rollout history deployment/web".',
        expectedCommand: 'kubectl rollout history deployment/web',
        explanation:
          'Rollout history helps you see revisions and gives you a rollback target when a release fails. CHANGE-CAUSE stays <none> unless you set the kubernetes.io/change-cause annotation.',
      },
    ],
  },
  {
    id: 'debugging',
    title: 'Debugging Workloads',
    description: 'Use logs, describe, exec, and events to inspect behavior',
    icon: <Terminal className="h-5 w-5" />,
    commands: [
      {
        instruction: 'Read logs from the web Deployment.',
        hint: 'Use "kubectl logs deployment/web".',
        expectedCommand: 'kubectl logs deployment/web',
        explanation:
          'Deployment logs pick a Pod behind the Deployment. For exact debugging, use a specific Pod name.',
      },
      {
        instruction: 'Describe a web Pod to see scheduling and readiness details.',
        hint: 'Use "kubectl describe pod web".',
        expectedCommand: 'kubectl describe pod web',
        explanation:
          'describe pod shows containers, readiness, restarts, volumes, node placement, and recent events.',
      },
      {
        instruction: 'Run a command inside the web Deployment.',
        hint: 'Use "kubectl exec deployment/web -- printenv".',
        expectedCommand: 'kubectl exec deployment/web -- printenv',
        explanation:
          'exec starts a process inside an existing container. Use it sparingly in production and prefer logs/metrics first.',
      },
      {
        instruction: 'List recent namespace events.',
        hint: 'Use "kubectl get events".',
        expectedCommand: 'kubectl get events',
        explanation:
          'Events show scheduling, image pulls, scaling, and warnings. They are often the missing context during incidents.',
      },
    ],
  },
  {
    id: 'config-cleanup',
    title: 'Config & Cleanup',
    description: 'Create config data and safely remove objects',
    icon: <FileText className="h-5 w-5" />,
    commands: [
      {
        instruction: 'Create a ConfigMap for application settings.',
        hint: 'Use "kubectl create configmap app-config --from-literal=LOG_LEVEL=debug".',
        expectedCommand: [
          'kubectl create configmap app-config --from-literal=LOG_LEVEL=debug',
          'kubectl create configmap app-config --from-literal LOG_LEVEL=debug',
        ],
        explanation:
          'ConfigMaps keep non-secret configuration outside container images so you can change behavior without rebuilding.',
      },
      {
        instruction: 'List ConfigMaps.',
        hint: 'Use "kubectl get configmaps".',
        expectedCommand: ['kubectl get configmaps', 'kubectl get cm'],
        explanation:
          'ConfigMaps are namespace-scoped API objects. Pods can consume them as env vars or mounted files.',
      },
      {
        instruction: 'Delete the web Service.',
        hint: 'Use "kubectl delete svc web".',
        expectedCommand: ['kubectl delete svc web', 'kubectl delete service web'],
        explanation:
          'Deleting a Service removes its stable network endpoint, but it does not delete the Pods it selected.',
      },
      {
        instruction: 'Delete the web Deployment and its managed Pods.',
        hint: 'Use "kubectl delete deployment web".',
        expectedCommand: ['kubectl delete deployment web', 'kubectl delete deploy web'],
        explanation:
          'Deleting a Deployment removes the desired state. Its ReplicaSet and Pods are cleaned up by owner references.',
      },
    ],
  },
];

function createInitialState(): KubeClusterState {
  return {
    context: 'devops-lab',
    namespace: 'default',
    nodes: [
      {
        name: 'control-plane-1',
        status: 'Ready',
        role: 'control-plane',
        version: 'v1.32.4',
        cpu: '22%',
        memory: '41%',
      },
      {
        name: 'worker-1',
        status: 'Ready',
        role: 'worker',
        version: 'v1.32.4',
        cpu: '18%',
        memory: '37%',
      },
      {
        name: 'worker-2',
        status: 'Ready',
        role: 'worker',
        version: 'v1.32.4',
        cpu: '27%',
        memory: '46%',
      },
    ],
    deployments: [],
    pods: [],
    services: [
      {
        name: 'kubernetes',
        type: 'ClusterIP',
        selector: 'component=apiserver',
        port: 443,
        targetPort: 6443,
        clusterIP: '10.96.0.1',
      },
    ],
    configMaps: [],
    events: [
      {
        type: 'Normal',
        reason: 'Starting',
        object: 'node/worker-1',
        message: 'Starting kubelet.',
      },
      {
        type: 'Normal',
        reason: 'NodeReady',
        object: 'node/worker-2',
        message: 'Node worker-2 status is now: NodeReady.',
      },
    ],
  };
}

function splitCommand(input: string): string[] {
  const matches = input.match(/"[^"]*"|'[^']*'|\S+/g) || [];
  return matches.map((part) => part.replace(/^["']|["']$/g, ''));
}

function commandMatches(cmd: string, expected: string | string[]) {
  const normalize = (value: string) =>
    value.trim().replace(/\s+/g, ' ').replace(/^k\s+/, 'kubectl ');
  const normalized = normalize(cmd);

  if (Array.isArray(expected)) {
    return expected.some((item) => normalize(item) === normalized);
  }

  return normalize(expected) === normalized;
}

function deploymentHash(deployment: KubeDeployment) {
  return deployment.generation === 1 ? '5d8f7c9b7b' : `6c${deployment.generation}f8d9a4`;
}

function makePods(deployment: KubeDeployment, nodes: KubeNode[]): KubePod[] {
  const hash = deploymentHash(deployment);

  return Array.from({ length: deployment.replicas }, (_, index) => ({
    name: `${deployment.name}-${hash}-${index}`,
    app: deployment.name,
    image: deployment.image,
    status: 'Running' as const,
    restarts: 0,
    age: deployment.generation === 1 ? '45s' : '8s',
    node: nodes[(index % Math.max(nodes.length - 1, 1)) + 1]?.name ?? nodes[0].name,
    logs: [
      `${deployment.name}: starting nginx worker process`,
      `${deployment.name}: GET /healthz 200`,
      `${deployment.name}: ready to serve traffic on port 80`,
    ],
  }));
}

function addEvent(state: KubeClusterState, event: KubeEvent): KubeClusterState {
  return {
    ...state,
    events: [event, ...state.events].slice(0, 8),
  };
}

function normalizeKind(kind: string) {
  if (kind === 'po') return 'pods';
  if (kind === 'pod') return 'pods';
  if (kind === 'deploy') return 'deployments';
  if (kind === 'deployment') return 'deployments';
  if (kind === 'svc') return 'services';
  if (kind === 'service') return 'services';
  if (kind === 'cm') return 'configmaps';
  if (kind === 'configmap') return 'configmaps';
  if (kind === 'node') return 'nodes';
  return kind;
}

function nameFromResource(resource: string) {
  return resource.includes('/') ? resource.split('/')[1] : resource;
}

function getFlagValue(args: string[], flag: string) {
  const inlineValue = args.find((arg) => arg.startsWith(`${flag}=`));
  if (inlineValue) return inlineValue.slice(flag.length + 1);

  const flagIndex = args.indexOf(flag);
  if (flagIndex >= 0) return args[flagIndex + 1];

  return undefined;
}

function formatNodes(nodes: KubeNode[]) {
  return [
    'NAME              STATUS   ROLES           AGE   VERSION',
    ...nodes.map(
      (node) =>
        `${node.name.padEnd(17)} ${node.status.padEnd(8)} ${node.role.padEnd(15)} 14d   ${node.version}`
    ),
  ].join('\n');
}

function formatPods(pods: KubePod[]) {
  if (pods.length === 0) return 'No resources found in default namespace.';

  return [
    'NAME                       READY   STATUS    RESTARTS   AGE',
    ...pods.map(
      (pod) =>
        `${pod.name.padEnd(26)} 1/1     ${pod.status.padEnd(9)} ${String(pod.restarts).padEnd(10)} ${pod.age}`
    ),
  ].join('\n');
}

function formatDeployments(deployments: KubeDeployment[]) {
  if (deployments.length === 0) return 'No resources found in default namespace.';

  return [
    'NAME   READY   UP-TO-DATE   AVAILABLE   AGE',
    ...deployments.map(
      (deployment) =>
        `${deployment.name.padEnd(6)} ${`${deployment.readyReplicas}/${deployment.replicas}`.padEnd(7)} ${String(deployment.replicas).padEnd(12)} ${String(deployment.readyReplicas).padEnd(11)} 45s`
    ),
  ].join('\n');
}

function formatServices(services: KubeService[]) {
  return [
    'NAME         TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)   AGE',
    ...services.map(
      (service) =>
        `${service.name.padEnd(12)} ${service.type.padEnd(11)} ${service.clusterIP.padEnd(14)} <none>        ${service.port}/TCP   1m`
    ),
  ].join('\n');
}

function formatConfigMaps(configMaps: KubeConfigMap[]) {
  if (configMaps.length === 0) return 'No resources found in default namespace.';

  return [
    'NAME         DATA   AGE',
    ...configMaps.map(
      (configMap) =>
        `${configMap.name.padEnd(12)} ${String(Object.keys(configMap.data).length).padEnd(6)} 5s`
    ),
  ].join('\n');
}

function formatEvents(events: KubeEvent[]) {
  if (events.length === 0) return 'No events found in default namespace.';

  return [
    'TYPE      REASON              OBJECT                 MESSAGE',
    ...events.map(
      (event) =>
        `${event.type.padEnd(9)} ${event.reason.padEnd(19)} ${event.object.padEnd(22)} ${event.message}`
    ),
  ].join('\n');
}

function formatAllResources(state: KubeClusterState) {
  return [
    'Pods:',
    formatPods(state.pods),
    '',
    'Deployments:',
    formatDeployments(state.deployments),
    '',
    'Services:',
    formatServices(state.services),
  ].join('\n');
}

function statusColor(status: PodPhase) {
  if (status === 'Running') return 'text-correct-foreground';
  if (status === 'Pending') return 'text-partial-foreground';
  return 'text-wrong-foreground';
}

// The day's cluster model loads only for ?scenario= links.
const K8sScenarioLab = dynamic(
  () => import('@/components/games/k8s30/k8s-scenario-lab').then((m) => m.K8sScenarioLab),
  {
    ssr: false,
    loading: () => (
      <ScenarioSkeleton
        day={parseDayId(new URLSearchParams(window.location.search).get('scenario')) ?? 1}
      />
    ),
  }
);

/**
 * The lessons, or with ?scenario=day01..day30 one day of "30 Days of
 * Kubernetes: Fix the Cluster". The static HTML has the lessons (the Suspense
 * fallback); a script in the page hides them before paint when the link
 * names a day, so the swap after hydration does not flash.
 */
export default function KubernetesTerminalSimulator() {
  return (
    <Suspense fallback={<KubernetesLessons />}>
      <LessonsOrScenario />
    </Suspense>
  );
}

function LessonsOrScenario() {
  // Null outside the Next router (unit tests): the lessons.
  const day = parseDayId(useSearchParams()?.get('scenario'));
  useEffect(() => {
    // A link from a day back to the plain simulator: show the lessons again.
    if (!day) document.documentElement.removeAttribute('data-k8s-scenario');
  }, [day]);
  if (day) return <K8sScenarioLab key={day} day={day} />;
  return <KubernetesLessons />;
}

function KubernetesLessons() {
  const [clusterState, setClusterState] = useState<KubeClusterState>(createInitialState);

  const webDeployment = clusterState.deployments.find((deployment) => deployment.name === 'web');
  const webService = clusterState.services.find((service) => service.name === 'web');

  const findPod = useCallback(
    (name: string) =>
      clusterState.pods.find((pod) => pod.name === name || pod.name.startsWith(name)),
    [clusterState.pods]
  );

  const findDeployment = useCallback(
    (name: string) =>
      clusterState.deployments.find((deployment) => deployment.name === nameFromResource(name)),
    [clusterState.deployments]
  );

  const findService = useCallback(
    (name: string) =>
      clusterState.services.find((service) => service.name === nameFromResource(name)),
    [clusterState.services]
  );

  const createDeployment = useCallback(
    (args: string[]) => {
      const name = args[1];
      const image = getFlagValue(args, '--image');

      if (!name || !image) {
        return 'error: required flag(s) "image" not set';
      }
      if (clusterState.deployments.some((deployment) => deployment.name === name)) {
        return `Error from server (AlreadyExists): deployments.apps "${name}" already exists`;
      }

      const deployment: KubeDeployment = {
        name,
        image,
        replicas: 1,
        readyReplicas: 1,
        generation: 1,
        strategy: 'RollingUpdate',
      };
      const pods = makePods(deployment, clusterState.nodes);

      setClusterState((prev) =>
        addEvent(
          {
            ...prev,
            deployments: [...prev.deployments, deployment],
            pods: [...prev.pods, ...pods],
          },
          {
            type: 'Normal',
            reason: 'ScalingReplicaSet',
            object: `deployment/${name}`,
            message: `Scaled up replica set ${name}-${deploymentHash(deployment)} to 1.`,
          }
        )
      );

      return `deployment.apps/${name} created`;
    },
    [clusterState.deployments, clusterState.nodes]
  );

  const createConfigMap = useCallback(
    (args: string[]) => {
      const name = args[1];
      const pair = getFlagValue(args, '--from-literal');
      const [key, ...valueParts] = pair?.split('=') ?? [];

      if (!name || !key) {
        return 'error: configmap name and --from-literal are required';
      }
      if (clusterState.configMaps.some((configMap) => configMap.name === name)) {
        return `Error from server (AlreadyExists): configmaps "${name}" already exists`;
      }

      setClusterState((prev) =>
        addEvent(
          {
            ...prev,
            configMaps: [...prev.configMaps, { name, data: { [key]: valueParts.join('=') } }],
          },
          {
            type: 'Normal',
            reason: 'Created',
            object: `configmap/${name}`,
            message: `Created ConfigMap ${name}.`,
          }
        )
      );

      return `configmap/${name} created`;
    },
    [clusterState.configMaps]
  );

  const exposeDeployment = useCallback(
    (args: string[]) => {
      const target = args[0]?.includes('/') ? args[0] : args[1];
      const name = nameFromResource(target || '');
      const deployment = findDeployment(name);
      const port = Number(getFlagValue(args, '--port') ?? 80);
      const targetPort = Number(getFlagValue(args, '--target-port') ?? port);
      const type = (getFlagValue(args, '--type') ?? 'ClusterIP') as KubeService['type'];

      if (!deployment) {
        return `Error from server (NotFound): deployments.apps "${name}" not found`;
      }
      if (clusterState.services.some((service) => service.name === name)) {
        return `Error from server (AlreadyExists): services "${name}" already exists`;
      }

      const service: KubeService = {
        name,
        type,
        selector: `app=${name}`,
        port,
        targetPort,
        clusterIP: `10.96.${20 + clusterState.services.length}.17`,
      };

      setClusterState((prev) =>
        addEvent(
          {
            ...prev,
            services: [...prev.services, service],
          },
          {
            type: 'Normal',
            reason: 'Created',
            object: `service/${name}`,
            message: `Created ${type} service for deployment ${name}.`,
          }
        )
      );

      return `service/${name} exposed`;
    },
    [clusterState.services, findDeployment]
  );

  const scaleDeployment = useCallback(
    (args: string[]) => {
      const resource = args[0];
      const name = resource?.includes('/') ? nameFromResource(resource) : args[1] || '';
      const replicas = Number(getFlagValue(args, '--replicas'));
      const deployment = findDeployment(name);

      if (!deployment) return `Error from server (NotFound): deployments.apps "${name}" not found`;
      if (!Number.isFinite(replicas) || replicas < 0)
        return 'error: --replicas must be a non-negative integer';

      const nextDeployment = {
        ...deployment,
        replicas,
        readyReplicas: replicas,
      };
      const nextPods = makePods(nextDeployment, clusterState.nodes);

      setClusterState((prev) =>
        addEvent(
          {
            ...prev,
            deployments: prev.deployments.map((item) =>
              item.name === name ? nextDeployment : item
            ),
            pods: [...prev.pods.filter((pod) => pod.app !== name), ...nextPods],
          },
          {
            type: 'Normal',
            reason: 'ScalingReplicaSet',
            object: `deployment/${name}`,
            message: `Scaled ${name} to ${replicas} replicas.`,
          }
        )
      );

      return `deployment.apps/${name} scaled`;
    },
    [clusterState.nodes, findDeployment]
  );

  const setImage = useCallback(
    (args: string[]) => {
      const resource = args[0];
      const resourceUsesSlash = resource?.includes('/');
      const name = resourceUsesSlash ? nameFromResource(resource || '') : args[1] || '';
      const imagePair = resourceUsesSlash ? args[1] || '' : args[2] || '';
      const [, image] = imagePair.split('=');
      const deployment = findDeployment(name);

      if (!deployment) return `Error from server (NotFound): deployments.apps "${name}" not found`;
      if (!image) return 'error: expected CONTAINER=IMAGE after deployment name';

      const nextDeployment = {
        ...deployment,
        image,
        generation: deployment.generation + 1,
        readyReplicas: deployment.replicas,
      };
      const nextPods = makePods(nextDeployment, clusterState.nodes);

      setClusterState((prev) =>
        addEvent(
          {
            ...prev,
            deployments: prev.deployments.map((item) =>
              item.name === name ? nextDeployment : item
            ),
            pods: [...prev.pods.filter((pod) => pod.app !== name), ...nextPods],
          },
          {
            type: 'Normal',
            reason: 'RollingUpdate',
            object: `deployment/${name}`,
            message: `Updated container image to ${image}.`,
          }
        )
      );

      return `deployment.apps/${name} image updated`;
    },
    [clusterState.nodes, findDeployment]
  );

  const deleteResource = useCallback(
    (args: string[]) => {
      const rawResource = args[0] || '';
      const [rawKind, rawName] = rawResource.includes('/')
        ? rawResource.split('/')
        : [rawResource, args[1]];
      const kind = normalizeKind(rawKind || '');
      const name = rawName;

      if (!kind || !name) return 'error: resource type and name are required';

      if (kind === 'services') {
        const service = findService(name);
        if (!service) return `Error from server (NotFound): services "${name}" not found`;

        setClusterState((prev) =>
          addEvent(
            {
              ...prev,
              services: prev.services.filter((item) => item.name !== service.name),
            },
            {
              type: 'Normal',
              reason: 'Deleted',
              object: `service/${service.name}`,
              message: `Deleted service ${service.name}.`,
            }
          )
        );
        return `service "${service.name}" deleted`;
      }

      if (kind === 'deployments') {
        const deployment = findDeployment(name);
        if (!deployment)
          return `Error from server (NotFound): deployments.apps "${name}" not found`;

        setClusterState((prev) =>
          addEvent(
            {
              ...prev,
              deployments: prev.deployments.filter((item) => item.name !== deployment.name),
              pods: prev.pods.filter((pod) => pod.app !== deployment.name),
            },
            {
              type: 'Normal',
              reason: 'Deleted',
              object: `deployment/${deployment.name}`,
              message: `Deleted deployment and owned Pods.`,
            }
          )
        );
        return `deployment.apps "${deployment.name}" deleted`;
      }

      return `error: delete for ${kind} is not implemented in this lab`;
    },
    [findDeployment, findService]
  );

  const describeResource = useCallback(
    (args: string[]) => {
      const kind = normalizeKind(args[0] || '');
      const name = args[1];

      if (kind === 'pods') {
        const pod = name ? findPod(name) : null;
        if (!pod) return `Error from server (NotFound): pods "${name}" not found`;
        return `Name:         ${pod.name}
Namespace:    ${clusterState.namespace}
Node:         ${pod.node}
Status:       ${pod.status}
IP:           10.244.${pod.name.endsWith('-0') ? '1.23' : '2.41'}
Containers:
  nginx:
    Image:      ${pod.image}
    Ready:      True
    Restarts:   ${pod.restarts}
Events:
  Normal  Scheduled  Successfully assigned default/${pod.name} to ${pod.node}
  Normal  Pulled     Container image "${pod.image}" already present
  Normal  Started    Started container nginx`;
      }

      if (kind === 'services') {
        const service = name ? findService(name) : null;
        if (!service) return `Error from server (NotFound): services "${name}" not found`;
        const endpoints = clusterState.pods
          .filter((pod) => pod.app === service.selector.replace('app=', ''))
          .map((pod, index) => `10.244.${index + 1}.${20 + index}:${service.targetPort}`)
          .join(',');

        return `Name:              ${service.name}
Namespace:         ${clusterState.namespace}
Type:              ${service.type}
IP:                ${service.clusterIP}
Port:              ${service.port}/TCP
TargetPort:        ${service.targetPort}/TCP
Selector:          ${service.selector}
Endpoints:         ${endpoints || '<none>'}`;
      }

      if (kind === 'deployments') {
        const deployment = name ? findDeployment(name) : null;
        if (!deployment)
          return `Error from server (NotFound): deployments.apps "${name}" not found`;
        return `Name:                   ${deployment.name}
Namespace:              ${clusterState.namespace}
Replicas:               ${deployment.replicas} desired | ${deployment.readyReplicas} available
StrategyType:           ${deployment.strategy}
Pod Template:
  Labels:               app=${deployment.name}
  Containers:
   nginx:
    Image:              ${deployment.image}`;
      }

      return `error: describe for ${kind || 'resource'} is not implemented in this lab`;
    },
    [clusterState.namespace, clusterState.pods, findDeployment, findPod, findService]
  );

  const executeKubectlCommand = useCallback(
    (args: string[]) => {
      const command = args[0];
      const rest = args.slice(1);

      switch (command) {
        case 'version':
          // --short was removed in kubectl 1.28; the short output is now the default.
          if (rest.includes('--short')) {
            return `error: unknown flag: --short
See 'kubectl version --help' for usage.`;
          }
          return `Client Version: v1.32.4
Kustomize Version: v5.5.0
Server Version: v1.32.4`;

        case 'config':
          if (rest[0] === 'current-context') return clusterState.context;
          return 'Usage: kubectl config current-context';

        case 'cluster-info':
          return `Kubernetes control plane is running at https://devops-lab.example:6443
CoreDNS is running at https://devops-lab.example:6443/api/v1/namespaces/kube-system/services/kube-dns:dns/proxy`;

        case 'get': {
          const kind = normalizeKind(rest[0] || '');
          if (kind === 'nodes') return formatNodes(clusterState.nodes);
          if (kind === 'pods') return formatPods(clusterState.pods);
          if (kind === 'deployments') return formatDeployments(clusterState.deployments);
          if (kind === 'services') return formatServices(clusterState.services);
          if (kind === 'configmaps') return formatConfigMaps(clusterState.configMaps);
          if (kind === 'events') return formatEvents(clusterState.events);
          if (kind === 'all') return formatAllResources(clusterState);
          return `error: the server does not have a resource type "${rest[0] || ''}"`;
        }

        case 'create':
          if (rest[0] === 'deployment') return createDeployment(rest);
          if (rest[0] === 'configmap') return createConfigMap(rest);
          return 'Usage: kubectl create [deployment|configmap]';

        case 'expose':
          if (rest[0] === 'deployment' || rest[0]?.startsWith('deployment/'))
            return exposeDeployment(rest);
          return 'Usage: kubectl expose deployment NAME --port=PORT';

        case 'scale':
          return scaleDeployment(rest);

        case 'set':
          if (rest[0] === 'image') return setImage(rest.slice(1));
          return 'Usage: kubectl set image deployment/NAME CONTAINER=IMAGE';

        case 'rollout': {
          const action = rest[0];
          const resource = rest[1];
          const deployment = resource ? findDeployment(resource) : null;
          const name = resource ? nameFromResource(resource) : '';
          if (!deployment)
            return `Error from server (NotFound): deployments.apps "${name}" not found`;
          if (action === 'status') {
            return `Waiting for deployment "${deployment.name}" rollout to finish: ${deployment.readyReplicas} of ${deployment.replicas} updated replicas are available...
deployment "${deployment.name}" successfully rolled out`;
          }
          if (action === 'history') {
            // CHANGE-CAUSE comes from the kubernetes.io/change-cause annotation,
            // which nothing in this lab sets, so every revision shows <none>.
            const revisions = Array.from(
              { length: deployment.generation },
              (_, index) => `${String(index + 1).padEnd(10)}<none>`
            );
            return `deployment.apps/${deployment.name}
REVISION  CHANGE-CAUSE
${revisions.join('\n')}`;
          }
          return 'Usage: kubectl rollout [status|history] deployment/NAME';
        }

        case 'logs': {
          const target = rest[0];
          if (!target) return 'error: logs requires a Pod or workload name';
          if (target.startsWith('deployment/')) {
            const deployment = findDeployment(target);
            const pod = deployment
              ? clusterState.pods.find((item) => item.app === deployment.name)
              : null;
            if (!pod)
              return `Error from server (NotFound): deployments.apps "${nameFromResource(target)}" not found`;
            return pod.logs.join('\n');
          }
          const pod = findPod(target);
          if (!pod) return `Error from server (NotFound): pods "${target}" not found`;
          return pod.logs.join('\n');
        }

        case 'describe':
          return describeResource(rest);

        case 'exec': {
          const target = rest[0];
          const commandStart = rest.indexOf('--');
          const commandText =
            commandStart >= 0 ? rest.slice(commandStart + 1).join(' ') : rest.slice(1).join(' ');
          const deployment = target?.startsWith('deployment/') ? findDeployment(target) : null;
          const pod = deployment
            ? clusterState.pods.find((item) => item.app === deployment.name)
            : target
              ? findPod(target)
              : null;
          if (!pod) return `Error from server (NotFound): pods "${target || ''}" not found`;
          if (commandText === 'printenv') {
            return `KUBERNETES_SERVICE_HOST=10.96.0.1
KUBERNETES_SERVICE_PORT=443
HOSTNAME=${pod.name}
NGINX_VERSION=${pod.image.replace('nginx:', '')}`;
          }
          if (commandText === 'hostname') return pod.name;
          return `executed "${commandText}" in ${pod.name}`;
        }

        case 'delete':
          return deleteResource(rest);

        default:
          return `kubectl: unknown command "${command || ''}"`;
      }
    },
    [
      clusterState,
      createConfigMap,
      createDeployment,
      deleteResource,
      describeResource,
      exposeDeployment,
      findDeployment,
      findPod,
      scaleDeployment,
      setImage,
    ]
  );

  const executeCommand = useCallback(
    (rawInput: string): ExecuteResult => {
      const input = rawInput.trim();

      let output = '';
      let outputType: TerminalLine['type'] = 'output';

      const args = splitCommand(input);
      const command = args[0];

      if (input === 'clear') {
        return { output: '', clear: true };
      }

      if (command === 'help') {
        output = `Available commands:
  kubectl version
  kubectl config current-context
  kubectl cluster-info
  kubectl get nodes|pods|deployments|svc|events|all
  kubectl create deployment web --image=nginx:1.27
  kubectl expose deployment web --port=80 --target-port=80
  kubectl scale deployment/web --replicas=4
  kubectl rollout status deployment/web
  kubectl logs deployment/web
  kubectl describe pod web
  kubectl exec deployment/web -- printenv
  ls, ls -l, pwd, cat deployment.yaml, cat service.yaml, clear`;
      } else if (command === 'pwd') {
        output = '/home/devops/kubernetes-lab';
      } else if (command === 'ls') {
        output = args.includes('-l')
          ? `-rw-r--r--  1 devops  devops  334 deployment.yaml
-rw-r--r--  1 devops  devops  156 service.yaml`
          : 'deployment.yaml  service.yaml';
      } else if (input === 'cat deployment.yaml' || input === 'cat ./deployment.yaml') {
        output = SAMPLE_DEPLOYMENT;
      } else if (input === 'cat service.yaml' || input === 'cat ./service.yaml') {
        output = SAMPLE_SERVICE;
      } else {
        if (args[0] === 'kubectl') {
          output = executeKubectlCommand(args.slice(1));
        } else if (args[0] === 'k') {
          output = executeKubectlCommand(args.slice(1));
        } else {
          output = `command not found: ${args[0] || ''}`;
          outputType = 'error';
        }
      }

      if (output.toLowerCase().startsWith('error') || output.includes('unknown command')) {
        outputType = 'error';
      }

      return { output, type: outputType };
    },
    [executeKubectlCommand]
  );

  const onReset = useCallback(() => {
    setClusterState(createInitialState());
  }, []);

  const lab = useTerminalSimulator({
    lessons: LESSONS,
    execute: executeCommand,
    matches: (cmd, command) => commandMatches(cmd, command.expectedCommand),
    successMessage: (command) => `✓ ${command.explanation}`,
    completionKeyStyle: 'index',
    advanceDelayMs: 700,
    historyStyle: 'recent-first',
    promoteOutputType: true,
    guardRepeatCompletion: true,
    onReset,
    // SimComplete signals Opsville, on the render that completes the last command.
    signalOnComplete: false,
    autoFocus: false,
  });
  const { currentCommand, terminalHistory, inputValue, setInputValue, inputRef, submitCommand } =
    lab;
  const ui = useSimLab(lab);
  const expected = currentCommand
    ? Array.isArray(currentCommand.expectedCommand)
      ? currentCommand.expectedCommand[0]
      : currentCommand.expectedCommand
    : undefined;

  return (
    // data-k8s-scenario: K8S30_SCENARIO_HINT in the page set it for a ?scenario= link.
    <SimFrame className="[html[data-k8s-scenario]_&]:invisible">
      <SimLabTop
        title="Kubernetes Terminal Simulator"
        icon={Boxes}
        lessons={LESSONS}
        lab={lab}
        ui={ui}
      />

      {ui.showComplete ? (
        <SimComplete
          title="Lab complete"
          summary="You practiced the core kubectl workflow from cluster inspection to cleanup."
          stats={labStats(lab, LESSONS, ui, { showMe: true })}
          actions={
            <Button type="button" variant="outline" onClick={ui.keepExploring}>
              Keep exploring
            </Button>
          }
          onPlayAgain={ui.startOver}
          playAgainLabel="Start over"
        />
      ) : (
        <SimLabMain
          lessons={LESSONS}
          lab={lab}
          ui={ui}
          task={currentCommand?.instruction}
          hint={currentCommand?.hint}
          showMe={expected}
          terminal={
            <SimTerminal
              label="kubectl"
              status={`${clusterState.context}/${clusterState.namespace}`}
              lines={labLines(terminalHistory, [
                { type: 'success', content: 'Welcome to the Kubernetes terminal lab.' },
                {
                  type: 'muted',
                  content: 'Type "help", run "ls", or follow the current step.',
                },
              ])}
              value={inputValue}
              onChange={setInputValue}
              onSubmit={submitCommand}
              onKeyDown={lab.handleKeyDown}
              inputRef={inputRef}
              placeholder="kubectl get pods"
              autoFocus
              inline
              heightClassName={LAB_SHELL_HEIGHT}
            />
          }
          panels={
            <>
              <SimLabPanel
                title="Cluster"
                defaultOpen
                icon={Server}
                summary={`${clusterState.pods.length} pods, ${clusterState.services.length} services`}
              >
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <Metric label="Nodes" value={clusterState.nodes.length} />
                    <Metric label="Pods" value={clusterState.pods.length} />
                    <Metric label="Services" value={clusterState.services.length} />
                  </div>

                  <StateHeading>Nodes</StateHeading>
                  <ul className="space-y-1.5">
                    {clusterState.nodes.map((node) => (
                      <li key={node.name} className="rounded-md border p-2">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <p className="text-sm font-medium">{node.name}</p>
                          <Badge variant={node.status === 'Ready' ? 'default' : 'secondary'}>
                            {node.status}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                          <span>{node.role}</span>
                          <span>{node.version}</span>
                          <span>cpu {node.cpu}</span>
                          <span>mem {node.memory}</span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <StateHeading>Workloads</StateHeading>
                  {webDeployment ? (
                    <div className="rounded-md border border-primary/30 bg-primary/5 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">deployment/{webDeployment.name}</p>
                        <Badge variant="secondary" className="tabular-nums">
                          {webDeployment.readyReplicas}/{webDeployment.replicas}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        image {webDeployment.image}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No application Deployment yet.</p>
                  )}
                  <ul className="space-y-1.5">
                    {clusterState.pods.map((pod) => (
                      <li key={pod.name} className="rounded-md border p-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate font-mono text-xs">{pod.name}</p>
                          <span className={cn('text-xs font-medium', statusColor(pod.status))}>
                            {pod.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{pod.node}</p>
                      </li>
                    ))}
                  </ul>

                  <StateHeading>Networking</StateHeading>
                  {webService ? (
                    <div className={cn('rounded-md border p-2', SIM_TONE.success.surface)}>
                      <p className="text-sm font-medium">service/{webService.name}</p>
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        {webService.clusterIP}:{webService.port} {'->'} app=
                        {webService.selector.replace('app=', '')}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Expose a Deployment to create a stable Service endpoint.
                    </p>
                  )}

                  <StateHeading>Recent events</StateHeading>
                  <ul className="space-y-1.5">
                    {clusterState.events.slice(0, 4).map((event, index) => (
                      <li key={`${event.reason}-${index}`} className="rounded-md border p-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium">{event.reason}</p>
                          <Badge variant={event.type === 'Normal' ? 'secondary' : 'destructive'}>
                            {event.type}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{event.message}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </SimLabPanel>
              <SimLabPanel title="Manifests" icon={FileText}>
                <div className="space-y-2">
                  <ManifestCard title="deployment.yaml" content={SAMPLE_DEPLOYMENT} />
                  <ManifestCard title="service.yaml" content={SAMPLE_SERVICE} />
                </div>
              </SimLabPanel>
            </>
          }
        />
      )}
    </SimFrame>
  );
}

function StateHeading({ children }: { children: ReactNode }) {
  return (
    <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </h4>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md bg-muted/50 px-2 py-1.5">
      <p className="font-mono text-lg font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function ManifestCard({ title, content }: { title: string; content: string }) {
  return (
    <figure className="overflow-hidden rounded-md border">
      <figcaption className="border-b bg-muted/50 px-2 py-1 font-mono text-xs font-semibold">
        {title}
      </figcaption>
      <pre className="max-h-64 overflow-auto p-2 font-mono text-xs leading-relaxed">
        <code>{content}</code>
      </pre>
    </figure>
  );
}
