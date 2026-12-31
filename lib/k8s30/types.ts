// The scenario files in content/k8s-fix-the-cluster/ and the state the
// browser cluster keeps for them. Kubernetes objects stay plain JSON, as
// kubectl would show them, so patches and JSONPath work on the real shape.

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Json = any;

export interface KubeMeta {
  name: string;
  namespace?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  finalizers?: string[];
  deletionTimestamp?: string;
  [key: string]: Json;
}

export interface KubeObject {
  apiVersion: string;
  kind: string;
  metadata: KubeMeta;
  [key: string]: Json;
}

export interface ScenarioNode {
  name: string;
  taints?: string[];
  cpu?: string;
  memory?: string;
}

/** One pass condition: kubectl get <resource> -o jsonpath=<jsonpath>, compared. */
export interface PassCheck {
  resource: string;
  jsonpath: string;
  equals?: string;
  atLeast?: string;
  contains?: string;
  atMostItems?: number;
  /** A probe object: initialDelaySeconds + failureThreshold x periodSeconds, with Kubernetes defaults. */
  probeSecondsAtLeast?: number;
}

export interface ScenarioFault {
  object: string;
  path: string;
  current: string;
  correct: string;
  /** The index of the fix command that clears it. */
  step: number;
}

/** Output captured on a real cluster, shown while the cluster is in the same state. */
export interface RecordedOutput {
  command: string;
  expect: string;
  /** How many fix commands had run when it was captured. */
  stage: number;
  output: string;
}

export interface K8sScenario {
  id: string;
  day: number;
  /** YYYY-MM-DD, the day it opens (00:00 UTC). */
  date: string;
  title: string;
  brief: string;
  difficulty: string;
  namespace: string;
  nodes: ScenarioNode[];
  objects: KubeObject[];
  files?: Record<string, string>;
  /** Commands run before the objects are created (taints the pods never got past). */
  setupBefore?: string[];
  /** Commands that break the cluster after the objects are created. */
  setup?: string[];
  faults: ScenarioFault[];
  reveal: RecordedOutput[];
  /** The wrong first move. breaksFix: after it, the listed fix no longer works. */
  trap: { command: string; note: string; output?: string; expect?: string; breaksFix?: boolean };
  fix: string[];
  verify: { command: string; expect: string; output?: string }[];
  pass: { description: string; checks: PassCheck[] };
  explanation: { why: string; fix: string; avoid: string };
  lesson: string;
}

/** What a day's file holds before it opens. */
export interface LockedScenario {
  id: string;
  day: number;
  date: string;
  locked: true;
}

export interface PodTemplate {
  metadata?: { labels?: Record<string, string>; annotations?: Record<string, string> };
  spec: Json;
}

export interface SimPod {
  name: string;
  namespace: string;
  owner: { kind: 'Deployment' | 'StatefulSet' | 'Job'; name: string };
  template: PodTemplate;
  hash: string;
  node: string | null;
  restarts: number;
  seq: number;
  deleting: boolean;
  finalizers: string[];
  /** A pod that ended (evicted, completed): kept until deleted. */
  failed?: { status: string };
  /** How the pod looked on the recorded cluster, while that is still true. */
  seed?: { ready: string; status: string; restarts: number };
}

export interface SimJob {
  name: string;
  namespace: string;
  cronJob: string;
  template: PodTemplate;
  labels: Record<string, string>;
}

export interface Revision {
  revision: number;
  template: PodTemplate;
}

export interface ClusterState {
  scenario: K8sScenario;
  namespace: string;
  nodes: KubeObject[];
  /** Every object except pods and jobs, namespaced and cluster-scoped. */
  objects: KubeObject[];
  pods: SimPod[];
  jobs: SimJob[];
  /** Deployment key ("ns/name") -> its revisions, oldest first. */
  revisions: Record<string, Revision[]>;
  /** Deployment key -> the template its pods run (differs while paused). */
  rolled: Record<string, PodTemplate>;
  /** Template JSON -> pod-template-hash, so a template keeps its hash. */
  hashes: Record<string, string>;
  seq: number;
  /** seq when the scenario finished setting up: older pods show an older age. */
  bootSeq: number;
  /** "ns/owner" -> how its broken pods looked on the recorded cluster. */
  seedLooks: Record<string, { status: string; ready: boolean }>;
  /** No command changed the cluster since the last fix step (recorded output still true). */
  clean: boolean;
  /** Fix steps done, in order, or -1 when done out of order. */
  stage: number;
  /** Minutes the cluster has run: CronJobs start a Job per minute. */
  minute: number;
  files: Record<string, string>;
}

export interface RunResult {
  state: ClusterState;
  output: string;
  error: boolean;
  clear?: boolean;
  /** The trap's note, when the command was the scenario's wrong first move. */
  note?: string;
}
