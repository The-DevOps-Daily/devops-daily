---
title: 'Best Serverless Postgres in 2027: Cold Starts, Measured'
excerpt: 'Serverless Postgres means scale to zero, wake on connect, autoscaling, branching and pooling, and only one of eight options does all five on a free plan. We timed the first query after 7 idle minutes, 22 times each: a Neon compute that had scaled to zero answered in a median of 0.98 seconds, against 0.31 when awake, and always-on Supabase and Prisma Postgres in about 0.30. Prices from each official page, read on 23 December 2026.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2027-01-12'
publishedAt: '2027-01-12T07:07:00Z'
updatedAt: '2027-01-12T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Neon
  - Postgres
  - Serverless
  - Databases
  - Supabase
  - Cloudflare
  - FinOps
trackCampaign: 'neon'
---

"Serverless Postgres" means something different on each pricing page. For some it means the compute stops when nobody uses it, for others that you pay per query or never pick an instance size. The difference shows up in two places: the bill for the hours nobody uses the app, and the wait on the first request after them.

We read the current plans of seven databases and one connection layer, and measured what the pricing pages cover in one line: the first query after a database has been left alone. Every 7 minutes for about 3 hours, we opened a new connection to Neon over four access paths, to Supabase and to Prisma Postgres, all on free plans, 22 times each.

The short version: a Neon compute that had scaled to zero answered the first query on a new connection in a median of **0.98 seconds**, with a p95 of 3.56 seconds. The same query on an awake compute took 0.31 seconds, so waking up added about 0.66 seconds at the median. Supabase and Prisma Postgres never sleep, and answered in 0.30 and 0.34 seconds. Through Cloudflare Hyperdrive, a Worker reached a woken Neon compute in 0.72 seconds and an awake one in 0.09.

Our pick is **Neon** (its database is Lakebase Postgres). It is the only database here that scales compute to zero by itself, wakes on the next connection without a restore step, autoscales, branches with data and has a free plan you can run an app on. The price of that is the wake-up on the first request after a quiet spell, and for most apps it is a good trade: an idle month costs nothing, and you never resize. If your database is busy every hour of the day, a fixed always-on server is cheaper, and we show where that line is.

## Key numbers

| Measured (22 runs each, 7 idle minutes before each)           | Median | p95    |
| ------------------------------------------------------------- | ------ | ------ |
| Neon, first query after scale to zero, direct TCP             | 0.98 s | 3.56 s |
| Neon, same query on an awake compute, new connection          | 0.31 s | 0.36 s |
| Neon serverless driver over HTTP, after scale to zero         | 0.88 s | 4.81 s |
| Neon through Hyperdrive, inside a Worker, after scale to zero | 0.72 s | 1.52 s |
| Supabase Free, session pooler (never scales to zero)          | 0.30 s | 0.35 s |
| Prisma Postgres Free, direct (no compute to wake)             | 0.34 s | 0.40 s |

Every time is a new connection (TLS and Postgres startup included) plus one `count(*)` over 10,000 rows, from a client about 45 ms of round trip from each region. With 22 samples, the p95 is the second-highest value.

## Prerequisites

- A Postgres app that is idle for part of the day, or many small databases (previews, tenants, side projects)
- To repeat the measurements: Node.js 20.19 or newer, a Neon API key, and optionally a Supabase access token and a Cloudflare account on the Workers Free plan

## What "serverless Postgres" means in 2027

For your bill and your users, a serverless database does five things: it stops the compute when nobody uses it, starts it again on the next connection, follows the load without a resize, makes cheap copies, and lets short-lived clients connect without exhausting it. A free plan is the sixth mark, because most apps start idle.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Scale to zero", "sub": "no compute bill when idle", "icon": "activity", "tone": "green" },
    { "label": "Wake on connect", "sub": "no manual restore", "icon": "rocket", "tone": "blue" },
    { "label": "Autoscaling", "sub": "no resize, no downtime", "icon": "cpu", "tone": "violet" },
    { "label": "Branching", "sub": "copies with data", "icon": "branch", "tone": "amber" },
    { "label": "Pooling or HTTP", "sub": "for functions and edge", "icon": "net", "tone": "slate" }
  ]
}
```

Here is how the options stack up on those six marks, from each provider's pricing page and docs, read on 23 December 2026:

| Option (checked 23 Dec 2026) | Scale to zero                      | Wakes on connect      | Autoscaling            | Branches with data     | Pooler or HTTP           | Free plan               |
| ---------------------------- | ---------------------------------- | --------------------- | ---------------------- | ---------------------- | ------------------------ | ----------------------- |
| **Neon**                     | ● after 5 min (paid: configurable) | ● measured below      | ● 0.25 CU and up       | ● copy-on-write        | ● PgBouncer, HTTP driver | ● 100 projects          |
| Prisma Postgres              | ◐ no compute meter                 | ● no cold start       | ◐ automatic, no limits | ○ no branching         | ● PgBouncer, HTTP driver | ● 200,000 operations    |
| Aurora Serverless v2         | ● 0 ACU after 5 min to 1 day       | ◐ about 15 s (docs)   | ● 0.5 ACU steps        | ◐ copy-on-write clones | ◐ RDS Proxy blocks pause | ○ credits only          |
| Supabase                     | ○ Free pauses after a week         | ○ manual resume       | ○ fixed sizes          | ◐ Pro, no data default | ● Supavisor, Data API    | ● 2 projects, 500 MB    |
| Xata                         | ● after 30 min                     | ● on a direct connect | ○ not documented       | ● copy-on-write        | ● PgBouncer, HTTP proxy  | ○ trial                 |
| Nile                         | ○ never pauses                     | n/a, always on        | ○ not documented       | ○ not checked          | ● built-in pooler        | ● 1 GB                  |
| PlanetScale Postgres         | ○ always on                        | n/a, always on        | ○ fixed sizes          | ◐ a cluster per branch | ● PgBouncer              | ○ from $5 a month       |
| Cloudflare Hyperdrive        | n/a                                | n/a                   | n/a                    | n/a                    | ● pooling for Workers    | ● 100,000 queries a day |

● yes, ◐ partly, ○ no. Hyperdrive is a connection layer for Cloudflare Workers, not a database, so it only has the last mark; we tested it in front of Neon.

## Measured: the first query after 7 idle minutes

Neon wakes a compute on the next connection, so a cold start is a slower first query, not an error. We wanted its size next to databases that never sleep.

How we measured:

- Neon: one project in AWS Frankfurt (`aws-eu-central-1`, Postgres 18) with the Free plan's compute settings (0.25 to 2 CU, scale to zero after 5 minutes), in an organization on a paid plan. One branch and compute per access path, so one path never woke another.
- Supabase: a new project in an organization on the Free plan, in `eu-central-1`, through the Supavisor pooler. The Free plan's direct connection is IPv6 only, and our client has no IPv6 route, like many serverless platforms.
- Prisma Postgres: two databases from `npx create-db` in `eu-central-1`, one for the direct and one for the pooled connection string.
- Each cycle left everything alone for 7 minutes, checked through the Neon API that every Neon compute was `idle`, then opened a new connection to each target in a shuffled order and ran one query. A second new connection right after gave the awake number. 22 cycles, 23 December 2026, about 06:00 to 08:45 UTC.

Every one of the 22 Neon samples per path started from a compute the API reported as idle, and no target returned an error.

```chart
{
  "type": "dots",
  "title": "First query on a new connection after 7 idle minutes",
  "unit": "ms",
  "displayUnit": "s",
  "log": true,
  "showCount": true,
  "caption": "Neon rows started from a compute that had scaled to zero. Supabase and Prisma Postgres do not scale to zero, so their rows are an always-on database after the same wait. Supabase through the session pooler; Prisma Postgres direct.",
  "method": "22 cycles of 7 idle minutes; each sample is a new TLS connection plus SELECT count(*) over 10,000 rows, from a client about 45 ms of round trip from eu-central-1. 23 December 2026.",
  "source": { "label": "neon-cold-start-compared", "url": "https://github.com/The-DevOps-Daily/neon-cold-start-compared" },
  "series": [
    { "name": "Neon, after scale to zero", "samples": [936, 961, 4933, 3162, 965, 903, 961, 2192, 940, 1418, 964, 3560, 1373, 1465, 884, 1750, 981, 1430, 938, 3007, 978, 886], "color": "#10b981" },
    { "name": "Neon, awake", "samples": [341, 360, 316, 286, 305, 275, 313, 353, 300, 332, 310, 391, 347, 351, 276, 325, 314, 270, 310, 351, 273, 281], "color": "#94a3b8" },
    { "name": "Supabase Free", "samples": [435, 341, 276, 292, 301, 281, 269, 291, 329, 314, 311, 264, 302, 298, 301, 300, 274, 316, 306, 348, 323, 285] },
    { "name": "Prisma Postgres Free", "samples": [305, 360, 331, 330, 333, 327, 336, 2338, 339, 389, 338, 372, 308, 402, 324, 335, 399, 358, 362, 322, 350, 369] }
  ]
}
```

After 7 idle minutes, a Neon compute that had scaled to zero answered in a median of 0.98 seconds. The same query on a new connection to the awake compute took 0.31 seconds, so the wake added about 0.66 seconds at the median. Just over half of the wakes took 0.9 to 1.0 seconds. The rest took 1.4 to 4.9 seconds, spread over the whole run rather than one bad window, so plan for the p95 of 3.6 seconds as well as the median. The slowest first queries were the ones with the slowest compute starts in Neon's operation log, up to 2.9 seconds.

Supabase and Prisma Postgres do not scale to zero, so the 7 minutes changed little for them: 0.30 and 0.34 seconds, within about a tenth of a second of their awake numbers. Once awake, the three are close. A new connection costs several round trips for TCP, TLS and the Postgres startup, about 0.25 to 0.3 seconds from our client, and a query on an open connection took one round trip on all of them (33 ms on Neon).

So the price of scaling to zero is a slower first request after a quiet spell, and nothing after it. Neon's pricing page says a compute restarts "typically within a few hundred milliseconds", and its operation log agrees: the median `start_compute` took 0.46 seconds on the direct-path branch. The rest of the first query is the connection itself and a cache that starts empty.

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "app", "label": "Your app", "tone": "slate" },
    { "id": "proxy", "label": "Neon proxy", "tone": "blue" },
    { "id": "compute", "label": "Compute", "sub": "scaled to zero", "tone": "green" }
  ],
  "messages": [
    { "from": "app", "to": "proxy", "label": "TLS connect, startup" },
    { "from": "proxy", "to": "compute", "label": "start compute", "duration": "median 0.46 s" },
    { "from": "compute", "to": "proxy", "label": "ready", "kind": "return" },
    { "from": "app", "to": "compute", "label": "first query", "duration": "cold cache" },
    { "from": "compute", "to": "app", "label": "result", "kind": "return", "duration": "0.98 s in total" }
  ]
}
```

## Which Neon connection path wakes fastest

The connection path changes the awake number a lot and the cold number much less. Waking the compute is the same work whichever way the request arrives.

```chart
{
  "type": "interval",
  "title": "Neon: first query by connection path, after scale to zero and awake",
  "unit": "ms",
  "displayUnit": "ms",
  "log": true,
  "caption": "Direct, pooled and HTTP were measured from the client; the awake HTTP request reused the HTTPS connection of the cold one. The Worker rows are timed inside a Cloudflare Worker, from opening the client to the first result, so they leave out the trip to the Worker.",
  "method": "22 samples per row: a new connection (or one HTTP request) and SELECT count(*) over 10,000 rows. Each path had its own Neon branch and compute (0.25 to 2 CU, aws-eu-central-1).",
  "source": { "label": "results/summary.json", "url": "https://github.com/The-DevOps-Daily/neon-cold-start-compared/blob/main/results/summary.json" },
  "rows": [
    { "label": "Direct TCP, after scale to zero", "n": 22, "p50": 978, "p95": 3560, "min": 884, "max": 4933 },
    { "label": "Direct TCP, awake", "n": 22, "p50": 313, "p95": 360, "min": 270, "max": 391 },
    { "label": "Pooled (PgBouncer), after scale to zero", "n": 22, "p50": 1051, "p95": 1952, "min": 877, "max": 2019 },
    { "label": "Pooled (PgBouncer), awake", "n": 22, "p50": 308, "p95": 372, "min": 267, "max": 373 },
    { "label": "HTTP driver, after scale to zero", "n": 22, "p50": 879, "p95": 4805, "min": 731, "max": 4825 },
    { "label": "HTTP driver, awake", "n": 22, "p50": 38, "p95": 44, "min": 34, "max": 60 },
    { "label": "Worker via Hyperdrive, after scale to zero", "n": 22, "p50": 716, "p95": 1516, "min": 659, "max": 3115 },
    { "label": "Worker via Hyperdrive, awake", "n": 22, "p50": 91, "p95": 103, "min": 54, "max": 112 },
    { "label": "Worker direct to Neon, after scale to zero", "n": 22, "p50": 935, "p95": 2894, "min": 851, "max": 4934 },
    { "label": "Worker direct to Neon, awake", "n": 22, "p50": 260, "p95": 301, "min": 238, "max": 332 }
  ]
}
```

Woken from zero, every path landed within a few hundred milliseconds of the others at the median. Awake, they spread out by a factor of ten, and that is the number your users see most of the time.

The serverless driver over HTTP was the fastest from the client once the compute was up: 38 ms for a query. Our awake request reused the HTTPS connection the cold one had opened, as a warm function instance would, while node-postgres pays for a new TCP, TLS and Postgres handshake on every connection (313 ms direct, 308 ms through PgBouncer). For functions that send a query or two per call, use the HTTP driver; we explained why a connection per request hurts in [serverless killed your connection pool](/posts/serverless-killed-your-connection-pool). The pooled string matters when many clients connect at once, not for the latency of one.

The two Worker rows are timed inside the Worker, so compare them with each other, not with the rows above. Hyperdrive won both, as the Hyperdrive section below explains.

## What it costs at idle and at load

Serverless pricing pays off in the hours nobody uses the app, and costs more per hour while it works. Three scenarios show where the line falls, priced from each provider's page on 23 December 2026 (730 hours a month, 8 hours a day is 243 hours, compute and storage only, no egress or tax):

| Scenario                         | Idle all month, 0.5 GB          | Busy 8 h a day, ~1 GB RAM compute                | Busy 24/7, ~4 GB RAM                    |
| -------------------------------- | ------------------------------- | ------------------------------------------------ | --------------------------------------- |
| **Neon** (Free, then Launch)     | $0 on Free, no pause            | $0 on Free (61 of 100 CU-hours); $6.62 on Launch | $77.56 (1 CU on Launch)                 |
| Prisma Postgres                  | $0 on Free                      | $10 (1 query/s: 876,000 operations)              | $81.56 (10 queries/s: 26.3M operations) |
| Aurora Serverless v2 (us-east-1) | $0.05 storage, plus each wake   | $14.65 (0.5 ACU)                                 | $175.25 (2 ACU)                         |
| Supabase                         | $0 on Free, paused after a week | $0 on Free, or $25 on Pro                        | $75 (Pro with Medium compute)           |
| PlanetScale Postgres             | $5 (PS-5, single node)          | $10 (PS-10, arm64)                               | $28 (PS-40, arm64, single node)         |
| Nile                             | $0 on Free                      | not published                                    | not published                           |
| Xata                             | no public prices                | no public prices                                 | no public prices                        |

Neon's 8-hour figure is 0.25 CU for 243 hours at $0.106 per CU-hour plus storage at $0.35 per GB-month, without the 5 minutes a compute stays up after the last query. Aurora is 0.5 ACU at $0.12 per ACU-hour, and 2 ACU is about 4 GiB. Supabase's 24/7 figure is Pro ($25) plus about $60 for Medium, minus the $10 compute credit. CPU differs between these sizes (PlanetScale's PS-40 has half a vCPU), so read them as rough equivalents.

Two things stand out. At idle and at part-day load, Neon costs nothing on the Free plan and a few dollars on Launch, and it never pauses the project. At full load around the clock, a fixed node is cheaper, and PlanetScale's small arm64 sizes are the cheapest here. Neon's autoscaling narrows that gap when the load has a daily curve, because you pay only for the CU the compute uses each hour; we measured how quickly it follows a spike in [the Neon autoscaler, measured](/posts/neon-autoscaler-measured).

## The ranked list

### 1. Neon: the full serverless set, with a free plan

[Neon](https://neon.com/pricing) is part of Databricks now, and its database product is Lakebase Postgres. It is the one option here with every mark in the scorecard. A compute [scales to zero](https://neon.com/docs/introduction/scale-to-zero) after 5 minutes without queries, the next connection starts it again, and it [autoscales](https://neon.com/docs/introduction/autoscaling) between the limits you set. [Branches](https://neon.com/docs/introduction/branching) are copy-on-write copies with data, so a preview or test database costs storage for what it changes.

The Free plan is the most generous on the list for many small databases: 100 projects, 100 CU-hours per project each month, 1 GB of storage per project (20 GB in total), 10 branches per project and computes up to 2 CU. Scale to zero cannot be turned off on Free, and the plan does not pause projects for inactivity. Launch costs $0.106 per CU-hour and Scale $0.222, both with storage at $0.35 per GB-month and no monthly minimum. A CU is about 4 GB of RAM.

In our run, the first query after scale to zero took a median of 0.98 seconds against 0.31 on an awake compute, over 22 wake-ups, with a p95 of 3.56 seconds. The compute start itself took 0.46 seconds at the median in Neon's operation log, in line with the "few hundred milliseconds" on its pricing page.

Anything that queries more often than every 5 minutes keeps the compute awake and spends CU-hours; we measured which clients do that in [what keeps a Neon compute awake](/posts/what-keeps-a-neon-compute-awake). For previews and agents, see [the best branching databases](/posts/best-branching-databases-2027) and [a Neon branch per AI agent task](/posts/neon-branch-per-agent-task).

### 2. Prisma Postgres: no compute to wake, priced per query

[Prisma Postgres](https://www.prisma.io/pricing) has no compute meter at all. You pay per operation, and its [FAQ](https://www.prisma.io/docs/postgres/faq) says there are no cold starts. Our run agrees: after 7 idle minutes, a new connection and first query took a median of 0.34 seconds on the direct string and 0.38 on the pooled one, An immediate second connection took 0.25 seconds, so the quiet minutes cost about a tenth of a second, not a wake. The Free plan has 200,000 operations a month and 2 GB, shared by up to 50 databases, with no card.

The catch is the meter. An operation is one SQL statement, and `BEGIN` and `COMMIT` count too, so a transaction with three inserts is five. Starter is $10 for 1 million operations and $8 per extra million; Pro is $49 for 10 million and $2 per extra million. A busy API pays more here than on a compute meter, and there is no branching and no autoscaling knob. It runs Postgres 17, with a direct and a pooled (PgBouncer) connection string.

We tested it without an account: `npx create-db` gives you a database that deletes itself after a TTL you set.

### 3. Amazon Aurora Serverless v2: scales to zero inside AWS, wakes in about 15 seconds

Aurora Serverless v2 can now [pause at 0 ACUs](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html) after 5 minutes to a day without connections, and a new connection resumes it. AWS says a resume "might be approximately 15 seconds", and 30 seconds or more after a pause longer than a day, so it asks you to set client timeouts above 15 seconds. That is an order of magnitude slower than the wakes we measured on Neon.

Any open user connection keeps it awake, idle or not, and so does RDS Proxy. Autoscaling moves in 0.5 ACU steps, and one ACU is about 2 GiB of memory with matching CPU. [Pricing](https://aws.amazon.com/rds/aurora/pricing/) in us-east-1 is $0.12 per ACU-hour on Aurora Standard, plus $0.10 per GB-month and $0.20 per million I/O requests. Clones are copy-on-write. There is no permanent free plan, only new-account credits, so we did not test it.

### 4. Supabase: always on, with the whole backend around it

[Supabase](https://supabase.com/pricing) is the most complete backend on the list (auth, storage, realtime, functions), but its Postgres is a fixed-size server. It never scales to zero, so it has no cold start: after 7 idle minutes, a new connection through the session pooler took a median of 0.30 seconds, and 0.29 through the transaction pooler. Compute sizes are [fixed](https://supabase.com/docs/guides/platform/compute-and-disk) and "not auto-upgraded because of the downtime incurred".

At idle, the Free plan [pauses a project](https://supabase.com/docs/guides/platform/free-project-pausing) after a week of inactivity, and it stays paused until someone resumes it in the dashboard or through the API. When we measured that in [our Supabase alternatives roundup](/posts/supabase-alternatives-2027), the first query came 185 and 201 seconds after the restore request. Paid projects are not paused. Pro is $25 a month with $10 of compute credits, enough for the 1 GB Micro size. Branching is on Pro and above, and a new branch starts without data. For a side-by-side of the two, see the [Neon vs Supabase comparison](/comparisons/neon-vs-supabase).

### 5. Xata: copy-on-write branches, pricing in flux

[Xata](https://xata.io/docs/core-concepts/scale-to-zero) scales a branch to zero after 30 minutes by default, and a new Postgres connection wakes it. Branches are copy-on-write with data, and there is PgBouncer plus an HTTP and WebSocket proxy. It runs Postgres 14 to 18.

We could not price it. Xata's [pricing page](https://xata.io/pricing) shows no prices on 23 December 2026, only a note that Xata joined ClickHouse and a "get in touch" form. There is a free trial and no free plan, so we did not test it.

### 6. Nile: a database built around tenants

[Nile](https://www.thenile.dev/pricing) is Postgres with tenants as a built-in concept, for B2B apps that want per-tenant isolation inside one database. Its free plan has unlimited databases, 1 GB and 50 million "query tokens" a month, and its FAQ says the database never pauses and has no cold start. It runs Postgres 15, and Nile publishes no conversion from query tokens to queries or hours, so we could not price the load scenarios. We had no account, so we did not test it.

### 7. PlanetScale Postgres: small always-on nodes

[PlanetScale Postgres](https://planetscale.com/pricing) sells fixed cluster sizes, starting at $5 a month for a single node with 1/16 vCPU and 512 MiB, or $15 with two replicas. A 4 GiB node is $28 a month on arm64. The pricing page lists no free plan and no scale to zero, so it belongs to the always-on group, next to Supabase. It runs Postgres 17 and 18, each branch runs on its own cluster, and PgBouncer is included. We did not test it, because it has no free plan.

### Cloudflare Hyperdrive: put it in front of Neon on Workers

[Hyperdrive](https://developers.cloudflare.com/hyperdrive/) is not a database. It keeps a pool of connections to your Postgres close to the database, so a Cloudflare Worker does not pay for a new TLS and Postgres handshake to the origin on every request. It is on the Workers Free plan with 100,000 queries a day, and [caches query results for 60 seconds by default](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/). We turned caching off, because a cached `count(*)` would never reach Neon.

In front of Neon it did two useful things. It made new connections from a Worker cheap: 91 ms for connect plus first query on an awake compute, against 260 ms straight to Neon from the same Worker. And it did not keep the compute awake: in all 22 cycles, the Neon API reported the branch behind Hyperdrive as idle before the next request, so scale to zero still saves the CU-hours. Queries on an open connection cost a little more through Hyperdrive (46 ms against 29 ms), since each one takes an extra hop.

From our client, the trip to the Worker added about 0.2 to 0.3 seconds on top of these times.

## What we would pick

For a new app, previews, many small databases or anything that is quiet for part of the day, we would pick Neon. It is the only option that does all five serverless things, the Free plan covers a real app, and scaling to zero cost about a second on the first request after a quiet spell in our runs, and a few seconds on the slow ones. Use the direct or pooled connection string from long-lived servers, the HTTP driver from functions that send one or two queries, and Hyperdrive in front of it on Cloudflare Workers.

Pick Prisma Postgres for low, spiky traffic with no cold start at all, if paying per statement suits you. Pick Supabase for the whole backend from one vendor, on Pro or busy enough never to pause. Aurora Serverless v2 fits teams already deep in AWS who can live with a 15-second resume. For a database busy around the clock, the always-on options cost less per hour.

Whichever you pick, read the idle rule before the storage number. A database that pauses after a quiet week, or a client that keeps a compute awake all month, changes the bill more than any price per hour on this page.

## What we did not check

- One region (eu-central-1 for all three providers) and one client, about 45 ms of round trip away. Closer clients will see shorter times everywhere.
- Idle gaps of 7 minutes only. We did not test a compute idle for hours or days, or Supabase's one-week pause (we measured its restore in an earlier post).
- Neon ran on an organization on a paid plan with the Free plan's compute settings, not on a Free account.
- A small table (10,000 rows). A large working set makes the first queries after a wake slower, because the cache starts empty.
- No load, throughput or concurrency tests, and no writes.
- Aurora Serverless v2, Xata, Nile and PlanetScale Postgres: from their docs and pricing pages only.
- Prisma Postgres databases from `npx create-db` that we did not claim into an account; a claimed database on a paid plan may behave differently.

## Run it yourself

The repo creates every database, runs the cycles, stamps each result line with a hash of the code, and deletes everything at the end. Keys stay in a private folder outside the repo.

```github
https://github.com/The-DevOps-Daily/neon-cold-start-compared
```

The core of one Neon sample is short. Check that the compute is really idle, then time a new connection and a query:

```javascript
// Only count it as a cold start if the Neon API says the compute had scaled to zero.
const { endpoint } = await api('GET', `/projects/${projectId}/endpoints/${endpointId}`);
if (endpoint.current_state !== 'idle') throw new Error('compute still awake');

const t0 = performance.now();
const client = new pg.Client({ connectionString }); // sslmode=verify-full
await client.connect(); // this connection wakes the compute
await client.query('SELECT count(*)::int AS n FROM items');
console.log({ firstQueryMs: performance.now() - t0 });
await client.end();
```
