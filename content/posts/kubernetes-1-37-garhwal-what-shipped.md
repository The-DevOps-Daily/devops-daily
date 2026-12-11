---
title: 'Kubernetes 1.37 Garhwal: What Shipped and What Slipped'
excerpt: 'Kubernetes 1.37 landed on August 26 with 67 enhancements: 16 stable, 23 beta, 27 alpha. We checked the release against the June feature-freeze plan, KEP by KEP. Pod Certificates made stable, pod-level resources slipped to 1.38, the GPU-slicing feature everyone watched did not graduate, and the ipvs clock is now running: disabled by default in 1.40, removed in 1.43.'
category:
  name: 'Kubernetes'
  slug: 'kubernetes'
date: '2026-08-27'
publishedAt: '2026-08-27T15:00:00Z'
updatedAt: '2026-12-11T07:07:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Kubernetes
  - cloud-native
  - dra
  - upgrades
  - kube-proxy
---

Kubernetes 1.37 shipped on August 26, right on the schedule set back in June. The release is named **Garhwal**, after the Himalayan region of Uttarakhand, India, and it carries **67 enhancements: 16 graduating to stable, 23 to beta, 27 entering alpha, plus one deprecation**.

When [the 1.37 feature set froze in June](#h2-what-did-the-june-feature-freeze-plan-and-what-changed) we wrote that graduation levels could still slip and that the specifics were "the current plan, not a signed release note". The release note is signed now. This post checks what actually shipped against that plan, sourced from the [official release announcement](https://kubernetes.io/blog/2026/08/26/kubernetes-v1-37-release/), the [v1.37 sneak peek](https://kubernetes.io/blog/2026/07/31/kubernetes-v1-37-sneak-peek/), and the KEP files in [kubernetes/enhancements](https://github.com/kubernetes/enhancements), because third-party roundups disagree with each other on several graduations this cycle. More on that below.

## TLDR

- **Went stable:** Pod Certificates, ClusterTrustBundles, configurable HPA tolerance, KYAML output for kubectl, and DRA device taints and tolerations.
- **Slipped:** pod-level resources was planned to go stable, missed code freeze and stays beta; stable is now planned for 1.38.
- **Did not graduate:** partitionable devices (KEP-4815), the GPU-slicing feature we called the line item to watch in June. It stays beta, where it has been since 1.36.
- **Not in our June write-up:** kube-proxy `ipvs` mode (deprecated since 1.35) gets a `KubeProxyIPVS` feature gate. On 16 November 2026 SIG Network [set out the plan](https://kubernetes.io/blog/2026/11/16/ipvs-removal/): `ipvs` mode is disabled by default in 1.40, so kube-proxy will not start in `ipvs` mode unless you turn the gate back on, and removed in 1.43. See [the ipvs section](#h2-the-operator-checklist-first).
- **Still true from June:** cgroup v1 nodes fail to start kubelet unless you explicitly opt out, so audit before you roll.
- **Fact-check note:** at least one widely shared roundup lists the CBOR serializer as stable in 1.37. The KEP says beta. Check graduations against the KEP files, not against blog posts, ours included.

## Prerequisites

- A cluster you care about upgrading, on 1.35 or 1.36
- Basic familiarity with feature gates and the KEP process
- Ten minutes with your node images before you touch the control plane

## The operator checklist first

Features are optional; breakage is not. Four items in 1.37 belong on the upgrade checklist.

**cgroup v1 nodes will not start.** This was the headline warning at the June freeze, and it shipped as planned. The kubelet fails to initialize on cgroup v1 nodes unless `failCgroupV1: false` is set explicitly, a default that has been in place since 1.35. Modern distributions are on cgroup v2, but long-lived on-prem hosts and custom node images are exactly where v1 lingers. Check before the upgrade, not during.

**The ipvs countdown started.** This one was not in our June write-up; the July sneak peek announced it. kube-proxy's `ipvs` mode has logged a deprecation warning on startup since 1.35, and 1.37 adds the `KubeProxyIPVS` feature gate that will switch it off ([KEP-5495](https://github.com/kubernetes/enhancements/issues/5495)). The stated reason is honest engineering: the kernel ipvs API alone cannot implement Kubernetes Services, so ipvs mode has always leaned on iptables underneath. The successor is nftables mode, and 1.37 kube-proxy also warns when no mode is set, because the default on Linux will move from iptables to nftables in a future release.

**Update, 11 December 2026:** two places in this post gave only the 1.43 removal date. On 16 November 2026 SIG Network's post [Scheduling the removal of the kube-proxy IPVS backend](https://kubernetes.io/blog/2026/11/16/ipvs-removal/) said: "we (Kubernetes SIG Network) now plan to remove it in Kubernetes 1.40." Per the KEP, `ipvs` mode is disabled by default in 1.40, when kube-proxy exits at startup in `ipvs` mode unless you turn the gate back on, and removed in 1.43, when the gate is locked and the code is deleted. Treat 1.40 as the deadline. We [measured iptables, ipvs and nftables at 1k to 10k Services and rehearsed the switch](/posts/kube-proxy-ipvs-removal-1-40-iptables-vs-ipvs-vs-nftables).

Find out what you are running:

```bash
kubectl -n kube-system get configmap kube-proxy \
  -o jsonpath='{.data.config\.conf}' | grep 'mode:'
```

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "1.35", "sub": "ipvs deprecated, warns", "icon": "activity", "tone": "amber" },
    { "label": "1.37", "sub": "KubeProxyIPVS gate added", "icon": "gear", "tone": "amber" },
    { "label": "1.40", "sub": "disabled by default, kube-proxy exits", "icon": "shield", "tone": "red" },
    { "label": "1.43", "sub": "removed, code deleted", "icon": "shield", "tone": "red" },
    { "label": "nftables", "sub": "the successor backend", "icon": "net", "tone": "green" }
  ]
}
```

At three releases a year, 1.40 lands around August 2027, three releases after 1.37. That is less runway than the 1.43 date suggested, and fleet migrations that touch every node's traffic path need all of it.

**Static pods lose API references.** Static pods can no longer reference Secrets or ConfigMaps through `secretRef` or `configMapRef`, and the `PreventStaticPodAPIReferences` feature gate is gone ([#140226](https://github.com/kubernetes/kubernetes/issues/140226)). The logic: static pods are not created through the API server, so they should not consume API objects. If your control-plane manifests or node bootstrap tooling relied on this, they break here.

**kubectl run --filename is deprecated.** A small one, but it shows up in scripts: `kubectl run -f` never actually used the file for anything beyond what the CLI flags provided, and it is now deprecated ([#138671](https://github.com/kubernetes/kubernetes/issues/138671)). Use `kubectl apply -f` or `kubectl create -f`.

## What made stable, and why it matters

We checked each of these against the KEP's `kep.yaml` and against the enhancement issue's status at code freeze. `kep.yaml` records the planned milestone, not what merged, and that difference caught us once (see the next section).

**Configurable HPA tolerance ([KEP-4951](https://github.com/kubernetes/enhancements/issues/4951), stable 1.37).** The Horizontal Pod Autoscaler's scaling tolerance was a cluster-wide constant (10%) for a decade. It is now settable per HPA, which is the difference between one twitchy workload flapping and being able to tune that one workload without touching the fleet:

```yaml
behavior:
  scaleUp:
    tolerance: 0.03 # this HPA reacts to a 3% metric change
  scaleDown:
    tolerance: 0.15 # but scales down lazily
```

**Pod Certificates ([KEP-4317](https://github.com/kubernetes/enhancements/issues/4317), stable 1.37) and ClusterTrustBundles ([KEP-3257](https://github.com/kubernetes/enhancements/issues/3257), stable 1.37).** Together these are the release's quiet workload-identity story: pods can obtain X.509 certificates through a `PodCertificateRequest` API and a projected volume, and clusters get a first-class object for distributing trust anchors. If you run a service mesh or cert-manager purely to give workloads certificates and roots, the primitives to do it with less machinery are now GA.

**KYAML output for kubectl ([KEP-5295](https://github.com/kubernetes/enhancements/issues/5295), stable 1.37).** `kubectl get ... -o kyaml` emits a flow-style YAML subset designed to dodge the classic YAML traps (the Norway problem, accidental type coercion, whitespace sensitivity). Worth adopting in scripts that parse kubectl output.

**DRA device taints and tolerations ([KEP-5055](https://github.com/kubernetes/enhancements/issues/5055), stable 1.37).** Drivers or admins can taint a device (degraded, scheduled for maintenance) and workloads tolerate it or avoid it, the same mental model as node taints, applied per accelerator. This is the DRA graduation of the cycle.

## What slipped: pod-level resources

**Pod-level resources ([KEP-2837](https://github.com/kubernetes/enhancements/issues/2837), alpha 1.32, beta 1.34; stable planned for 1.37, now 1.38).** It was on the 1.37 stable list at feature freeze, but its code was not merge-ready at code freeze on 23 July, so it was removed from the 1.37 milestone and stays beta. The feature itself is unchanged: you can set CPU and memory requests and limits for the pod as a whole, not only per container. Sidecar-heavy pods get the practical win: instead of padding every container's request for its worst case, you give the pod a shared budget that containers draw from.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: app-with-sidecars
spec:
  resources: # pod-level, still beta in 1.37 (stable planned for 1.38)
    requests:
      cpu: '1'
      memory: 1Gi
    limits:
      memory: 2Gi
  containers:
    - name: app
      image: registry.example.com/app:1.4.2
    - name: log-shipper
      image: registry.example.com/shipper:2.1.0
      # no per-container requests needed; the pod budget covers both
```

## The GPU story: what did not graduate

In June we called **partitionable devices ([KEP-4815](https://github.com/kubernetes/enhancements/issues/4815))**, the framework for slicing one physical GPU into independently schedulable logical devices, "the 1.37 line item to read the KEP on". When we checked the KEP at release: alpha in 1.33, beta in 1.36, and its latest recorded milestone was still **v1.36**. It did not graduate in 1.37.

That is not a failure, it is how the process is supposed to work: graduating a scheduling-critical feature takes production evidence, and one more cycle at beta is the boring, correct call. But if you planned 2026 GPU capacity around it going GA this cycle, adjust: it remains beta, feature-gated, and subject to change. The DRA work that did land, device taints going stable and device status reporting IPs and MAC addresses in resource claims, keeps hardening the platform underneath it.

## What did the June feature freeze plan, and what changed?

Most of the June plan shipped, and on schedule. The enhancements freeze closed the 1.37 feature list on 17 June 2026 (16 June, anywhere on Earth), code freeze followed on 23 July, and the release came out on 26 August as planned. Three things changed after the freeze: pod-level resources slipped to 1.38, partitionable devices did not graduate, and the kubelet change that would have required containerd 2.0 moved to 1.38. The cgroup v1 change shipped as warned, and the `ipvs` feature gate, which was not in our June write-up, was added.

| Item                                                                                                                 | Plan at the June freeze                                    | What 1.37 shipped                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Partitionable devices ([KEP-4815](https://github.com/kubernetes/enhancements/issues/4815))                           | The GPU feature to watch and test in staging               | Did not graduate, still beta. See [the GPU story](#h2-the-gpu-story-what-did-not-graduate)                                                                                                                                           |
| Pod-level resources ([KEP-2837](https://github.com/kubernetes/enhancements/issues/2837))                             | On the list to go stable                                   | Missed code freeze, still beta, stable planned for 1.38. See [what slipped](#h2-what-slipped-pod-level-resources)                                                                                                                    |
| cgroup v1 nodes                                                                                                      | kubelet fails to start unless `failCgroupV1: false` is set | Shipped as planned. The default has been `true` since 1.35, and the override still works in 1.37                                                                                                                                     |
| kubelet `--cgroup-driver` flag and its fallback ([KEP-4033](https://github.com/kubernetes/enhancements/issues/4033)) | Removed in 1.37, so nodes need containerd 2.0              | Not removed. The removal moved to 1.38 "to align with containerd v1.7 support" ([#139121](https://github.com/kubernetes/kubernetes/pull/139121)). Plan the move to containerd 2.0 before 1.38                                        |
| kube-proxy `ipvs` mode                                                                                               | Not in the plan                                            | `KubeProxyIPVS` gate added. Disabled by default in 1.40 and removed in 1.43 ([kubernetes.io, 16 November 2026](https://kubernetes.io/blog/2026/11/16/ipvs-removal/)). See [the operator checklist](#h2-the-operator-checklist-first) |

The containerd row is the one to act on. A node on containerd 1.7 still gets the kubelet fallback in 1.37, and the kubelet reports it with the `cri_losing_support` metric. KEP-4033 plans to remove the fallback in 1.38, and from then on that node's kubelet will not start.

## A note on trusting release roundups

While fact-checking this post we found third-party 1.37 roundups disagreeing with each other: one lists the CBOR serializer as graduating to stable, another lists ClusterTrustBundles as beta. The KEP files say otherwise: **CBOR ([KEP-4222](https://github.com/kubernetes/enhancements/issues/4222)) is beta in 1.37** with an empty stable milestone, and ClusterTrustBundles is stable.

:::tip
For any graduation claim, check two things in [kubernetes/enhancements](https://github.com/kubernetes/enhancements): the KEP's `kep.yaml`, which lists the planned milestone per stage, and the enhancement issue, which shows whether it stayed in the milestone after code freeze. `kep.yaml` alone is a plan, not a result: we first listed pod-level resources as stable in 1.37 from its `kep.yaml`, and it had slipped. Thirty seconds of checking beats propagating someone else's summary, and this applies to our summaries too.
:::

## What to do now

1. **Audit nodes for cgroup v1 and containerd versions** before scheduling the upgrade. The kubelet-will-not-start failure mode is the one that turns an upgrade window into an incident.
2. **Record your kube-proxy mode.** If it is `ipvs`, open a migration ticket now with a 1.40 deadline, and evaluate nftables mode (kernel 5.13+) rather than falling back to iptables. Our [ipvs to nftables measurements and migration checklist](/posts/kube-proxy-ipvs-removal-1-40-iptables-vs-ipvs-vs-nftables) cover what changes and how to roll back.
3. **Grep manifests for static pods using `secretRef`/`configMapRef`** and for scripts calling `kubectl run -f`. Both are cheap to fix ahead of time.
4. **If sidecar padding inflates your requests, trial pod-level resources** in staging; it is still beta in 1.37 (stable is planned for 1.38), and it directly reduces over-provisioning.
5. **If you planned around GPU partitioning going GA, revisit the plan.** It is still beta. Test it behind the gate, do not bet capacity on it.

1.37 confirms the pattern we described in June: steady hardening for AI hardware, fewer escape hatches for legacy node configuration, and deprecations that arrive with multi-release clocks attached. The upgrade should be calm, provided the checklist above is boring by the time you start it.
