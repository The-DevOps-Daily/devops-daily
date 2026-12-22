---
title: 'Neon Read Replicas, Measured: Lag, Latency and Cost'
excerpt: 'We put a read replica next to a busy primary on Neon and measured it: replica lag from idle to 48 MB/s of WAL, read latency on both computes, heavy reports moved off the primary, scale to zero and wake, and what a read-heavy API costs with replicas or with one bigger primary.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2027-01-05'
publishedAt: '2027-01-05T07:07:00Z'
updatedAt: '2027-01-05T07:07:00Z'
readingTime: '16 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Neon
  - Postgres
  - Read Replicas
  - Performance
  - FinOps
  - Databases
trackCampaign: 'neon'
coverArt: blueprint
---

A read replica is the usual answer when a read-heavy API outgrows its database: send the reads somewhere else and let the primary handle writes. On Neon, a read replica is a second compute that reads the same storage as the primary, so adding one copies no data. That makes it cheap to try. It does not tell you how far behind the primary the replica runs, whether it helps when the primary is busy, or when it is cheaper than one bigger primary.

So we measured it. We loaded an API's data (100,000 customers, 2 million orders) into a Neon project in Frankfurt, added a read replica, and ran each experiment three to five times against both computes: replica lag under write loads from idle to 48 MB/s of WAL, read latency on each compute, heavy reports on the primary or on the replica, scale to zero and wake, and the time to add a replica. Every number comes from the [companion repo](https://github.com/The-DevOps-Daily/neon-read-replicas).

The short version: the replica was a few milliseconds behind the primary at every load we tried short of saturating the primary, it woke from zero in about 1.4 seconds with the primary's latest row already visible, and it kept answering while the primary was suspended. It costs the same per CU-hour as the primary, so we would add one to keep heavy reads away from the API, or to scale reads past the 16 CU autoscaling limit. We would not add one to save money on a small API.

## Key numbers

| Measure (median of 3 to 5 runs)                     |                 Result |
| --------------------------------------------------- | ---------------------: |
| Replica lag p99, 100 to 10,000 rows/s of writes     |          3.5 to 8.2 ms |
| Replica lag p99, primary saturated (48 MB/s of WAL) |                  20 ms |
| API read p99 on the server, warm replica vs primary |        0.24 vs 0.33 ms |
| Replica wake from zero to first answer              | 1.4 s, fresh in 5 of 5 |
| Add a replica to its first query                    |                  1.2 s |
| Reads/s one 1 CU compute served, server-side loop   |           about 15,500 |

## Prerequisites

- A Neon project on a paid plan to repeat our runs exactly: we set a 60-second scale-to-zero timeout, which the Free plan does not allow (its computes suspend after 5 minutes). The Free plan does allow read replicas, up to 3 per project.
- Node.js 20.19 or newer for the companion scripts.
- Basic Postgres: what WAL, a hot standby and an index scan are.

## How a Neon read replica gets its data

A Neon read replica is a read-only compute on the same branch as the primary, and it never holds its own copy of the database. Neon's [read replica docs](https://neon.com/docs/introduction/read-replicas) put it plainly: "Neon's read replicas do not replicate or duplicate data." Pages come from the pageservers that also serve the primary, and the safekeepers that make each commit durable also keep the replica current by sending it the WAL.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Primary", "sub": "commits a write", "icon": "cpu", "tone": "blue" },
    { "label": "Safekeepers", "sub": "make the WAL durable", "icon": "shield", "tone": "violet" },
    { "label": "Read replica", "sub": "receives and replays the WAL", "icon": "cpu", "tone": "green" },
    { "label": "Pageservers", "sub": "pages the replica's cache lacks", "icon": "database", "tone": "violet" },
    { "label": "API read", "sub": "row visible on the replica", "icon": "globe", "tone": "slate" }
  ]
}
```

Three things follow from that design, and each one is testable:

- The replica still has lag. It has to receive and replay the primary's WAL before a new row is visible, the same as a Postgres hot standby.
- Adding a replica should take about as long as starting a compute, because there is nothing to copy.
- A replica can scale to zero and come back without falling behind, because the WAL it missed is waiting in the safekeepers and the pages in the pageservers.

Our earlier [Neon vs Supabase operational benchmarks](/posts/neon-vs-supabase-operational-benchmarks) timed only the second point, and the [Neon vs Supabase comparison](/comparisons/neon-vs-supabase) covers how the two platforms differ beyond replicas. This post measures all three, plus what the replica does for read latency and cost.

## How we measured

```github
https://github.com/The-DevOps-Daily/neon-read-replicas
```

The setup is one Neon project on Lakebase Postgres 18 in `aws-eu-central-1`, with a primary and one read replica, both fixed at 1 CU so autoscaling could not move the numbers. The data is the read side of an order API: 100,000 customers and 2 million orders, 409 MB with indexes. The hot read is "a customer's 20 latest orders as JSON", an index scan on `(customer_id, created_at DESC)`.

Measuring lag in milliseconds needs a clock you can trust, and the client was in Bulgaria, about 31 ms from Frankfurt. So the lag probe runs inside the primary. It commits a heartbeat row, then asks the replica over a [dblink](https://www.postgresql.org/docs/current/dblink.html) connection, in a tight loop, until the row is visible:

```sql
CREATE OR REPLACE PROCEDURE probe(
  INOUT lag_ms float8 DEFAULT NULL, INOUT commit_ms float8 DEFAULT NULL,
  INOUT polls int DEFAULT NULL, INOUT last_poll_ms float8 DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE hid bigint; t0 timestamptz; t1 timestamptz; tp timestamptz; seen bool;
BEGIN
  t0 := clock_timestamp();
  INSERT INTO heartbeat DEFAULT VALUES RETURNING id INTO hid;
  COMMIT;                                   -- durable on the safekeepers
  t1 := clock_timestamp();
  commit_ms := extract(epoch FROM t1 - t0) * 1000;
  polls := 0;
  LOOP                                      -- ask the replica until the row is there
    polls := polls + 1;
    tp := clock_timestamp();
    SELECT x INTO seen FROM dblink('replica',
      format('SELECT EXISTS (SELECT 1 FROM heartbeat WHERE id = %s)', hid)) AS t (x bool);
    EXIT WHEN seen;
    IF clock_timestamp() - t1 > interval '30 seconds' THEN lag_ms := NULL; RETURN; END IF;
  END LOOP;
  last_poll_ms := extract(epoch FROM clock_timestamp() - tp) * 1000;
  lag_ms := extract(epoch FROM clock_timestamp() - t1) * 1000;
END $$;
```

Both timestamps come from the primary's clock, so no clock skew between computes enters the result. The number is an upper bound on the time from `COMMIT` returning to the row being visible: the row became visible before or during the last poll, a poll typically took about 2 ms, and on a busy primary the probe also waits for the primary's CPU. Every fifth probe also asked the replica for `pg_last_wal_replay_lsn()` to record how many bytes of WAL it still had to replay.

The rest of the method, in short:

- Write load is generated on the primary by a stored procedure that inserts into an event table at a set rate (100 or 10,000 rows per second) or as fast as it can ("unpaced"). The client's network cannot shape it.
- Read latency comes from 8 persistent connections running the hot read in a closed loop for 40 seconds, after warming each compute's cache. Every read records the client's time and the statement's own time on the server.
- Each run rotates the order of the levels and the targets, so neither compute always goes first.
- Five runs of lag and reads, five wake cycles, five replica adds, three capacity runs and three runs of the report experiment, all on 22 December 2026. Smoke runs and two attempts with cold caches are in `results/trial/` and are not counted.

## Median replica lag p99 stays under 10 ms until the primary saturates

At every write load short of saturating the primary, the replica showed a new row within a few milliseconds of the commit. The median was about 2 ms at idle, at 100 rows per second and at 10,000 rows per second. Since one poll takes about 2 ms, most rows were already visible on the first poll.

```chart
{
  "type": "bar",
  "title": "Replica lag on Neon by write load (ms, p50 with p99 marker)",
  "unit": "ms",
  "caption": "Median of 5 runs, 198 to 200 probes per run and level. Lag = COMMIT returned on the primary to row seen on the replica, an upper bound (a poll is about 2 ms). 1 CU primary and replica, aws-eu-central-1, December 2026.",
  "rows": [
    { "label": "idle", "value": 1.95, "tick": 4.34, "series": "p50 (tick: p99)" },
    { "label": "100 rows/s", "value": 2.4, "tick": 3.47, "series": "p50 (tick: p99)" },
    { "label": "10k rows/s, 4.6 MB/s WAL", "value": 2.11, "tick": 8.18, "series": "p50 (tick: p99)" },
    { "label": "unpaced, 48 MB/s WAL", "value": 6.57, "tick": 20.36, "series": "p50 (tick: p99)" }
  ]
}
```

| Write load                    |       WAL | lag p50 |       lag p99 (runs) | sampled WAL gap, max (median run) |
| ----------------------------- | --------: | ------: | -------------------: | --------------------------------: |
| idle                          |    near 0 | 1.95 ms |  4.3 ms (3.6 to 7.4) |                                 0 |
| 100 rows/s                    | 0.05 MB/s |  2.4 ms |  3.5 ms (2.8 to 5.8) |                            0.5 KB |
| 10,000 rows/s                 |  4.6 MB/s |  2.1 ms | 8.2 ms (6.1 to 11.6) |                             51 KB |
| unpaced, about 106,000 rows/s |   48 MB/s |  6.6 ms | 20 ms (16.5 to 22.7) |                            650 KB |

The unpaced load is an extreme: a single session inserting batches of 1,000 rows as fast as a 1 CU primary can commit them. Even there, no probe in 1,000 waited more than 57 ms, and the sampled WAL gap peaked at about 0.92 MB. The probe itself runs on that saturated primary, so the 6.6 ms may include the primary's own wait for CPU.

What this means for your API is narrower than "replicas are consistent". A user who writes and then reads within the same few milliseconds can still miss their own write on the replica. A follow-up request from a browser or a mobile app will usually take longer than that, though we did not measure it. A backend that writes and immediately reads in the same handler can, so route that read to the primary or check the LSN first:

```sql
-- On the primary, right after the write:
SELECT pg_current_wal_lsn();                 -- e.g. 0/3A2F1C8

-- On the replica, before the read that must see it:
SELECT pg_last_wal_replay_lsn() >= '0/3A2F1C8'::pg_lsn AS caught_up;
```

## A warm replica reads as fast as the primary, but it replays every write too

On a normal day, the replica and the primary served the hot read in the same time. With 100 rows per second of writes, the server's own time for a read was 0.16 to 0.17 ms at the median on both, and the p99 was a little lower on the replica.

The picture changed when the primary was saturated with writes, using the unpaced writer from the lag runs (it reached about 48 MB/s of WAL there; we did not record its rate during the read runs). Reads on the primary slowed at the tail, and reads on the replica slowed more:

| Target  | Condition            | server p50 |      server p99 (runs) | client p99 |
| ------- | -------------------- | ---------: | ---------------------: | ---------: |
| primary | steady, 100 rows/s   |    0.17 ms | 0.33 ms (0.31 to 0.38) |    38.8 ms |
| replica | steady, 100 rows/s   |    0.16 ms | 0.24 ms (0.23 to 0.25) |    37.3 ms |
| primary | busy, unpaced writer |    0.31 ms |    3.7 ms (3.5 to 4.0) |    40.5 ms |
| replica | busy, unpaced writer |    0.30 ms |    6.1 ms (5.7 to 6.8) |    44.4 ms |

That is the part of "offload reads to a replica" that is easy to miss. A replica takes read load off the primary, but it does not take write load off anything: it has to receive and process the primary's whole WAL stream, on its own CPU, while it serves your reads. The replica's p99 was worse than the primary's in all five busy runs. If your problem is a write-heavy primary, a replica does not hide it.

The client column is mostly the network: the client was about 31 ms away. An app in the same region would spend far less time on the network; we did not measure from one.

## Moving reports to the replica protects the API

This is the job a replica does well. We ran the hot read on the primary from 8 connections while two sessions looped a reporting query, a scan and aggregate of all 2 million orders that takes over a second. In one layout the reports ran on the primary too; in the other they ran on the replica.

```chart
{
  "type": "bar",
  "title": "API read on the primary, server p99 (ms)",
  "unit": "ms",
  "caption": "Median of 3 runs, 40 s each, 8 API connections plus 2 report sessions. Primary and replica fixed at 1 CU. Report = full scan and aggregate of 2M orders.",
  "rows": [
    { "label": "no reports", "value": 0.25, "series": "API p99" },
    { "label": "reports on the primary", "value": 1.92, "series": "API p99" },
    { "label": "reports on the replica", "value": 0.26, "series": "API p99" }
  ]
}
```

With the reports on the primary, the API's server p99 rose from 0.25 ms to 1.9 ms (1.8 to 2.1 across the three runs). With the reports on the replica, it stayed at 0.26 ms, nearly the same as with no reports at all. The reports ran faster too: a median of 1.19 seconds on the replica against 1.34 seconds on the primary, where they had to share the CPU with the API.

The numbers are small because the test is small: one 1 CU compute and two reports. The shape is what scales: reads that scan a lot compete with the API for the same CPU and cache, and on Neon a replica gives them their own without copying the data.

## Scale to zero: the replica wakes in 1.4 seconds and is current

We set the replica to suspend after 60 seconds idle and closed every connection to it. Neon reported it idle a median of 70 seconds after the last connection closed (68 to 88 across the five cycles). While it slept, the primary kept running and committed 50 new rows in one statement. Then one request woke the replica.

The first answer (connect plus one query) arrived in a median of 1.4 seconds (1.3 to 2.8 across the five cycles), and it already included the primary's latest row in all five. That matches what the docs promise, that a replica that scales to zero is "up to date with your primary read-write compute almost instantly" when it starts. Lag probes after the first 50 reads had a median of 2.2 ms, and the slowest of 100 took 17.5 ms, within the range we saw on a replica that never slept.

:::warning
A woken replica is current but its cache is cold. The first API read took 4.8 ms on the server, reads 2 to 10 about 1.5 ms, and reads 11 to 50 about 1.1 ms, against 0.16 ms on a warm replica. Pages the cache does not hold come from the pageservers, so reads stay slower until the cache fills. If the replica serves user-facing reads, set a suspend timeout longer than your quiet periods, or warm it with your hot queries after it wakes.
:::

We saw the same cold-cache effect by accident. Our first capacity run started soon after the wake test had suspended both computes, and with one session it served 3,054 to 3,586 reads per second, against about 16,000 with one session on a warm cache. We moved that run to `results/trial/` and added a warm-up to the script. Our autoscaler measurements found the same pattern after a scale-up: the compute is ready in seconds, the cache takes longer.

## The replica keeps serving while the primary sleeps

A replica on Neon does not need the primary to be running. We suspended the primary, then sent 20 reads to the replica, three times. All 60 reads succeeded with a normal client p50 of about 36 ms, and the primary stayed suspended in all three cycles: reading from the replica did not wake it.

A new connection and a first query woke the primary in a median of 1.4 seconds, and lag probes right after had a median of 2.3 ms. For an internal dashboard or a read-mostly app that writes rarely, this means the primary can scale to zero during quiet hours while reads keep working. If you are not sure what keeps your computes awake, see [what keeps a Neon compute awake](/posts/what-keeps-a-neon-compute-awake).

## Adding a replica takes about a second

Adding a read replica is one API call, and on our 409 MB database it was usable almost at once. The call answered in a median of 0.37 seconds, the first query succeeded 1.2 seconds after the call, and the first read of the primary's data 1.6 seconds after it. Neon's operations for the new compute finished within 2 seconds in all five runs, and each first read saw a row committed on the primary just before the call.

```terminal
{
  "title": "node scripts/05-add-replica.mjs 5 (first 3 of 5 runs)",
  "prompt": "$",
  "steps": [
    { "cmd": "node scripts/05-add-replica.mjs 5", "output": "{\"type\":\"add-replica\",\"run\":1,\"apiMs\":494,\"firstQueryMs\":1338,\"connectAttempts\":1,\"firstErrorKind\":null,\"sawPrimaryRowOnFirstRead\":true,\"firstDataMs\":1669,\"operationsDoneMs\":1940,\"deleteApiMs\":302,\"deleteOpsMs\":565}\n{\"type\":\"add-replica\",\"run\":2,\"apiMs\":375,\"firstQueryMs\":1249,\"connectAttempts\":1,\"firstErrorKind\":null,\"sawPrimaryRowOnFirstRead\":true,\"firstDataMs\":1565,\"operationsDoneMs\":1824,\"deleteApiMs\":326,\"deleteOpsMs\":587}\n{\"type\":\"add-replica\",\"run\":3,\"apiMs\":371,\"firstQueryMs\":797,\"connectAttempts\":1,\"firstErrorKind\":null,\"sawPrimaryRowOnFirstRead\":true,\"firstDataMs\":1149,\"operationsDoneMs\":1410,\"deleteApiMs\":320,\"deleteOpsMs\":1363}" }
  ]
}
```

The request is small. The replica takes the role and password of the primary, so its connection string differs only in the host:

```bash
curl -s -X POST "https://console.neon.tech/api/v2/projects/$PROJECT_ID/endpoints" \
  -H "Authorization: Bearer $NEON_API_KEY" -H "Content-Type: application/json" \
  -d '{"endpoint": {"branch_id": "'"$BRANCH_ID"'", "type": "read_only",
       "autoscaling_limit_min_cu": 1, "autoscaling_limit_max_cu": 1,
       "suspend_timeout_seconds": 300}}'
```

Deleting it answered in 0.3 seconds. The speed matters less for planned capacity than for incidents: when a heavy query is hurting the primary, you can have a replica to move it to within a couple of seconds, without a copy of the data to wait for.

## What a read-heavy API costs: replicas vs a bigger primary

A read replica costs the same as the primary: Neon bills it as a compute, in CU-hours while it runs, at $0.222 per CU-hour on Scale and $0.106 on Launch ([pricing](https://neon.com/pricing), read 22 December 2026). It adds no storage cost, because it reads the primary's storage. So "replica or bigger primary" is not a question of the price per CU. It comes down to how many CU-hours each layout runs.

We modelled a read-heavy API at three sizes. The model needs the reads per second a compute serves, and we measured two numbers on a 1 CU compute. A server-side loop of the hot read did about 15,500 reads per second with 1, 2 or 4 sessions, so 1 CU gave us one core's worth of reads. The read's median server time over the wire, 0.16 ms, would allow about 6,250 per second if the CPU did nothing else. That is not a measured throughput, but it includes the protocol work the loop skips, so we use it as the cautious sizing input and run each compute at 60% of it.

| Size   | peak reads/s | 1. bigger primary, fixed | 2. bigger primary, autoscaling | 3. primary + replicas, autoscaling |
| ------ | -----------: | -----------------------: | -----------------------------: | ---------------------------------: |
| small  |        2,000 |              $324 (2 CU) |                           $142 |                   $142 (1 replica) |
| medium |       20,000 |            $1,296 (8 CU) |                           $770 |                   $770 (1 replica) |
| large  |      100,000 |           $5,186 (32 CU) |                   not possible |                $3,140 (3 replicas) |

Monthly compute on Scale, from `scripts/08-cost.mjs`. The assumptions are constants at the top of the script: 12 hours a day at peak and 12 at a quarter of it, writes needing 0.5, 2 and 4 CU on the primary at the three sizes, and option 3 using the cheapest number of replicas. The model gives a replica no extra CPU for processing the primary's WAL, which the busy read runs suggest it may need on a write-heavy primary.

```chart
{
  "type": "bar",
  "title": "Monthly compute for a read-heavy API on Neon (Scale)",
  "unit": "$",
  "caption": "Modelled from list prices (neon.com/pricing, read 2026-12-22) and the measured reads/s per CU. 12 h peak, 12 h at 25%. Autoscaling cannot go above 16 CU, so the large API cannot use option 2.",
  "rows": [
    { "label": "small: fixed primary", "value": 324, "series": "bigger primary, fixed" },
    { "label": "small: autoscaling primary", "value": 142, "series": "bigger primary, autoscaling" },
    { "label": "small: primary + replica", "value": 142, "series": "primary + replicas" },
    { "label": "medium: fixed primary", "value": 1296, "series": "bigger primary, fixed" },
    { "label": "medium: autoscaling primary", "value": 770, "series": "bigger primary, autoscaling" },
    { "label": "medium: primary + replica", "value": 770, "series": "primary + replicas" },
    { "label": "large: fixed primary", "value": 5186, "series": "bigger primary, fixed" },
    { "label": "large: primary + 3 replicas", "value": 3140, "series": "primary + replicas" }
  ]
}
```

At the small and medium sizes, an autoscaling primary and a primary plus a replica cost the same here, to the dollar: the CU-hours are the same work split across two computes. With other inputs a replica can cost a little more, because each compute has its own minimum size. Either way, a replica is not a cost saving at these sizes. It is isolation for about the same money. The fixed primary costs 1.7 to 2.3 times as much, because it runs at peak size all night.

The large API is where the layouts part. It needs about 31 CU at peak, and Neon's autoscaling stops at 16 CU, so one primary has to be a fixed 32 CU compute running all month. A small autoscaling primary for writes plus three autoscaling replicas for reads costs about 40% less, because the replicas shrink at night. The saving comes from autoscaling; the replicas are what make autoscaling possible above 16 CU.

The capacity number moves the boundary. With the server-side loop's 16,311 reads per second per CU instead, the large API needs about 14 CU and fits one autoscaling primary ($1,661 a month). A primary plus one replica still comes out cheaper ($1,459), because an autoscaling compute's minimum can be at most 8 CU below its maximum, and two smaller computes can shrink further at night. At the small size the replica then costs more ($101 against $81). Both tables are in `results/cost.md`.

Two cautions on the model. Our reads per CU are for one indexed read on a warm cache with synthetic data; measure your own hot queries before you size anything. And the autoscaling columns assume the computes track the load closely, which the [autoscaler measurements](/posts/neon-autoscaler-measured) show takes seconds per step.

## What we would do

For a read-heavy API on Neon, we would start with one autoscaling primary and add a read replica when one of three things happens. Reports, exports or AI agents start running heavy queries next to the API, and you want them on their own compute; our [read-only agent post](/posts/neon-read-only-role-agent-probes) shows a replica also keeps an agent's long reads from holding locks on the primary. Reads need more than the 16 CU an autoscaling compute can reach. Or reads must keep working while the primary scales to zero, for a dashboard or a read-mostly tool.

We would not add a replica just to make reads faster on a primary that is not busy: a warm replica served the hot read in 0.16 ms at the median, against 0.17 ms on the primary. We would not add one to rescue a primary that is drowning in writes either, because the replica processes the same WAL stream and its tail latency was worse than the primary's.

When we do add one, we would route reads that must see their own write to the primary, or check `pg_last_wal_replay_lsn()` first. We would give a user-facing replica a suspend timeout longer than its quiet periods, because it wakes current but cold. And we would watch the replication delay graphs in the Neon Console, which show both bytes and seconds for a replica compute.

## What we did not check

- One region (`aws-eu-central-1`), one data size (409 MB) and 1 CU computes. Larger computes have more CPU for WAL and more cache; we did not measure how lag or read latency change with compute size.
- Write loads from a single session. Many concurrent writers can produce WAL differently; our unpaced load is one session's maximum on 1 CU.
- Lag is an upper bound with about 2 ms resolution, from inside the primary. We did not measure it from an app in the same region.
- Long queries on the replica that conflict with WAL replay (`max_standby_streaming_delay`, query cancellations). Our longest replica queries were reports of about 1.2 seconds.
- Several replicas on one branch, replicas on child branches, and connection pooling.
- Real data. Every customer has exactly 20 orders, so the hot read never trims a longer history, and the capacity loop reads customers in a fixed order.
- Neon's billing meter. Costs are list prices times modelled CU-hours, not invoices.

## Cleanup

`node scripts/99-cleanup.mjs --project` deletes every read replica in the demo project, then the project, and checks that no project with the demo's name is left. We ran it after the last run. Neon's compute-time counter for the project showed about 2.4 CU-hours for the whole session, including the smoke runs and the replicas we added and deleted: about $0.53 at the Scale list price.
