---
title: 'Kubernetes 1.40 Disables IPVS by Default: iptables vs IPVS vs nftables at up to 10,000 Services, Measured'
excerpt: 'kube-proxy ipvs mode is disabled by default in Kubernetes 1.40 and removed in 1.43. We ran iptables, ipvs and nftables side by side at 1,000, 5,000 and 10,000 Services, switched a running 10k-Service cluster from ipvs to nftables and back, and rehearsed the 1.40 failure on 1.37. Here are the numbers, what broke during the switch, and a migration checklist with a rollback.'
category:
  name: 'Kubernetes'
  slug: 'kubernetes'
date: '2026-12-11'
publishedAt: '2026-12-11T07:07:00Z'
updatedAt: '2026-12-11T07:07:00Z'
readingTime: '28 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
coverArt: kubernetes-blueprint
tags:
  - Kubernetes
  - kube-proxy
  - nftables
  - IPVS
  - iptables
  - Networking
  - Upgrades
---

kube-proxy's `ipvs` mode is disabled by default in Kubernetes 1.40 and removed in 1.43. SIG Network [set out the plan on 16 November 2026](https://kubernetes.io/blog/2026/11/16/ipvs-removal/): from 1.40 kube-proxy refuses to start in `ipvs` mode unless you turn a deprecated feature gate back on, and in 1.43 the code is deleted, so 1.40 is the practical deadline. If you picked ipvs years ago because iptables did not scale, the question is what you lose by moving. We measured all three Linux modes side by side at 1,000, 5,000 and 10,000 Services on Kubernetes 1.37: nftables was the fastest at every size, on new connections, on getting new endpoints into service, and on CPU. The move itself is where the risk is. Switching a 10,000-Service node from ipvs to nftables the way the upstream post describes cut new connections through the Service we probed for almost two minutes, and broke an established one. This post has the numbers, the reason for that outage, and a migration checklist with a rollback.

## TL;DR

- **Dates:** `ipvs` mode is disabled by default in 1.40 (expected around August 2027) and removed in 1.43. Disabled by default means kube-proxy in `ipvs` mode exits at startup unless `KubeProxyIPVS: true` is set, so plan for 1.40. You can rehearse the failure on 1.37 today.
- **nftables beat ipvs on every median we measured but one.** At 10,000 Services: a new connection's handshake took 184 us (ipvs 279, iptables 453), new endpoints worked after 517 ms (ipvs 2.7 s, iptables 3.4 s), and kube-proxy used 0.5 cores under endpoint churn (ipvs 1.3, iptables 0.8). The exception: a brand-new Service at 1,000 Services worked sooner in ipvs mode, probably helped by a default. Tail latency we could not rank.
- **iptables mode slowed down pod-to-pod connections too**, not only Service traffic: direct handshakes from a pod to a pod on the same node went from 222 us to 662 us between 1,000 and 10,000 Services.
- **The switch is not a restart.** The new kube-proxy deletes the old mode's rules first. At 10,000 Services, the new nftables kube-proxy finished its first sync 116 s after the change, and new connections through the ClusterIP we probed failed until then; the established connection broke. Drain each node before you switch it.
- **Rollback worked** (back to ipvs, no reboot, the established connection survived). Until 1.40 it is a ConfigMap change; on 1.40 to 1.42 it also needs the gate turned back on; from 1.43, when ipvs is removed, there is nothing to roll back to.
- **From iptables the switch was worse:** new connections through the probed Service failed for about four and a half minutes at 10,000 Services, and even a plain kube-proxy restart in iptables mode took 501 s to finish its first sync.
- Watch out for kube-proxy's own CPU metric: it missed 8% to 86% of the work, which runs in `iptables-restore`, `nft` and `ipset` child processes.

## Prerequisites

- A Kubernetes cluster you can change kube-proxy's configuration on, or a test cluster. Managed platforms usually own kube-proxy; check your provider's notes instead of editing it yourself.
- `kubectl` access to `kube-system`.
- Linux nodes with kernel 5.13 or later for `nftables` mode. Upstream also recommends Kubernetes 1.36 or later, because some nftables performance fixes were not backported.
- To rerun our numbers: a machine with Docker and about 16 GB of RAM (we used a throwaway 8 vCPU droplet) and the [demo repo](https://github.com/The-DevOps-Daily/kube-proxy-ipvs-to-nftables).

## What 1.40 changes, and where the dates come from

`ipvs` mode has been deprecated since 1.35, and each release since has tightened it. Here is what each source says:

| Date               | Source                                                                                                                                                                                               | What it says                                                                                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2025-12-17 (1.35)  | [1.35 changelog](https://github.com/kubernetes/kubernetes/blob/master/CHANGELOG/CHANGELOG-1.35.md), [#134539](https://github.com/kubernetes/kubernetes/pull/134539)                                  | `ipvs` mode is deprecated, and kube-proxy logs a warning when it starts in that mode.                                                                                                                                       |
| 2026-05-27         | [KEP-5495](https://github.com/kubernetes/enhancements/tree/master/keps/sig-network/5495-deprecate-ipvs-mode-in-kube-proxy), updated in [#6120](https://github.com/kubernetes/enhancements/pull/6120) | 1.37 adds a `KubeProxyIPVS` feature gate, on by default. In 1.40 it goes off by default, and kube-proxy in `ipvs` mode "will exit with an error listing the valid modes". 1.43 locks the gate and deletes `pkg/proxy/ipvs`. |
| 2026-08-26 (1.37)  | [1.37 changelog](https://github.com/kubernetes/kubernetes/blob/master/CHANGELOG/CHANGELOG-1.37.md), [#139397](https://github.com/kubernetes/kubernetes/pull/139397)                                  | The `KubeProxyIPVS` gate ships. kubeadm also warns about `ipvs` mode.                                                                                                                                                       |
| 2026-11-16         | [Scheduling the removal of the kube-proxy IPVS backend](https://kubernetes.io/blog/2026/11/16/ipvs-removal/), Dan Winship, SIG Network                                                               | "we (Kubernetes SIG Network) now plan to remove it in Kubernetes 1.40. All ipvs users should therefore be planning to migrate to either the nftables or iptables backends."                                                 |
| checked 2026-12-03 | [Virtual IPs and Service Proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/)                                                                                                      | "Support for ipvs mode will be disabled by default from Kubernetes v1.40 (you can re-enable it with the KubeProxyIPVS feature gate); ipvs mode will be fully removed in Kubernetes v1.43."                                  |

The blog post says "remove it in Kubernetes 1.40", and the KEP and the docs say disabled by default in 1.40 and removed in 1.43. They describe the same plan. Disabled by default means an `ipvs` node stops working on 1.40 unless someone turns the gate back on, and in 1.43 that escape hatch goes too. For planning, treat 1.40 as the deadline. At three minor releases a year (1.35 shipped on 17 December 2025, 1.36 on 22 April 2026, 1.37 on 26 August 2026), 1.40 lands around August 2027. Our [Kubernetes 1.37 release post](/posts/kubernetes-1-37-garhwal-what-shipped) gave only the 1.43 removal date in two places; it now gives both dates everywhere.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "1.35", "sub": "deprecated, logs a warning", "icon": "activity", "tone": "amber" },
    { "label": "1.37", "sub": "KubeProxyIPVS gate, on", "icon": "gear", "tone": "amber" },
    { "label": "1.40", "sub": "disabled by default: kube-proxy exits", "icon": "shield", "tone": "red" },
    { "label": "1.43", "sub": "removed: gate locked, code deleted", "icon": "shield", "tone": "red" },
    { "label": "nftables", "sub": "the replacement", "icon": "net", "tone": "green" }
  ]
}
```

The reasons are in the blog post. IPVS was added to fix two iptables problems: a linear rule walk for every new connection, and a full ruleset rewrite on every change. But the kernel IPVS API "has turned out to be a bad match for the Kubernetes Services API", has no batch updates, and needed iptables and ipsets underneath for everything beyond load balancing, so it inherited iptables' problems and its future: Red Hat plans to remove the iptables API from RHEL. The blog also explains why the IPVS schedulers people liked, such as `mh` (Maglev hashing), do not help in Kubernetes: each node's kube-proxy schedules on its own, without the other nodes' state.

## Are you running ipvs?

The mode is in the kube-proxy ConfigMap on kubeadm-style clusters:

```bash
kubectl -n kube-system get configmap kube-proxy \
  -o jsonpath='{.data.config\.conf}' | grep '^mode:'
```

An empty value means the default, which is still `iptables` on Linux. Since 1.37 kube-proxy also warns when the mode is not set explicitly, because the default will move to `nftables` in a future release. The running kube-proxy tells you directly, and on 1.35 and later an `ipvs` node says so at startup. These are the lines our 1.37.0 kube-proxies printed:

```terminal
{
  "title": "kube-proxy 1.37.0 in ipvs mode, both nodes",
  "steps": [
    {
      "cmd": "kubectl -n kube-system logs -l k8s-app=kube-proxy --tail=-1 | grep -E 'deprecated|Proxier'",
      "output": "I1203 18:36:49.696703       1 server_linux.go:191] \"Using ipvs Proxier\"\nE1203 18:36:49.696732       1 server_linux.go:193] \"The ipvs proxier has been deprecated and will be disabled by default in Kubernetes 1.40 and removed in Kubernetes 1.43. Migrate to the 'nftables' proxier instead.\"\nI1203 18:36:42.292588       1 server_linux.go:191] \"Using ipvs Proxier\"\nE1203 18:36:42.292608       1 server_linux.go:193] \"The ipvs proxier has been deprecated and will be disabled by default in Kubernetes 1.40 and removed in Kubernetes 1.43. Migrate to the 'nftables' proxier instead.\""
    }
  ]
}
```

On a node, `ip link show kube-ipvs0` is the quickest tell: `ipvs` mode binds every ClusterIP to that dummy interface.

## The lab

Everything ran on one throwaway DigitalOcean droplet (8 vCPU, 16 GB, Ubuntu 24.04, kernel 6.8) with a 2-node [kind](https://kind.sigs.k8s.io/) cluster on Kubernetes 1.37.0. Each run started from a new cluster with kube-proxy in one mode, and changed nothing else: the kube-proxy settings are kind's and kubeadm's defaults. We used the same kind-on-a-droplet approach when we [measured service mesh overhead](/posts/service-mesh-sidecars-vs-ambient-overhead-measured).

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "client pod", "icon": "pod", "tone": "blue" },
    { "label": "ClusterIP :80", "icon": "net", "tone": "accent" },
    { "label": "kube-proxy rules", "icon": "gear", "tone": "amber" },
    { "label": "backend pod :8080", "icon": "pod", "tone": "green" }
  ],
  "groups": [
    {
      "label": "droplet, 8 vCPU, kernel 6.8",
      "sub": "kind, Kubernetes 1.37.0",
      "icon": "server",
      "tone": "slate",
      "groups": [
        { "label": "kpm-control-plane", "sub": "API server, etcd, kube-proxy", "icon": "k8s", "tone": "violet" },
        {
          "label": "kpm-worker",
          "sub": "the kube-proxy we measure",
          "icon": "k8s",
          "tone": "blue",
          "nodes": [
            { "label": "10 backends", "sub": "Go HTTP server", "icon": "pod", "tone": "green" },
            { "label": "3 clients", "sub": "probe binary", "icon": "pod", "tone": "blue" }
          ]
        }
      ]
    }
  ]
}
```

If Services, ClusterIPs and EndpointSlices are new to you, the [Services and DNS chapter](/guides/introduction-to-kubernetes/05-services-and-networking) of our Kubernetes guide covers them, and the [Kubernetes networking simulator](/games/kubernetes-networking-cni-simulator) shows the packet path through kube-proxy's rules. Ten backend pods and three client pods run on the worker, so every measured connection goes through the worker's kube-proxy rules. The Services have no selector. Each gets a hand-written EndpointSlice with 3 endpoints chosen from the 10 backend pods, so 10,000 Services means 30,000 endpoints, all reachable, without 10,000 pods. They are 30,000 references to only 10 pod IPs on the same node, which is less varied than a real cluster, but kube-proxy builds its rules from Services and EndpointSlices alone, so it programs them like any other Service. Each run grows the cluster to 1,000, then 5,000, then 10,000 Services, and at each size measures:

- **New-connection latency:** 3,000 TCP handshakes, one at a time, to random ClusterIPs, and 3,000 straight to the pod IPs as a baseline.
- **Throughput:** 15 seconds of HTTP requests with a new connection each, 16 workers, random ClusterIPs.
- **Programming latency:** the time from an API write until the ClusterIP answers from a client pod. Two kinds: an existing Service with no endpoints gets three (what happens when the first pods behind a Service become ready), and a brand-new Service.
- **Churn:** about 20 EndpointSlice updates per second for 60 to 70 seconds (the last programming trial could run past the minute), with programming-latency trials running during it.
- **kube-proxy cost:** CPU of the whole kube-proxy container from its cgroup, memory from its `/metrics`, idle, under churn, and during the bulk add; rule and object counts on the node.

Every mode ran twice, on a new cluster each time, with the order reversed in the second round (iptables, ipvs, nftables, then nftables, ipvs, iptables). Percentiles pool both rounds; where the two rounds differ, both are shown.

```github
https://github.com/The-DevOps-Daily/kube-proxy-ipvs-to-nftables
```

## New connections: nftables stays flat, iptables taxes everything

A new TCP connection to a ClusterIP took about the same time in nftables mode at 10,000 Services as at 1,000. In iptables mode it more than doubled, and connections that never touched a Service tripled.

```chart
{
  "type": "line",
  "title": "TCP handshake to a ClusterIP, median",
  "unit": "us",
  "caption": "6,000 handshakes per point (3,000 in each of 2 rounds), one at a time, random ClusterIP, client and backends on the same kind worker. Dashed: the same client pod type connecting straight to a backend pod IP in iptables mode. Kubernetes 1.37.0, kernel 6.8, 8 vCPU droplet.",
  "x": ["1,000 Services", "5,000 Services", "10,000 Services"],
  "series": [
    { "name": "iptables", "data": [206, 326, 453] },
    { "name": "ipvs", "data": [195, 209, 279] },
    { "name": "nftables", "data": [174, 184, 184] },
    { "name": "iptables, direct to pod IP", "data": [222, 434, 662], "dash": "6 5" }
  ]
}
```

| Mode     |  1,000 |  5,000 | 10,000 | Direct to pod IP at 10,000 |
| -------- | -----: | -----: | -----: | -------------------------: |
| iptables | 206 us | 326 us | 453 us |                     662 us |
| ipvs     | 195 us | 209 us | 279 us |                     235 us |
| nftables | 174 us | 184 us | 184 us |                     171 us |

The dashed line is the surprise. In iptables mode the first packet of a new connection from a pod walks kube-proxy's `KUBE-SERVICES` chain, one rule per Service port, before it is known not to be a Service. A connection to a ClusterIP stops at its own rule, on average halfway down; a connection to a pod IP matches nothing and walks all of it. So at 10,000 Services, iptables made pod-to-pod connections slower (662 us) than Service connections (453 us), and 3.9 times slower than nftables. This is the O(n) rule walk that [the nftables announcement](https://kubernetes.io/blog/2025/02/28/nftables-kube-proxy/) describes; we did not expect it to show this clearly on traffic that has nothing to do with Services. nftables does one lookup in a verdict map and stayed flat (174 to 184 us, 6%). ipvs does a hash lookup but still grew 43%, from 195 to 279 us; we did not find out why.

nftables was the fastest of the three at every size: its median handshake was 11% shorter than ipvs's at 1,000 Services and 34% shorter at 10,000. The upstream post says the same, more modestly: nftables is "very slightly" faster than ipvs, and the point is that it is not slower.

What we could not rank: the tails. p99 moved by up to 5 times between the two rounds of the same configuration (nftables at 10,000 Services: 0.9 ms, then 4.2 ms), and the pod-IP baseline moved with it, so most of it is the shared-vCPU droplet. One tail did repeat: at 10,000 Services, ipvs had 98 and 117 handshakes over 2 ms out of 3,000 in the two rounds, against 9 and 66 for nftables. In the same configuration ipvs kube-proxy used 0.13 to 0.16 of a core while nothing changed, resyncing every 30 seconds. We think the two are related, but we did not prove it.

Throughput, 15 seconds of new-connection HTTP requests from 16 workers, was noisy too: the two rounds of one configuration differed by up to a third. At 10,000 Services nftables was ahead in both rounds (7,041 and 6,632 requests per second, against 5,132 and 4,075 for iptables and 5,090 and 4,324 for ipvs). ipvs was the only mode with failed requests: 27 of 462,937 timed out at the 2-second client timeout, spread over all three sizes. We did not trace the cause.

## Programming: how long until a change works

This is the number people feel when pods become ready: it takes this long before the node sends them traffic. We measured it from the API write to the first successful connection from a client pod, with 5 ms resolution.

```chart
{
  "type": "line",
  "title": "Endpoints added to a Service, until the ClusterIP answers (median)",
  "unit": "ms",
  "caption": "30 trials per point (15 per round), nothing else changing. Includes the API write (about 15 ms) and the watch delivery to kube-proxy. kube-proxy defaults: minSyncPeriod 1 s for iptables and nftables, 0 s for ipvs.",
  "x": ["1,000 Services", "5,000 Services", "10,000 Services"],
  "series": [
    { "name": "iptables", "data": [134, 1215, 3360] },
    { "name": "ipvs", "data": [232, 611, 2727] },
    { "name": "nftables", "data": [60, 231, 517] }
  ]
}
```

| Mode, at 10,000 Services | Endpoints added, idle | Endpoints added, during churn | New Service | New Service right after adding 5,000 |
| ------------------------ | --------------------: | ----------------------------: | ----------: | -----------------------------------: |
| iptables                 |  3,360 ms (p90 5,790) |                      5,588 ms |    6,196 ms |                     4,289 / 3,859 ms |
| ipvs                     |  2,727 ms (p90 4,955) |                      2,580 ms |    4,262 ms |                    10,828 / 7,458 ms |
| nftables                 |      517 ms (p90 646) |                      1,124 ms |    1,919 ms |                     3,769 / 2,305 ms |

Medians; the last column is one trial per round. The endpoints trial creates the Service without endpoints, waits 2.5 s and then adds them, and we did not verify that the empty Service had been programmed by then. An early connection attempt refused by the no-endpoints rule is a sign that it had; in iptables mode at 10,000 Services none of the 30 trials had a refused attempt, so that number may include the Service's own sync. In every other configuration at least 23 of 30 trials had one.

nftables was the fastest at every size for the most common change. At 10,000 Services it put new endpoints into service in about half a second, where iptables and ipvs took about 3 seconds at the median and 5 to 6 at p90.

The one place ipvs won was a brand-new Service at 1,000 Services: 696 ms against 1,092 ms for nftables. We think that is mostly a default rather than the backend: a new Service arrives as two changes, and kube-proxy's default `minSyncPeriod` is 0 for ipvs and 1 second for nftables (more on that below), so nftables waits about a second before it may apply the second change. We did not rerun with equal settings to prove it. At 5,000 and 10,000 Services the sync time outgrows that second and nftables wins again.

The last column checks the blog post's claim that ipvs, lacking batch updates, can be slower than iptables "when making a large number of changes at once". It was: a Service created right after 5,000 others took 7.5 to 10.8 seconds to work in ipvs mode, against 3.9 to 4.3 for iptables and 2.3 to 3.8 for nftables.

## What kube-proxy costs

```chart
{
  "type": "line",
  "title": "kube-proxy CPU under endpoint churn",
  "unit": " cores",
  "caption": "Whole kube-proxy container (cgroup cpu.stat, including the iptables-restore, nft and ipset processes it runs) during 60 to 70 s of about 20 EndpointSlice updates per second. Mean of 2 rounds; the rounds were within 15% of each other.",
  "x": ["1,000 Services", "5,000 Services", "10,000 Services"],
  "series": [
    { "name": "iptables", "data": [0.16, 0.54, 0.82] },
    { "name": "ipvs", "data": [1.11, 1.29, 1.33] },
    { "name": "nftables", "data": [0.08, 0.29, 0.50] }
  ]
}
```

| Mode, at 10,000 Services |            CPU, idle |         CPU, churn | Syncs per minute of churn |    Sync p50 | CPU to absorb 5,000 new Services | kube-proxy RSS |
| ------------------------ | -------------------: | -----------------: | ------------------------: | ----------: | -------------------------------: | -------------: |
| iptables                 | 0.001 to 0.009 cores | 0.80 to 0.84 cores |                   15 / 13 | 3.2 / 3.2 s |                       51 to 60 s | 171 to 178 MiB |
| ipvs                     |   0.13 to 0.16 cores | 1.32 to 1.34 cores |                   20 / 17 | 3.1 / 3.3 s |                       76 to 79 s | 148 to 152 MiB |
| nftables                 |        < 0.001 cores | 0.48 to 0.51 cores |                   36 / 33 | 0.8 / 0.8 s |                       39 to 41 s | 156 to 158 MiB |

Ranges are the two rounds. Syncs and sync p50 are the IPv4 proxier's (kube-proxy runs one per IP family); the p50 comes from kube-proxy's own histogram, whose buckets double in size, so it is approximate.

ipvs was the most expensive mode under churn at every size, already 1.1 cores at 1,000 Services. Its `minSyncPeriod` of 0 probably contributes: it starts the next sync as soon as one ends (101 to 110 syncs per minute at 1,000 Services, against 50 for iptables and 56 to 57 for nftables), so each sync covers fewer changes. It also used 0.13 to 0.16 cores at 10,000 Services with nothing changing, which fits a full resync every 30 seconds (its `syncPeriod`). nftables did the same job with fewer cores and syncs that were about four times shorter.

## What each mode writes on the node

Here is one Service, `10.96.16.1:80` with three endpoints, as each mode programmed it on a small 200-Service cluster:

```terminal
{
  "title": "One Service, 10.96.16.1:80 with 3 endpoints, in each mode (200-Service clusters)",
  "autoplay": false,
  "steps": [
    {
      "comment": "ipvs mode: one IPVS virtual server per Service port, one real server per endpoint"
    },
    {
      "cmd": "nsenter -t 928813 -n ipvsadm -Ln -t 10.96.16.1:80",
      "output": "Prot LocalAddress:Port Scheduler Flags\n  -> RemoteAddress:Port           Forward Weight ActiveConn InActConn\nTCP  10.96.16.1:80 rr\n  -> 10.244.1.10:8080             Masq    1      0          0         \n  -> 10.244.1.11:8080             Masq    1      0          0         \n  -> 10.244.1.12:8080             Masq    1      0          0"
    },
    {
      "comment": "nftables mode: one element in the service-ips verdict map"
    },
    {
      "cmd": "kubectl -n kube-system exec kube-proxy-bs7kb -- nft list map ip kube-proxy service-ips | grep '10.96.16.1 ' | head -3",
      "output": "\t\t\t     10.96.16.1 . tcp . 80 : goto service-SPEIUDYJ-scale/svc-00000/tcp/,"
    },
    {
      "comment": "and one chain per Service port that picks an endpoint at random"
    },
    {
      "cmd": "kubectl -n kube-system exec kube-proxy-bs7kb -- nft list table ip kube-proxy | grep -A8 'chain service-.*scale/svc-00000/tcp' | head -20",
      "output": "\tchain service-SPEIUDYJ-scale/svc-00000/tcp/ {\n\t\tmeta l4proto tcp dnat ip to numgen random mod 3 map { 0 : 10.244.1.10 . 8080, 1 : 10.244.1.11 . 8080, 2 : 10.244.1.12 . 8080 }\n\t}\n\n\tchain service-C6MKHRKI-scale/svc-00087/tcp/ {\n\t\tmeta l4proto tcp dnat ip to numgen random mod 3 map { 0 : 10.244.1.7 . 8080, 1 : 10.244.1.8 . 8080, 2 : 10.244.1.9 . 8080 }\n\t}\n\n\tchain service-K4EKOV2V-scale/svc-00073/tcp/ {"
    },
    {
      "comment": "iptables mode: a rule in KUBE-SERVICES, a chain per Service, a chain per endpoint"
    },
    {
      "cmd": "kubectl -n kube-system exec kube-proxy-5thz5 -- iptables -t nat -S | grep 'scale/svc-00000' | head -8",
      "output": "-A KUBE-SEP-2QVMLD5AD6UWXC3X -s 10.244.1.10/32 -m comment --comment \"scale/svc-00000\" -j KUBE-MARK-MASQ\n-A KUBE-SEP-2QVMLD5AD6UWXC3X -p tcp -m comment --comment \"scale/svc-00000\" -m tcp -j DNAT --to-destination 10.244.1.10:8080\n-A KUBE-SEP-RKVMYQPGU3B64PZH -s 10.244.1.12/32 -m comment --comment \"scale/svc-00000\" -j KUBE-MARK-MASQ\n-A KUBE-SEP-RKVMYQPGU3B64PZH -p tcp -m comment --comment \"scale/svc-00000\" -m tcp -j DNAT --to-destination 10.244.1.12:8080\n-A KUBE-SEP-WWGYEDMKDZEFHBLK -s 10.244.1.11/32 -m comment --comment \"scale/svc-00000\" -j KUBE-MARK-MASQ\n-A KUBE-SEP-WWGYEDMKDZEFHBLK -p tcp -m comment --comment \"scale/svc-00000\" -m tcp -j DNAT --to-destination 10.244.1.11:8080\n-A KUBE-SERVICES -d 10.96.16.1/32 -p tcp -m comment --comment \"scale/svc-00000 cluster IP\" -m tcp --dport 80 -j KUBE-SVC-43357VHOFOL3VD5V\n-A KUBE-SVC-43357VHOFOL3VD5V ! -s 10.244.0.0/16 -d 10.96.16.1/32 -p tcp -m comment --comment \"scale/svc-00000 cluster IP\" -m tcp --dport 80 -j KUBE-MARK-MASQ"
    }
  ]
}
```

At 10,000 Services that becomes:

| Mode, at 10,000 Services | What is on the worker                                                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iptables                 | 110,722 iptables rules, 110,712 of them mentioning a `KUBE-` chain                                                                                                                                        |
| ipvs                     | 10,064 IPVS virtual servers, 30,187 real servers, 20,136 ipset entries, 10,062 addresses on `kube-ipvs0`, and 32 iptables rules mentioning `KUBE-` chains                                                 |
| nftables                 | an `ip kube-proxy` table (round 1; there is also an almost empty `ip6` one): 10,089 rules and 20,143 set and map elements; 3 iptables rules for the kubelet's `KUBE-FIREWALL` chain, which every mode has |

Everything scaled linearly with Services in every mode; the difference is how it is looked up and how it is updated, which is what the numbers above measure.

## Switching a running cluster from ipvs to nftables

The upstream instruction is short: change `mode: ipvs` to `mode: nftables` in the kube-proxy ConfigMap and restart kube-proxy. We did exactly that on a cluster with 10,000 Services, with two probes running through one ClusterIP: a keep-alive connection sending a request about every 200 ms, and a new connection about every 200 ms. As a control, we also restarted kube-proxy without changing the mode, before and after the switch.

```tabs
{
  "title": "The switch, by hand",
  "tabs": [
    { "label": "edit and restart", "lang": "bash", "code": "kubectl -n kube-system get configmap kube-proxy -o yaml \\\n  | sed 's/^    mode: ipvs$/    mode: nftables/' \\\n  | kubectl replace -f -\nkubectl -n kube-system rollout restart ds/kube-proxy\nkubectl -n kube-system rollout status ds/kube-proxy" },
    { "label": "verify on a node", "lang": "bash", "code": "kubectl -n kube-system logs <kube-proxy-pod> | grep Proxier\n# \"Using nftables Proxier\"\nnft list table ip kube-proxy | head\nip link show kube-ipvs0      # should not exist any more\nipvsadm -Ln | grep -c TCP    # 0" },
    { "label": "roll back", "lang": "bash", "code": "kubectl -n kube-system get configmap kube-proxy -o yaml \\\n  | sed 's/^    mode: nftables$/    mode: ipvs/' \\\n  | kubectl replace -f -\nkubectl -n kube-system rollout restart ds/kube-proxy\n# on 1.40 to 1.42 also set featureGates: {KubeProxyIPVS: true}" }
  ]
}
```

With 10,000 Services, the switch cut Service traffic on the node for about two minutes:

| Step, 10,000 Services              | New kube-proxy finished its first sync | New connections through the ClusterIP                                       | Keep-alive connection                           |
| ---------------------------------- | -------------------------------------: | --------------------------------------------------------------------------- | ----------------------------------------------- |
| Restart in ipvs mode (control)     |                                    9 s | no failures                                                                 | survived                                        |
| **Switch to nftables**             |                              **116 s** | **failed attempts from 3 s to 116 s**, then 7 refused between 120 and 138 s | broke at 3.5 s, could not reconnect until 117 s |
| Restart in nftables mode (control) |                                  183 s | no failures                                                                 | survived                                        |
| Roll back to ipvs                  |                                   65 s | 3 failed attempts, started at 3.3 to 5.7 s                                  | survived                                        |

Seconds after the ConfigMap edit. A new connection was attempted 200 ms after the previous attempt finished, and a failed attempt took up to 1 s; the times are when the first and last failed attempts started, and every attempt after the last one succeeded. The probes ran until 280 s. `kubectl rollout status` reported success after 3 to 7 seconds every time, long before kube-proxy had finished its first sync.

The restarts are the controls, and they explain the outage. A restart in the same mode leaves the old rules in the kernel, serving traffic, until the new kube-proxy replaces them. A mode switch does not: the new kube-proxy first deletes the other modes' rules (that is how the IPVS virtual servers, the ipsets and `kube-ipvs0` disappeared), then programs its own. In nftables mode that first sync took 109 seconds at 10,000 Services on this machine. Until it finished, the node had no Service rules at all. We probed one ClusterIP, but nftables applies a sync as one transaction, so we expect every Service on the node, NodePorts included, to have come back at the same moment.

Three more details from the same run:

- **The established connection broke on the switch and survived the rollback.** Our explanation: in ipvs mode the kernel IPVS code rewrites the packets of a connection, and once kube-proxy deletes the IPVS state, nothing translates that connection any more. A connection made in nftables mode is translated by netfilter's conntrack, which outlives the kube-proxy table, so it survived the switch back.
- **The rollback was faster for our test Service than for the node.** ipvs programs Services one at a time through netlink rather than in one transaction, which is the likely reason the last failed attempt on our Service started at 5.7 seconds while the full sync took 65. Other Services on the node may have waited longer.
- **A plain kube-proxy restart in nftables mode is not free either.** No connection failed, but the new kube-proxy needed 183 seconds for its first sync. Endpoint changes on that node would have waited for it. At this scale, a kube-proxy upgrade is a few minutes of stale endpoints per node.

kube-proxy logged four `"Failed to execute iptables-restore"` errors at startup after the switch, `CHAIN_DEL failed (Device or resource busy)` for `KUBE-MARK-MASQ` and `KUBE-PROXY-FIREWALL`, for IPv4 and IPv6. They look alarming, and in what we checked they did no harm: afterwards the node had the same 3 IPv4 iptables rules mentioning `KUBE-` chains as a fresh nftables node. We did not inspect the IPv6 iptables tables. The only leftovers we found were 17 empty IPv6 ipsets (`KUBE-6-*`), and we did not find out what refused the 7 connections after the first sync. Session affinity (`ClientIP` stuck to 1 of 3 backends), `externalTrafficPolicy: Local` (the NodePort answered only on the node with an endpoint), and NodePorts on both nodes behaved the same before and after.

In a smoke run with 200 Services before the main one, the same switch cost two failed new connections, attempted at 1.8 and 3.0 s, and a request on the keep-alive connection timed out (that run used a 1-second deadline). The outage grows with the number of Services, because the first sync does.

### The same switch from iptables

We ran the same sequence on an iptables cluster with 10,000 Services, because iptables users will make this move too, and because it separates what is ipvs-specific from what is not:

| Step, 10,000 Services              | New kube-proxy finished its first sync | New connections through the ClusterIP            | Keep-alive connection |
| ---------------------------------- | -------------------------------------: | ------------------------------------------------ | --------------------- |
| Restart in iptables mode (control) |                                  501 s | none until the probe stopped at 280 s            | survived              |
| **Switch to nftables**             |                              **268 s** | **failed attempts from 6 s to 267 s**            | survived              |
| Restart in nftables mode (control) |                                  189 s | no failures                                      | survived              |
| Roll back to iptables              |                                  509 s | failed from 2 s until the probe stopped at 280 s | survived              |

The established connection survived every step we could watch (for the plain iptables restart and the rollback, the probes stopped at 280 s, before the first sync), which fits iptables and nftables both leaving the translation to netfilter's conntrack. Everything else was worse than from ipvs. The new kube-proxy spent about two and a half minutes deleting the 110,000 iptables rules before its nftables sync even started (its nftables syncs took 112 s in total), and new connections failed for almost four and a half minutes. The rollback was the slowest: the first iptables sync finished 509 seconds after the edit.

The control row is the other lesson for iptables users: a plain kube-proxy restart at 10,000 Services took 501 seconds before the new kube-proxy had synced once. No failure was observed in the 280 seconds we probed, which fits the old rules staying in place, but for more than 8 minutes no change to a Service or its endpoints would have reached that node. While it ran, we watched `iptables-restore` use 100% of a core on each node. iptables mode also answered NodePorts on 127.0.0.1 (`200`), and nftables mode did not (`000`); that is the documented default difference.

## Rehearse 1.40 on 1.37 today

The `KubeProxyIPVS` gate already exists, so you can see the 1.40 failure now on a test node pool. We added it to the kube-proxy config of our 10,000-Service cluster, still in `ipvs` mode, and restarted kube-proxy:

```yaml
# in the kube-proxy ConfigMap, config.conf
mode: ipvs
featureGates:
  KubeProxyIPVS: false
```

```terminal
{
  "title": "kube-proxy 1.37.0, mode ipvs, KubeProxyIPVS: false",
  "steps": [
    {
      "comment": "what 1.40 will do by default, rehearsed on 1.37: add the gate to the kube-proxy config, restart"
    },
    {
      "cmd": "kubectl -n kube-system logs <kube-proxy-pod>",
      "output": "I1203 17:58:19.738752       1 feature_gate.go:477] \"Warning: setting deprecated feature gate. It will be removed in a future release.\" featureGate=\"KubeProxyIPVS\" value=false\nI1203 17:58:19.739429       1 feature_gate.go:477] \"Warning: setting deprecated feature gate. It will be removed in a future release.\" featureGate=\"KubeProxyIPVS\" value=false\nE1203 17:58:19.739595       1 run.go:72] \"command failed\" err=\"failed validate: KubeProxyConfiguration.Mode.ProxyMode: Invalid value: \\\"ipvs\\\": must be iptables, nftables or blank (blank means the best-available proxy [currently iptables])\""
    }
  ]
}
```

kube-proxy exited at once with exit code 1 and went into `CrashLoopBackOff` (3 restarts in our 45-second window). The warning about a deprecated gate is expected: the gate exists only to be removed. Note the wording too: "blank means the best-available proxy [currently iptables]". A cluster that "fixes" this by deleting the `mode:` line lands on iptables, not nftables.

The data plane did not go down with it, at first. While kube-proxy was crash-looping, the existing Service still answered all 20 of 20 requests through the IPVS state the old kube-proxy had left in the kernel. Nothing was updating that state: new Services and new endpoints would not have been programmed on that node. And that only holds on a node that keeps its kernel state. A node that is rebooted or replaced during the upgrade, which is how most upgrades roll, comes up with no IPVS state and a kube-proxy that will not start, so it has no Service rules at all. Monitoring for a crash-looping kube-proxy DaemonSet catches both cases; monitoring Service errors catches the second one only after traffic has failed.

## The migration checklist

This is the order we would follow on a real fleet. Steps 1 to 4 change nothing.

1. **Inventory.** Record the mode of every cluster (the ConfigMap check above), the node kernel (`uname -r`, 5.13 or later for nftables) and the Kubernetes version (1.36 or later is the upstream recommendation for nftables). On managed platforms, find out who owns kube-proxy. If a vendor CNI replaces kube-proxy entirely, as Cilium can (see [Cilium vs Calico](/comparisons/cilium-vs-calico)), this migration may not apply to you.
2. **Translate the ipvs-only settings.** Anything under `ipvs:` in the config has no nftables equivalent: `scheduler` (nftables picks endpoints at random, like iptables), `strictARP`, `excludeCIDRs`, and the `tcpTimeout`, `tcpFinTimeout` and `udpTimeout` IPVS timeouts. If you set `ipvs.minSyncPeriod` or `ipvs.syncPeriod`, set `nftables.minSyncPeriod` and `nftables.syncPeriod` instead, and know the defaults differ (0s and 1s, see above). MetalLB in L2 mode is the usual reason for `strictARP: true`, and its docs ask for it only in ipvs mode: in nftables mode there is no `kube-ipvs0` interface holding Service IPs.
3. **Check what nftables does differently.** From the [kube-proxy docs](https://kubernetes.io/docs/reference/networking/virtual-ips/#migrating-from-iptables-mode-to-nftables): NodePorts listen only on the node's primary IPs by default (`--nodeport-addresses primary`), kube-proxy adds no firewall-accept rules for NodePorts, and it does not install the pre-6.1-kernel conntrack workaround unless you ask for it (`--conntrack-tcp-be-liberal`). NodePort on 127.0.0.1 is off by default in nftables mode; in 1.37 it needs the `KubeProxyNFTablesLocalhostNodePorts` gate (alpha) and `--nodeport-addresses primary,localhost`. ipvs mode did not serve NodePorts on 127.0.0.1 either in our test, so this is only new if you are coming from iptables.
4. **Check the tools that read kube-proxy's rules.** Anything that runs `ipvsadm`, reads `/proc/net/ip_vs`, scrapes an IPVS exporter, or parses `iptables-save` for `KUBE-` chains will see nothing after the switch. See the command table below.
5. **Rehearse the 1.40 failure on one node pool**, before you migrate it: `KubeProxyIPVS: false` on 1.37 or later. If something in your bootstrap re-enables `ipvs`, this is where you find out.
6. **Switch one node at a time, drained.** The upstream instruction is to change `mode: ipvs` to `mode: nftables` in the ConfigMap and restart kube-proxy. The ConfigMap is shared, so in a kubeadm-style cluster every kube-proxy picks it up on its next restart. To do it node by node, give the DaemonSet an `OnDelete` update strategy for the duration, edit the ConfigMap, then cordon, drain, delete that node's kube-proxy pod, verify, uncordon, and move on. Draining matters: from the moment the new kube-proxy starts until its first sync finishes, the node has no Service rules (116 s at 10,000 Services in our test), and established connections through ClusterIPs did not survive the switch. A drain moves most pods away, but DaemonSet pods and host processes stay on the node and still use Services, so do it in a quiet window. NodePort and load balancer traffic to the node depends on the same rules, so we would expect it to fail in that gap too (we did not probe it): take the node out of the load balancer first.
7. **Verify on the node before you uncordon it**, and do not go by `kubectl rollout status`, which reported success after a few seconds every time: wait until `kubeproxy_sync_proxy_rules_last_timestamp_seconds` on that kube-proxy is newer than its start time. Then check that the kube-proxy log says `"Using nftables Proxier"`, `nft list table ip kube-proxy` is populated, `ip link show kube-ipvs0` reports that the device does not exist, and the [Services on that node answer](#h2-switching-a-running-cluster-from-ipvs-to-nftables).
8. **Clean up after the last node.** Remove the `ipvs` settings from the config, the IPVS kernel modules from any node bootstrap that loads them, and `ipvsadm` from your runbooks.

**Rollback** is the same operation in reverse: set `mode: ipvs`, restart kube-proxy, and kube-proxy deletes its nftables table and rebuilds the IPVS state. It worked for us without a node reboot, and the long-lived connection survived it. Until 1.40 that is a real rollback. On 1.40 to 1.42 a rollback also needs `featureGates: {KubeProxyIPVS: true}` in the config, and from 1.43 there is nothing to roll back to, which is the strongest reason to migrate while you are still on 1.37 to 1.39.

## ipvsadm, translated

The runbook commands change with the mode. Run these on a node (or with `nsenter` into a kind node's network namespace); the `nft` and `iptables` ones also work from inside the kube-proxy pod, which ships both tools.

```tabs
{
  "title": "The same question in each mode",
  "tabs": [
    {
      "label": "Which Services exist",
      "lang": "bash",
      "code": "# ipvs\nipvsadm -Ln | grep -c '^TCP'\n# nftables: one map entry per Service IP, protocol and port\nnft list map ip kube-proxy service-ips\n# iptables: one rule per Service port\niptables -t nat -S KUBE-SERVICES | grep -c -- '--dport'"
    },
    {
      "label": "One Service's endpoints",
      "lang": "bash",
      "code": "# ipvs\nipvsadm -Ln -t 10.96.16.1:80\n# nftables (1.37): one chain per Service port, the endpoints in a numgen map\nnft list table ip kube-proxy | grep -A2 'chain service-.*<namespace>/<name>/tcp'\n# iptables\niptables -t nat -S | grep '<namespace>/<name>'"
    },
    {
      "label": "Connections",
      "lang": "bash",
      "code": "# ipvs keeps its own connection table\nipvsadm -Lnc | head\n# nftables and iptables: the netfilter conntrack table\n# (it also works in ipvs mode, which turns on net.ipv4.vs.conntrack)\nconntrack -L -d 10.96.16.1"
    },
    {
      "label": "Is it still there",
      "lang": "bash",
      "code": "ip link show kube-ipvs0        # ipvs mode only\nipset list -n | grep KUBE      # ipvs mode only\nnft list tables | grep kube-proxy\niptables-save | grep -c '^-A KUBE-'"
    }
  ]
}
```

For dashboards, the kube-proxy metrics that matter (`kubeproxy_sync_proxy_rules_duration_seconds`, `kubeproxy_sync_proxy_rules_last_timestamp_seconds`, `kubeproxy_network_programming_duration_seconds`) exist in every mode. Exporters that read `/proc/net/ip_vs` or `ipvsadm` will go quiet after the switch.

## Three things our harness got wrong first

We found these while building the lab. Each would have put a wrong number in this post.

**kube-proxy's CPU metric misses most of the work.** Our first full round read CPU from kube-proxy's own `process_cpu_seconds_total`. In iptables mode at 10,000 Services it reported about 0.12 cores under churn, while each sync took over 3 seconds, back to back. The work was in `iptables-restore`, a separate process that kube-proxy runs for every sync, and the process metric does not count children. nftables mode runs `nft` and ipvs mode runs `ipset` and `iptables-restore` the same way. We discarded the round (it is in the repo under `results/discarded-v1`) and reran everything reading the whole container's cgroup `cpu.stat`. In the rerun, kube-proxy's own metric saw 14% to 33% of the container's CPU in iptables mode, 64% to 70% in nftables mode and 70% to 92% in ipvs mode. If you graph kube-proxy CPU from its own metrics today, you are probably undercounting it.

**In ipvs mode, a pod that reaches the same backend directly and through a Service can lose connections.** Our pod-IP baseline first ran from the same client pod as the ClusterIP test, right after it, and about 2% of its handshakes timed out. We reproduced it on purpose in each mode with 200 Services: 3,000 handshakes to ClusterIPs, then 3,000 straight to the backend pod IPs from the same pod. In ipvs mode 62 of the direct handshakes timed out; in iptables and nftables modes none did, and none did from a second pod in any mode. Our best guess is that a new direct connection that reuses a client port looks to IPVS like the return direction of an earlier connection it still tracks to the same pod and port, but we did not trace it, and we do not know whether it is related to the 27 request timeouts that also happened only in ipvs mode. Each test now has its own client pod.

**"A new Service" is two changes, and minSyncPeriod shapes the second one.** A new Service and its EndpointSlice arrive as two events a few milliseconds apart. kube-proxy syncs on the first, then waits `minSyncPeriod` before it may sync again. That default is 1 second for iptables and nftables and 0 for ipvs (we read the effective values from each kube-proxy's `/configz`), so a new-Service test is shaped by a default as well as by the backend; we did not isolate how much. We report it, but the main programming-latency number is a single change: endpoints added to an existing Service, which is what a rollout or a scale-up does.

## Scoring our own claim

We wrote four claims down before the first run, with what would prove each wrong ([CLAIM.md](https://github.com/The-DevOps-Daily/kube-proxy-ipvs-to-nftables/blob/main/CLAIM.md) in the repo). How they did:

1. **"nftables is at least as good as ipvs at every size."** Partly wrong. It held for median handshakes, for endpoints being programmed and for CPU. It failed two of the tests we had set: pooled p99 handshake time was more than 10% worse than ipvs at 1,000 Services (1.0 ms against 0.8) and at 5,000 (3.1 ms against 0.6), although those tails moved a lot between rounds, and a brand-new Service at 1,000 Services was faster in ipvs mode.
2. **"iptables degrades with the number of Services."** Held: median handshake 2.2 times slower and churn CPU 5 times higher at 10,000 than at 1,000.
3. **"The switch is a ConfigMap change and a restart, but not invisible."** Held, and the outage was far longer than we expected: almost two minutes at 10,000 Services instead of a blip.
4. **"You can rehearse 1.40 on 1.37."** Held.

## What we could not conclude

- **Real nodes.** kind runs both nodes as containers on one kernel. The proxy rules are real, in each node's own network namespace, but the API server, etcd, both kube-proxies, the backends and the clients shared 8 vCPUs. Absolute numbers will differ on real nodes, and so may the ratios; we would trust the direction and the shape of each curve more than any single number.
- **Tail latency.** p99 handshake times moved by up to 5 times between rounds of the same configuration on this shared-vCPU droplet. Two rounds cannot rank the modes on tails, except for the ipvs tail at 10,000 Services that repeated.
- **Other versions.** One Kubernetes version (1.37.0), one kernel (6.8), the `nft` binary that ships in the kube-proxy image. The upstream post says nftables performance fixes went into 1.36; later versions may have more. The 109-second first sync is the number we would most like to see on a newer release and on real hardware.
- **Defaults, not tuning.** We used kind's and kubeadm's kube-proxy settings. Part of what we measured is the defaults: `minSyncPeriod` is 1 s for iptables and nftables and 0 for ipvs, which helps ipvs on single new Services and costs it CPU under churn. We did not test tuned values.
- **Synthetic endpoints.** 10,000 Services pointed at 10 real backend pods on the worker through hand-written EndpointSlices. kube-proxy programs them like any Service, but a real cluster has far more distinct endpoint IPs, and also has the EndpointSlice controller, kubelet churn and real traffic patterns.
- **Two nodes, one client node.** We did not measure cross-node traffic, UDP, `LoadBalancer` Services or NetworkPolicy interaction.
- **The cause of the ipvs request timeouts.** 27 of 462,937 requests timed out in ipvs mode and none in the other modes; we did not trace them.

## Summary

- `ipvs` mode has a fixed end: disabled by default in 1.40, removed in 1.43. On 1.37 you can already see what 1.40 will do with `KubeProxyIPVS: false`.
- On the same node, nftables beat ipvs on median handshakes, on endpoints being programmed and on CPU under churn: flat median connection latency up to 10,000 Services, new endpoints working within about half a second at the median, and the cheapest kube-proxy under churn. The exceptions were a brand-new Service at 1,000 Services, where ipvs's `minSyncPeriod` default of 0 probably helped, and p99 handshake times, which were too noisy to rank.
- If you are on iptables, the case for nftables grows with your Service count. At 10,000 Services iptables slowed down the new connections we measured from a pod, to Services and straight to pods.
- Plan the switch as a node-by-node, drained operation. The new kube-proxy deletes the old rules before it has programmed new ones, and at 10,000 Services that gap was almost two minutes. `kubectl rollout status` will say it is done after a few seconds; kube-proxy's `kubeproxy_sync_proxy_rules_last_timestamp_seconds` metric tells you when it really is; then check a few representative Services from that node.
- Roll back while you still can: until 1.40 it is a ConfigMap change, on 1.40 to 1.42 it also needs the gate turned back on, and from 1.43 it is not possible.

Everything here can be rerun from the repo on a throwaway machine in about three hours. If you try it on real nodes or a newer release, we would like to see your numbers, especially the first-sync time.
