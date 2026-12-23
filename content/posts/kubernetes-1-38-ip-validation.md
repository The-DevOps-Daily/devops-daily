---
title: 'Kubernetes 1.38 IP Validation: Scan Charts Before Upgrading'
excerpt: 'Kubernetes 1.38 locks strict IP and CIDR validation on. We rendered the top 50 Helm charts, pushed rejected values through their own knobs and replayed the results against a real v1.38.0 API server. Defaults carried no rejected value, 41 of 49 charts passed a bad value straight through, and a Deployment that already stores one could not even be scaled.'
category:
  name: 'Kubernetes'
  slug: 'kubernetes'
date: '2026-12-28'
publishedAt: '2026-12-28T15:00:00Z'
updatedAt: '2026-12-28T15:00:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Kubernetes
  - Helm
  - Upgrades
  - Networking
  - Kubernetes 1.38
  - Validation
---

Kubernetes 1.38, released on 16 December 2026, makes the stricter IP and CIDR validation from KEP-4858 permanent. An IPv4 address with leading zeros, an IPv4-mapped IPv6 address or a CIDR with bits set past its prefix (or a zero-padded prefix like `/024`) is now rejected when you create an object or write a new value, and the `StrictIPCIDRValidation` feature gate can no longer be turned off. The rules themselves have been on by default since 1.36. What 1.38 removes is the off switch.

We wanted to know where these values would come from in a real cluster, so we rendered the 50 most-starred Helm charts on Artifact Hub with their default values, then pushed rejected values through each chart's own values knobs. Every rendered object of a kind that carries these fields went to a real kube-apiserver v1.38.0 as a dry-run. The defaults carried no rejected value. Your values files are the risk: 41 of 49 charts passed a bad value straight into a validated field, and no values schema stopped one.

The sharper finding came from objects that were stored before the rules applied. On 1.38, a Deployment that already holds a leading-zero nameserver rejected a label change, a rollout restart and a `kubectl scale` in our test, so an HPA could not scale it either, and no controller can create a Pod from its template. We would scan rendered manifests and live objects before the upgrade and fix every hit to canonical form, before a scaling event finds it for you.

## Key numbers

| What we measured                                            | Result                                               |
| ----------------------------------------------------------- | ---------------------------------------------------- |
| Charts rendered with default values                         | 49 of the top 50                                     |
| Values in those defaults that 1.38 rejects                  | 0 (1,198 objects, one IP value in a validated field) |
| Charts that passed a rejected value through their own knobs | 41 of 49                                             |
| Knobs blocked by a chart's values schema                    | 0 of 391 (17 charts ship a schema)                   |
| Objects where our scanner and kube-apiserver v1.38.0 agreed | 647 of 647                                           |
| Updates to a Deployment with a stored bad nameserver        | label, restart and scale all rejected (422)          |

## Prerequisites

- Helm 3 or 4 and the values files you deploy with
- Go 1.26 to build the scanner, or a cluster on 1.36 or newer for a server-side dry-run
- Read access to your clusters (`kubectl get -o yaml`) to scan stored objects

## What changed in 1.38, and what did not

For most of its history, Kubernetes accepted any string Go's old `net.ParseIP` and `net.ParseCIDR` would parse. Some of those strings mean different things to different parsers: Go before 1.17 reads `012.000.001.002` as `12.0.1.2`, while most libc-based code reads it as octal, `10.0.1.2`. That gap was [CVE-2021-29923](https://nvd.nist.gov/vuln/detail/cve-2021-29923). [KEP-4858](https://www.kubernetes.dev/resources/keps/4858/) closes it for the built-in API types in three steps.

| Version       | `StrictIPCIDRValidation`               | What you see                                                                 |
| ------------- | -------------------------------------- | ---------------------------------------------------------------------------- |
| 1.33 to 1.35  | alpha, off by default                  | a warning: value "will be considered invalid in a future Kubernetes release" |
| 1.36 and 1.37 | beta, on by default, can be turned off | a 422 error on create or update                                              |
| 1.38          | stable, locked on                      | a 422 error; setting the gate to `false` stops kube-apiserver from starting  |

The dates and gate states come from the [1.38 release post](https://kubernetes.io/blog/2026/12/16/kubernetes-v1-38-release/), the [1.38 changelog](https://github.com/kubernetes/kubernetes/blob/master/CHANGELOG/CHANGELOG-1.38.md) and `pkg/features/kube_features.go` at v1.36.0 and v1.38.0. On a 1.36 or 1.37 cluster with default gates, anything created or changed since the upgrade already passed these rules. The objects to worry about are the ones written before 1.36, or while someone had the gate set to `false`, and the values files and automation that have not been applied since.

The new rules reject three kinds of value, with the API server's own messages:

- leading zeros, `05.06.07.08`: "must not have leading 0s"
- IPv4-mapped IPv6, `::ffff:1.2.3.4`: "must not be an IPv4-mapped IPv6 address"
- a CIDR with host bits set, `192.12.2.8/24` where a network is expected: "must not have bits set beyond the prefix length" (leading zeros in a CIDR, `010.1.0.0/16` or `/024`, get their own message)

A non-canonical IPv6 address such as `2001:db8:0:0::2` still gets only a warning in the older fields. If CIDR notation itself is fuzzy, our [IP addressing and subnetting guide](/guides/networking-fundamentals/02-ip-addressing-and-subnetting) covers network and host bits.

### The fields the rules cover

The KEP lists every IP or CIDR field in `k8s.io/api`. The ones you write yourself, usually through a chart, are these:

- Pod spec and every pod template: `dnsConfig.nameservers[]` and `hostAliases[].ip`
- Service: `clusterIP`, `clusterIPs[]`, `externalIPs[]`, `loadBalancerSourceRanges[]` and the `service.beta.kubernetes.io/load-balancer-source-ranges` annotation
- NetworkPolicy: `ipBlock.cidr` and `ipBlock.except[]`
- Endpoints and EndpointSlice addresses, when you manage them by hand

Custom resources are not covered. A Calico or Cilium policy CRD validates its own CIDRs, or does not.

## How we tested

We picked the top 50 Helm charts on Artifact Hub by stars on 23 December 2026 and pinned each to its newest stable version. Artifact Hub does not publish install counts, so stars are our popularity proxy. We downloaded each `.tgz` over https and kept it only if its sha256 matched the published digest. The kubernetes-dashboard tarball did not match Artifact Hub's digest but did match the digest GitHub reports for the release asset, so we pinned that one by hand. Istio's `istiod` failed with HTTP 403 from both its Helm repository and its OCI registry, which left 49 charts.

Each chart was rendered with `helm template --kube-version 1.38.0` on Helm 4.3.3. Six charts needed a few required values just to render, such as Loki's test schema or GitLab's external Postgres host. Rancher 2.16.0 declares `kubeVersion: < 1.38.0-0` and refuses 1.38 outright, so we rendered it for 1.37.

The scanner, `ipscan`, is about 500 lines of Go. It calls the upstream validation functions from `k8s.io/apimachinery` with `strictValidation=true`, which is what a 1.38 API server does. We used v0.37.4 of that module because v0.38.0 needs Go 1.27; its `ip.go` is byte-for-byte the same as in v1.38.0.

```terminal
{
  "title": "ipscan on the test fixture",
  "steps": [
    {
      "cmd": "bin/ipscan scan testdata/known-bad.yaml | jq -r 'select(.verdict != \"ok\") | [.verdict, .kind, .path, .value] | @tsv'",
      "output": "rejected-strict\tDaemonSet\tspec.template.spec.dnsConfig.nameservers[1]\t05.06.07.08\nrejected-strict\tDaemonSet\tspec.template.spec.hostAliases[0].ip\t::ffff:1.2.3.4\nok-warning\tDaemonSet\tspec.template.spec.hostAliases[1].ip\t2001:db8:0:0::2\nrejected-strict\tService\tspec.externalIPs[0]\t172.030.099.099\nrejected-strict\tService\tspec.loadBalancerSourceRanges[1]\t192.12.2.8/24\nrejected-strict\tService\tmetadata.annotations[service.beta.kubernetes.io/load-balancer-source-ranges]\t010.1.0.0/16\nrejected-strict\tNetworkPolicy\tspec.egress[0].to[0].ipBlock.except[0]\t169.254.169.254/16\nrejected-strict\tEndpoints\tsubsets[0].addresses[0].ip\t::ffff:10.0.0.5\ninvalid-always\tEndpointSlice\tendpoints[0].addresses[0]\t2001:db8:0:0::5\nrejected-strict\tPrometheus\tspec.hostAliases[0].ip\t010.0.0.1\ninvalid-always\tService\tspec.externalIPs[0]\t{{ .Values.ip }}"
    }
  ]
}
```

`rejected-strict` is a value the strict check rejects and the old check accepted. `invalid-always` fails both, either a templating bug or a rule that predates KEP-4858, such as canonical IPv6 in an IPv6 EndpointSlice. For custom resources the scanner matches the same field names anywhere in the object, because operators copy them. The Prometheus Operator's source, for example, copies `spec.hostAliases` and `spec.dnsConfig` from a Prometheus resource into the StatefulSet it builds.

To check the scanner, we started a throwaway kube-apiserver v1.38.0 with etcd 3.7.3 on localhost and sent it every rendered object of the 14 kinds that carry these fields as a dry-run create, with unknown fields ignored and the ServiceAccount admission plugin off because no controllers ran. On the IP and CIDR errors, they agreed on all 647 objects, field by field: 345 from the default renders, 294 from the canary renders and 8 test fixtures. That covers the kinds charts produce; no chart rendered an EndpointSlice, Node or ServiceCIDR, and only the EndpointSlice path has a test fixture. The fixtures also caught a mistake of ours: the first version of one test Service was invalid for an unrelated reason, `clusterIP: None` on a LoadBalancer.

## Chart defaults carry no rejected values

The 49 charts rendered 1,198 objects with default values. Exactly one IP value sat in a field the API server validates: WordPress's `hostAliases` entry for `127.0.0.1`, which is fine. The 33 headless Services with `clusterIP: None` are skipped by design, because `None` is a keyword, not an address. All 345 objects of validated kinds were accepted by the 1.38 API server.

That matches the KEP authors' own view that nobody had a reason to write these values on purpose. In these 49 charts, nameservers, host aliases and source ranges are left to you.

## Your values are where the bad IPs come in

Charts expose these fields as values knobs, and they pass whatever you give them through to the manifest. We found every values key named `dnsConfig`, `hostAliases`, `loadBalancerSourceRanges` or `externalIPs` in each chart and its bundled subcharts: 391 knobs in 42 charts. We set a unique rejected value in each one, such as `010.096.7.010` for knob 7, rendered each chart once with all of them, and checked where each value landed. Most charts only render source ranges on a LoadBalancer Service, so for 94 `loadBalancerSourceRanges` knobs we also switched the sibling `type` from ClusterIP or NodePort to LoadBalancer.

```chart
{
  "type": "bar",
  "title": "Rejected values that reached a validated field, by knob type",
  "unit": " knobs",
  "caption": "391 knobs in 42 of the 49 rendered charts. Most of the rest did not render with the other values at their defaults, usually because the component is off; 4 went into a Prometheus or Alertmanager custom resource. Source: results/summary.json in the demo repo.",
  "rows": [
    { "label": "dnsConfig: found", "value": 107, "series": "found" },
    { "label": "dnsConfig: reached the API", "value": 59, "series": "reached" },
    { "label": "hostAliases: found", "value": 125, "series": "found" },
    { "label": "hostAliases: reached the API", "value": 52, "series": "reached" },
    { "label": "loadBalancerSourceRanges: found", "value": 115, "series": "found" },
    { "label": "loadBalancerSourceRanges: reached the API", "value": 42, "series": "reached" },
    { "label": "externalIPs: found", "value": 44, "series": "found" },
    { "label": "externalIPs: reached the API", "value": 18, "series": "reached" }
  ],
  "series": [
    { "name": "found", "color": "#94a3b8" },
    { "name": "reached", "color": "#f59e0b" }
  ]
}
```

In 41 of the 49 charts, at least one rejected value went straight into a Deployment, StatefulSet, DaemonSet, Job or Service. We found no chart that rewrote a canary to canonical form on the way through. The eight without a hit had no knob with those names (Harbor, Longhorn, the AWS Load Balancer Controller, MetalLB, CloudNativePG, Rancher and Sealed Secrets) or only a disabled one (Cilium).

The 1.38 API server rejected 135 of the 294 objects in those canary renders, on 186 fields. Nothing before the API server noticed. `helm template` evaluates a chart's `values.schema.json`, and 17 charts ship one, 14 of them with these knobs. None of those schemas rejected a single canary.

None of this is specific to Helm. Whatever renders your manifests, the check has to run on the output, not on the chart or the overlay; the [Helm vs Kustomize comparison](/comparisons/helm-vs-kustomize) covers the other trade-offs between the two.

## Stored objects: one bad value blocks scaling

The release post says existing objects keep working, and invalid values already stored "can stay as long as an update doesn't touch them". We tested that with the same v1.38.0 binary. We stored five objects with old-style values through 1.38 emulating 1.37 with the gate off, which accepts them with warnings the way a 1.35 cluster did. Then we restarted it as plain 1.38 on the same etcd and made the writes that people and controllers make.

| Write on plain 1.38                                                           | Result |
| ----------------------------------------------------------------------------- | ------ |
| Read the Deployment, write its status (the controller)                        | 200    |
| Add a label to the Deployment, DaemonSet or Pod                               | 422    |
| `kubectl rollout restart` (template annotation)                               | 422    |
| Scale the Deployment through `/scale` (`kubectl scale`, HPA)                  | 422    |
| Label or scale the StatefulSet                                                | 200    |
| Create a ReplicaSet or Pod from the stored Deployment or StatefulSet template | 422    |
| Add a label to the Service, or a valid external IP next to the bad one        | 200    |
| Patch the nameserver or host alias to canonical form                          | 200    |

Each 422 names the offending value, for example `spec.template.spec.dnsConfig.nameservers[0]: Invalid value: "010.096.000.010": must not have leading 0s`. Reads, status writes and deletes still worked. But every update to the Deployment, DaemonSet or Pod that we tried failed until the value was fixed, and so did every create from a stored template. That second part needs no change from you: a ReplicaSet replacing an evicted Pod, or a DaemonSet starting a Pod on a new node, sends exactly that create.

The StatefulSet behaved differently, and worse. Its update validation skips the pod template when the stored spec is already invalid, so the label and the `/scale` call both returned 200. The Pod create from its template still failed. No controller ran here, but on a real cluster we would expect that scale-up to be accepted and then stall, because the StatefulSet controller sends the same Pod create.

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Deployment stored before 1.36", "sub": "nameservers: 010.096.000.010", "icon": "box", "tone": "slate" },
    { "label": "Upgrade to 1.38", "sub": "gate locked on", "icon": "k8s", "tone": "blue" },
    { "label": "Update or new Pod", "sub": "label, restart, /scale, replacement Pod", "icon": "gear", "tone": "amber" }
  ],
  "branch": [
    { "label": "Value patched to 10.96.0.10: accepted", "variant": "good" },
    { "label": "Value left as is: 422, no scaling, no new Pods", "variant": "bad" }
  ]
}
```

The source explains the difference. Service validation passes the old object's IPs in as allowed values, so a stored bad `externalIPs` entry survives unrelated updates. The pod-spec checks for `dnsConfig.nameservers` and `hostAliases` pass none, because the KEP treats those fields as immutable on a Pod. A pod template in a Deployment or DaemonSet is not immutable, so every update validates the stored value again and fails. A Pod you cannot fix in place can only be deleted and recreated, which is what a controller does anyway.

## Two ways 1.38 refuses to start

The gate is locked rather than removed, and the API server treats a locked gate set to the wrong value as a fatal flag error. Many long-stable gates were removed outright in 1.38, including `NodeSwap`, `DynamicResourceAllocation` and `PodSchedulingReadiness`. A component started with any of them in `--feature-gates` does not start at all.

```terminal
{
  "title": "kube-apiserver v1.38.0 (other flags left out)",
  "steps": [
    { "cmd": "kube-apiserver ... --feature-gates=StrictIPCIDRValidation=false", "output": "\"command failed\" err=\"cannot set feature gate StrictIPCIDRValidation to false, feature is locked to true\"" },
    { "cmd": "kube-apiserver ... --feature-gates=NodeSwap=true", "output": "\"command failed\" err=\"unrecognized feature gate: NodeSwap\"" }
  ]
}
```

Both exited with code 1 before serving anything. Check `--feature-gates` flags and `featureGates` in kubelet and component config files against the [1.38 release notes](https://github.com/kubernetes/kubernetes/blob/master/CHANGELOG/CHANGELOG-1.38.md) before the control plane upgrade, the same way you would check kube-proxy flags for the [ipvs removal in 1.40](/posts/kube-proxy-ipvs-removal-1-40-iptables-vs-ipvs-vs-nftables).

One way to turn the rules off on 1.38 remains. With `--emulated-version=1.37 --feature-gates=StrictIPCIDRValidation=false`, our v1.38.0 API server started and accepted the old-style values with warnings. That flag asks the API server to emulate 1.37 for every feature, not only this one, and on a managed control plane you usually cannot set API server flags at all. We only checked that it starts and accepts the values; treat it as a last resort, not a plan.

## Scan your own charts and clusters

Run the scanner on what you actually deploy: the rendered output of each release with its real values, and a dump of the objects already in each cluster. A server-side dry-run against a 1.36 or newer cluster with default gates catches these values in what you are about to apply, but not in objects nobody touches.

```tabs
{
  "title": "Three places to check",
  "tabs": [
    { "label": "Rendered chart", "lang": "bash", "code": "helm template my-release my-repo/my-chart -f values-prod.yaml > rendered.yaml\nbin/ipscan scan rendered.yaml | jq -c 'select(.verdict != \"ok\" and .verdict != \"ok-warning\")'" },
    { "label": "Live cluster", "lang": "bash", "code": "kubectl get deploy,sts,ds,rs,rc,job,cronjob,podtemplates,pod,svc,netpol,endpoints,endpointslices -A -o yaml > live.yaml\nbin/ipscan scan live.yaml | jq -r 'select(.verdict == \"rejected-strict\") | [.kind, .name, .path, .value] | @tsv'" },
    { "label": "Server-side dry-run", "lang": "bash", "code": "# needs a 1.36+ cluster with default gates; catches new values only\nhelm template my-release my-repo/my-chart -f values-prod.yaml | kubectl apply --dry-run=server -f -" }
  ]
}
```

For each hit, write the canonical form the warning suggests: `10.96.0.10` instead of `010.096.000.010`, `10.0.0.5` instead of `::ffff:10.0.0.5`, and `192.12.2.0/24` or `192.12.2.8/32` for `192.12.2.8/24`, depending on what you meant. Fix it in the values file and in the live object, because the next deploy may not touch every object. Pod templates can be patched in place. A Pod's own `dnsConfig` and `hostAliases` are immutable, so delete the Pod and let its controller recreate it from the fixed template; a Service's `clusterIP` is immutable too, so a bad one means recreating the Service. If you want to practice the Service and policy side of this first, the [Kubernetes networking and CNI simulator](/games/kubernetes-networking-cni-simulator) shows how ClusterIP, LoadBalancer and NetworkPolicy traffic flows.

```github
https://github.com/The-DevOps-Daily/k8s-ip-validation-scan
```

## What we would do

We would not spend time auditing upstream charts for this. With default values these 49 carried no rejected value, and the canary run shows the charts are not the filter either: no values schema rejected any of the 391 canaries. The problem lives in values files, in whatever automation writes them, and in objects written before your clusters reached 1.36.

So before a 1.38 upgrade we would run the scanner over every rendered release and over a live dump of each cluster, then patch every stored workload template with a hit. In our test a Deployment with one could not be labelled, restarted or scaled, and no Pod could be created from its template. We would also grep every `--feature-gates` flag and config file for the gates removed in 1.38. If you skipped our notes on [what shipped in 1.37](/posts/kubernetes-1-37-garhwal-what-shipped), the 1.36 and 1.37 behavior above is where these rules first started to bite.

## What we did not check

- Managed control planes. We ran upstream kube-apiserver v1.38.0; EKS, GKE and AKS may differ in timing and in which flags you can set.
- A real upgrade and real controllers. The old objects were stored by the same binary emulating 1.37, not by a 1.35 cluster we upgraded. No controller manager ran, so the dry-run ReplicaSet and Pod creates stand in for what the Deployment and ReplicaSet controllers send, and the HPA result is the `/scale` call it makes.
- Other field rules. The scanner checks the KEP-4858 format rules only, not rules such as no loopback addresses in `externalIPs`, IPv4 addresses in an IPv6 EndpointSlice, or an `except` outside its `ipBlock`.
- Other workload kinds. We tested a Deployment, a DaemonSet, a StatefulSet and a Pod, not Jobs, CronJobs or ReplicaSets on their own.
- Knobs with other names. We only injected values through the four key names above, not through free-form fields such as `extraPodSpec` or raw manifest values.
- Endpoints and EndpointSlice updates, which the KEP says keep old values only if the whole address list is unchanged.
- Knob discovery limits. We walked values maps only (not list items), one level of bundled subcharts, and set all canaries of a chart at once, so two knobs could in theory interact.
- `istiod`, which we could not download, and install counts, which Artifact Hub does not publish.
