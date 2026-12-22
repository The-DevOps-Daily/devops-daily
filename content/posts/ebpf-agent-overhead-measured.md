---
title: 'eBPF Agent Overhead, Measured: Beyla vs Coroot'
excerpt: "We ran Grafana Beyla and the Coroot node agent on a busy Go API. Beyla's defaults added 2.27 cores at 8,000 requests per second and capped the node, while Coroot added a fraction of that until the node ran out of headroom. What each one costs, why, and which settings change it."
category:
  name: 'Linux'
  slug: 'linux'
date: '2026-12-21'
publishedAt: '2026-12-21T15:00:00Z'
updatedAt: '2026-12-21T15:00:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
coverArt: blueprint
tags:
  - Linux
  - eBPF
  - Observability
  - Grafana Beyla
  - Coroot
  - OpenTelemetry
  - Performance
  - Go
---

Every eBPF observability agent says it has low overhead. We wanted a number we could plan capacity with.

So we put two popular open-source agents, Grafana Beyla and the Coroot node agent, on the same 4-vCPU node serving a Go API with Redis. Then we compared each one against the same node with no agent.

The gap was bigger than we expected. Our take: on a busy Go service, Beyla's default setup is too expensive to leave on everywhere. Coroot is cheap enough, as long as the node has room for it, and on kernel 7.0 you should check that it still sees your traffic.

```github
https://github.com/The-DevOps-Daily/ebpf-agent-cost
```

## Key numbers

|                                       | Grafana Beyla       | Coroot node agent         |
| ------------------------------------- | ------------------- | ------------------------- |
| Extra CPU at 8,000 req/s              | +2.27 cores         | +0.30 cores               |
| Cost per 1,000 req/s                  | about 0.3 cores     | about 0.035 cores         |
| p99 at 8,000 req/s (no agent: 3.2 ms) | 22 ms               | within noise              |
| Rates the node still kept up with     | 8,000 only          | 8,000 and 16,000          |
| Peak memory (cgroup)                  | 400 MiB             | 344 MiB                   |
| Where most of the cost lands          | inside your service | spread over every process |

Kernel 6.8, five paired runs per number. Without an agent, the node needed 1.21 cores at 8,000 requests per second.

## How each agent sees your requests

Both agents watch services from the kernel, with no code change and no restart. Where they hook in decides who pays. If eBPF is new to you, our [eBPF flashcards](/flashcards/ebpf-network-observability) cover the basics.

### Beyla: probes inside your process

[Grafana Beyla](https://github.com/grafana/beyla) (Apache 2.0) attaches uprobes to functions inside a Go process. It hooks the HTTP server, the Redis client, and runtime functions for goroutines and channels, so it can follow one request across goroutines.

Each probe runs a small eBPF program on your service's CPU time. For most other languages Beyla uses a generic tracer built on kernel probes instead. It is Grafana's build of [OpenTelemetry eBPF Instrumentation](https://github.com/open-telemetry/opentelemetry-ebpf-instrumentation) (OBI) and exports OTLP.

### Coroot: hooks in the kernel

The [Coroot node agent](https://github.com/coroot/coroot-node-agent) (Apache 2.0, eBPF code under GPL 2.0) watches the whole node through the kernel's syscall tracepoints for `read`, `write`, send and receive. It parses the bytes to recognise HTTP, Redis, Postgres and other protocols.

Every process that makes those syscalls pays a little, Redis included. With a Coroot server behind it, the agent also profiles the CPU, collects logs, and sends metrics and a span for every outbound call.

The difference in one picture:

```diagram
{
  "type": "flow",
  "title": "Beyla: a uprobe fires inside the Go process",
  "nodes": [
    { "label": "shop calls ServeHTTP", "icon": "box", "tone": "blue" },
    { "label": "breakpoint trap into the kernel", "icon": "cpu", "tone": "red" },
    { "label": "kernel finds the probe, runs the eBPF program", "icon": "gear", "tone": "amber" },
    { "label": "single-step trap for the replaced instruction", "icon": "cpu", "tone": "red" },
    { "label": "back in the shop", "icon": "box", "tone": "blue" }
  ]
}
```

```diagram
{
  "type": "flow",
  "title": "Coroot: a tracepoint fires inside a syscall",
  "nodes": [
    { "label": "shop or Redis calls write()", "icon": "box", "tone": "blue" },
    { "label": "syscall tracepoint in the kernel", "icon": "gear", "tone": "green" },
    { "label": "eBPF program parses the bytes", "icon": "activity", "tone": "amber" },
    { "label": "syscall continues", "icon": "box", "tone": "blue" }
  ]
}
```

We left out Parca Agent. It is a profiler, and we measured it on its own in our [continuous profiling post](/posts/continuous-profiling-parca-measured).

## The setup

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "wrk2", "sub": "fixed req/s", "icon": "activity", "tone": "slate" },
    { "label": "shop :8080", "sub": "Go API", "icon": "box", "tone": "blue" },
    { "label": "Redis", "icon": "database", "tone": "violet" }
  ],
  "groups": [
    {
      "label": "Load generator",
      "sub": "c-2",
      "icon": "server",
      "tone": "slate",
      "nodes": [{ "label": "wrk2", "sub": "128 connections", "icon": "activity", "tone": "slate" }]
    },
    {
      "label": "Node under test",
      "sub": "c-4: 4 dedicated vCPUs, 8 GB",
      "icon": "cpu",
      "tone": "red",
      "nodes": [
        { "label": "shop", "sub": "Go 1.27", "icon": "box", "tone": "blue" },
        { "label": "Redis", "sub": "no persistence", "icon": "database", "tone": "violet" },
        { "label": "one agent", "sub": "or none", "icon": "shield", "tone": "amber" }
      ]
    },
    {
      "label": "Backend",
      "sub": "s-4vcpu-8gb",
      "icon": "server",
      "tone": "green",
      "nodes": [
        { "label": "Coroot server", "sub": "Prometheus + ClickHouse", "icon": "database", "tone": "green" },
        { "label": "OTel Collector", "sub": "for Beyla", "icon": "queue", "tone": "green" }
      ]
    }
  ]
}
```

The service is a small product API in Go 1.27. 80% of requests read a product from Redis and 20% update a cart.

The backends sit on their own droplet, so storing and querying the data never touches the node we measure. Beyla v3.46.0 and Coroot node agent v1.38.4 ran as systemd services on Ubuntu 24.04 with its default kernel, 6.8.

### How we measured

- wrk2 sent a fixed 8,000, 16,000 or 24,000 requests per second. With no agent, those rates kept the node 30%, 52% and 71% busy.
- Each repetition ran every configuration once in a random order. We compared each agent run with the no-agent run of the same repetition, five repetitions in all.
- CPU comes from the kernel's cgroup counters, not from the agents.

Two checks guarded against fooling ourselves. An agent that silently stopped working would look free, so we compared the requests each agent reported with the requests wrk2 completed: on kernel 6.8, both reported 99.9% or more.

We also ran a fake agent that burns a quarter of a core. It showed up as 0.13 to 0.21 cores, so differences of about 0.1 cores are not worth reading into. Confidence intervals for every number are in the repo's `results/summary.md`.

## What each agent costs

Extra node CPU against the no-agent run, on kernel 6.8. "Overloaded" means the node could not reach the target rate, so there is no fair CPU comparison at that rate.

| Configuration         | 8,000 req/s          | 16,000 req/s             | 24,000 req/s                 |
| --------------------- | -------------------- | ------------------------ | ---------------------------- |
| Beyla, defaults       | +2.27 cores          | overloaded, reached 57%  | overloaded, reached 38%      |
| Beyla, metrics only   | +1.65                | overloaded, reached ~70% | overloaded, reached 47%      |
| Coroot, defaults      | +0.30                | +0.59                    | about +0.8, every run queued |
| Coroot, no profiler   | +0.29                | +0.57                    | about +0.8, at the limit     |
| Coroot, no L7 tracing | no measurable change | no measurable change     | no measurable change         |

```chart
{
  "type": "bar",
  "title": "Extra node CPU with the agent running (kernel 6.8)",
  "unit": " cores",
  "caption": "Mean of five paired differences against the no-agent run of the same repetition (three for the fake agent). Left out because the node could not reach the rate: Beyla and Beyla metrics-only at 16k and 24k, Coroot and Coroot without profiler at 24k. 4-vCPU node; the no-agent node used 1.21, 2.07 and 2.84 cores at 8k, 16k and 24k. Source: results/summary.md in the repo.",
  "rows": [
    { "label": "Beyla, 8k", "value": 2.27, "series": "Beyla" },
    { "label": "Beyla metrics only, 8k", "value": 1.65, "series": "Beyla, metrics only" },
    { "label": "Coroot, 8k", "value": 0.3, "series": "Coroot" },
    { "label": "Coroot, 16k", "value": 0.59, "series": "Coroot" },
    { "label": "Coroot no profiler, 8k", "value": 0.29, "series": "Coroot, no profiler" },
    { "label": "Coroot no profiler, 16k", "value": 0.57, "series": "Coroot, no profiler" },
    { "label": "Coroot no L7, 8k", "value": 0.04, "series": "Coroot, no L7 tracing" },
    { "label": "Coroot no L7, 16k", "value": 0.01, "series": "Coroot, no L7 tracing" },
    { "label": "Coroot no L7, 24k", "value": 0.03, "series": "Coroot, no L7 tracing" },
    { "label": "Fake agent, 8k", "value": 0.21, "series": "Fake agent (0.25 core)" },
    { "label": "Fake agent, 16k", "value": 0.17, "series": "Fake agent (0.25 core)" },
    { "label": "Fake agent, 24k", "value": 0.13, "series": "Fake agent (0.25 core)" }
  ],
  "series": [
    { "name": "Beyla", "color": "#f97316" },
    { "name": "Beyla, metrics only", "color": "#fdba74" },
    { "name": "Coroot", "color": "#3b82f6" },
    { "name": "Coroot, no profiler", "color": "#93c5fd" },
    { "name": "Coroot, no L7 tracing", "color": "#1e3a8a" },
    { "name": "Fake agent (0.25 core)", "color": "#9ca3af" }
  ]
}
```

### Beyla more than doubled the node's CPU

At 8,000 requests per second the node went from 1.21 to 3.46 busy cores. Half of the increase was Beyla's own process (1.16 cores).

The other half was the shop itself doing more work (1.15 cores), because the probes run inside it. Redis, which Beyla does not instrument, barely moved. p99 latency went from 3.2 ms to 22 ms.

### Coroot was cheap until the node ran out of room

Coroot's cost was much smaller and spread over every process that reads and writes sockets, Redis included. At 8,000 requests per second its effect on p99 was within noise.

The trouble came at 24,000. The node was already 71% busy, Coroot's extra 0.8 cores took it to 91%, and requests started to queue: p99 went from 4.6 ms to 2.7 seconds. Nothing was wrong with the agent. The node had no room left for it.

```chart
{
  "type": "dots",
  "title": "p99 latency per run at 8,000 req/s (kernel 6.8)",
  "unit": "ms",
  "caption": "Five runs per configuration. Each dot is one run (about 62 seconds of recorded latency); the line is the median. Raw wrk2 output: results/matrix/runs/ in the repo.",
  "series": [
    { "name": "No agent", "samples": [4.26, 3.12, 3.17, 4.32, 3.14], "median": 3.17, "color": "#10b981" },
    { "name": "Coroot", "samples": [3.39, 4.7, 5.09, 3.4, 3.39], "median": 3.4, "color": "#3b82f6" },
    { "name": "Beyla, metrics only", "samples": [11.1, 10.77, 14.03, 10.92, 13.71], "median": 11.1, "color": "#fdba74" },
    { "name": "Beyla", "samples": [21.79, 22.01, 22.11, 20.19, 22.51], "median": 22.01, "color": "#f97316" }
  ]
}
```

### Memory and network

- Memory was close. Measured the way the kernel charges it to the agent's cgroup, which is what a container limit sees, Beyla peaked at 400 MiB and Coroot at 344 MiB. The RSS that `top` shows is about half of that, so size limits from the cgroup number.
- At 8,000 requests per second Beyla sent 8.0 MiB/s of telemetry, almost all of it traces. Coroot sent 1.5 MiB/s. If you ship to a hosted backend, that traffic is billed too.

## Why Beyla costs so much more

We ran each agent once more at 8,000 requests per second with the kernel's eBPF statistics turned on (`kernel.bpf_stats_enabled`) and a 20-second `perf` profile of the node.

```terminal
{
  "title": "eBPF program runs per request, kernel 6.8, 8,000 req/s",
  "prompt": "$",
  "steps": [
    { "cmd": "jq '{runs_per_request, total_cpu_s}' results/diagnose-k6.8/beyla-8000.bpf.json", "output": "{\n  \"runs_per_request\": 23.014509547206817,\n  \"total_cpu_s\": 14.579418505\n}" },
    { "cmd": "jq '{runs_per_request, total_cpu_s}' results/diagnose-k6.8/coroot-8000.bpf.json", "output": "{\n  \"runs_per_request\": 17.351719088134768,\n  \"total_cpu_s\": 6.382519221\n}" }
  ]
}
```

Beyla ran 23 eBPF programs per request and Coroot 17. The programs themselves were cheap: Beyla's added up to about 37 microseconds per request, roughly a quarter of the extra CPU inside the shop.

The rest is the price of a uprobe, the two traps in the diagram above. In the profile, the single-step trap handler, `asm_exc_debug`, was the top kernel symbol inside the shop process.

Coroot's tracepoints need no trap, and each run cost 0.5 to 1.7 microseconds. They are cheap per call but fire on every read and write in every process, which adds up on a busy node. We saw the same pattern when we [measured Falco and Tetragon](/posts/falco-vs-tetragon-runtime-security-measured).

## Which settings help

| Setting                              | Extra CPU at 8,000 req/s        | What you lose                 |
| ------------------------------------ | ------------------------------- | ----------------------------- |
| Beyla, defaults                      | +2.27 cores                     | nothing                       |
| Beyla, traces off                    | +1.65                           | all traces                    |
| Beyla, generic tracer (second stack) | +1.64 (vs +2.40 with Go tracer) | about half the spans          |
| Coroot, defaults                     | +0.30                           | nothing                       |
| Coroot, profiler off                 | +0.29                           | CPU and I/O profiles          |
| Coroot, L7 tracing off               | no measurable change            | per-request metrics and spans |

### Turning off Beyla's traces helps less than you would think

With metrics only, Beyla's own CPU fell from 1.16 to 0.47 cores. The extra 1.2 cores inside the service stayed, because the probes fire on every request whether or not a trace is kept.

Trace sampling works the same way: it drops traces after the events are captured. So it cannot save more than this. We did not test individual sampling rates.

### Beyla's generic tracer was cheaper on our service

`BEYLA_SKIP_GO_SPECIFIC_TRACERS=true` makes Beyla use kernel probes on socket calls instead of Go uprobes. Its docs call this mode less efficient and meant for Go older than 1.17.

On our service it cut Beyla's extra CPU from 2.40 to 1.64 cores at 8,000 requests per second (on the second stack, three repetitions). It still counted every request, but exported about 2.2 spans per request instead of 4.2, so the traces carry less detail.

We would not switch on the strength of one test. It is worth measuring on your own service.

### Coroot's cost is L7 tracing, not the profiler

Turning the profiler off changed nothing we could measure, apart from about 20 MiB less memory.

With `DISABLE_L7_TRACING=true` Coroot added no CPU we could measure. But you lose the per-request HTTP and Redis metrics and the spans, which is why most people install it. Per-service CPU, memory, disk and network, TCP connection metrics, logs and profiles remain.

## Kernel 7.0: Coroot got cheaper and missed most requests

Newer kernels reworked the uprobe path, so we expected Beyla to be cheaper on one. We built a second identical stack in another region, moved its node to Ubuntu's 7.0 hardware-enablement kernel, and ran the tests again with three repetitions.

|                                         | Kernel 6.8  | Kernel 7.0  |
| --------------------------------------- | ----------- | ----------- |
| Beyla, extra CPU at 8,000 req/s         | +2.27 cores | +2.40 cores |
| Coroot, own CPU at 8,000 req/s          | 0.19 cores  | 0.06 cores  |
| Requests Coroot reported                | 99.9%       | about 25%   |
| Coroot `write` program runs per request | 3.1         | 0.8         |

Beyla cost about the same. The small difference is not worth blaming on the kernel when the stacks ran in different regions, and the single-step trap was still at the top of the profile.

Coroot looked much better at first: a third of the CPU, and p99 at 20 ms at 24,000 requests per second. Then the delivery check came back. It had reported about a quarter of the requests, and nothing in its log pointed to a problem.

We did not find the cause, and the kernel is only the strongest suspect. If you run the Coroot node agent on a 7.x kernel, compare its request counts with your load balancer's before you trust either its data or its cost.

## Three ways the numbers could have gone wrong

### Per-mode CPU counters under-reported the node

Ubuntu 24.04's kernel samples user and system time at timer ticks, and short bursts between ticks never get counted. Adding up user, system and softirq time from `/proc/stat` gave 0.76 busy cores at 8,000 requests per second, while the shop and Redis cgroups alone had used 1.14.

Total time minus idle, iowait and steal gave 1.23, so that is what we used. A dashboard built the first way would hide part of this node's load.

### An overloaded agent carries its backlog into the next run

In our first attempt, 8,000 requests per second sometimes ran right after 24,000. Beyla's p99 at 8,000 was then 1.10 seconds instead of 22 ms.

We threw that run away (it is in the repo as `discarded-rotated-order`) and always ran the lightest rate first.

### Beyla leaves a pinned eBPF map behind

It pins `/sys/fs/bpf/otel/traces_ctx_v1`, which survives after Beyla stops. We removed it between runs. If you uninstall Beyla from a node, check `/sys/fs/bpf`.

## What we would do

If you run busy Go services, measure Beyla's defaults on one node at real traffic before a fleet rollout. At about 0.3 cores per 1,000 requests per second, a node serving 5,000 requests per second would give Beyla one and a half cores.

Turning traces off will not fix most of that. Try the generic tracer, or keep Beyla on the services where request traces are worth the CPU.

Coroot is the cheaper choice for broad coverage. Plan for it like any other workload and leave the node real headroom, because on a node that is already near full, a small agent is what tips it into queueing.

After any kernel upgrade, check that the agent still sees all your requests. An agent that misses three quarters of the traffic is cheap and wrong.

## What we did not check

- Other languages: This was one Go service. Beyla uses its generic tracer for most other languages, so its cost on Node.js, Python or Java can be very different.
- Equal features: We compared defaults: Beyla sent a trace for every request, and Coroot sent metrics, a span per outbound call, logs and profiles.
- Other request mixes: Both agents pay per probe hit, so large bodies, many downstream calls or streaming responses change the cost per request.
- Kubernetes and other hardware: One node size, one CPU model, plain hosts. In a cluster both run as DaemonSets, plus metadata lookups we did not measure.
- Newer versions: Beyla v3.47.0 came out the morning we ran the tests. We do not know whether a newer Coroot fixes the kernel 7.0 undercount.

## Run it yourself

The repo creates the droplets, installs pinned versions and runs each stage as its own script:

```bash
SSH_KEY_ID='<your doctl ssh key id>' ./infra/00-create.sh
# copy results/hosts.env.example to results/hosts.env and fill in the IPs, then:
. results/hosts.env
for h in $NODE_PUB $LOAD_PUB $BACKEND_PUB; do rsync -az --exclude .git --exclude results ./ root@$h:/root/ebpf-agent-cost/; done
ssh root@$BACKEND_PUB "cd ebpf-agent-cost && BIND=$BACKEND_PRIV ./setup/12-backend.sh"
ssh root@$LOAD_PUB    "cd ebpf-agent-cost && ./setup/11-load.sh"
ssh root@$NODE_PUB    "cd ebpf-agent-cost && BACKEND_PRIV=$BACKEND_PRIV ./setup/10-node.sh"
# give the load generator an SSH key that the node and the backend accept, then:
ssh root@$LOAD_PUB    "cd ebpf-agent-cost && NODE=$NODE_PRIV BACKEND=$BACKEND_PRIV RATES='8000 16000 24000' REPS=5 OUT=results/my-run ./bench/30-run-matrix.sh"
ssh root@$LOAD_PUB    "cd ebpf-agent-cost && BACKEND=$BACKEND_PRIV ./bench/31-coverage.py results/my-run"
rsync -az root@$LOAD_PUB:/root/ebpf-agent-cost/results/my-run results/
python3 analysis/40-summarize.py results/my-run my-run && python3 analysis/41-post-assets.py my-run
./infra/99-destroy.sh   # deletes every droplet tagged ebpf-cost
```

To test your own service, swap `app/` for it and change the request mix in `load/mix.lua`. Find the node's capacity with `bench/20-calibrate.sh` and pick rates around 30%, 50% and 70% of it.

The number to take home is the extra CPU per 1,000 requests per second at your own request mix. Our two stacks together cost under $2 at list prices.

If you are still choosing where the data goes, our [Prometheus vs Datadog comparison](/comparisons/prometheus-vs-datadog) covers the backend side, and the [monitoring and observability quiz](/quizzes/monitoring-observability-quiz) is a quick check of the basics.
