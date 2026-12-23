---
title: 'Continuous Profiling, Measured: Find the CPU You Pay For'
excerpt: 'We profiled a Go API under steady load with Parca, an open-source eBPF profiler. The flame graph pointed at one line, the fix cut the service from 0.975 to 0.384 cores at the same traffic, and the agent used about 2% of one core. The core numbers come from 20 measured runs.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-18'
publishedAt: '2026-12-18T15:00:00Z'
updatedAt: '2026-12-18T15:00:00Z'
readingTime: '15 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Observability
  - Continuous Profiling
  - eBPF
  - Parca
  - Go
  - Performance
---

We ran a small Go API at a fixed 200 requests per second and profiled it with Parca, an open-source eBPF profiler. The flame graph showed that 47% of the service's CPU went into `regexp.MustCompile`, called on every request in two helper functions. We moved the regular expressions to package level, which changed no output on 1,000 test events, and the service dropped from 0.975 to 0.384 cores at the same traffic. That is 0.59 cores, or 61% of the service's CPU, saved by a change of a dozen lines. The median p99 fell from 38 ms to 6.8 ms as a side effect.

The agent's own cost was low. Parca Agent used 0.019 cores on average and 128 to 166 MiB of memory, and on the fixed build we detected no consistent change in the service's CPU or latency. On the slow build the picture is less clean, and we say why below. The core numbers come from 20 measured runs of 60 seconds each; a few cross-checks come from separate runs, described where they appear. The scripts, raw results and profiles are in the companion repo.

```github
https://github.com/The-DevOps-Daily/continuous-profiling-demo
```

## TL;DR

- **The fix saved 0.591 cores (60.6%)** at 200 requests per second, with the agent off. All 5 paired repetitions saved between 0.528 and 0.653 cores, so this is not noise.
- **The profile found it in one look.** `regexp.MustCompile` was 46.9% of the service's CPU in Parca. Go's own profiler, run separately, said 48.3%. In absolute terms that is 0.456 cores and 0.450 cores.
- **The agent used 0.019 cores** on average over 10 measured runs (0.012 to 0.036) and 128 to 166 MiB of cgroup memory. Memory peaked at 346 MiB on its first start, while it uploaded symbols for the binaries on the host, and at 171 to 174 MiB on later starts.
- **On the fixed build, we detected no consistent change** with the agent on. Paired service CPU changed by -0.002 cores on average (-0.068 to +0.041) and p99 by -0.01 ms (-2.2 to +2.9 ms), across 5 pairs.
- **On the slow build we cannot tell.** p99 with the agent was higher in 4 of 5 pairs, but that build's p99 swung from 19 ms to 123 ms with no agent at all, and the cloud host's CPU steal differed between runs.
- **Parca saw about 94.5% of the CPU** that the kernel's cgroup accounting charged to the service, at the default 19 samples per second.

## Prerequisites

- A Linux host with kernel 5.3 or newer and BTF (`/sys/kernel/btf/vmlinux` exists). Ubuntu 22.04 and later have it.
- Root access, because the agent loads eBPF programs.
- A service written in a language the agent can unwind. Go, C, C++ and Rust work out of the box; the agent also supports Java, Python, Ruby, Node.js, .NET and more.
- For the repo: a throwaway Ubuntu 24.04 box with at least 4 vCPUs. The setup script installs pinned versions of Go, Parca, Parca Agent and vegeta.

## Why continuous profiling, and why eBPF

Metrics tell you a service uses a core. Traces tell you which request was slow. Neither tells you which function burns the CPU you pay for. A profiler does, and a continuous profiler does it all the time, in production, so you can look at last Tuesday instead of trying to reproduce last Tuesday.

The eBPF kind needs no code change. The agent asks the kernel to interrupt each CPU at a fixed rate (19 times per second per CPU in Parca Agent), and an eBPF program walks the stack of whatever was running at that moment, user space and kernel. Over a minute, those samples add up to a statistical picture of where the time went. Because it runs outside the process, it profiles every process on the host, in every supported language, without a restart.

[Parca](https://www.parca.dev/) is an open-source (Apache 2.0) continuous profiler in two parts: the agent, which samples and sends profiles, and a server, which stores them and has a query UI. Polar Signals, the company that started Parca, is now part of Dash0. Grafana Pyroscope is the other well-known open-source option, and commercial APM suites such as those in our [New Relic vs Datadog comparison](/comparisons/new-relic-vs-datadog) include profilers too; we kept this post to one open-source tool.

OpenTelemetry added profiles as a fourth signal this year, still in alpha. As we wrote when [OpenTelemetry graduated](/posts/opentelemetry-graduated-what-to-retire-this-quarter), eBPF profilers are still the practical choice today if you want profiles now.

## The lab

The service is a small event-ingest API in Go. Clients POST batches of 25 request-log events. For each event it validates the email, normalizes the URL path (`/orders/123/items/9` becomes `/orders/:id/items/:id`), sorts the user agent into a client family, deduplicates by a hash and keeps per-route counters. It writes one JSON log line per batch. The load replays 200 seeded request bodies (5,000 distinct events), so after the first pass nearly every event is a duplicate: it is still validated, normalized and classified, and only then dropped before the counters. Both builds take the same path, so the comparison is fair, but the per-route counting is lighter than with fresh data.

The bug is a classic. Two helpers compile their regular expressions inside the function, so every event compiles up to 10 of them:

```go
// rules_before.go: compiles on every call
func normalizeRoute(p string) string {
	if i := strings.IndexByte(p, '?'); i >= 0 {
		p = p[:i]
	}
	p = regexp.MustCompile(`/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b`).ReplaceAllString(p, "/:uuid")
	p = regexp.MustCompile(`/[0-9]+\b`).ReplaceAllString(p, "/:id")
	p = regexp.MustCompile(`/[A-Za-z0-9_-]{20,}\b`).ReplaceAllString(p, "/:token")
	return p
}

func clientFamily(ua string) string {
	for _, r := range clientRules { // 7 patterns, first match wins
		if regexp.MustCompile(r.pattern).MatchString(ua) {
			return r.name
		}
	}
	return "other"
}
```

It is easy to write and easy to miss in review, because it is correct. It also hides well in metrics: CPU goes up a bit with traffic, which is what CPU does.

Everything ran on one DigitalOcean droplet (s-4vcpu-8gb, shared vCPUs, Ubuntu 24.04.5, kernel 6.8) with the CPUs split to reduce contention:

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "vegeta", "sub": "200 req/s, open loop", "icon": "activity", "tone": "amber" },
    { "label": "ingest", "sub": "Go API", "icon": "box", "tone": "blue" },
    { "label": "Parca Agent", "sub": "eBPF, 19 Hz/CPU", "icon": "cpu", "tone": "green" },
    { "label": "Parca server", "sub": "stores and queries", "icon": "database", "tone": "violet" }
  ],
  "groups": [
    {
      "label": "4 vCPU droplet",
      "sub": "Ubuntu 24.04, kernel 6.8",
      "icon": "server",
      "tone": "slate",
      "nodes": [
        { "label": "ingest", "sub": "cores 0-1, GOMAXPROCS=2", "icon": "box", "tone": "blue" },
        { "label": "Parca Agent", "sub": "not pinned", "icon": "cpu", "tone": "green" },
        { "label": "Parca server", "sub": "cores 2-3", "icon": "database", "tone": "violet" },
        { "label": "vegeta", "sub": "core 3", "icon": "activity", "tone": "amber" }
      ]
    }
  ]
}
```

The agent was deliberately not pinned: in production it shares cores with your workload, so its cost should land where it would land. The Parca server would live on another machine in a real setup, so it got cores 2 and 3, out of the service's way.

The method:

- **Fixed load.** vegeta targeted 200 requests per second (it achieved 200.02), open loop, so a slow service gets the same traffic as a fast one and queueing shows up in latency. Each run had 15 seconds of warm-up and 60 seconds measured: 12,000 requests per run, 240,000 in total, with 0 failures.
- **Four cells, five repetitions.** Before and after the fix, each with the agent off and on. The order alternated in every repetition to reduce ordering bias. The agent-on blocks of repetitions 1 and 2, and of 3 and 4, ran back to back, so the 10 agent-on runs cover three agent starts. After each start the agent had 20 seconds to settle before the service warm-up began.
- **CPU from the kernel, not the profiler.** Service and agent CPU come from each systemd unit's cgroup `cpu.stat`, read at the start and end of the measured minute. Agent memory comes from the same cgroup.
- **Paired differences.** We compare cells within the same repetition, a few minutes apart, and report the spread of those differences.
- **Stamped runs.** Every run record carries a hash of the service code, the Parca config, the vegeta targets file, the run scripts and both service binaries, and the summary script refuses to mix stamps.

## What the profile showed

This is the slow build's profile, merged over its 5 agent-on runs. The repo's stage 4 script exports each run from Parca's API as pprof (the export command is in the setup section below) and merges them:

```terminal
{
  "title": "where the CPU went (slow build, Parca, 5 x 60 s)",
  "prompt": "$",
  "autoplay": false,
  "steps": [
    { "cmd": "go tool pprof -top -cum parca-before.pb.gz", "output": "Showing nodes accounting for 94.84s, 32.47% of 292.05s total\n      flat  flat%   sum%        cum   cum%\n     0.05s 0.018% 0.054%    211.11s 72.28%  main.main.func1\n     0.05s 0.018% 0.072%    193.21s 66.16%  main.(*store).add\n     0.05s 0.018%  0.09%    185.26s 63.43%  main.process (partial-inline)\n     0.05s 0.018%  0.11%    137.05s 46.93%  regexp.MustCompile (inline)\n         0     0%  0.11%       137s 46.91%  regexp.Compile\n     0.74s  0.25%  0.36%    136.58s 46.77%  regexp.compile (partial-inline)\n     0.16s 0.054%  0.41%    123.47s 42.28%  main.clientFamily (partial-inline)\n         0     0%  0.41%     68.11s 23.32%  regexp/syntax.Parse\n     2.84s  0.97%  1.39%     66.89s 22.91%  regexp/syntax.parse\n        4s  1.37%  2.76%     64.95s 22.24%  runtime.mallocgc\n     0.42s  0.14%  2.90%     64.47s 22.08%  runtime.systemstack\n     0.11s 0.036%  2.94%     58.53s 20.04%  main.normalizeRoute" }
  ]
}
```

The output above is trimmed to the rows that matter; the full file is `results/profiles/parca-before.topcum.txt` in the repo. Almost half of all CPU sat under `regexp.MustCompile`, and the two callers were `clientFamily` and `normalizeRoute`. The flame graph says the same thing at a glance: two wide `regexp.Compile` towers under `main.process`, and a separate block of garbage-collector work on the right.

![Flame graph of the slow build: main.process splits into clientFamily and normalizeRoute, each topped by wide regexp.Compile and syntax.Parse frames; garbage collector frames (gcBgMarkWorker) take a block on the right](../../public/images/posts/continuous-profiling-parca-measured/flamegraph-before.webp)

The flame graph is drawn by `go tool pprof -http` from the profile that Parca exported, so the data is Parca's.

The garbage collector is the other part of the cost. Compiling a regular expression allocates a parser, a syntax tree and a program, and throws them all away after one match. `runtime.mallocgc` was 22.2% of the CPU and the background GC workers 11.3%. The allocation share overlaps with the 46.9%: cumulative time counts a function and everything it calls, so allocation inside regex compilation is in both. The background GC workers are separate CPU time. The allocation churn may also be why the slow build's tail latency was so unstable, which matters for the overhead section below, but a CPU profile cannot prove why individual requests were slow.

## The fix

Compile once at start-up:

```go
// rules_after.go
var (
	uuidSeg  = regexp.MustCompile(`/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b`)
	numSeg   = regexp.MustCompile(`/[0-9]+\b`)
	tokenSeg = regexp.MustCompile(`/[A-Za-z0-9_-]{20,}\b`)
)

var clientRes = func() []*regexp.Regexp {
	out := make([]*regexp.Regexp, len(clientRules))
	for i, r := range clientRules {
		out[i] = regexp.MustCompile(r.pattern)
	}
	return out
}()
```

A compiled `*regexp.Regexp` is safe for concurrent use, so this needs no locking. To check that the fix changes nothing but speed, the same test runs against both builds and compares the route key (or rejection) of 1,000 seeded events with what the slow build produced. Both builds pass; the setup script runs the test before building.

## What the fix saved

```chart
{
  "type": "slope",
  "title": "Service CPU at 200 requests/s, before and after the fix, agent off",
  "unit": " cores",
  "precision": 3,
  "caption": "Cgroup CPU of the service in each of the 5 repetitions: one 60 s run of each build, agent off, s-4vcpu-8gb droplet (shared vCPU), kernel 6.8. A line joins the two runs of one repetition. Raw data: results/runs/ in the repo.",
  "source": { "label": "Benchmark repository", "url": "https://github.com/The-DevOps-Daily/continuous-profiling-demo" },
  "x": ["Before fix", "After fix"],
  "series": [
    { "name": "Rep 1", "data": [1.040599, 0.387958] },
    { "name": "Rep 2", "data": [1.020219, 0.377831] },
    { "name": "Rep 3", "data": [0.901724, 0.350223] },
    { "name": "Rep 4", "data": [0.995188, 0.414086] },
    { "name": "Rep 5", "data": [0.916231, 0.388663] }
  ],
  "showDelta": true,
  "summaryStatistic": "mean"
}
```

| Agent off, 5 runs each | Before           | After         | Change                |
| ---------------------- | ---------------- | ------------- | --------------------- |
| Service CPU, mean      | 0.975 cores      | 0.384 cores   | -0.591 cores (-60.6%) |
| Paired saving, range   |                  |               | 0.528 to 0.653 cores  |
| p50 latency, mean      | 4.41 ms          | 1.91 ms       | -2.5 ms               |
| p99 latency, median    | 38.1 ms          | 6.8 ms        | -31 ms                |
| p99 latency, range     | 19.0 to 122.7 ms | 5.6 to 8.7 ms |                       |

The saving is the most solid number in the post. The smallest of the 5 paired savings (0.528 cores) is more than 8 times the spread between the fastest and slowest run of the fixed build (0.064 cores). With the agent on the saving was similar, 0.647 cores on average.

What that means for a bill depends on your traffic. The service handled the same 5,000 submitted events per second with 0.59 fewer cores. We tested only this one rate, so we make no claim about how the saving scales.

Parca's own CPU graph shows the drop, converted to cores from the sample count:

![Parca UI CPU cores graph for one minute of each build: ingest-before hovers around 0.8 cores, ingest-after around 0.3 cores (note the different y axis scales)](../../public/images/posts/continuous-profiling-parca-measured/parca-cpu-before-after.webp)

The two graphs have different y axis scales. These are repetition 5's runs; the cgroup counted 0.87 and 0.32 cores for the same two minutes.

## What the agent costs

There are two costs to measure. One is the agent process: its own CPU and memory, which `top` would show. The other is easy to miss. The eBPF program that walks the stack runs in the interrupted context, on the core that was busy, so part of the profiler's cost can land on your service and not on the agent's line in `top`. We saw the same pattern when we [measured Falco and Tetragon](/posts/falco-vs-tetragon-runtime-security-measured): eBPF cost shows up in the workload. So we measured both sides.

**The agent process.** Over the 10 measured agent-on minutes its cgroup used 0.019 cores on average, from 0.012 to 0.036. The highest value was the first run after its first start, which overlapped with a burst of symbol uploads in the agent's log. The agent's start-up work before each measured minute (loading eBPF programs, the first uploads) is not in these numbers.

Its cgroup memory was 128 to 166 MiB at the end of each run. The peak over the agent's lifetime was 346 MiB the first time it started, when it made 133 symbol upload attempts, and 174 MiB and 171 MiB on the two later starts (30 and 69 attempts), when the server already had many of those symbols. A separate 3-minute run broke the steady-state number down: about 143 MiB in the cgroup, of which 98 MiB was anonymous memory and 44 MiB kernel memory (which includes eBPF maps), with the main process at 58 MiB resident.

**The service, fixed build.** With the agent on, the fixed service used -0.002 cores more on average (paired range -0.068 to +0.041) and its p99 moved by -0.01 ms (range -2.2 to +2.9 ms). We detected no consistent change across the 5 pairs. Five pairs cannot rule out a small effect: a 2.9 ms swing is not small against a 6.8 ms p99, even though the swings went both ways.

**The service, slow build.** Here the result is unclear, and we want to be plain about it:

| Repetition | p99 agent off | p99 agent on | Difference | CPU steal, off / on |
| ---------- | ------------- | ------------ | ---------- | ------------------- |
| 1          | 122.7 ms      | 133.5 ms     | +10.8 ms   | not logged / 11.8%  |
| 2          | 44.7 ms       | 26.5 ms      | -18.2 ms   | 9.1% / 5.8%         |
| 3          | 19.2 ms       | 509.4 ms     | +490.2 ms  | 3.9% / 11.6%        |
| 4          | 38.1 ms       | 89.0 ms      | +50.9 ms   | 6.9% / 9.8%         |
| 5          | 19.0 ms       | 33.7 ms      | +14.7 ms   | 2.7% / 2.8%         |

p99 was higher with the agent in 4 of 5 pairs. Two things stop us from blaming the agent. First, this build's p99 ranged from 19 ms to 123 ms with no agent at all, possibly because of its GC churn. Second, the droplet has shared vCPUs, and the hypervisor took 2.7% to 11.8% of the service cores' time for other tenants ("steal"). The worst pair, repetition 3, had 3.9% steal with the agent off and 11.6% with it on. Repetition 5 had nearly identical steal in both runs (2.7% and 2.8%) and still showed +14.7 ms. The median paired difference is +14.7 ms and the mean +109.7 ms, pulled up by repetition 3. An effect on a service that is already struggling is possible, but five pairs on a noisy host can neither confirm it nor say how big it is. Service CPU on this build moved by +0.054 cores on average, with a range from -0.070 to +0.237, which is also too wide to call.

:::note
The agent sends anonymous usage statistics by default. We ran it with `--analytics-opt-out`. If your hosts must not call out, add that flag.
:::

## Can you trust the profile?

A profiler that samples 19 times per second could, in principle, miss things. We checked it two ways.

**Does it see all the CPU?** Over the 5 agent-on runs of the slow build, Parca's samples added up to 292.05 seconds of CPU; the cgroup counted 308.92 seconds for the same windows. For the fixed build: 108.32 seconds against 114.68. Both are about 94.5%. Slow-build runs averaged about 1,110 samples each, which is plenty for a function that takes half the CPU and too few for one that takes 0.1%.

**Does it agree with another profiler?** We took a 60-second profile of each build with Go's built-in profiler (`net/http/pprof`, 100 samples per second), in separate runs at the same rate with the agent off:

| Slow build, share of CPU | Parca (eBPF) | Go pprof |
| ------------------------ | ------------ | -------- |
| `regexp.MustCompile`     | 46.9%        | 48.3%    |
| `main.clientFamily`      | 42.3%        | 45.3%    |
| `main.normalizeRoute`    | 20.0%        | 19.9%    |
| `runtime.mallocgc`       | 22.2%        | 21.4%    |
| `runtime.gcBgMarkWorker` | 11.3%        | 12.2%    |

These five functions agree to within 3.1 percentage points, and in absolute terms `regexp.MustCompile` was 0.456 cores in Parca and 0.450 cores in Go pprof.

On the fixed build the shares drift apart. `clientFamily` was 37.9% in Parca and 48.2% in Go pprof, but in cores that is 0.137 and 0.147, which are close. The totals differ: Go's 60-second profile added up to 0.30 cores, Parca's runs to 0.36. Parca also resolves kernel frames: in the fixed build, 20.8% of the service's samples were inside system calls, which Parca shows down to `tcp_sendmsg` and the ext4 write for the log file. Go's profiler counts that time too, but only as `syscall.Syscall`. Because the Go profiles came from separate runs, we cannot say why the totals differ. The lesson holds either way: when totals differ, the same cores make a different percentage, so compare profiles in cores when you can.

## What is left after the fix

The fixed build's flame graph shows the next target:

![Flame graph of the fixed build: regexp MatchString and backtrack under clientFamily are now the widest application frames, next to JSON decoding and kernel frames for socket writes and log writes](../../public/images/posts/continuous-profiling-parca-measured/flamegraph-after.webp)

User-agent matching still takes about 38% of the service's CPU. The first rule is a case-insensitive alternation (`(?i)(bot|crawler|spider|...)`) run against every user agent, and Go's backtracking matcher spends its time in `tryBacktrack`. A plain `strings.Contains` on a lowercased string might cut much of it. (A cache keyed by user agent would look great here, but our load has only 11 distinct user agents, so it would flatter the result.) We did not build or measure either fix, so we make no claim about the saving. This is the normal loop with continuous profiling: fix the widest frame, look again, decide whether the next one is worth it.

## Setting it up yourself

The server is a single binary. A minimal config stores profiles on local disk:

```yaml
# parca.yaml
object_storage:
  bucket:
    type: 'FILESYSTEM'
    config:
      directory: '/var/lib/parca/data'
```

```bash
# Server: UI and API on 7070, bound to localhost (open it with an SSH tunnel)
parca --config-path=parca.yaml --http-address=127.0.0.1:7070

# Agent: one per host, as root
parca-agent --node="$(hostname)" \
  --remote-store-address=127.0.0.1:7070 --remote-store-insecure \
  --http-address=127.0.0.1:7071 --analytics-opt-out
```

To pull a profile out for scripts or a second opinion, the server has an HTTP API that returns pprof:

```bash
curl -sG http://127.0.0.1:7070/api/profiles/query \
  --data-urlencode 'mode=MODE_MERGE' \
  --data-urlencode 'merge.query=parca_agent:samples:count:cpu:nanoseconds:delta{comm="ingest-before"}' \
  --data-urlencode "merge.start=$START" --data-urlencode "merge.end=$END" \
  --data-urlencode 'reportType=REPORT_TYPE_PPROF' | jq -r .pprof | base64 -d > run.pb.gz
go tool pprof -top -cum run.pb.gz
```

`$START` and `$END` are RFC 3339 times, such as `2026-12-15T21:51:02Z`. In the UI, open `http://localhost:7070` through `ssh -L 7070:127.0.0.1:7070 your-host`, pick **On-CPU**, filter by `comm` (the process name) and look at the widest frames. For Kubernetes, the Parca docs have a guide that runs the agent as a DaemonSet. Our setup script pins Parca 0.30.1, Parca Agent 0.52.1 and checks every download against the release checksums.

:::warning
Give the Parca server at least two CPUs. With the server limited to one CPU (GOMAXPROCS=1), Parca 0.29.1 and 0.30.1 stored every profile but every query failed with `aggregate field(s) not found []string{"value"}`. Two cores fixed it. This matches [parca-dev/parca#6209](https://github.com/parca-dev/parca/issues/6209).
:::

If you have never read a profile before, start with the [classic Linux profilers for C++](/posts/profile-cpp-code-performance-linux) (`perf`, `gprof`, Valgrind): the flame graph reads the same way, the difference is that a continuous profiler keeps collecting so you do not have to catch the problem live. And once profiles show you where time goes inside a service, [distributed tracing](/checklists/distributed-tracing-opentelemetry) shows you where it goes between services.

## What we could not conclude

- **Whether the agent adds to the tail of a struggling service.** The slow build's p99 was higher with the agent in 4 of 5 pairs, but steal time and that build's own swings are too large to separate an agent effect from noise.
- **Anything about other languages.** Go is the easy case: Go binaries carry their own symbol tables. Interpreted and JIT-compiled languages need extra unwinding work in the agent, and its cost may differ.
- **Other rates or hosts.** We ran one rate (200 requests per second) on one shared-vCPU droplet. Dedicated CPUs would give cleaner latency numbers.
- **The server's cost.** We did not measure the Parca server's CPU or storage. In a real setup it runs elsewhere and its cost depends on how many hosts send to it and how long you keep data.
- **The next fix.** We point at user-agent matching as the next hot path but did not measure a fix for it.

## Summary

Continuous profiling turns "the service uses a core" into "this line uses half a core". Here, one look at the flame graph found a regex compiled per call, and a small fix took the service from 0.975 to 0.384 cores at the same 200 requests per second, with all 5 paired repetitions saving more than half a core. The eBPF agent that found it used about 2% of one core and 128 to 166 MiB of memory, and on the healthy service we detected no consistent change in CPU or p99. On the slow build, its profile matched Go's own profiler to within 3.1 percentage points for the five functions we compared, and it saw about 94.5% of the CPU the kernel counted. Run it for a week, sort by cumulative time, and fix the widest frame you did not expect.
