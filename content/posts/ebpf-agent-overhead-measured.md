---
title: 'eBPF Agent Overhead, Measured: Beyla vs Coroot'
excerpt: 'We ran Grafana Beyla and the Coroot node agent on a 4-vCPU node serving a Go API at fixed load: Beyla added 2.27 cores at 8,000 requests per second and the node could no longer reach 16,000, while Coroot added 0.30 to 0.59 cores until it ran the node out of headroom at 24,000. Where the cost lands, which settings remove it, and why a newer kernel made one agent look cheaper than it was.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2026-12-21'
publishedAt: '2026-12-21T15:00:00Z'
updatedAt: '2026-12-21T15:00:00Z'
readingTime: '20 min read'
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

We put two popular open-source eBPF observability agents, Grafana Beyla and the Coroot node agent, on a 4-vCPU node serving a Go API with Redis. Then we measured what each one costs against the same node, the same load and no agent. With Beyla's defaults, which send a trace for every request, the node needed 2.27 more cores at 8,000 requests per second and went from 30% to 87% busy. At 16,000 requests per second, a rate the node served at 52% with no agent, it could no longer keep up and reached 57% of the target rate. The Coroot node agent added 0.30 cores at 8,000 and 0.59 at 16,000. At 24,000, where the node ran at 71% with no agent, Coroot took it to 91%, and p99 latency went from 4.6 ms to 2.7 seconds.

These are each agent's defaults, and they do not collect the same data: Beyla exported about 4.2 spans per request, Coroot about one, plus logs and profiles. Much of the gap comes from where they hook in. On a Go service, Beyla attaches uprobes inside the process, which trap into the kernel when they fire; it ran 23 eBPF programs per request here, and its own process used another 1.16 cores. Turning Beyla's traces off still left 1.65 extra cores. Coroot hooks the kernel's syscall tracepoints, which cost less per request, and almost all of its cost goes away when its L7 instrumentation is off, along with the per-request metrics. On a second droplet with kernel 7.0, Beyla cost about the same, and Coroot reported only a quarter of the requests without a related warning in its log. The numbers below come from 99 measured runs on Ubuntu 24.04's default kernel and 78 on a second droplet, with separate diagnostic, idle and calibration runs. The scripts and raw results are in the repo.

```github
https://github.com/The-DevOps-Daily/ebpf-agent-cost
```

## TL;DR

- **Beyla, defaults: +2.27 cores at 8,000 requests per second** (95% interval 2.20 to 2.34, five paired runs). Half of it was Beyla's own process, half was extra CPU inside the service. p99 went from 3.2 ms to 22 ms. At 16,000 and 24,000 requests per second the node saturated in all five runs and reached 57% and 38% of the target rate.
- **Coroot, defaults: +0.30 cores at 8,000** (0.08 to 0.51) **and +0.59 at 16,000** (0.46 to 0.72). At 8,000 its effect on p99 was within noise. At 24,000 it took the node to 91% busy and every run queued: two of five fell short of the rate, and in the other three p99 rose by 2.5 to 2.7 seconds.
- **Per 1,000 requests per second**, Beyla cost about 0.3 cores on this service and Coroot 0.034 to 0.037. With no traffic at all, Beyla's process used 0.005 cores and Coroot's 0.015.
- **Turning things off:** Beyla with metrics only still added 1.65 cores at 8,000, because the uprobes fire either way. Coroot without its profiler was within noise of Coroot with it. Coroot with L7 tracing off added no CPU we could measure, and it also stopped producing HTTP and Redis metrics.
- **Memory:** Beyla 138 to 187 MiB RSS and 347 to 394 MiB of cgroup memory, Coroot 102 to 110 MiB RSS and 311 to 337 MiB. bpftool also reports 248 to 275 MiB of eBPF map memory per agent, which overlaps with the cgroup figure.
- **On a second droplet with kernel 7.0, Beyla cost about the same** (+2.40 cores at 8,000). **Coroot looked cheaper there, but it reported only about a quarter of the requests** at every rate, with no related error in its log.

## Prerequisites

- A Linux host. Beyla needs kernel 5.8 or newer with BTF (`/sys/kernel/btf/vmlinux` exists); the Coroot node agent needs 4.16 or newer. Ubuntu 22.04 and later meet both.
- Root access, or the Linux capabilities each agent documents, because both load eBPF programs. Our scripts run them as root.
- A backend for the agent's data. Beyla speaks OTLP, so any OpenTelemetry Collector works. The Coroot node agent sends to a Coroot server; ours ran with Prometheus and ClickHouse.
- For the repo: `doctl` and a DigitalOcean account. The scripts create three throwaway droplets and delete them at the end.

## How these agents get their data

Both agents watch your services from the kernel, with no code change and no restart. They differ in where they hook in, and that decides where their cost lands. If eBPF itself is new to you, our [eBPF flashcards](/flashcards/ebpf-network-observability) cover the basics.

**[Grafana Beyla](https://github.com/grafana/beyla)** (Apache 2.0) picks the processes to watch, here the one listening on port 8080, and for Go services attaches **uprobes** to functions inside them: the HTTP server, the Redis client and Go runtime functions for channels and goroutines, so it can follow a request across goroutines. Every probe that fires runs a small eBPF program in your service's context, on your service's CPU time. For most other languages it uses a generic tracer built on kernel probes instead. Beyla turns the events into OpenTelemetry metrics and traces and pushes them over OTLP. It is Grafana's distribution of [OpenTelemetry eBPF Instrumentation](https://github.com/open-telemetry/opentelemetry-ebpf-instrumentation) (OBI), and the two share the same eBPF code.

**The [Coroot node agent](https://github.com/coroot/coroot-node-agent)** (Apache 2.0, with its eBPF code under GPL 2.0) watches the whole node. It hooks the kernel's syscall tracepoints for `read`, `write`, `sendto`, `recvfrom` and their relatives, plus TCP connection events, and parses the bytes to recognise HTTP, Redis, Postgres and other protocols. Those hooks fire on every such syscall in every process, so Redis pays too, not only your service. With a Coroot server as its backend it also runs a CPU profiler that samples whatever is running on each CPU 100 times per second, collects logs, and sends metrics every 15 seconds and a span for every outbound call.

We left out Parca Agent, which we measured separately in our continuous profiling post, because it is a profiler, not a request-level agent.

## The lab

Three throwaway DigitalOcean droplets in one region, talking over the private network:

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

The service is a small product API in Go. 80% of requests are `GET /api/products/{id}`, which reads a JSON product of about 0.9 KB from Redis, decodes it, prices it and encodes the answer. The other 20% are `POST /api/cart`, which runs `HINCRBY` and `EXPIRE` in one Redis pipeline. It logs one line every 10 seconds, not one per request. The backends live on their own droplet, so storing and querying the data never touches the node we measure. The agents ran as systemd services: Beyla v3.46.0 and Coroot node agent v1.38.4.

## How we measured

- **Configurations.** No agent; Beyla with its defaults and an OTLP endpoint, which means metrics plus a trace for every request; Beyla with metrics only; the Coroot node agent with its defaults and a Coroot server, which means metrics, traces, logs and profiles; Coroot with no profiler; and Coroot with L7 tracing turned off. Each ran five times on Ubuntu 24.04's default kernel, 6.8.
- **Fixed request rates.** wrk2 schedules requests at a constant rate and measures latency from the scheduled time, so a server that falls behind shows up as latency instead of hiding it. With a fixed number of connections, the rate it actually reaches can fall below the target, and we report that. We used 8,000, 16,000 and 24,000 requests per second. With no agent, the node was 30%, 52% and 71% busy at those rates.
- **Interleaved baseline.** Each repetition runs every configuration once, in a seeded random order, so the no-agent runs are spread across the session with the agent runs. We compare each agent run with the no-agent run of the same repetition and rate, and report the mean of those paired differences with a 95% confidence interval. When the interval includes zero, the difference is within noise: this design cannot tell it from zero, and we say so.
- **Blocks.** A block restarts the service, starts the agent, waits 45 seconds, then runs the three rates lightest first, 72 seconds each. wrk2 drops its first 10.3 seconds of latency samples as calibration; the node is measured for 60 seconds inside the same window.
- **Fixed work only.** A pair counts only if both runs reached at least 97% of the target rate. When an agent pushed the node past that, we report the overload, not a CPU difference, because the node was no longer doing the same work.
- **CPU from the kernel.** Per-service CPU comes from each systemd unit's cgroup. Whole-node CPU is all CPUs times wall time minus idle, iowait and steal. Steal stayed below 0.005 cores in every run on these dedicated vCPUs, and the load generator never used more than 0.69 of its 2 cores.
- **Delivery check.** An agent that stopped instrumenting would look free. After each block we asked the backend how many requests the agent reported and compared that with the requests wrk2 completed. On kernel 6.8, Beyla reported 100.0% and Coroot 99.9% in every block.
- **A harness check.** A fake agent that burns a quarter of one core ran in three repetitions. If the harness could not see a known 0.25 cores, it could not see a real agent either.

## What each agent costs

These are the kernel 6.8 results, five paired runs per cell (three for the fake agent; at 24,000, only the pairs that reached the rate). Each cell is the extra whole-node CPU against the no-agent run of the same repetition, as a mean with its 95% confidence interval.

| Configuration          | 8,000 req/s                         | 16,000 req/s                                  | 24,000 req/s                                                      |
| ---------------------- | ----------------------------------- | --------------------------------------------- | ----------------------------------------------------------------- |
| Beyla                  | +2.27 cores (2.20 to 2.34)          | overloaded in 5 of 5: reached 57% of the rate | overloaded in 5 of 5: reached 38%                                 |
| Beyla, metrics only    | +1.65 (1.54 to 1.76)                | overloaded in 5 of 5: reached 69% to 71%      | overloaded in 5 of 5: reached 47%                                 |
| Coroot                 | +0.30 (0.08 to 0.51)                | +0.59 (0.46 to 0.72)                          | at the limit: 96% to 97% in 2 of 5, +0.77 to +0.88 in the other 3 |
| Coroot, no profiler    | +0.29 (0.25 to 0.33)                | +0.57 (0.48 to 0.65)                          | at the limit: 90% in 1 of 5, +0.75 to +0.88 in the other 4        |
| Coroot, no L7 tracing  | +0.04 (-0.09 to 0.16), within noise | +0.01 (-0.14 to 0.15), within noise           | +0.03 (-0.04 to 0.11), within noise                               |
| Fake agent, 0.25 cores | +0.21 (0.18 to 0.24)                | +0.17 (0.13 to 0.21)                          | +0.13 (-0.04 to 0.30)                                             |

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

**Beyla more than doubled the node's CPU at the lowest rate.** The node went from 1.21 to 3.46 cores busy. Beyla's own process used 1.16 cores, and the shop used 1.15 cores more than without the agent; Redis, which Beyla does not instrument, barely changed. At 16,000 requests per second the node ran at 3.94 of 4 cores and reached 57% of the target rate, with no errors, so wrk2's latency there (p99 31 seconds) measures a growing backlog, not slow requests.

**Coroot cost a fraction of that, until the node ran short of headroom.** At 8,000 requests per second its own process used 0.19 cores and the shop and Redis 0.11 cores more; at 16,000, 0.37 and 0.24. Its cost is spread across every process that makes syscalls, which is why Redis pays a share too (0.06 cores at 16,000). At 24,000 Coroot added about 0.8 cores in the three runs that reached the rate, and the node was 3.64 of 4 cores busy. That was enough for every run to queue: across all five, median p50 went from 1.8 ms to 304 ms and p99 from 4.6 ms to 2.7 seconds, and two runs fell short of the rate. Treat the 24,000 CPU figure with care: it comes from three runs, all of them queueing.

**The harness check passed, with a caveat.** The fake agent burned 0.25 cores in its own cgroup, but the node used only 0.13 to 0.21 cores more, because the shop and Redis used 0.04 to 0.11 cores less while it ran. We cannot tell whether that is a real effect of the competing load or measurement error, so treat differences of about 0.1 cores with care. Every agent effect in the table is well above that, except Coroot with L7 tracing off.

**Latency at 8,000 requests per second:**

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

With Coroot, the paired p99 difference at 8,000 requests per second was +0.39 ms, with an interval from -1.26 to +2.04 ms: within noise. At 16,000 it was +3.06 ms (1.84 to 4.28). With Beyla, p99 rose by 18.1 ms (16.3 to 19.9) at 8,000, and by 8.5 ms (5.9 to 11.1) with metrics only. A node at 87% busy queues requests, and an agent that adds CPU to the request path makes each one slower.

### What it costs per request

The extra CPU grows with traffic, not with time. With no traffic at all, measured on the second droplet, Beyla's own process used 0.005 cores and Coroot's 0.015. On that droplet Beyla added 0.64 cores at 2,000 requests per second, 1.16 at 4,000 and 2.40 at 8,000: about 0.3 cores per 1,000 requests per second, roughly in proportion to load. On kernel 6.8, Coroot cost 0.034 to 0.037 cores per 1,000 requests per second at the three rates. That is the number to multiply by your own traffic per node, after you measure it for your own request mix.

### Memory and network

```chart
{
  "type": "bar",
  "title": "Agent memory (kernel 6.8)",
  "unit": " MiB",
  "caption": "Highest median across the three rates, five runs each, including overloaded runs. RSS is sampled every second; cgroup memory is the systemd unit's memory.current, which also counts page cache and kernel memory such as eBPF maps. Source: results/summary.md in the repo.",
  "rows": [
    { "label": "Beyla, RSS", "value": 187, "series": "RSS" },
    { "label": "Beyla, cgroup", "value": 394, "series": "cgroup memory" },
    { "label": "Beyla metrics only, RSS", "value": 145, "series": "RSS" },
    { "label": "Beyla metrics only, cgroup", "value": 353, "series": "cgroup memory" },
    { "label": "Coroot, RSS", "value": 110, "series": "RSS" },
    { "label": "Coroot, cgroup", "value": 337, "series": "cgroup memory" },
    { "label": "Coroot no profiler, RSS", "value": 108, "series": "RSS" },
    { "label": "Coroot no profiler, cgroup", "value": 315, "series": "cgroup memory" },
    { "label": "Coroot no L7, RSS", "value": 106, "series": "RSS" },
    { "label": "Coroot no L7, cgroup", "value": 335, "series": "cgroup memory" }
  ]
}
```

RSS is what `top` shows for the agent process. The cgroup figure is what the kernel charges to the agent's systemd unit, and it is what a container memory limit would see. Both agents also create eBPF maps. Compared with the no-agent node, Beyla loaded 179 eBPF programs and 173 maps with 275 MiB of map memory, and Coroot 54 programs and 41 maps with 268 MiB (248 MiB without the profiler). Recent kernels charge eBPF map memory to the cgroup of the process that creates the maps, so the two figures overlap; we did not measure by how much, so do not simply add them. Size memory limits from the cgroup number, not from RSS, with headroom: the highest `memory.peak` on kernel 6.8 was 400 MiB for Beyla and 344 MiB for Coroot, and Coroot reached 400 MiB once on the kernel 7.0 droplet.

The telemetry has to go somewhere. At 8,000 requests per second Beyla sent 8.0 MiB/s to its collector, almost all of it traces: with metrics only, it sent under 1 KiB/s. Coroot sent 1.5 MiB/s at 8,000 and 3.1 MiB/s at 16,000. If your agents ship to a hosted backend, that traffic is billed too.

## Where the cost goes

To see why, we ran each agent once more at 8,000 requests per second, on the second droplet while it still ran kernel 6.8, with two extra tools on the node: the kernel's eBPF statistics (`kernel.bpf_stats_enabled`, which counts every program run and its time) and a 20-second `perf` profile of the whole node. These runs are separate from the measured matrix, because the statistics themselves add a little overhead.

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

**Beyla ran 23 eBPF programs per request**, on probes such as `netFdRead` (three per request), `netFdWrite` (two), `ServeHTTP` and its return, the Redis client, header parsing, and Go runtime channel and goroutine functions. The 18 programs that ran on (almost) every request took 0.3 to 3.7 microseconds per run, 36.6 microseconds per request in total, or 0.29 cores at 8,000 requests per second. That is about a quarter of the extra CPU we measured inside the shop. The profile points to the uprobe mechanism for much of the rest. When a uprobe fires, the CPU traps into the kernel, the kernel looks up the probe and runs the program, then usually executes the instruction it overwrote by single-stepping it, which is a second trap (the kernel can emulate some instructions instead). The profile shows that pattern inside the shop process: `asm_exc_debug` (the single-step trap) was the top kernel symbol, next to `asm_exc_int3`, `__find_uprobe`, `pre_ssout` and `xol_free_insn_slot`. Beyla's own process took 40% of all CPU samples on the node, and the idle task 0.23%.

**Coroot ran 17 programs per request**, almost all on syscall tracepoints: `read` and `write` in the shop and in Redis. A tracepoint is a fixed hook in the kernel's own code, with no trap and no single-step, and each of the five busiest programs took 0.5 to 1.7 microseconds per run: 16 microseconds per request in total, 0.13 cores. In the profile, Coroot's own process took 13% of the samples, and the idle task 7.8%. Hooks on every read and write are cheap per call but add up on a busy node; we saw the same pattern when we [measured Falco and Tetragon](/posts/falco-vs-tetragon-runtime-security-measured).

## What turning things off buys you

Both agents have settings that trade data for CPU. We measured the ones a team would reach for first.

**Beyla without traces.** Sampling traces is the usual first move. We did not test sampling rates; turning traces off entirely is the most that sampling could save. With metrics only, Beyla still added 1.65 cores at 8,000 requests per second and the node still could not reach 16,000. The agent's own CPU fell from 1.16 to 0.47 cores, but the extra CPU inside the shop and Redis stayed about the same, 1.21 cores against 1.16 with traces, because the uprobes fire on every request either way. Sampling decides which traces to keep after the events are captured, so it cannot remove that part.

**Beyla's generic tracer.** Beyla can skip its Go-specific uprobes and fall back to the generic, kernel-level tracer it uses for other languages (`BEYLA_SKIP_GO_SPECIFIC_TRACERS=true`). Its docs call the generic tracer "generally less efficient" and say to use it only for Go older than 1.17. On our Go service it was the cheaper of the two. On the second droplet (kernel 7.0, three repetitions each), the generic tracer added 1.64 cores at 8,000 requests per second against 2.40 for the Go tracer in the same session, and 0.42 against 0.57 at 2,000. Nearly all of the saving was inside the service: the extra CPU in the shop and Redis fell from 1.22 to 0.52 cores, because kernel probes on socket calls replaced uprobes in the Go code. Beyla's own CPU stayed about the same. Its request count matched what wrk2 completed, and Beyla's Redis client metrics showed about 1.20 Redis calls per request with either tracer, but it exported about 2.2 spans per request instead of 4.2, so its traces carry less detail. It is also documented for old Go versions only, so treat this as a measurement, not a recommendation.

**Coroot without its profiler.** Coroot's CPU profiler samples each CPU 100 times per second. Turning it off, by leaving out the profiles endpoint (which also turns off its I/O profiling), changed the extra CPU from 0.30 to 0.29 cores at 8,000 requests per second and from 0.59 to 0.57 at 16,000: within noise. That does not prove the profiler is free, only that this design could not see its cost. It saved about 20 MiB of cgroup memory and 20 MiB of eBPF map memory.

**Coroot without L7 tracing.** `DISABLE_L7_TRACING=true` does not attach the `read`, `write`, send and receive programs at all, so there is no payload parsing and no span export. That removed almost all of Coroot's cost: the extra CPU was +0.04, +0.01 and +0.03 cores at the three rates, within noise each time, and its own process used 0.01 to 0.02 cores. It also removes what most people install it for: per-request HTTP and Redis metrics and the spans. The delivery check counted zero requests, as expected. CPU, memory, disk and network per service, TCP connection metrics, logs and profiles remain.

## Does a newer kernel help?

Ubuntu 24.04 ships kernel 6.8. Newer kernels reworked the uprobe path, including a lockless probe lookup, so we expected Beyla to get cheaper on a newer kernel. We built a second, identical stack (same droplet sizes and CPU model, another region, because the node size was out of stock in the first one), profiled both agents on kernel 6.8, moved the node to the 24.04 hardware-enablement kernel, 7.0, and ran no agent, Beyla and Coroot at five rates from 2,000 to 24,000 requests per second, three repetitions each.

**Beyla cost about the same.** On 7.0 it added 2.40 cores at 8,000 requests per second (2.37 to 2.43), 6% more than the 2.27 on the first droplet, and overloaded the node at 16,000 and 24,000 in all three repetitions, as on 6.8. The two stacks are different droplets in different regions, so a few percent either way says nothing about the kernel. The profile looked the same too: the lockless `find_uprobe_rcu` had replaced `__find_uprobe`, but `asm_exc_debug`, the single-step trap, was still the top kernel symbol inside the service, and Beyla still ran 23 programs per request.

**Coroot looked cheaper, and it was not.** On 7.0 its own process used about a third of the CPU it used on 6.8 (0.06 against 0.19 cores at 8,000 requests per second), and the node kept up at 24,000, with p99 at 20 ms instead of seconds. Then the delivery check came back: Coroot had reported 25% of the requests wrk2 completed in every block, and roughly 26% to 30% at each rate from 2,000 to 24,000 (from Prometheus at 15-second resolution), against 99.9% on the first droplet with kernel 6.8. In the eBPF statistics, on the same droplet before and after the kernel change, its program on the `write` syscall ran 3.1 times per request on 6.8 and 0.8 times on 7.0, while its `read` programs ran as often as before. Its log had nothing that pointed to it. It was cheaper while reporting a quarter of the traffic, so its cost on that droplet is not comparable. The kernel change is the strongest suspect, but we did not run a delivery check on that droplet before the change, and we did not find the cause. If you run the Coroot node agent on a 7.x kernel, compare its request counts with your load balancer's before you trust either its data or its cost.

## Three things that would have broken the numbers

**Tick-based CPU numbers were wrong on this kernel.** Ubuntu 24.04's kernel samples user and system time at each timer tick, and on a tickless kernel a CPU that wakes for a short burst and goes back to sleep between ticks is never counted as busy. In calibration, whole-node busy time from those fields came out at 0.76 cores at 8,000 requests per second, while the shop and Redis cgroups alone had used 1.14 cores. Idle time is measured precisely, not by tick sampling, so we computed busy time as all CPUs minus idle, iowait and steal, which gave 1.23 cores. A dashboard that adds up the user, system and softirq modes of `/proc/stat` would have under-reported this node's CPU; one that computes 100% minus idle would not.

**An overloaded agent carries its backlog into the next run.** Our first matrix rotated the order of the load levels, so 8,000 requests per second sometimes ran right after 24,000. When Beyla ran 8,000 first in a block, p99 was 22 ms and the node used 3.49 cores. When it ran 8,000 right after a 24,000 run it could not keep up with, p99 was 1.10 seconds and the node used 3.84 cores, most likely because Beyla was still working through a backlog from the previous minute; we did not measure the backlog directly. We threw that matrix away (it is kept in the repo as `discarded-rotated-order`) and ran every block lightest first.

**Beyla leaves a pinned eBPF map behind.** It pins `/sys/fs/bpf/otel/traces_ctx_v1` (1.5 MiB of map memory, as bpftool showed), which survives after Beyla stops. Between blocks we removed it, so every block started from the same kernel state. If you remove Beyla from a node, check `/sys/fs/bpf`.

## Run it yourself

The repo creates the droplets, installs pinned versions and runs every stage as its own script, each writing files the next one reads:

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

To test your own service, swap `app/` for it and change the request mix in `load/mix.lua`. Find your node's capacity with `bench/20-calibrate.sh` first and pick rates around 30%, 50% and 70% of it. The number that matters most is the extra CPU per 1,000 requests per second at your request mix, because that is what scales with your traffic. Your results land in `results/my-run`, apart from the published ones. The published run used two stacks; the first was up for just under four hours, and both together cost under $2 at list prices.

## What we could not conclude

- **One service, written in Go.** Beyla instruments Go with uprobes and most other languages with its generic tracer, so its cost on a Node.js, Python or Java service can be very different. We tested the generic tracer on the same Go service, which is not the same as testing another language. Coroot's syscall hooks work the same way for every language.
- **We compared defaults, not equal features.** Beyla exported metrics and a trace for every request (about four spans each). Coroot exported metrics, a span for every outbound call, logs and profiles. The metrics-only, no-profiler and no-L7 runs show how much each part costs, but no pair of configurations collects exactly the same data.
- **Your request mix changes the per-request cost.** Both agents pay per probe hit, and the probe hits come from the reads, writes and calls in each request. A service with large bodies, many downstream calls or streaming responses will pay a different amount per request.
- **One node size, one CPU model, one cloud.** Both stacks ran on 4-vCPU CPU-Optimized droplets with the same Intel Xeon Platinum 8280. The second stack ran in another region, so we compare its paired differences with the first stack's, not its absolute numbers.
- **No Kubernetes.** The agents ran as systemd services on a plain host. In a cluster they run as DaemonSets with the same probes, plus Kubernetes metadata lookups we did not measure. The same applies to Coroot's cluster agent, which we did not run.
- **Small samples.** Five repetitions on kernel 6.8, three on kernel 7.0. The confidence intervals are per comparison, and we made many comparisons, so treat an interval that barely excludes zero with care. The large effects in this post are far outside that range.
- **Small differences are uncertain.** The fake agent burned 0.25 cores and the node used 0.13 to 0.21 cores more, because the service and Redis used slightly less while it ran. Treat differences around 0.1 cores with care.
- **Latency under overload is queueing.** When the node could not keep up, wrk2 reports how late requests were against their schedule, so multi-second percentiles mean "the backlog grew", not "each request took seconds to process".
- **State that drifts.** Cart keys accumulate in Redis over a session; by the end of the main run there were 49,940 of the 50,000 possible carts, using 20 MB. The interleaved design spreads that drift across all configurations.
- **Versions and the 7.0 undercount.** Beyla v3.46.0 and Coroot node agent v1.38.4. Beyla v3.47.0 was published the morning we ran the tests; we did not test it. We did not find out why Coroot missed requests on the kernel 7.0 droplet, or whether a newer release fixes it.
- **Overload latency.** At 24,000 requests per second with Coroot, even the runs that reached 97% of the rate queued for seconds. The 97% cut-off decides which CPU numbers we average; it does not mean the node was healthy.
- **Not everything is in the repo.** The CPU model, the agents' journal output and the per-rate Coroot counts on kernel 7.0 come from our session on the droplets, which are deleted; the repo has the run files, diagnostics and summaries.

## Summary

- **Measure the cost per 1,000 requests per second, not per node.** Both agents were nearly free with no traffic and grew roughly in proportion to load over the rates the node could serve. On this Go service that was about 0.3 cores per 1,000 requests per second for Beyla's defaults and 0.034 to 0.037 for Coroot.
- **Leave headroom for the agent.** Coroot's 0.8 cores at 24,000 requests per second were 20% of the node, and on a node already 71% busy that was the difference between 4.6 ms and 2.7 seconds at p99.
- **On busy Go services, much of Beyla's cost is inside your service.** Dropping traces cut Beyla's own CPU by 60% but left the 1.2 cores inside the service. The generic tracer cut that part to 0.5 cores in our test, with fewer spans.
- **Coroot's cost is its L7 instrumentation.** Its profiler was within noise. Turning L7 tracing off removed the extra CPU along with the per-request data.
- **Size memory limits from the cgroup, not RSS:** peaks of 344 MiB for Coroot and 400 MiB for Beyla on kernel 6.8 (Coroot once reached 400 MiB on 7.0), plus headroom.
- **After a kernel upgrade, check what the agent sees, not only what it costs.** An agent that misses three quarters of the traffic is cheap and wrong.

If you are still choosing where the data goes, our [Prometheus vs Datadog comparison](/comparisons/prometheus-vs-datadog) covers the backend side, and the [monitoring and observability quiz](/quizzes/monitoring-observability-quiz) is a quick check of the basics.
