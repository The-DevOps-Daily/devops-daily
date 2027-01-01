---
title: 'Valkey 9.2 Forkless Save, Measured: Memory vs Latency'
excerpt: 'We ran Valkey 9.2 BGSAVE and replica full syncs with and without fork() on a 1 GB dataset under 20,000 writes per second. Forkless removed 566 MiB of copy-on-write memory and the 16 ms fork pause, but saves took 2.2 times as long, write p99 rose from 0.54 to 1.81 ms, and single writes to large lists waited up to 6.9 seconds.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-01'
publishedAt: '2027-01-01T15:00:00Z'
updatedAt: '2027-01-01T15:00:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Valkey
  - Redis
  - Memory
  - Replication
  - Performance
  - Benchmarks
---

Valkey 9.2 can take a snapshot without calling `fork()`. We turned it on for a 1 GB primary taking 20,000 writes per second, and the copy-on-write memory went away: the primary peaked at 978 MiB during BGSAVE instead of 1,541 MiB. The price was a save that took 17.2 seconds instead of 7.7, and a write p99 of 1.81 ms instead of 0.54 ms while it ran.

The surprise was large keys. With 8 connections writing to lists of 5,000 elements, the slowest write in a forkless BGSAVE waited 3.6 seconds (median of 3 runs); with fork, the slowest took 16 ms. Small string values never waited like that.

Our view: if your values are small and you size hosts at twice the data only so a snapshot cannot run them out of memory, forkless save is worth a staged rollout. If you write to large lists, hashes or sets from many connections, test it with your own key sizes first, because that is where it hurt.

## Key numbers

Medians of 5 runs per setting (3 for the lists), Valkey 9.2.2, one 4-vCPU server. Memory is the primary's process memory (cgroup `anon`). Unless noted: 9M keys, 962 MiB `used_memory`, 20,000 SET/s.

| What we measured                                                        | fork (default)    | forkless         |
| ----------------------------------------------------------------------- | ----------------- | ---------------- |
| Peak primary memory during BGSAVE                                       | 1,541 MiB         | 978 MiB          |
| BGSAVE duration                                                         | 7.7 s             | 17.2 s           |
| Write p99 (from schedule) / slowest write (send to reply)               | 0.54 ms / 17.2 ms | 1.81 ms / 4.6 ms |
| Full sync: time until the replica serves the data                       | 18.0 s            | 26.1 s           |
| Slowest single write during BGSAVE, 3,200 lists of 280 KB, 2,000 LSET/s | 16 ms             | 3.6 s            |

Everything below comes from the [valkey-forkless-save](https://github.com/The-DevOps-Daily/valkey-forkless-save) repo: the scripts, every run's INFO snapshots and server logs, and `results/summary.md`. Our earlier post on [whether Valkey is ready to replace Redis](/posts/is-valkey-ready-to-replace-redis-2026) covers the project itself; this one is only about snapshots.

## Why fork() costs memory in the first place

A classic BGSAVE forks the server. The child writes the snapshot from its frozen copy of memory while the parent keeps serving clients. Parent and child share pages until the parent writes to one; then the kernel copies that 4 KB page. That copy is **copy-on-write** memory, and on a busy primary it can approach the size of the dataset.

So teams size Redis and Valkey hosts at about twice the data, or set `maxmemory` well below the container limit. The `fork()` call itself also stops the main thread while the kernel copies the page tables, which you see as one slow moment for every client.

Valkey 9.2 (released 18 November 2026) adds **forkless save** and forkless full sync. The server walks the keyspace itself and hands keys to a background thread that writes them out. There is no child process sharing pages with the parent, so memory stays near the dataset size.

For BGSAVE the result still has to be a point-in-time snapshot. If a client writes a key that has not been saved yet, Valkey saves that key first and then applies the write. The [forkless docs](https://valkey.io/topics/forkless/) say strings up to 512 bytes are generally not affected, and that writes to larger keys can wait, longer the bigger the key.

```diagram
{
  "type": "sequence",
  "title": "A write during a forkless BGSAVE",
  "actors": [
    { "id": "client", "label": "Client", "tone": "slate" },
    { "id": "main", "label": "Valkey main thread", "tone": "blue" },
    { "id": "bg", "label": "Background save thread", "tone": "violet" }
  ],
  "messages": [
    { "from": "main", "to": "bg", "label": "queue keys to save" },
    { "from": "bg", "to": "bg", "label": "write keys to the RDB file" },
    { "from": "client", "to": "main", "label": "LSET list:7 (not saved yet)" },
    { "from": "main", "to": "bg", "label": "save list:7 first" },
    { "from": "bg", "to": "main", "label": "list:7 saved", "kind": "return" },
    { "from": "main", "to": "client", "label": "OK", "kind": "return", "duration": "up to 6.9 s" }
  ]
}
```

It is off by default. Two settings turn it on. The first goes in `valkey.conf` and only takes effect at startup; it adds 4 bytes of metadata per key:

```text
forkless-infrastructure-enabled yes
```

The second can change at runtime. After a BGSAVE, `INFO` tells you which method ran; for a full sync, the primary logs `method: forkless` or `method: fork` on the `Starting BGSAVE for SYNC` line:

```bash
valkey-cli CONFIG SET forkless-policy prefer-forkless   # default: require-fork
valkey-cli INFO persistence | grep -E 'rdb_last_bgsave_type|forkless'
```

The policy is a preference. Valkey falls back to `fork()` when a loaded module does not support forkless operation, during atomic slot migration, or for a full sync when the replica is older than 9.2 or replication compression is on at both ends. AOF rewrite always forks.

## How we tested

We ran everything on a throwaway DigitalOcean c-4 droplet (4 dedicated vCPUs, 8 GB, Ubuntu 24.04, kernel 6.8) with the `valkey/valkey:9.2.2` image pinned by digest. The primary had cores 0-1 and a 5 GB limit, the replica core 2, the load generator core 3.

- Datasets, built once from a seed and loaded from RDB for every run: 9M string keys with 64-byte values (962 MiB `used_memory`), and the same 0.90 GB as 3,200, 320 or 32 lists of 5,000, 50,000 or 500,000 elements.
- Load: an open-loop Go client at a fixed rate, 20,000 SET/s over 16 connections for the strings and 2,000 LSET/s over 8 connections for the lists, to random keys. Latency counts from each request's scheduled send time, so a stall counts against every request that should have gone out during it.
- Each run: fresh primary, 8 s of load, then `BGSAVE` or `REPLICAOF` from an empty replica, polled every 20 ms, then 5 s more. Fork and forkless alternated, order flipped every repetition.
- Memory: the primary container's cgroup `anon` bytes, which include the forked child's copied pages but not the page cache from writing the file.
- Checks: `valkey-check-rdb` on every snapshot, `DEBUG DIGEST` of primary and replica after every sync, and the method actually used, from `rdb_last_bgsave_type` and the server log. The summary script refuses to run if any of these fail.

Apart from the forkless pair, both modes ran the same settings: automatic `save` points off, `appendonly no`, `enable-debug-command local` for `DEBUG DIGEST`, and `repl-diskless-sync-delay 0`, because the default 5 s delay would have added 5 s to every sync. The host had `vm.overcommit_memory=1`, as Valkey recommends for fork saves.

### A client bug we fixed before the real runs

Our first load generator used Go's `time.Sleep` between requests. In trial runs, which we did not keep, it overslept sub-millisecond waits by about half a millisecond, and that delay showed up in every latency we measured from the schedule. Switching to `nanosleep(2)` with one Go scheduler slot per connection fixed it. In the recorded runs, the baseline p50 is 0.12 ms from the schedule and about 0.06 ms from send to reply, so the client adds about 60 µs.

## Memory: the copy-on-write growth disappears

With fork, the primary's memory climbed steadily through the save as the 20,000 writes per second dirtied pages, and dropped back when the child exited. With forkless, it barely moved.

```chart
{
  "type": "line",
  "title": "Primary memory during one BGSAVE",
  "unit": " MiB",
  "precision": 0,
  "summary": "With fork, memory rose from 975 to about 1,560 MiB during the save; forkless stayed between 975 and 978 MiB.",
  "method": "Repetition 1 of 5, 9M keys, 20,000 SET/s. Cgroup anon bytes of the primary container, sampled every 20 ms; each point is the highest sample in the 250 ms after that second. Seconds from the BGSAVE command.",
  "source": { "label": "Run files", "url": "https://github.com/The-DevOps-Daily/valkey-forkless-save/tree/main/results/runs" },
  "x": ["-2", "-1", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20"],
  "series": [
    { "name": "fork", "data": [974.8, 974.8, 1012.3, 1138.1, 1233.1, 1311.4, 1374.8, 1430.2, 1479.2, 1522.4, 1561.2, 974.8, 974.8, 974.8, 974.8, 974.8, null, null, null, null, null, null, null] },
    { "name": "forkless", "data": [974.8, 974.8, 975.5, 975.7, 976.0, 976.6, 976.6, 976.6, 976.8, 976.9, 977.9, 977.9, 977.9, 977.9, 977.9, 977.9, 977.9, 977.9, 977.9, 977.7, 977.7, 977.7, 975.6] }
  ],
  "annotations": [
    { "x": "0", "label": "BGSAVE" },
    { "x": "8", "label": "fork save done (8.4 s)" },
    { "x": "17", "label": "forkless save done (17.2 s)" }
  ]
}
```

Across 5 runs, fork added a median 566 MiB (532 to 620) during BGSAVE and 610 MiB during a full sync. Valkey's own `rdb_last_cow_size` reported the same 566 MiB as our cgroup reading, so the two measurements agree. Forkless added 3 MiB during BGSAVE and 20 MiB over a whole full sync, until the replica had loaded the data.

The 4 bytes per key that `forkless-infrastructure-enabled` costs did not show up. `used_memory` after loading the 9M keys was 962.2 MiB with the flag on and off, most likely because the extra bytes fit into allocator size classes the keys already used. Your key sizes may land differently, so check `used_memory` before and after.

How much fork costs depends on your write rate. At 2,000 LSET/s on the list datasets, fork added only about 91 MiB, because far fewer pages were touched before the save ended. If your primary runs in a container with a hard memory limit, that growth is what gets it killed; our post on [cgroup memory.high vs memory.max](/posts/cgroup-v2-memory-high-vs-memory-max-measured) shows how fast `memory.max` kills a process that crosses it.

## Latency: no fork pause, but a slower median for the whole save

With fork, writes during the save stayed close to their baseline (p99 0.54 ms against 0.31 ms before the save), apart from one burst. The `fork()` call took 15.9 ms (`latest_fork_usec`, median), and the slowest single write in every fork run, 14 to 18 ms from send to reply, landed in the first second. The burst made 0.1 to 0.2% of the writes in each run take over 10 ms, so fork has the worse p99.9 (12.5 ms against 2.3 ms) and the worse maximum below.

With forkless, there was no pause, but the whole distribution moved up for as long as the save ran: p50 went from 0.13 to 0.62 ms and p99 from 0.54 to 1.81 ms. The slowest write took 4.6 ms from send to reply.

```chart
{
  "type": "interval",
  "title": "Write latency while the save or sync ran",
  "unit": "ms",
  "log": true,
  "summary": "Forkless had a higher p50, p95 and p99 than fork, and a lower maximum.",
  "method": "9M keys, 20,000 SET/s over 16 connections, open loop. Per-request latency from the scheduled send time, for writes scheduled between the command and the end of the primary's part. Each value is the median of that percentile across 5 runs; n is the median write count per run.",
  "source": { "label": "results/summary.json", "url": "https://github.com/The-DevOps-Daily/valkey-forkless-save/blob/main/results/summary.json" },
  "rows": [
    { "label": "BGSAVE, fork", "n": 154817, "p50": 0.13, "p95": 0.22, "p99": 0.54, "max": 17.2 },
    { "label": "BGSAVE, forkless", "n": 344324, "p50": 0.62, "p95": 1.61, "p99": 1.81, "max": 8.6 },
    { "label": "Full sync, fork", "n": 170935, "p50": 0.13, "p95": 0.35, "p99": 0.85, "max": 17.8 },
    { "label": "Full sync, forkless", "n": 331663, "p50": 0.73, "p95": 1.69, "p99": 2.11, "max": 6.6 }
  ]
}
```

One forkless BGSAVE run and one forkless sync run had short spikes to 44 and 56 ms from the schedule, which lifted their p99 to 7.6 and 27.3 ms. In both, every reply came within 8.2 ms of its send, so the delay was in our client sending late. We do not know why it fell behind there; it shares a core with the test driver.

### Saves and syncs took longer

Forkless BGSAVE took 17.2 s (16.2 to 18.1) against 7.7 s (7.0 to 9.3) with fork, 2.2 times as long. The forkless save runs inside the server process that is also serving 20,000 writes per second, while the fork child is a separate process that can run on the second core.

For a full sync, the primary's part took 16.6 s instead of 8.5 s, and the replica was loaded and serving after 26.1 s instead of 18.0 s. The replica's own load of the RDB took 9.1 s after a fork sync and 9.6 s after a forkless one (medians, from its log). The sync latency numbers above cover the primary's part only.

Every snapshot passed `valkey-check-rdb`, which checks the file's structure, not that it holds the right point-in-time data. Every replica's `DEBUG DIGEST` matched the primary's after the writes made during the sync, which does check the data.

## Large keys: where forkless hurt

Lists were the test that changed our recommendation. We built the same 0.90 GB three ways and sent 2,000 LSET/s to random lists over 8 connections during BGSAVE.

| Dataset (0.90 GB each, median of 3 runs)   | Slowest write, fork | Slowest write, forkless | Forkless writes over 50 ms, send to reply |
| ------------------------------------------ | ------------------- | ----------------------- | ----------------------------------------- |
| 3,200 lists x 5,000 elements (280 KB each) | 16.0 ms             | 3,625 ms                | 26 of 15,101                              |
| 320 lists x 50,000 elements (2.8 MB each)  | 15.5 ms             | 4,789 ms                | 90 of 15,131                              |
| 32 lists x 500,000 elements (28 MB each)   | 15.7 ms             | 6,583 ms                | 35 of 15,008                              |

Counted from send to reply, fewer than 1% of writes took over 50 ms, in line with the Valkey team's own description of their test. Counted from when the write was scheduled, 92 to 100% did, because a connection stuck for seconds holds up everything queued behind it. Our client fell seconds behind, and the p99 from the schedule was 5.3 to 7.1 s. Under fork, the same load had a p99 of 0.6 ms.

The save itself was not slower: 7.5 to 7.6 s forkless and 7.7 to 7.9 s fork for the lists. The cost was all in the waiting.

### The wait grows with the number of writers

To check that our Go client was not causing this, we wrote a second, simpler probe in Python: N connections sending LSET back to back during a forkless BGSAVE of the 3,200-list dataset, nothing else running, timing each command from send to reply. It reproduced the long waits, and the longest ones only appeared with more connections writing at once.

```chart
{
  "type": "dots",
  "title": "Slowest single write during one BGSAVE, 3,200 lists of 280 KB",
  "unit": "ms",
  "log": true,
  "showCount": true,
  "summary": "With 1 or 2 writers the slowest forkless write took 186 to 321 ms; with 4 or 8 writers it took 1 to 6.6 seconds; fork and small strings stayed under 8 ms.",
  "method": "Closed loop: each connection sends its next write when the previous one returns; time from send to reply. Writers start after BGSAVE returns, so the fork dots do not include the fork pause. Forkless unless the label says fork. One dot per BGSAVE, 3 per setting.",
  "source": { "label": "Probe results", "url": "https://github.com/The-DevOps-Daily/valkey-forkless-save/tree/main/results/probe" },
  "series": [
    { "name": "1 writer", "samples": [198.5, 202.4, 186.1] },
    { "name": "2 writers", "samples": [321.0, 285.8, 314.4] },
    { "name": "4 writers", "samples": [1031.0, 2171.7, 4047.3] },
    { "name": "8 writers", "samples": [6631.3, 3622.5, 6168.3] },
    { "name": "8 writers, fork", "samples": [5.0, 6.5, 6.4] },
    { "name": "8 writers, 64-byte strings", "samples": [7.0, 5.8, 6.1] }
  ]
}
```

With one writer, the slowest write took about 200 ms, a few times the 75 ms worst case the Valkey team reported for a full sync with large lists. With 4 or more writers, single writes waited 1 to 6.6 s. The save got through 3,200 lists in 7.5 s, about 2.3 ms per list on average, so these waits are far longer than the average time spent on one key. We have not found the cause, and more writers also means more writes per second, so we cannot say which of the two matters.

Writers also got through far fewer writes. Eight closed-loop writers managed about 2,400 LSET/s during a forkless save, against about 14,600 during a fork save.

A full sync was milder than BGSAVE. With the same 3,200 lists and 2,000 LSET/s, the slowest single write took 402 to 436 ms in 3 forkless syncs, against 15 to 16 ms with fork. The Valkey post explains the difference: a sync sends the current data plus the writes made during it, so a write only waits if its key is being sent at that moment.

## How our numbers compare with the Valkey blog

The Valkey team's [forkless save and full sync post](https://valkey.io/blog/forkless-save-and-full-sync/) (16 December 2026) measured a full sync of 6 GB and 50 million keys on a development build from before the 9.2 release. It does not say what hardware they used.

| Full sync                                   | Valkey blog, 6 GB | Ours, 962 MiB             |
| ------------------------------------------- | ----------------- | ------------------------- |
| Peak memory, fork vs forkless               | 12.4 vs 6.3 GB    | 1,584 vs 995 MiB          |
| Write p99 during the sync, fork vs forkless | 2.7 vs 4.2 ms     | 0.85 vs 2.11 ms           |
| Time to complete, fork vs forkless          | 120 vs 147 s      | 18.0 vs 26.1 s            |
| Slowest write with large lists, forkless    | about 75 ms       | 402 to 436 ms (8 writers) |

The direction matches on every row. Our latency and duration penalties are larger: p99 2.5 times fork's instead of 1.6, and the sync 45% slower instead of 23%. We cannot say why; their hardware and write rate are not published, and our replica and load generator shared the box with the primary. Their fork peak was about twice the forkless peak; ours was 1.6 times, so our writes dirtied a smaller share of pages before the save ended.

AWS [announced Valkey 9.2 for ElastiCache](https://aws.amazon.com/blogs/database/announcing-valkey-9-2-for-amazon-elasticache/) on 16 December 2026. The announcement covers hot key detection, Valkey Search 1.3, new conditional commands and lower memory for sorted sets. It does not mention forkless saves, so do not assume you can turn them on there yet.

## What we would do

On a self-managed primary with small values, we would roll forkless out in stages: one replica or one low-risk primary first, then the rest. In our runs it traded about 1.3 ms of p99 during a save for avoiding a 58% increase in the primary's process memory, and it removed the fork pause. We would keep the memory headroom until the new setting has run through real saves, syncs and failovers, because AOF rewrite and any fallback still fork.

Before turning it on, we would check three things. First, look for large collections that take frequent writes from many connections: those are where single writes waited seconds in our tests. Second, confirm the save window can be more than twice as long; on a busy primary with `save` points, a longer BGSAVE means more data at risk between snapshots. Third, read the open issues: on 23 December 2026, 19 open issues in the Valkey repo had "forkless" in the title, including [hashes dropped from a forkless RDB under active field expiry](https://github.com/valkey-io/valkey/issues/5605) and [a replica that stops reading freezing the primary](https://github.com/valkey-io/valkey/issues/5328).

The policy is a runtime switch once the startup flag is on, so rolling back does not need a restart. The startup flag cost us no measurable memory, so enabling it at a planned restart keeps the option open. Watch `rdb_last_bgsave_type` and the sync log line to confirm which method ran. If you are still choosing between engines, the [Valkey vs Redis comparison](/comparisons/valkey-vs-redis) covers the rest.

## What we did not check

- One server size, one dataset size (about 1 GB) and one load per dataset. Valkey's own test was 6 GB; we kept to 1 GB so every run fit on one 8 GB box with the replica.
- The replica and load generator ran on the same host as the primary, on separate cores. A replica on another host would not compete for disk or memory bandwidth.
- Hashes, sets and sorted sets. We tested large keys only with lists and LSET.
- AOF rewrite (still forks), TLS, replication compression, modules and cluster mode.
- A save with no write load. Our forkless BGSAVE took 2.2 times as long under 20,000 writes per second; on an idle primary the gap may be smaller.
- A control with `forkless-infrastructure-enabled yes` and `require-fork`, which would separate the cost of the flag from the cost of the forkless save. `used_memory` was the same either way, but we did not check latency.
- Memory pressure. Neither mode came near its 5 GB container limit.
- The cause of the multi-second waits with several writers. We have measured it, reproduced it with two different clients, and not reported it upstream yet.

## Run it yourself

The repo runs on any Ubuntu 24.04 x86_64 host with 4 vCPUs and 8 GB of RAM. You need:

- root on a host you can throw away (the scripts install Docker and Go),
- at least 9 GB of free disk under `/srv/vk` (each run needs 4 GB free on top of the 3.4 GB of datasets and the latency files),
- about 50 minutes for the full set of runs.

```github
https://github.com/The-DevOps-Daily/valkey-forkless-save
```

```bash
./scripts/setup.sh            # Docker, Go, pinned valkey/valkey:9.2.2, builds the load generator
./scripts/run_all.sh          # datasets, 44 runs and 18 probes
python3 scripts/summarize.py  # results/summary.md
```

Everything binds to 127.0.0.1. To test your own key shapes, add a dataset to `config.json`, build it with `scripts/build_datasets.py <dataset>`, and run `python3 scripts/probe_wait.py <dataset> forkless 8`: it prints the slowest write it saw during one forkless BGSAVE.
