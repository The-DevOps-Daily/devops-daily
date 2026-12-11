---
title: 'The Neon Autoscaler, Measured: Seconds to Scale Up, p99 During the Ramp, and What a Spike Costs'
excerpt: "We hit a Neon compute set to autoscale from 0.25 to 4 CU with a sudden 32-client load spike and read its size every second. The first step came 8 seconds in and it reached 4 CU at 14; p99 was about 345 ms until then and 99 ms after. It held 4 CU for about 100 seconds after the load stopped and was back at 0.25 CU 4 minutes later. A 4-minute spike cost 0.43 CU-hours, and a working set larger than the small compute's cache added about a minute of warm-up."
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2026-12-17'
publishedAt: '2026-12-17T07:07:00Z'
updatedAt: '2026-12-17T07:07:00Z'
readingTime: '19 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Neon
  - Postgres
  - Autoscaling
  - Performance
  - FinOps
  - Database
trackCampaign: 'neon'
coverArt: blueprint
---

Neon's docs say autoscaling "instantly scales your compute and memory resources", and the pitch for it is simple: set a small minimum so quiet hours cost little, set a maximum for the busy minutes, and let the compute move between them while connections stay open. Neon's own [pgbench walkthrough](https://neon.com/blog/autoscaling-in-action-postgres-load-testing-with-pgbench) shows the CPU graph climbing under load. It does not say how many seconds the climb takes, what your users see while it happens, how long the compute stays big after the load is gone, or what the spike costs.

Those are the numbers you need to pick a range. So we measured them. We hit a compute set to autoscale from 0.25 to 4 CU with a sudden jump from one client to 32, read its size every second, and ran the same spike against a fixed 0.25 CU compute and a fixed 4 CU compute on branches of the same data. Every run is repeatable with the [companion repo](https://github.com/The-DevOps-Daily/neon-autoscaler).

## TL;DR

- **Scale-up takes seconds and comes in big steps.** After a jump from 1 to 32 busy clients, the first step came 5 to 9 seconds later (median 8), straight from 0.25 CU to 2.75 CU in four of five runs. The compute reached 4 CU after 10 to 23 seconds (median 14). No query failed and no connection dropped.
- **Users feel about 10 seconds of the minimum size.** p99 was 336 to 356 ms until the compute reported its full 4 vCPUs and 98 to 99 ms after, against about 350 ms on a fixed 0.25 CU compute for the whole spike.
- **It stays big for about 100 seconds after the load stops**, then walks down in 0.25 to 0.5 CU steps and is back at 0.25 CU after about 4 minutes (median 249 seconds). The scale-down follows the slow 5-minute load average, as the autoscaler's code predicts.
- **The cache is the slower half of a scale-up.** With a 2.4 GB working set that does not fit a 0.25 CU compute's 607 MB cache, the compute reached 4 CU in under a minute, but its cache hit ratio took 59 to 72 seconds to pass 90%, and p50 latency was in seconds until it did. A fixed 0.25 CU compute never got there (about 24 seconds per query), and a fixed 4 CU compute that already had the data cached stayed near 160 ms throughout.
- **A 4-minute spike cost 0.43 CU-hours**, about $0.05 on Launch and $0.10 on Scale at list prices, and 41% of that was spent after the load had stopped. Ten such spikes a day on a 0.25 CU floor cost about $32 a month on Launch, against $310 for a compute fixed at 4 CU.

## Prerequisites

- A Neon project on a paid plan (Launch or Scale) if you want to repeat the runs as we did: a 4 CU maximum is above the Free plan's 2 CU, and we turned scale to zero off, which the Free plan does not allow.
- Node.js 20.19 or newer for the companion scripts.
- Basic Postgres: what a connection, an index scan and a cache hit are.

## How the autoscaler decides

Neon's [autoscaling algorithm page](https://neon.com/docs/guides/autoscaling-algorithm) lists three inputs, each polled on its own clock:

- **CPU.** "Every 5 seconds, the autoscaler-agent checks the 1-minute load average."
- **Memory.** The vm-monitor inside the compute checks Postgres memory use every 100 ms.
- **Cache.** "Every 20 seconds, the autoscaler-agent checks the working set size", over windows from 1 to 60 minutes, with the goal of fitting the working set in the Local File Cache, which can use "up to 75% of the compute's RAM".

The agent is open source, and its [goal calculation](https://github.com/neondatabase/autoscaling/blob/main/pkg/agent/core/goalcu.go) fills in the part the docs leave out. The CPU goal is the load average divided by a target fraction, so a compute aims to keep its CPUs a little less than fully loaded. The load average it uses is a blend of the 1-minute and the 5-minute averages: when the two are close it follows the 5-minute one, and when the 1-minute average moves away fast it switches toward the 1-minute one. The goal is the largest of the CPU, memory and cache goals, rounded up.

That blend predicts the shape of everything below. A sudden spike moves the 1-minute average fast, so the agent follows it up quickly. When the load stops, the 1-minute average falls quickly too, but the 5-minute average falls slowly, and the scale-down follows it. A compute unit (CU) is 1 vCPU and 4 GB of RAM, and an autoscaling range can span up to 8 CU.

## How we measured

```github
https://github.com/The-DevOps-Daily/neon-autoscaler
```

We ran everything on 11 December 2026 in one Neon project in `aws-eu-central-1` on Lakebase Postgres (PostgreSQL 17), with a pgbench-style `accounts` table of 16 million rows: 2,050 MB of heap and a 343 MB primary key index. The data was loaded once, then branched twice, so three computes read the same pages:

```diagram
{
  "type": "graph",
  "columns": [
    [{ "id": "client", "label": "Load client", "sub": "Node.js, 32 connections", "icon": "server", "tone": "slate", "detail": "About 38 ms of round trip from the region. One probe connection reads the compute size every second." }],
    [
      { "id": "auto", "label": "main", "sub": "autoscaling 0.25 to 4 CU", "icon": "activity", "tone": "accent", "detail": "The compute under test. Scale to zero off, so the cache survives between runs." },
      { "id": "f025", "label": "fixed-025", "sub": "fixed 0.25 CU", "icon": "cpu", "tone": "blue", "detail": "What you get if you set the minimum and never scale." },
      { "id": "f4", "label": "fixed-4", "sub": "fixed 4 CU", "icon": "cpu", "tone": "violet", "detail": "The ceiling the autoscaler can reach, paid for all the time." }
    ],
    [{ "id": "store", "label": "Neon storage", "sub": "one copy of the 2.4 GB table", "icon": "database", "tone": "green", "detail": "The two fixed computes are on branches of main, so they read the same data without copying it." }]
  ],
  "edges": [["client", "auto"], ["client", "f025"], ["client", "f4"], ["auto", "store"], ["f025", "store"], ["f4", "store"]]
}
```

Each run has three phases:

1. **Baseline, 30 seconds.** One client, one query every 250 ms: a quiet app.
2. **Spike, 240 seconds.** 32 clients, each running queries back to back with no pause.
3. **Tail.** No load. The probe keeps reading until the compute has been back at 0.25 CU for 30 seconds (up to 15 minutes).

Every query sums a range of 50,000 rows: `SELECT count(*), sum(abalance) FROM accounts WHERE aid BETWEEN $1 AND $1 + 49999`. The **hot** workload picks ranges in the first 400,000 rows (about 50 MB, always in cache), so it is CPU-bound. The **wide** workload picks ranges anywhere in the table, so it needs the cache to warm up. Before each autoscaled run the script waits until the compute has been at 0.25 CU for 30 seconds in a row, so every ramp starts from the bottom.

The client is about 38 ms of round trip from the region, so every latency below includes that. Latency is per query on an open connection: no connect time, no pooler.

## Reading the compute's size every second

The documented way to see the current size from SQL is [`num_cpus()`](https://neon.com/docs/extensions/neon-utils) from the `neon_utils` extension. It has a limit worth knowing: it "does not return fractional CU sizes" and rounds up to the next whole number, so 0.25, 0.5 and 1 CU all read as `1`, and a step from 2.25 to 2.75 CU is invisible.

The Local File Cache size limit moves in every step, because the vm-monitor resizes the cache whenever memory changes. It is a setting you can read on any connection:

```sql
CREATE EXTENSION IF NOT EXISTS neon_utils;
SELECT num_cpus(),
       current_setting('neon.file_cache_size_limit') AS cache_limit;
```

Across all our runs it moved on one ladder (apart from about 10 seconds just after one compute started), and `num_cpus()` always matched it, rounded up:

| Compute size | `num_cpus()` | `neon.file_cache_size_limit` |
| ------------ | ------------ | ---------------------------- |
| 0.25 CU      | 1            | 607MB                        |
| 0.5 CU       | 1            | 1461MB                       |
| 1 CU         | 1            | 2997MB                       |
| 2 CU         | 2            | 6069MB                       |
| 3 CU         | 3            | 9141MB                       |
| 4 CU         | 4            | 12213MB                      |

From 0.5 CU up, every 0.25 CU adds 768 MB (75% of the 1 GB of RAM it brings). The probe in the companion repo reads both values plus the cache hit counters from `neon_stat_file_cache` once a second, on its own connection. This mapping is what we observed in December 2026, not a documented interface, so check it on your own computes before you build alerts on it.

## Scale-up: 8 seconds to the first step, 14 to 4 CU

In all five runs the first step came 5 to 9 seconds after the spike (median 8), and it was a jump, not a climb: from 0.25 CU straight to 2.75 CU in four runs and to 3.5 CU in the fifth. The compute reached 4 CU 10 to 23 seconds after the spike (median 14), in one or two more steps.

| Run | First step      | Reached 4 CU | Steps on the way |
| --- | --------------- | ------------ | ---------------- |
| 1   | 9 s, to 2.75 CU | 14 s         | 2.75, 4          |
| 2   | 8 s, to 2.75 CU | 23 s         | 2.75, 3.75, 4    |
| 3   | 6 s, to 2.75 CU | 11 s         | 2.75, 4          |
| 4   | 9 s, to 2.75 CU | 14 s         | 2.75, 4          |
| 5   | 5 s, to 3.5 CU  | 10 s         | 3.5, 4           |

That fits the 5-second polling: the agent takes one or two looks at a rising load average before it asks for more, and then it asks for a lot at once. "Instantly" is fair for the resize itself (connections stayed open, and no query failed in any run), but the decision to resize takes seconds.

```chart
{"type":"line","title":"Compute size during and after a 240-second spike (median of 5 runs)","unit":" CU","x":["-10s","-8s","-6s","-4s","-2s","0s","2s","4s","6s","8s","10s","12s","14s","16s","18s","20s","22s","24s","26s","28s","30s","32s","34s","36s","38s","40s","42s","44s","46s","48s","50s","52s","54s","56s","58s","60s","62s","64s","66s","68s","70s","72s","74s","76s","78s","80s","82s","84s","86s","88s","90s","92s","94s","96s","98s","100s","102s","104s","106s","108s","110s","112s","114s","116s","118s","120s","122s","124s","126s","128s","130s","132s","134s","136s","138s","140s","142s","144s","146s","148s","150s","152s","154s","156s","158s","160s","162s","164s","166s","168s","170s","172s","174s","176s","178s","180s","182s","184s","186s","188s","190s","192s","194s","196s","198s","200s","202s","204s","206s","208s","210s","212s","214s","216s","218s","220s","222s","224s","226s","228s","230s","232s","234s","236s","238s","240s","242s","244s","246s","248s","250s","252s","254s","256s","258s","260s","262s","264s","266s","268s","270s","272s","274s","276s","278s","280s","282s","284s","286s","288s","290s","292s","294s","296s","298s","300s","302s","304s","306s","308s","310s","312s","314s","316s","318s","320s","322s","324s","326s","328s","330s","332s","334s","336s","338s","340s","342s","344s","346s","348s","350s","352s","354s","356s","358s","360s","362s","364s","366s","368s","370s","372s","374s","376s","378s","380s","382s","384s","386s","388s","390s","392s","394s","396s","398s","400s","402s","404s","406s","408s","410s","412s","414s","416s","418s","420s","422s","424s","426s","428s","430s","432s","434s","436s","438s","440s","442s","444s","446s","448s","450s","452s","454s","456s","458s","460s","462s","464s","466s","468s","470s","472s","474s","476s","478s","480s","482s","484s","486s","488s","490s","492s","494s","496s","498s","500s"],"series":[{"name":"autoscaling 0.25 to 4 CU","data":[0.25,0.25,0.25,0.25,0.25,0.25,0.25,0.25,0.25,2.75,2.75,2.75,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,3.75,3.75,3.75,3.5,3.5,3.25,3,3,3,2.75,2.75,2.75,2.5,2.5,2.5,2.25,2.25,2.25,2,2,2,2,1.75,1.75,1.75,1.5,1.5,1.5,1.5,1.5,1.5,1.5,1.5,1.25,1.25,1.25,1.25,1.25,1.25,1.25,1.25,1.25,1.25,1.25,1.25,1,1,1,1,1,1,1,1,1,0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.5,0.5,0.75,0.75,0.75,0.75,0.75,0.75,0.5,0.5,0.5,0.5,0.5,0.5,0.5],"color":"#f59e0b"}],"refs":[{"value":4,"label":"max 4 CU"},{"value":0.25,"label":"min 0.25 CU"}],"caption":"Seconds since the spike started (32 clients from 0s to 240s, then no load). Size read every second from neon.file_cache_size_limit; median across runs at each second. aws-eu-central-1, 11 December 2026. Data: results/summary.json in The-DevOps-Daily/neon-autoscaler."}
```

## What the app felt during the ramp

Before the first step, the autoscaled compute is a 0.25 CU compute with 32 busy clients, and it behaves exactly like one. Then it behaves like a 4 CU compute. The p99 per second shows the handover:

```chart
{"type":"line","title":"p99 query latency, first 60 seconds of the spike","unit":"ms","x":["0s","1s","2s","3s","4s","5s","6s","7s","8s","9s","10s","11s","12s","13s","14s","15s","16s","17s","18s","19s","20s","21s","22s","23s","24s","25s","26s","27s","28s","29s","30s","31s","32s","33s","34s","35s","36s","37s","38s","39s","40s","41s","42s","43s","44s","45s","46s","47s","48s","49s","50s","51s","52s","53s","54s","55s","56s","57s","58s","59s","60s"],"series":[{"name":"fixed 0.25 CU","data":[285.2,412.3,393.7,343.3,370.8,349,353.2,355.1,342.5,349.9,332.7,355.3,346.6,348.1,357,331.9,345.9,349.8,338.9,341.9,324.6,346.5,341.6,338.9,345.7,359.8,339.3,339.7,335.9,335.5,328.2,344.1,360.8,344.5,341.6,338.6,334.2,334.1,337.6,341.9,338.8,354.5,344,333.2,340.7,349.2,353,359.8,356.9,344.7,338.6,341.5,358.9,337.9,351,345.5,335.3,346.8,345.9,334,337.8],"color":"#38bdf8"},{"name":"autoscaling 0.25 to 4 CU","data":[258.9,381.6,368.9,365.6,341.7,336,338.4,301.5,130,122.4,119.9,119.7,109.4,102.7,100.7,101,101.9,97.9,96.9,97.8,97.4,98.6,97.2,99,97.7,96.4,97.5,98.6,99.4,99.2,96.1,96.2,98.3,99.3,98.1,98.3,97.5,96.2,99.5,99,100.5,98.6,99,96.1,96.4,98.6,97.2,98.1,97,99.4,98.6,101.8,98.8,99.6,96.9,100.3,99,97.5,100.1,99.1,99.9],"color":"#f59e0b"},{"name":"fixed 4 CU","data":[266.3,128.9,130.8,128.4,122.5,120.7,117.2,122.2,122.3,121,128.6,125.1,115.1,119.4,122.8,117,127.4,127.7,119.9,120.6,121.4,119.1,121.8,121.8,123.3,121.9,123.8,124.6,116.9,119.6,119.8,117.4,119.8,114.4,122,117.3,116.1,120.8,115.7,118.8,125.2,112.6,120.7,118.2,122.4,119.4,122.5,118.8,123.5,116.1,119.6,118.7,118,118.9,120.1,116.9,117.5,120,119.4,120.6,123.1],"color":"#a78bfa"}],"caption":"p99 of the queries that finished in each second, median across runs (5 autoscaled, 3 per fixed size). Includes about 38 ms of client round trip. Hot workload: 50,000-row range sums on cached rows."}
```

| Window after the spike | Autoscaling 0.25 to 4 CU, p50 / p99 | Fixed 0.25 CU, p50 / p99 | Fixed 4 CU, p50 / p99 |
| ---------------------- | ----------------------------------- | ------------------------ | --------------------- |
| 0 to 10 s              | 110 / 347 ms                        | 251 / 371 ms             | 89 / 123 ms           |
| 10 to 30 s             | 67 / 107 ms                         | 249 / 348 ms             | 89 / 120 ms           |
| 30 to 240 s            | 64 / 99 ms                          | 250 / 349 ms             | 88 / 120 ms           |

Medians across runs. Taken from the first second the compute reported 4 vCPUs, the autoscaled p99 was 336 to 356 ms before that point and 98 to 99 ms after it. So the cost of autoscaling, measured in user-felt latency, is about 10 seconds of 0.25 CU performance at the start of each spike. If your spikes are login storms or cron jobs that last minutes, that is a rounding error. If your traffic comes in 5-second bursts, the burst is over before the compute grows, and the minimum size is the size your users get.

:::note
Once at 4 CU, the autoscaled compute was faster than our fixed 4 CU branch (p50 64 ms against 88 ms). That is not autoscaling being faster. Two brand-new fixed 4 CU computes ran the same spike at 65 and 66 ms, and the autoscaling compute itself, switched to a fixed 4 CU (min and max both 4), ran it at 62 ms. That one fixed compute was slower, before and after a restart. Read compute-to-compute differences of this size as VM-to-VM variation, and compare a compute with itself when it matters.
:::

## Scale-down: about 100 seconds at full size, then a slow walk down

When the load stopped, the compute did not move for 101 to 106 seconds (median 104). Then it stepped down 0.25 to 0.5 CU every 5 to 25 seconds, and was back at 0.25 CU 246 to 336 seconds after the load stopped (median 249, four runs; in the fifth the tail window ended at 0.5 CU).

This is the blended load average from the agent's code. When the load stops, the 1-minute average drops quickly, but the 5-minute average was built up over four minutes of spike and drops slowly. The agent follows the blend, so the compute shrinks at the pace of the slower average. In two of the five runs the walk down was not quite monotonic: the size stepped back up briefly with no client load, by 0.25 CU in one run and by up to 1 CU in the other, before continuing down.

The hold is not wasted from the app's point of view: a second spike that arrives within those 100 seconds lands on a full-size compute and gets the 99 ms p99 from the first second. It is, though, where a good part of the cost comes from.

## The cache after a scale-up

The hot workload hid one thing: its 50 MB of data fits in a 0.25 CU compute's 607 MB cache, so the scale-up only had to add CPU. The wide workload reads the whole 2.4 GB table, which fits in the cache of a 4 CU compute (12 GB) but not in a 0.25 CU one. After a scale-up the cache is allowed to grow, but everything above the old 607 MB is empty, and each page comes from Neon's storage over the network the first time it is read.

One thing we had to work around: restarting a compute does not empty its cache. Neon's docs say it [restores the cache when a compute restarts](https://neon.com/docs/extensions/pg_prewarm), and we saw it: a fixed 4 CU compute that had read the whole table came back from a restart with all 2.4 GB cached and a 100% hit ratio from the first second. So for a cold comparison we created two new branches with brand-new fixed 4 CU computes (plus the first fixed 4 CU run, which had only the hot rows cached). The autoscaled compute was restarted before each run and came back at 0.25 CU with its 607 MB of cache full, which is the state an autoscaled compute is in once it is back at its minimum.

```chart
{"type":"line","title":"Local File Cache hit ratio after the spike starts (wide workload)","unit":"%","x":["0s","2s","4s","6s","8s","10s","12s","14s","16s","18s","20s","22s","24s","26s","28s","30s","32s","34s","36s","38s","40s","42s","44s","46s","48s","50s","52s","54s","56s","58s","60s","62s","64s","66s","68s","70s","72s","74s","76s","78s","80s","82s","84s","86s","88s","90s","92s","94s","96s","98s","100s","102s","104s","106s","108s","110s","112s","114s","116s","118s","120s","122s","124s","126s","128s","130s","132s","134s","136s","138s","140s","142s","144s","146s","148s","150s"],"series":[{"name":"autoscaling 0.25 to 4 CU","data":[11.7,30,28.2,31.9,24.2,25.5,16.6,7.2,5.2,10.8,15.6,14.9,25.6,26.9,33.2,34.7,43.9,39.8,40.3,37,44.5,49.8,57.4,59.6,60.7,63.6,70.3,75.4,78.6,83.4,85.7,87.8,92.3,94.8,96.2,97.1,98,99,99.3,99.6,99.8,99.9,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100],"color":"#f59e0b"},{"name":"fixed 4 CU, new compute","data":[0,0,0,0.7,5,9.5,12.5,18.9,27.8,33.5,35.1,44.3,52.7,56.7,61.9,68.8,76.1,80.9,85.4,90.1,94.5,97.4,98.5,99.5,99.9,99.9,99.9,99.9,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100],"color":"#a78bfa"},{"name":"fixed 0.25 CU","data":[0,8.7,9.2,9.2,0,2.9,2.9,2.8,0,1.7,5.4,3.7,3.7,1.2,4,3,0.2,0,0,0,0,0,0,3.9,3.9,1.6,9.3,9.3,7.7,0,0,6.1,13.1,13,15.8,8.9,0,0,0,12.5,12.5,8,0,0.6,0.6,0.6,2.9,2.4,7.7,5.5,0.1,0.1,6.2,6.2,6.2,0.1,0,8.3,16.9,8.6,0.7,0.7,0,0,0,0,0,0,9.3,10.1,4.5,0.8,0,6.9,16.3,17.1],"color":"#38bdf8"}],"caption":"Share of page reads served by the Local File Cache, per second, 5-second rolling mean of the median across runs. Random 50,000-row ranges over a 2.4 GB table. The autoscaling compute started at 0.25 CU with 607 MB cached; the new fixed 4 CU computes started empty. Data: results/summary.json in The-DevOps-Daily/neon-autoscaler."}
```

| Wide workload, p50 / p99          | 0 to 10 s     | 10 to 30 s      | 30 to 60 s      | 60 to 120 s     | 120 to 240 s  |
| --------------------------------- | ------------- | --------------- | --------------- | --------------- | ------------- |
| Autoscaling 0.25 to 4 CU (3 runs) | 4.5 s / 7.9 s | 12.3 s / 21.5 s | 688 ms / 9.8 s  | 266 ms / 2.4 s  | 276 / 370 ms  |
| Fixed 4 CU, cold cache (3 runs)   | 4.1 s / 5.9 s | 1.1 s / 5.0 s   | 154 ms / 2.1 s  | 158 / 210 ms    | 157 / 211 ms  |
| Fixed 4 CU, warm cache (2 runs)   | 173 / 284 ms  | 163 / 222 ms    | 160 / 211 ms    | 159 / 208 ms    | 158 / 207 ms  |
| Fixed 0.25 CU (2 runs)            | 1.4 s / 8.5 s | 23.9 s / 25.9 s | 23.9 s / 25.6 s | 24.2 s / 25.2 s | 23.0 / 25.2 s |

Medians across runs, by window after the spike started. Each query reads about 6.5 MB of heap, so a cache miss is expensive, and 32 clients queue up behind the misses.

Three things stand out:

- **The cache, not the CPU, set the pace.** The autoscaled compute added CPU on the usual schedule (4 CU after 26 to 47 seconds here), but its hit ratio was 33% in the first 30 seconds and crossed 90% only after 59 to 72 seconds (99% after 68 to 83). Its latency followed the hit ratio, not the CU count. Even the cold fixed 4 CU compute, with all its CPU and cache space from the first second, needed 35 to 46 seconds to reach 90%.
- **Autoscaling was the difference between working and not working.** The fixed 0.25 CU compute served about 19% of its reads from cache over the whole spike, because the table does not fit in it, and it answered in about 24 seconds per query for the whole spike. The autoscaled compute started the same way and was at 276 ms two minutes later.
- **A compute that stays big keeps its cache.** The fixed 4 CU compute with a warm cache (the same restored-after-restart state) ran the whole spike at 158 to 173 ms p50. An autoscaled compute that idles at 0.25 CU only keeps 607 MB, so each spike into a larger working set pays the warm-up again.

The cache also changes the scale-down. After the wide spikes the compute left 4 CU 107 to 116 seconds after the load stopped, as after the hot ones, and was at 1.25 CU about 3 minutes after. Then, in all three runs, it held 1.25 CU until 5 minutes after the load stopped, dropped to 0.5 CU, and stayed at 0.5 CU until our 15-minute tail window ended. That is the agent's third input at work: the working-set estimate looks back over windows of minutes, and it keeps memory for a cache that held 1.4 GB of recently read pages. It costs 0.25 CU above the floor while it lasts, about $0.027 an hour on Launch and $0.056 on Scale.

One gap we did not expect held in every run. Once warm and at 4 CU, the autoscaled compute answered the wide workload more slowly than a fixed 4 CU compute: a p50 of 227 to 296 ms over the last two minutes of the spike, against 155 to 163 ms on four different fixed 4 CU computes, one of them the autoscaling compute itself switched to a fixed 4 CU. The hot workload showed no such gap (62 to 66 ms on all of them). Raising the minimum to 0.5 CU did not close it either (217 to 259 ms over three runs). A 0.5 CU minimum gives the compute the same `shared_buffers` and connection limit as a fixed 4 CU compute (456 MB and 1,802), because Neon [derives them from the smaller of the maximum and 8 times the minimum](https://neon.com/docs/reference/compatibility), so those settings are not the cause. We cannot see inside the VM to say what is. If your load is steady and reads a large cached working set, measure a fixed size against your range before you choose.

## What a spike costs

Neon bills compute in CU-hours: size times time, metered as the size changes. We added up the size the probe saw every second, from the start of the spike until the compute was back at 0.25 CU, and priced it at the list prices on [Neon's pricing page](https://neon.com/pricing) (read on 11 December 2026): $0.106 per CU-hour on Launch and $0.222 on Scale.

| One 240-second spike                      | CU-hours | Launch | Scale  |
| ----------------------------------------- | -------- | ------ | ------ |
| Spike start to back at 0.25 CU            | 0.43     | $0.046 | $0.096 |
| Of that, after the load stopped           | 0.18     | $0.019 | $0.039 |
| Above what the 0.25 CU floor costs anyway | 0.40     | $0.042 | $0.088 |

Medians of the four runs that got back to 0.25 CU inside the tail window (0.431 to 0.473 CU-hours). About 41% of the spike's compute was spent after the load had stopped: the 100-second hold at 4 CU plus the walk down. A rule of thumb from these runs: a spike costs its own length at the maximum size, plus the equivalent of about 2.5 minutes at the maximum size after it ends.

Over a month (730 hours, with 30 days of spikes at 0.40 extra CU-hours each):

| Setup                                      | CU-hours a month | Launch | Scale |
| ------------------------------------------ | ---------------- | ------ | ----- |
| Fixed 0.25 CU, never scales                | 183              | $19    | $41   |
| Autoscaling 0.25 to 4 CU, 10 spikes a day  | 302              | $32    | $67   |
| Autoscaling 0.25 to 4 CU, 100 spikes a day | 1,377            | $146   | $306  |
| Fixed 4 CU, always on                      | 2,920            | $310   | $648  |

On paper the autoscaled compute matches the fixed 4 CU bill at about 229 four-minute spikes a day. In practice each spike plus its tail takes about 8.5 minutes, so long before that count the tails overlap and the compute rarely gets back to the floor: it is a compute under load most of the day, and a fixed size is the simpler choice. For anything burstier, autoscaling costs less. The scenarios assume the compute stays awake; with scale to zero on, the quiet hours cost nothing, and [what keeps a Neon compute awake](/posts/what-keeps-a-neon-compute-awake) covers what stops that from happening.

## Where autoscaling wins, and where it does not

Autoscaling wins when:

- **Load comes in spikes of a minute or more**, with quiet time between them. The ramp costs about 10 seconds of minimum-size latency, and the rest of the spike runs at full size.
- **Quiet time is most of the day.** Each spike costs its length at the maximum plus about 2.5 minutes, and the floor costs 0.25 CU an hour. A fixed 4 CU compute costs 16 times the floor every hour, busy or not.
- **Spikes come back within a minute or two.** The 100-second hold means a second spike lands on a full-size compute.

It does not help, or helps less, when:

- **Your bursts are shorter than the reaction time.** A 5-second burst ends before the first step, so it runs entirely at the minimum size.
- **The first seconds of every spike matter.** A checkout or an API with a strict p99 target sees about 10 seconds at minimum-size latency per spike. Raise the minimum until that latency is acceptable.
- **Your working set does not fit the minimum size's cache.** More CPU arrives in seconds, but the cache has to be refilled from storage after each scale-up, and that took us more than a minute (see the cache section above). A minimum that holds your hot data is the fix.
- **The compute is busy most of the day.** Then the floor rarely applies, the tails overlap, and a fixed size is simpler to reason about. For steady reads over a large cached working set, our fixed 4 CU computes were also faster than the autoscaled one at the same size (about 160 ms against 230 to 300 ms p50).

## Setting your range

From these runs, a range that works:

1. **Size the minimum for your hot data, not your quietest hour.** The cache is about 75% of RAM, so 0.25 CU holds about 600 MB, 1 CU about 3 GB, and 2 CU about 6 GB. Check your working set with `neon_stat_file_cache` during normal traffic: a hit ratio below 99% at the minimum size means the first seconds of every spike will read from storage.
2. **Size the maximum for the spike's CPU.** The agent aims to keep the CPUs a little below fully loaded, so it sizes for somewhat more cores than the spike keeps busy. Watch `num_cpus()` or the cache limit during a real spike: if it sits at the maximum for the whole spike, the maximum is your limit.
3. **Budget the tail.** For cost estimates, count each spike's length at the maximum plus about 2.5 minutes, and after a cache-heavy spike, expect the compute to keep a larger size for the cache for a while.
4. **Load-test the ramp, not just the plateau.** A load test that warms up for a minute before it starts measuring hides exactly the part your users feel.

The [Neon vs Supabase operational benchmarks](/posts/neon-vs-supabase-operational-benchmarks) cover the other half of sizing: what a manual resize costs in downtime on each platform. The [Neon vs Supabase comparison](/comparisons/neon-vs-supabase) has the wider picture, and the [Postgres production best practices chapter](/guides/introduction-to-postgres/10-production-best-practices) covers the pooling and monitoring that should sit in front of any compute, autoscaled or not.

## Run it yourself

The companion repo has every script, the raw result files and the summary. A full pass (`scripts/run-all.sh`) takes about 2.5 hours and a few dollars of compute. Everything in this post, the follow-up runs included, used about 21 CU-hours by Neon's own meter, about $4.70 at the Scale list price.

```terminal
{
  "title": "neon-autoscaler",
  "prompt": "$",
  "steps": [
    {
      "comment": "keys go in .secrets.env, never on the command line"
    },
    {
      "cmd": "cp .env.example .secrets.env && npm ci",
      "output": "added 14 packages"
    },
    {
      "cmd": "node scripts/01-create.mjs",
      "output": "project frosty-voice-17970792 in aws-eu-central-1, autoscaling compute ep-wild-dust-bgv6sdij"
    },
    {
      "cmd": "node scripts/02-load-data.mjs",
      "output": "rows 1-1000000 in 2.0 s\n...\nsize { heap: '2050 MB', idx: '343 MB' }\nbranch fixed-025: compute ep-cold-salad-bg79jk4u fixed 0.25 CU\nbranch fixed-4: compute ep-still-haze-bg7s8wqf fixed 4 CU"
    },
    {
      "cmd": "node scripts/03-spike.mjs --compute=auto --workload=hot --label=r5",
      "output": "at minimum after 31 s\nresults/spike-auto-hot-r5-2026-12-11T14-53-56-699Z.jsonl: spike p50 64.7 ms p99 101.4 ms, errors 0"
    },
    {
      "cmd": "node scripts/05-report.mjs",
      "output": "auto/hot {\"firstUpS\":{\"median\":8,\"min\":5,\"max\":9,\"n\":5},\"toPeakS\":{\"median\":14,\"min\":10,\"max\":23,\"n\":5}, ...}"
    },
    {
      "cmd": "node scripts/99-cleanup.mjs",
      "output": "deleted frosty-voice-17970792"
    }
  ]
}
```

To measure your own workload instead of ours, change the query in `scripts/03-spike.mjs` and point `.state/project.json` at a branch of your own data. Branch it rather than running against production: a branch shares the data pages, so it starts with your real table sizes, and its compute is separate from the one serving users.

## Summary

Neon's autoscaler did what it says, in numbers you can plan around:

- **Up:** the first step 5 to 9 seconds after a spike, a big one (0.25 to 2.75 CU), and 4 CU after 10 to 23 seconds, with no failed queries and no dropped connections.
- **What users feel:** about 10 seconds of the minimum size's latency per spike, then the maximum size's. Size the minimum for the latency you accept in those seconds.
- **Down:** about 100 seconds at full size after the load stops, then back to 0.25 CU after about 4 minutes. After a cache-heavy spike it keeps a larger size for the cache for longer.
- **Cache:** more CPU arrives in seconds; a working set bigger than the minimum size's cache takes about a minute more to warm. A minimum that holds your hot data avoids that wait.
- **Cost:** a 4-minute spike cost 0.43 CU-hours, 41% of it after the load ended. A spiky app on a 0.25 to 4 CU range costs a fraction of a fixed 4 CU compute.

The scripts, raw results and the summary are in [The-DevOps-Daily/neon-autoscaler](https://github.com/The-DevOps-Daily/neon-autoscaler). Run them against a branch of your own data before you pick a range: the numbers that matter are your spike's length, your working set and your p99 target, and an afternoon of measurement tells you all three.
