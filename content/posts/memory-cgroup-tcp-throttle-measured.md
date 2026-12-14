---
title: "Linux Quietly Throttles TCP in a Memory Cgroup That Can't Reclaim: Reproduced on 6.8 and 7.0"
excerpt: 'When reclaim inside a cgroup v2 memory cgroup frees too few of the pages it scans, Linux tells the TCP sockets in that cgroup to back off: when they next try to grow, receive windows are held near 4 x MSS and send buffers stay where they are. We reproduced it on Linux 6.8 and 7.0, in a plain cgroup and in a Kubernetes pod, measured what triggers it and what does not, and checked which mitigations work.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2026-12-10'
publishedAt: '2026-12-10T07:07:00Z'
updatedAt: '2026-12-10T07:07:00Z'
readingTime: '24 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
coverArt: linux-terminal-blueprint
tags:
  - Linux
  - cgroups
  - TCP
  - Networking
  - Kubernetes
  - Memory
  - eBPF
  - systemd
---

We put a program that fetches 4 MiB objects over a 21 ms path into a cgroup v2 memory cgroup, and next to it a workload that needs a little more memory than the cgroup's 512 MiB limit. Before the workload started, a fetch took a median of 0.24 seconds on Linux 6.8 and 0.21 seconds on Linux 7.0. While it ran, throughput fell from 14.9 and 18.5 MB/s to 0.27 and 0.30 MB/s, and a fetch that ran entirely inside that period took about 14 to 15 seconds. No connection failed and the receiver dropped nothing. The kernel had cut the receive window of the cgroup's sockets to about 4 x MSS, because reclaim in that cgroup kept running into stretches where it freed less than 40% of the pages it scanned.

The same fetcher one cgroup over, sharing the host's CPU and disk with the same workload, kept its speed. So did the fetcher in a Kubernetes pod once the workload moved to a second container. `nstat`'s TCP memory pressure counter stayed at 0 in every run. Of the kernel's counters, only the `sock_throttled` line that Linux 6.19 added to `memory.events` showed it.

[CDN77 described this](https://www.cdn77.com/blog/debugging-nginx-linux-contribution) on 25 November 2026, from nginx servers with no memory limits at all. We rebuilt it on throwaway droplets with Linux 6.8 and 7.0 to find out what actually triggers it, what does not, and which fixes work. Page-cache churn, which we expected to be the trigger, never clamped a socket on 6.8 and clamped one in every run on 7.0. This post extends our [measured look at memory.high and memory.max](/posts/cgroup-v2-memory-high-vs-memory-max-measured), which found that the page cache never triggered those limits' throttling either.

## TL;DR

- **Reclaim that fails makes the cgroup's sockets back off.** With 400 MiB of anonymous memory and 256 MiB of hot mapped pages in a 512 MiB cgroup, throughput fell from 15 to 18 MB/s to 0.27 MB/s on 6.8 and 0.30 MB/s on 7.0, about one 6 KiB window per 21 ms round trip, and a 4 MiB fetch took about 14 to 15 seconds instead of 0.2. `rcv_ssthresh` sat at 4 x MSS in 99% to 100% of samples. A Kubernetes pod with a 512Mi limit did the same.
- **Page cache alone: never on 6.8, every run on 7.0.** On 6.8 reclaim freed nearly every page-cache page it scanned and no socket was clamped. On 7.0 page-cache writes clamped the flow in 3 of 3 runs under `memory.high` (for most of the phase in 2 of them) and in 3 of 3 runs with no limit anywhere, which is CDN77's situation.
- **Only the cgroup whose reclaim fails, and its children, are throttled.** The same flow in a sibling cgroup, in the root cgroup, or in a second container of the same pod kept its speed next to the same workload.
- **The send side stalls too.** A server in the thrashing cgroup kept its send buffer at about 85 KiB and sent at about 4.9 MB/s on both kernels instead of 17 to 18.
- **Nothing standard shows it.** `TcpExtTCPMemoryPressures` stayed 0 in every run. On 6.19 and later `sock_throttled` in `memory.events` rises; it counts back-off decisions, not seconds, and it rose even when a socket option kept the window open. On older kernels `ss -tmi --cgroup` and `rcv_ssthresh` at 4 x `advmss` find it, and the repo has two bpftrace scripts.
- **What helped:** a limit above the working set, a separate cgroup or container for the memory-heavy work, and `SO_RESERVE_MEM`. Bigger `tcp_rmem` did not remove the clamp. A long connection that already had its full window rode through the pressure in 6 of 8 runs on 7.0.

## Prerequisites

- A Linux host with cgroup v2 (the default on current Ubuntu, Debian, Fedora and RHEL), root, and bpftrace if your kernel is older than 6.19.
- Basic TCP vocabulary: receive window, MSS, round-trip time. The [TCP vs UDP simulator](/games/tcp-vs-udp) covers the basics.
- For the repo: two machines with a private network between them, or a DigitalOcean account. Our runs used six 4 GB droplets for about two hours.

## What CDN77 found

On 25 November 2026, CDN77 published [Uncovering Hidden TCP Throttling in the Linux Kernel](https://www.cdn77.com/blog/debugging-nginx-linux-contribution) by Daniel Sedlak. Download speeds on some edge servers collapsed for hours and then recovered on their own. There were no errors. Only nginx was slow, `curl` on the same server was fast, and the problem appeared only on cache misses. They ruled out the network, `tcp_rmem`, `tcp_wmem`, `tcp_mem`, the nginx configuration, disk I/O, CPU and memory saturation.

With bpftrace on `tcp_rcv_established` they found that `rcv_ssthresh` was exactly four times the advertised MSS. Only `tcp_adjust_rcv_ssthresh()` sets that value, and only when `tcp_under_memory_pressure()` returns true. `nstat` showed `TcpExtTCPMemoryPressures 0`, so the global TCP memory limit was not the cause. The other half of `tcp_under_memory_pressure()` was: it also returns true when the socket's memory cgroup is under pressure. systemd had put nginx in a cgroup, as it does with every service, and the memory controller's socket pressure applied there although no `memory.high` or `memory.max` was set. Moving nginx to the root cgroup made the problem go away.

The work started upstream months earlier. In July 2025 Sedlak and Matyas Hurtik posted [memcg: expose socket memory pressure in a cgroup](https://lists.openwall.net/netdev/2025/07/22/64) (v3) to netdev, motivated by TCP throughput that fell "from tens of Gbps to a few Mbps" with nothing in the kernel log or the netstat counters. After several revisions, what was merged is Shakeel Butt's patch [memcg: net: track network throttling due to memcg memory pressure](https://lkml.kernel.org/r/20251016161035.86161-1-shakeel.butt@linux.dev), with Sedlak as a reviewer: commit d929525c2e30, in Linux 6.19. It adds `sock_throttled` to `memory.events`. CDN77 says a real fix is still to come.

## The mechanism, in the source

The path has been in the kernel since Linux 4.5 (commit 8e8ae645249b, "mm: memcontrol: hook up vmpressure to socket pressure", January 2016). We checked the lines below at v6.8, v6.19, v7.0 and v7.3 (`results/01-source-check.txt` in the repo).

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Reclaim in a cgroup", "sub": "memory.high, memory.max or kswapd", "icon": "database", "tone": "slate" },
    { "label": "vmpressure()", "sub": "512-page window, <40% freed", "icon": "activity", "tone": "amber" },
    { "label": "socket_pressure", "sub": "set to now + 1 s", "icon": "gear", "tone": "red" },
    { "label": "tcp_under_memory_pressure()", "sub": "socket's cgroup or a parent", "icon": "net", "tone": "violet" },
    { "label": "rcv_ssthresh = 4 x MSS", "sub": "send buffer stops growing", "icon": "shield", "tone": "red" }
  ]
}
```

1. **Reclaim reports its efficiency per cgroup.** Whenever the kernel reclaims memory in a cgroup, for `memory.high`, for `memory.max`, or for the whole machine through kswapd or direct reclaim, it calls `vmpressure()` with the number of pages it scanned and the number it freed, once per cgroup it scanned.
2. **`vmpressure()` decides in 512-page windows.** It adds up scanned and freed pages per cgroup until 512 pages have been scanned (`vmpressure_win = SWAP_CLUSTER_MAX * 16`, 2 MiB with 4 KiB pages). If reclaim freed less than 40% of them, the window is at medium pressure or worse (`vmpressure_level_med = 60`), and the cgroup's `socket_pressure` is set to now plus one second (`jiffies + HZ`). The root cgroup returns before this step.
3. **TCP asks the cgroup.** `tcp_under_memory_pressure()` returns true if the socket's memory cgroup, or any parent of it, has `socket_pressure` in the future. On 6.19 and later, each true answer adds one to `sock_throttled` in the socket's own cgroup and, like every `memory.events` counter, in its parents.
4. **TCP backs off.** On the receive side, `tcp_grow_window()` calls `tcp_adjust_rcv_ssthresh()`, which lowers `rcv_ssthresh` to `4 * advmss`, 5,792 bytes for a 1,448-byte MSS, unless the socket has memory reserved with `SO_RESERVE_MEM`. The advertised window follows `rcv_ssthresh`, rounded up to the window-scale unit. On the send side, `tcp_should_expand_sndbuf()` returns false, so the send buffer stays where it is. Shakeel Butt's commit message also lists clamping the transmit window, aggressive pruning of the out-of-order queue and deferring the FIN.

Two things in this path matter for what we measured. The pressure is per cgroup, not per socket, so one bad window applies to every socket the cgroup owns, each the next time TCP tries to grow its window or buffer. And the decision is about reclaim efficiency, not about how much memory is free: a machine with gigabytes free can still have a cgroup whose reclaim frees less than 40% of what it scans.

There is also a condition in `tcp_grow_window()` that is easy to miss:

```c
room = min_t(int, tp->window_clamp, tcp_space(sk)) - tp->rcv_ssthresh;

if (room <= 0)
	return;

/* Check #1 */
if (!tcp_under_memory_pressure(sk)) {
```

A socket whose `rcv_ssthresh` has already reached its limit returns before the pressure check. That decided one of our results.

## The lab

Everything ran on short-lived DigitalOcean droplets in one region, created for this test and deleted after it: two lab hosts with 2 vCPUs and 4 GB of RAM, one on Ubuntu 24.04 with Linux 6.8.0-149 and one on Ubuntu 26.04 with Linux 7.0.0-43, each with its own peer on Ubuntu 26.04. Neither lab host had swap. Both had MGLRU on (`lru_gen` = `0x0007`), the Ubuntu default. The peers added 20 ms of delay with `netem` on their private interface, so the round trip was 21 ms, like a nearby origin.

The flow in the main matrix is many short connections. The peer is an origin that sends a 4 MiB object to each new connection; the lab end fetches one object per connection, back to back, for 60 seconds, like a proxy fetching cache misses. We chose this after the exploration runs, for a reason the next sections explain. One configuration keeps a single long connection for contrast, and two make the lab end serve objects to the peer, to test the send side.

The lab end runs in a cgroup we create under `/sys/fs/cgroup/cgtcp`. At second 15 a memory workload starts, and it stops at second 45. Every 100 ms a sampler in another cgroup reads the cgroups' `memory.current`, `memory.events`, `memory.stat` and `memory.pressure`, the host's `/proc/vmstat` and `TcpExt` counters, and the flow samples its own `TCP_INFO`. We checked our `TCP_INFO` decoding against `ss -ti` for the same socket on both kernels (`15-tcpinfo.txt`).

Each run also loads `detect/vmpressure.bt`. It hooks `vmpressure()`, adds up scanned and freed pages per cgroup in 512-page windows with the kernel's own integer math, and counts the windows at medium pressure or above, the ones that set `socket_pressure`. That tells us, for every run, whether the kernel saw pressure in a cgroup, separately from whether the socket reacted. The counts are a reconstruction, not the kernel's own record: the script does not take the kernel's lock, starts with empty windows, and adds up cgroups that share a name. It fits the `vmpressure()` arguments of Linux 4.5 to 7.1.

The memory workloads:

- **write**: rewrite 24 files of 256 MiB in a loop, no `fsync`, as fast as the disk allows. Page cache, dirty until writeback.
- **read**: read the same 6 GiB of files in a loop. Clean page cache.
- **thrash**: 400 MiB of anonymous memory, touched once a second, plus a 256 MiB file mapped and touched page by page in a loop. With a 512 MiB limit and no swap, reclaim cannot take the anonymous memory and finds the mapped pages in use. This is a cgroup a little over its working set, the state the [memory.high post](/posts/cgroup-v2-memory-high-vs-memory-max-measured) calls thrashing.

Every configuration ran 3 times on each kernel, the repetitions interleaved. The claim and what would prove it wrong were written in the repo's `CLAIM.md` before the first run; part 2 was added after the first smoke run proved part of it wrong.

```github
https://github.com/The-DevOps-Daily/memcg-tcp-throttle
```

The whole matrix at a glance, before the details:

```chart
{
  "type": "bar",
  "title": "Fetch throughput while the workload runs (seconds 20 to 45)",
  "unit": " MB/s",
  "caption": "Median of 3 runs per kernel; 4 MiB objects, one TCP connection each, over a 21 ms round trip. thrash = 400 MiB anonymous + 256 MiB hot mapped file in a 512 MiB memory.high cgroup. Ubuntu 6.8.0-149 and 7.0.0-43, 2 vCPU, 4 GB, no swap. Source: results/linux-*/runs/summary.json in the repo.",
  "rows": [
    {
      "label": "no workload (6.8)",
      "value": 15.48,
      "series": "Linux 6.8"
    },
    {
      "label": "no workload (7.0)",
      "value": 16.87,
      "series": "Linux 7.0"
    },
    {
      "label": "page-cache writes (6.8)",
      "value": 11.82,
      "series": "Linux 6.8"
    },
    {
      "label": "page-cache writes (7.0)",
      "value": 4.88,
      "series": "Linux 7.0"
    },
    {
      "label": "writes, no limits (6.8)",
      "value": 11.54,
      "series": "Linux 6.8"
    },
    {
      "label": "writes, no limits (7.0)",
      "value": 7.45,
      "series": "Linux 7.0"
    },
    {
      "label": "thrash, same cgroup (6.8)",
      "value": 0.27,
      "series": "Linux 6.8"
    },
    {
      "label": "thrash, same cgroup (7.0)",
      "value": 0.3,
      "series": "Linux 7.0"
    },
    {
      "label": "thrash, memory.max (6.8)",
      "value": 0.28,
      "series": "Linux 6.8"
    },
    {
      "label": "thrash, memory.max (7.0)",
      "value": 0.29,
      "series": "Linux 7.0"
    },
    {
      "label": "thrash, sibling cgroup (6.8)",
      "value": 11.43,
      "series": "Linux 6.8"
    },
    {
      "label": "thrash, sibling cgroup (7.0)",
      "value": 16.83,
      "series": "Linux 7.0"
    },
    {
      "label": "thrash, flow in root (6.8)",
      "value": 13.24,
      "series": "Linux 6.8"
    },
    {
      "label": "thrash, flow in root (7.0)",
      "value": 16.71,
      "series": "Linux 7.0"
    },
    {
      "label": "thrash + SO_RESERVE_MEM (6.8)",
      "value": 12.47,
      "series": "Linux 6.8"
    },
    {
      "label": "thrash + SO_RESERVE_MEM (7.0)",
      "value": 18.0,
      "series": "Linux 7.0"
    }
  ],
  "series": [
    {
      "name": "Linux 6.8",
      "color": "#0080ff"
    },
    {
      "name": "Linux 7.0",
      "color": "#f59e0b"
    }
  ]
}
```

## Page cache: never on 6.8, every run on 7.0

Our first prediction was that heavy page-cache traffic in the cgroup would trigger it. On 6.8 it never did.

In the first smoke run on 6.8, the write workload pushed 16 GB through a cgroup with `memory.high` at 512 MiB in 30 seconds. Reclaim scanned 3,822,656 pages and freed 3,822,576 of them, 99.998%, and no window came near the 40% line. A page that was written and then cleaned by writeback is the easiest page there is to reclaim. In the exploration runs on 6.8 the same held for re-reading 6 GiB of clean files, for writes capped at 50 MiB/s with `io.max`, with MGLRU turned off, for writes next to 400 MiB of anonymous memory, and for writes next to 256 MiB of hot mapped pages.

7.0 was different:

| Workload in the same cgroup, `memory.high` 512 MiB | Kernel | Throughput before (MB/s) | Throughput during (MB/s), median (range) | Reclaim freed | Pressure windows | Samples clamped |
| -------------------------------------------------- | ------ | ------------------------ | ---------------------------------------- | ------------- | ---------------- | --------------- |
| nothing                                            | 6.8    | 15.4                     | 15.5 (14.0 to 16.4)                      | -             | 0                | 0%              |
| nothing                                            | 7.0    | 17.9                     | 16.9 (16.8 to 18.0)                      | -             | 0                | 0%              |
| page-cache writes                                  | 6.8    | 15.2                     | 11.8 (9.1 to 13.5)                       | 100%          | 0                | 0%              |
| page-cache writes                                  | 7.0    | 17.4                     | 4.9 (2.2 to 15.9)                        | 76%           | 196              | 74%             |
| page-cache reads                                   | 6.8    | 14.0                     | 12.4 (11.1 to 13.1)                      | 100%          | 0                | 0%              |
| page-cache reads                                   | 7.0    | 18.6                     | 17.3 (15.2 to 18.0)                      | 100%          | 0                | 0%              |

Medians of 3 runs. "Before" is seconds 5 to 15, "during" is seconds 20 to 45. "Pressure windows" is the number of 512-page windows at medium or above in the flow's cgroup over the whole run, from `vmpressure.bt`. "Samples clamped" is the share of the flow's 100 ms `TCP_INFO` samples with `rcv_ssthresh` at or below 4 x `advmss` during the churn.

On 6.8, reclaim freed all but a few dozen of the millions of page-cache pages it scanned in all six runs, no window went under the line, and the flow lost only what the shared disk and CPU cost it: the flow in the root cgroup next to the same writes (in the no-limit runs below) lost about as much.

On 7.0, the same writes clamped the flow in all 3 runs, and for most of the phase in 2 of them. In those two runs reclaim freed 70% and 77% of what it scanned on average, but 430 and 196 windows went under the 40% line, spread over 22 and 20 of the run's one-second reporting buckets. The flow was clamped in 80% and 74% of its samples and fell to 2.2 and 4.9 MB/s. In the third run reclaim freed 98%, 9 windows went under the line, the flow was clamped in 4.4% of its samples, and it lost little speed. The two throttled runs had more dirty pages in the cgroup during the writes, a median of 18 and 13 MiB against 1 MiB. That fits reclaim meeting pages it cannot drop until writeback finishes, but we did not trace it, and we do not know which change between 6.8 and 7.0 made the difference.

All the while the host had about 2.7 GB of free memory. The decision is made per cgroup, from that cgroup's reclaim.

## Reclaim that fails does it

The workload that triggered it is a cgroup that needs a little more memory than its limit and has nothing easy to give back: 400 MiB of anonymous memory, which reclaim cannot take without swap, and 256 MiB of file pages that are mapped and in use, which reclaim scans and then has to keep. In a 512 MiB cgroup, reclaim freed about half of what it scanned, and thousands of windows went over the line.

| Thrash in the same cgroup, `memory.high` 512 MiB                | 6.8                 | 7.0                 |
| --------------------------------------------------------------- | ------------------- | ------------------- |
| Throughput before (MB/s)                                        | 14.9                | 18.5                |
| Throughput during (MB/s), median (range)                        | 0.27 (0.27 to 0.28) | 0.30 (0.29 to 0.30) |
| One 4 MiB fetch before (s)                                      | 0.24                | 0.21                |
| One 4 MiB fetch entirely inside the phase (s), median / longest | 14.66 / 14.66       | 14.14 / 14.27       |
| Samples clamped during                                          | 100%                | 99.6%               |
| Reclaim freed                                                   | 51%                 | 54%                 |
| Pressure windows                                                | 788                 | 10,313              |
| `sock_throttled`                                                | no counter          | 2,840               |
| `TcpExtTCPMemoryPressures`                                      | 0                   | 0                   |

At that speed few fetches fit inside the 25-second phase: one in each 7.0 run and one in the three 6.8 runs together, so the fetch times above rest on those. The rest started before the phase or ended after it.

For the same workload, 7.0's reclaim scanned about five times as many pages as 6.8's (17 million against 3.2 million in the median run) and counted more than ten times as many pressure windows. Either count was enough to keep the flag set for the whole phase.

The arithmetic matches the clamp. With `rcv_ssthresh` at 5,792 bytes, the advertised window in our samples was 5,888 or 6,144 bytes (window scaling rounds it up). 6,144 bytes every 21 ms is 0.29 MB/s, and the flow ran at 0.27 MB/s on 6.8 and 0.30 MB/s on 7.0. At that rate 4 MiB takes about 14 to 15 seconds, which is what the fetches that ran entirely inside the phase took. Within two seconds of the workload stopping, the flow was back at full speed. Nothing reported a network problem. On 7.0 the sender retransmitted 126 to 561 segments per thrash run, inside the 62 to 1,613 of the runs with no workload at all, the receiver's `TcpExt` prune and drop counters stayed at 0, and so did `TcpExtTCPMemoryPressures`. Here is what an operator would have seen on 7.0, ten seconds into the thrash (`results/linux-7.0/25-demo.txt`):

```terminal
{
  "title": "Linux 7.0, 10 s into the thrash",
  "prompt": "#",
  "steps": [
    {
      "cmd": "uname -r",
      "output": "7.0.0-43-generic"
    },
    {
      "cmd": "nstat -az TcpExtTCPMemoryPressures",
      "output": "#kernel\nTcpExtTCPMemoryPressures        0                  0.0"
    },
    {
      "cmd": "grep -E '^(high|max|sock_throttled) ' /sys/fs/cgroup/cgtcp/run/app/memory.events",
      "output": "high 2453\nmax 0\nsock_throttled 420"
    },
    {
      "cmd": "grep -E '^(pgscan|pgsteal) ' /sys/fs/cgroup/cgtcp/run/app/memory.stat",
      "output": "pgscan 2250606\npgsteal 1226228"
    },
    {
      "cmd": "cat /sys/fs/cgroup/cgtcp/run/app/memory.pressure",
      "output": "some avg10=12.67 avg60=2.50 avg300=0.53 total=1844650\nfull avg10=12.67 avg60=2.50 avg300=0.53 total=1840669"
    },
    {
      "cmd": "detect/clamped-sockets.sh 'dport = :5201'",
      "output": "CLAMPED  rcv_ssthresh=5792 advmss=1448 bytes_received=3620136 10.135.0.8:53488 -> 10.135.0.15:5201  cgroup=/cgtcp/run/app"
    }
  ]
}
```

```chart
{
  "type": "line",
  "title": "One run, second by second",
  "unit": " MB/s",
  "caption": "MB/s in each whole second of repetition 1, from the flow's running byte count interpolated onto second boundaries. The thrash workload runs from second 15 to 45. During it the flow is held near one 6 KiB window per 21 ms round trip, about 0.29 MB/s. Source: results/linux-*/runs/fetch-*-r1/flow.jsonl.gz, scripts/50-charts.py.",
  "x": [
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "10",
    "11",
    "12",
    "13",
    "14",
    "15",
    "16",
    "17",
    "18",
    "19",
    "20",
    "21",
    "22",
    "23",
    "24",
    "25",
    "26",
    "27",
    "28",
    "29",
    "30",
    "31",
    "32",
    "33",
    "34",
    "35",
    "36",
    "37",
    "38",
    "39",
    "40",
    "41",
    "42",
    "43",
    "44",
    "45",
    "46",
    "47",
    "48",
    "49",
    "50",
    "51",
    "52",
    "53",
    "54",
    "55",
    "56",
    "57",
    "58",
    "59"
  ],
  "series": [
    {
      "name": "7.0, thrash in the same cgroup",
      "data": [
        17.81,
        19.95,
        16.92,
        16.61,
        6.64,
        15.76,
        15.39,
        19.92,
        18.0,
        16.6,
        15.01,
        18.61,
        19.18,
        18.69,
        6.3,
        0.28,
        0.28,
        0.29,
        0.29,
        0.29,
        0.29,
        0.34,
        0.29,
        0.29,
        0.29,
        0.29,
        0.3,
        0.29,
        0.29,
        0.29,
        0.29,
        0.29,
        0.29,
        0.29,
        0.3,
        0.34,
        0.29,
        0.29,
        0.29,
        0.29,
        0.29,
        0.29,
        0.3,
        0.3,
        0.29,
        14.13,
        17.5,
        20.19,
        20.38,
        17.71,
        16.34,
        18.7,
        16.13,
        15.53,
        20.44,
        18.22,
        20.26,
        20.77,
        20.34
      ],
      "color": "#f59e0b"
    },
    {
      "name": "6.8, thrash in the same cgroup",
      "data": [
        16.84,
        14.47,
        10.73,
        15.55,
        6.68,
        9.75,
        7.87,
        10.1,
        14.43,
        16.82,
        13.47,
        18.18,
        11.54,
        13.03,
        6.89,
        0.26,
        0.31,
        0.27,
        0.27,
        0.27,
        0.28,
        0.27,
        0.27,
        0.27,
        0.28,
        0.27,
        0.27,
        0.27,
        0.26,
        0.27,
        0.27,
        0.31,
        0.27,
        0.28,
        0.27,
        0.27,
        0.27,
        0.27,
        0.27,
        0.27,
        0.27,
        0.27,
        0.27,
        0.27,
        0.66,
        14.31,
        14.8,
        17.74,
        16.64,
        13.18,
        11.04,
        10.74,
        13.05,
        11.71,
        10.81,
        4.97,
        8.56,
        3.5,
        8.17
      ],
      "color": "#0080ff"
    },
    {
      "name": "7.0, no workload",
      "data": [
        17.21,
        17.52,
        19.34,
        9.57,
        18.44,
        9.19,
        16.16,
        18.12,
        18.36,
        18.62,
        18.13,
        19.05,
        12.8,
        16.54,
        18.31,
        18.72,
        19.28,
        19.17,
        19.03,
        19.95,
        13.65,
        18.77,
        16.08,
        11.32,
        18.84,
        18.96,
        19.08,
        19.21,
        19.05,
        18.26,
        18.03,
        13.78,
        18.98,
        18.53,
        18.72,
        11.74,
        18.03,
        20.14,
        20.01,
        6.93,
        19.21,
        15.83,
        17.77,
        10.41,
        11.37,
        12.34,
        10.99,
        17.57,
        13.13,
        17.18,
        16.01,
        18.52,
        19.03,
        19.35,
        18.55,
        15.3,
        19.47,
        19.54,
        16.4
      ],
      "color": "#10b981",
      "dash": "6 5"
    }
  ]
}
```

## Only the reclaiming cgroup and the cgroups below it are throttled

The same thrash, with the flow moved out of its cgroup:

| Where the flow ran (thrash in a cgroup with `memory.high` 512 MiB) | 6.8 during (MB/s) | 7.0 during (MB/s) | Samples clamped 6.8 / 7.0 | Pressure windows in the thrash cgroup 6.8 / 7.0 |
| ------------------------------------------------------------------ | ----------------- | ----------------- | ------------------------- | ----------------------------------------------- |
| same cgroup                                                        | 0.27              | 0.30              | 100% / 99.6%              | 788 / 10,313                                    |
| sibling cgroup, no limit                                           | 11.4              | 16.8              | 0% / 0%                   | 706 / 8,064                                     |
| root cgroup                                                        | 13.2              | 16.7              | 0% / 0%                   | 701 / 8,253                                     |

The thrash cgroup had a similar number of pressure windows in all three. Sockets that did not belong to the thrashing cgroup, or to a cgroup below it, did not notice. This answers one objection: the thrash uses CPU and memory bandwidth on a 2 vCPU host, and the flow in the sibling and root cgroups shared both and kept its speed. It does not answer another, because moving the flow also took the flow's process out of the reclaiming cgroup. The `SO_RESERVE_MEM` runs below do: same cgroup, same thrash, and the flow kept its speed once the window was kept open.

`vmpressure.bt` shows why: in the sibling runs, the flow's own cgroup never had a reclaim window at all, because nothing in it needed reclaiming. The pressure flag is set on the cgroup whose reclaim failed and checked on the socket's cgroup and its parents. A sibling is neither.

## memory.max and a Kubernetes pod

`memory.max` reclaims through the same code as `memory.high`. With the same thrash under `memory.max` at 512 MiB, the flow went from 15.3 to 0.28 MB/s on 6.8 and from 18.1 to 0.29 MB/s on 7.0, with 2,384 `sock_throttled` on 7.0, and nothing was OOM-killed: the mapped pages can always be dropped and read again, so the kernel keeps reclaiming instead.

We ran the same thing in a pod on a single-node k3s 1.37.2 cluster on the same 7.0 kernel. The pod set `requests.memory` equal to `limits.memory` (512Mi; [what an empty resources block does instead](/posts/kubernetes-empty-pod-resources-besteffort) is its own story), so the kubelet wrote `memory.max` = 512 MiB and left `memory.high` at `max`: MemoryQoS is on by default in 1.37 but writes nothing without a throttling factor, as our [memory.high post](/posts/cgroup-v2-memory-high-vs-memory-max-measured) found in the source. We read both files from the container's cgroup during each run.

| k3s 1.37.2, Linux 7.0, 3 runs each                                                  | Before (MB/s) | During (MB/s), median (range) | One fetch entirely inside the phase (s) | `sock_throttled`       |
| ----------------------------------------------------------------------------------- | ------------- | ----------------------------- | --------------------------------------- | ---------------------- |
| flow and thrash in one container (limit 512Mi)                                      | 13.9          | 0.28 (0.28 to 0.29)           | 14.66                                   | 2,137 (1,715 to 2,247) |
| flow in one container (128Mi), thrash in a second container (512Mi) of the same pod | 16.3          | 15.2 (12.3 to 15.7)           | 0.22                                    | 0 in 3 of 3            |

A pod is not one cgroup. Each container gets its own memory cgroup under the pod's, and the thrash in the second container did not touch the flow's sockets. The split pod is not identical to the single-container one: its pod-level limit is 640Mi instead of 512Mi and it requests 200m of CPU instead of 100m, but the thrash container itself was at its limit and had thousands of pressure windows. If your pod runs a sidecar that fills its memory, or an app that writes a cache next to its network code, that is the line to draw.

## No limits at all: the CDN77 case

CDN77 had no `memory.high` or `memory.max` on nginx. To test that, we filled the host's page cache first (3.25 GiB of files read in another cgroup) and then ran the write workload in the flow's own cgroup, with no limit anywhere. Reclaim was now global: kswapd and direct reclaim scanning every cgroup on the host.

| No limits, page-cache writes                               | 6.8                | 7.0               |
| ---------------------------------------------------------- | ------------------ | ----------------- |
| writes in the flow's cgroup: during (MB/s), median (range) | 11.5 (9.1 to 12.1) | 7.5 (1.9 to 11.1) |
| samples clamped                                            | 0%                 | 56%               |
| pressure windows in the flow's cgroup                      | 0                  | 43                |
| `sock_throttled`                                           | no counter         | 1,054             |
| flow in the root cgroup instead: during (MB/s)             | 11.8               | 16.3              |

On 6.8, global reclaim freed all but a few dozen of the pages it scanned in the flow's cgroup, no window went under the line, and the flow lost about as much as the flow in the root cgroup next to the same writes: 26% against 16% between the medians, which we put down to the shared disk and CPU. On 7.0 the flow was throttled in 3 of 3 runs, clamped in 34%, 56% and 91% of its samples, with 25, 43 and 67 pressure windows and `sock_throttled` at 736, 1,054 and 2,107. Few windows are enough: each one holds the flag for a second, and the 67 windows fell in 23 different one-second reporting buckets. The longest fetch that ran entirely inside the phase took 12.0 seconds. The same flow in the root cgroup, next to the same writes, was never clamped.

This is the closest we got to CDN77's setup: no limits, a cgroup that writes a lot of page cache, a host that has to reclaim. It is also the easiest one to miss, because nothing in the cgroup's configuration says it can be throttled.

## The send side

`serve-thrash` turns the flow around: the lab end, in the thrashing cgroup, sends a 4 MiB object to each new connection from the peer. The receive window is the peer's now, so `rcv_ssthresh` stays normal. What changes is the send buffer, which TCP grows from about 85 KiB as the connection speeds up, and which `tcp_should_expand_sndbuf()` stops growing under pressure.

| Lab end sends                                | 6.8                | 7.0              |
| -------------------------------------------- | ------------------ | ---------------- |
| in the thrash cgroup: before / during (MB/s) | 18.1 / 4.9         | 16.7 / 4.9       |
| one 4 MiB object before / during (s)         | 0.21 / 0.90        | 0.22 / 0.86      |
| median send buffer before / during (bytes)   | 1,283,840 / 87,040 | 922,624 / 87,040 |
| `sock_throttled`                             | no counter         | 23,126           |
| in the root cgroup: during (MB/s)            | 16.0               | 14.8             |

On both kernels the send buffer stayed at its starting size, 87,040 bytes, during the thrash, against a median of 0.9 MB or more before it, and the median object took about four times as long. The send side is the one most servers care about, since it carries the responses to clients; the CDN77 symptom, slow cache misses, is the receive side of the proxy's connection to the origin.

## One long connection

The exploration runs used one long connection, and on 7.0 they were not throttled although `vmpressure.bt` counted thousands of pressure windows in the flow's cgroup. That is why the main matrix uses short connections. The single-connection config stayed in the matrix for contrast:

- On 6.8 the long flow was clamped in 3 of 3 matrix runs (one of them for part of the phase, at 21.4 MB/s) and in 2 of 2 later diagnostic runs.
- On 7.0 it was clamped in 2 of 3 matrix runs on one host, and in none of 5 other runs: 2 exploration runs on the same host and 3 diagnostic runs on a second 7.0 host.

The three diagnostic runs on the second host ran `detect/sockstate.bt`, which samples the socket every 2,000 segments, and were not clamped. In every sample with `socket_pressure` set on the socket's cgroup, `rcv_ssthresh` was equal to `window_clamp`. That is the `room <= 0` case above: `tcp_grow_window()` returns before it asks about pressure, and `sock_throttled` stayed at 0. The receive queue held at most 6.6% of the 29 MiB buffer in the samples, which is consistent with the other clamp path, in `__tcp_select_window()` when less than half the buffer is free, not running either. We sampled, so we cannot rule it out. We did not find what let the clamp through in the runs where it happened. Once a socket is clamped, though, its window has room to grow again, so every following segment runs the check and the clamp stays as long as the pressure does.

So a long transfer that is already at full speed can ride through pressure that stops every new connection. For a proxy or a client that opens connections all the time, the short-connection results are the ones that apply.

## What helped and what did not

| Change, same thrash in the flow's cgroup                  | 6.8 during (MB/s) | 7.0 during (MB/s) | Samples clamped 6.8 / 7.0 | Pressure windows in the flow's cgroup 6.8 / 7.0 |
| --------------------------------------------------------- | ----------------- | ----------------- | ------------------------- | ----------------------------------------------- |
| none (`memory.high` 512 MiB)                              | 0.27              | 0.30              | 100% / 99.6%              | 788 / 10,313                                    |
| `memory.high` 2 GiB, above the 656 MiB the workload needs | 10.1              | 18.4              | 0% / 0%                   | 0 / 0                                           |
| flow in a sibling cgroup                                  | 11.4              | 16.8              | 0% / 0%                   | 0 / 0                                           |
| `SO_RESERVE_MEM` 4 MiB on each connection                 | 12.5              | 18.0              | 0% / 0%                   | 642 / 11,305                                    |
| `tcp_rmem` = `1048576 4194304 16777216`                   | 0.28              | 0.53              | 100% / 100%               | 620 / 9,223                                     |

- **Headroom worked.** With `memory.high` at 2 GiB the workload's 656 MiB fit, reclaim never ran, and there were no pressure windows and no clamped samples on either kernel. On 6.8 the flow still lost about 40% of its speed, to the workload's CPU use, which was no longer slowed by reclaim. That is the cost of sharing 2 vCPUs, not the socket throttle.
- **A separate cgroup worked**, as above, and so did a separate container in the same pod.
- **`SO_RESERVE_MEM` worked, and the counter kept rising.** With 4 MiB reserved per connection (`setsockopt(SOL_SOCKET, SO_RESERVE_MEM, ...)`, Linux 5.16 and later), `__tcp_adjust_rcv_ssthresh()` keeps `rcv_ssthresh` at the window the unused reserve can hold instead of 4 x MSS. No sample was clamped on either kernel. `sock_throttled` still rose to 8,542, three times as much as without the reserve, because the connections were fast and asked more often. The reserve is charged to the cgroup up front, and the application has to set it on each socket.
- **`tcp_rmem` did not remove the clamp.** We set `1048576 4194304 16777216`, which raises the minimum and the default on both kernels and, on 7.0, lowers the maximum from 30,582,720. The flow was clamped in 99% to 100% of its samples on both kernels and ran at 0.28 and 0.53 MB/s, a little faster on 7.0 than without the change but far from its normal speed. The clamp is 4 x `advmss`, not a share of the buffer.

## How to see it

### On 6.19 and later: sock_throttled

`memory.events` has a `sock_throttled` line on 6.19 and later. It is cumulative and rises each time TCP asks whether a socket in the cgroup should back off and the answer is yes, so an increase means the cgroup's sockets are being told to back off. It does not prove they slowed down: with `SO_RESERVE_MEM` it rose to 8,542 while the flow ran at full speed. Its value is not seconds and not sockets. In our runs the same thrash phase added a median of 2,840 on the receive side and 23,126 on the send side, because the send side asks on most incoming ACKs and the receive side on most incoming segments that could grow the window. Compare it with itself over time, not across workloads.

Like the other `memory.events` counters it is hierarchical: a throttled socket in a pod's container adds to the container's counter and to every parent's. `memory.events.local` has the count for the cgroup alone.

### On older kernels

There is no counter, and `nstat`'s `TcpExtTCPMemoryPressures` stays 0, because it counts only the global `tcp_mem` limit. What works:

- **`ss` shows the clamp.** `ss -tmi` (see [sockets and connection states](/guides/networking-fundamentals/08-network-monitoring-and-troubleshooting#h2-sockets-and-connection-states) in the networking guide) prints `rcv_ssthresh` and `advmss` for every socket, and `ss --cgroup` prints the cgroup that owns it. A socket that is moving data with `rcv_ssthresh` at or below 4 x `advmss` is being throttled. `detect/clamped-sockets.sh` in the repo does the filtering. A socket whose application stops reading can also land there, because `tcp_clamp_window()` sets 2 x `advmss` when the receive buffer overflows, so look for sockets that are moving data and stay there.
- **bpftrace shows the flag.** `detect/sockpress.bt` hooks `tcp_rcv_established` and counts, per cgroup, the segments that arrived while the socket's cgroup had `socket_pressure` set and the ones that arrived with a clamped `rcv_ssthresh`. `detect/vmpressure.bt` counts the reclaim windows that set the flag, per cgroup. Both need a kernel with BTF (`/sys/kernel/btf/vmlinux`), which both of our Ubuntu kernels had. The [eBPF network observability flashcards](/flashcards/ebpf-network-observability) cover the basics of kprobes and maps.
- **The cgroup's own files point at it.** Throttling needs reclaim that fails. In `memory.stat`, compare how `pgsteal` grows with how `pgscan` grows: in our thrash runs reclaim freed about half of what it scanned, in the page-cache runs on 6.8 it freed nearly all of it. `memory.pressure` and the `high` or `max` counters in `memory.events` rise in the same periods. None of these proves throttling, but a network service whose cgroup shows them deserves a look with `ss`.

On 6.8 there is no counter, but `ss` and the bpftrace script show the same thing (`results/linux-6.8/25-demo.txt`):

```terminal
{
  "title": "Linux 6.8, same moment, no sock_throttled",
  "prompt": "#",
  "steps": [
    {
      "cmd": "nstat -az TcpExtTCPMemoryPressures",
      "output": "#kernel\nTcpExtTCPMemoryPressures        0                  0.0"
    },
    {
      "cmd": "detect/clamped-sockets.sh 'dport = :5201'",
      "output": "CLAMPED  rcv_ssthresh=5792 advmss=1448 bytes_received=3446944 10.135.0.10:46082 -> 10.135.0.9:5201  cgroup=/cgtcp/run/app"
    },
    {
      "cmd": "timeout 4 bpftrace detect/sockpress.bt 2>&1 | grep -E '^[0-9:]+$|\\[app\\]'",
      "output": "09:46:20\n@pkts[app]: 101\n@pressured[app]: 101\n@clamped[app]: 101\n09:46:21\n@pkts[app]: 129\n@pressured[app]: 129\n@clamped[app]: 108\n@clamped[app]: 25\n@pkts[app]: 25\n@pressured[app]: 25"
    }
  ]
}
```

## What we could not conclude

- **Two small hosts, two Ubuntu kernels, no swap.** Both lab hosts had 2 vCPUs, 4 GB of RAM, no swap and MGLRU on. With swap or zswap, reclaim can move anonymous pages out, which changes what "reclaim that fails" means. We did not test that, a classic-LRU kernel in the main matrix, or a kernel with the 7.2 change.
- **Our workloads stand in for real ones.** The flow is a Python fetcher and server, not nginx, and the thrash is a Python program that holds anonymous memory and touches a mapped file. A real proxy's cgroup holds its own mix of pages, and whether its reclaim fails depends on that mix.
- **How often this happens without limits.** We reproduced the no-limit case on 7.0 and not on 6.8, on a 4 GB host with one busy cgroup. A cache server has far more memory, far more cgroups and a different reclaim pattern. We do not know which trigger CDN77 hit, and their post does not name the kernel version.
- **The process and the socket share a cgroup.** In the thrash runs the receiving program is in the cgroup that is over its limit, so reclaim can slow the program too. Three things point at the window as the limit: the advertised window of about 6 KiB per 21 ms matches the measured speed, the `memory.max` runs (no `memory.high` sleeps, but still direct reclaim) gave the same result, and with `SO_RESERVE_MEM` the same program in the same cgroup ran at full speed. We did not measure how long the program itself waited.
- **`sock_throttled` on one kernel.** We read the counter only on 7.0. Its value depends on how often TCP asks, so we use it as "zero or rising", not as a measure.
- **Averages over a phase.** The pressure comes and goes, so a phase average mixes fast and slow fetches. The per-fetch numbers in the repo show both.
- **One Kubernetes setup.** A single-node k3s 1.37.2 with containerd and the systemd cgroup driver. Other runtimes put containers in the same kind of cgroup, but we did not run them.

## What to do with this

- **If a network service is slow and nothing explains it, look at its cgroup.** `ss -tmi --cgroup` and `rcv_ssthresh` at 4 x `advmss` on busy sockets is the sign. On 6.19 and later, watch `sock_throttled` in `memory.events` and look at the sockets when it rises.
- **Do not trust `nstat` here.** `TcpExtTCPMemoryPressures` counts the global TCP limit only. It stayed 0 in every run.
- **Keep the cgroup out of failing reclaim.** Size the limit above the working set, including the file pages the program keeps mapped. In our runs a limit above the need removed the throttle completely. A limit set close to the working set is where the throttle lives.
- **Separate the memory-heavy work from the sockets.** A batch job, a cache writer or anything that grows to its limit should not share a cgroup, or a container, with a process that serves or fetches over the network. A sibling cgroup was enough in our runs; in Kubernetes, that was a second container in the same pod.
- **The root cgroup works, but it is the last resort.** It took the flow out of the throttle in every run, and it also takes the process out of every limit and of the accounting.
- **`SO_RESERVE_MEM` helps if you control the code.** With 4 MiB reserved per connection the window stayed open under the same pressure, while `sock_throttled` kept counting. The reserve is charged to the cgroup up front, so it adds to memory use.
- **Tuning `tcp_rmem` does not remove the clamp.** It is 4 x MSS whatever the buffers are.
- **Upgrading the kernel gives you the counter, not a fix.** 6.19 added `sock_throttled`. 7.2 stops reclaim for allocations above order 3 from setting socket pressure, after Meta found, with kswapd reclaiming for order-7 allocations, [19% of connections on one host stuck at the minimum window](https://lore.kernel.org/20260406195014.112521-1-jp.kobryn@linux.dev); limit reclaim uses order 0 and is not affected. In 7.4-rc5 the path is still vmpressure, and the kernel developers [describe a PSI-based replacement as a medium-term plan](https://lore.kernel.org/20260630112617.1198623-1-usama.arif@linux.dev).

The scripts, the raw output of every run and the claim we wrote before the first run are in the [repository](https://github.com/The-DevOps-Daily/memcg-tcp-throttle).
