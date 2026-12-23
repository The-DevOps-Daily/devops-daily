---
title: 'Best Serverless Postgres in 2027: Scale to Zero, Measured'
excerpt: "A database that scales to zero costs nothing while nobody uses it. We compared seven Postgres options and Hyperdrive, priced idle and busy months from official pages, and timed what scale to zero costs in latency: Neon's compute start took a median of 0.46 seconds, the first query through Hyperdrive 0.72, and warm HTTP queries 38 ms."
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

A database that scales to zero costs nothing in the hours nobody uses it. That is the main thing "serverless Postgres" buys you, and it is why it suits previews, side projects, internal tools, tenants and AI agent branches: most of them are idle most of the time. The other things it buys are a compute that grows with the load without a resize, and copies of the database that take seconds.

The alternative is always-on Postgres. Supabase's Free plan and Prisma Postgres stay warm, so there is no wake-up to measure (a Supabase Free project does pause after a quiet week), and beyond the free limits you pay for that compute every hour, used or not. Scale to zero turns the idle hours into $0, and the price is a wake-up on the first request after a quiet spell. We measured both sides of that trade: what each option costs at idle and under load, from official pricing pages read on 23 December 2026, and how long the wake-up takes, timed 22 times each on Neon, Supabase and Prisma Postgres.

Our pick is **Neon** (its database is Lakebase Postgres). It scales to zero after 5 minutes, wakes on the next connection without a restore step, autoscales, branches with data, and it is the only option here that scales to zero on a permanent free plan, with 100 projects. Aurora Serverless v2 has the same five features, but no permanent free plan, and AWS puts its resume at about 15 seconds. In our run, Neon's own log put the median compute start at **0.46 seconds**; a Worker behind Cloudflare Hyperdrive got its first result from a woken compute in 0.72 seconds, and once awake, a query over Neon's HTTP driver took 38 ms.

What a user waits for is a little longer than the compute start: a new connection plus first query from our client took a median of 0.98 seconds after a scale to zero, and the p95 was 3.6 seconds. We show where that tail comes from and the three ways to avoid it when it matters.

## Key numbers

| What we found (official pages 23 Dec 2026; 22 runs per measurement)        | Result                                      |
| -------------------------------------------------------------------------- | ------------------------------------------- |
| Neon idle month, Free plan                                                 | $0, no project pause                        |
| Neon compute start after scale to zero (Neon's operation log)              | median 0.46 s                               |
| Neon first query through Hyperdrive, after scale to zero (inside a Worker) | median 0.72 s, p95 1.52 s                   |
| Neon query over the HTTP driver, compute awake                             | median 38 ms                                |
| Neon new connection plus first query from our client, after scale to zero  | median 0.98 s, p95 3.56 s                   |
| Supabase Free and Prisma Postgres, always on (no wake-up)                  | median 0.32 s and 0.34 s per new connection |

Connection times include TCP, TLS and the Postgres startup from a client about 45 ms of round trip from each region (TCP connect time), plus one `count(*)` over 10,000 rows. With 22 samples, the p95 is the second-highest value.

## Prerequisites

- A Postgres app that is idle for part of the day, or many small databases (previews, tenants, side projects)
- To repeat the measurements: Node.js 22 or newer, a Neon API key, a Supabase access token and a Cloudflare account on the Workers Free plan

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

| Option (checked 23 Dec 2026) | Scale to zero                              | Wakes on connect              | Autoscaling          | Branches with data     | Pooler or HTTP                     | Free plan               |
| ---------------------------- | ------------------------------------------ | ----------------------------- | -------------------- | ---------------------- | ---------------------------------- | ----------------------- |
| **Neon**                     | ● after 5 min (paid: configurable)         | ● about 1 s median (measured) | ● 0.25 CU and up     | ● copy-on-write        | ● PgBouncer, HTTP driver           | ● 100 projects          |
| Prisma Postgres              | ◐ no compute meter, storage only when idle | n/a, no cold start            | ● automatic          | ○ no branching         | ● PgBouncer, HTTP driver           | ● 200,000 operations    |
| Aurora Serverless v2         | ● 0 ACU after 5 min to 1 day               | ● about 15 s (AWS docs)       | ● 0.5 ACU steps      | ● copy-on-write clones | ● Data API; RDS Proxy blocks pause | ◐ time-limited credits  |
| Supabase                     | ○ Free pauses after a week                 | ○ manual resume               | ○ fixed sizes        | ◐ Pro; data optional   | ● Supavisor, Data API              | ● 2 projects, 500 MB    |
| Xata                         | ● after 30 min                             | ◐ direct connections only     | ? not documented     | ● copy-on-write        | ● PgBouncer, HTTP proxy            | ? not published         |
| Nile                         | ◐ never pauses, billed per query token     | n/a, no cold start (vendor)   | ◐ listed, no details | ○ coming soon          | ● built-in pooler                  | ● 1 GB                  |
| PlanetScale Postgres         | ○ always on                                | n/a, always on                | ○ fixed sizes        | ◐ data from a backup   | ● PgBouncer                        | ○ from $5 a month       |
| Cloudflare Hyperdrive        | n/a                                        | n/a                           | n/a                  | n/a                    | ● pooling for Workers              | ● 100,000 queries a day |

● yes, ◐ partly, ○ no, ? not published. Hyperdrive is a connection layer for Cloudflare Workers, not a database, so only the last two columns apply; we tested it in front of Neon.

## Scale to zero or always on: what each costs

Scale to zero pays off in the hours nobody uses the app; always-on compute is billed for them too. Three scenarios show where the line fell for the sizes we picked, priced from each provider's page on 23 December 2026 (0.5 GB stored in every scenario, 730 hours a month, 8 hours a day is 243.3 hours, compute and storage only, no egress, I/O or tax):

| Scenario                         | Idle all month, 0.5 GB          | Busy 8 h a day, ~1 GB RAM compute                | Busy 24/7, ~4 GB RAM                    |
| -------------------------------- | ------------------------------- | ------------------------------------------------ | --------------------------------------- |
| **Neon** (Free, then Launch)     | $0 on Free, no pause            | $0 on Free (61 of 100 CU-hours); $6.62 on Launch | $77.56 (1 CU on Launch)                 |
| Prisma Postgres                  | $0 on Free                      | $10 (1 query/s: 876,000 operations)              | $81.56 (10 queries/s: 26.3M operations) |
| Aurora Serverless v2 (us-east-1) | $0.05 storage, plus each wake   | $14.65 (0.5 ACU)                                 | $175.25 (2 ACU)                         |
| Supabase                         | $0 on Free, paused after a week | $25 (Pro, Micro 1 GB)                            | $75 (Pro with Medium compute)           |
| PlanetScale Postgres             | $5 (PS-5, single node)          | $10 (PS-10, arm64)                               | $28 (PS-40, arm64, single node)         |
| Nile                             | $0 on Free                      | not published                                    | not published                           |
| Xata                             | no public prices                | no public prices                                 | no public prices                        |

Neon's 8-hour figure is 0.25 CU for 243.3 hours at $0.106 per CU-hour plus storage at $0.35 per GB-month. Aurora is 0.5 ACU at $0.12 per ACU-hour, and 2 ACU is about 4 GiB. Neither includes the minutes a compute stays up after the last query. Supabase Free's compute has 0.5 GB of RAM, so the 1 GB column uses Pro. Supabase's 24/7 figure is Pro ($25) plus about $60 for Medium, minus the $10 compute credit. CPU differs between these sizes (PlanetScale's PS-40 has half a vCPU), so read them as rough equivalents.

In these scenarios, Neon is $0 on its Free plan for both an idle month and a database busy 8 hours a day, the only published $0 in the second column, and $6.62 on Launch, with no pause for inactivity. Supabase's Free plan is also $0, but it pauses after a quiet week, and a 1 GB compute moves you to Pro at $25. At full load around the clock, scale to zero has nothing to save, and a fixed node was cheaper; PlanetScale's small arm64 sizes were the cheapest there. Neon's autoscaling narrows that gap when the load has a daily curve; see [the Neon autoscaler, measured](/posts/neon-autoscaler-measured).

## The price of $0 at idle: the first query after a quiet spell

Neon wakes a compute on the next connection, so a scale to zero shows up as a slower first query, not an error. Supabase and Prisma Postgres stay warm, so they have no wake-up; we measured them under the same conditions to show the always-on baseline.

How we measured:

- Neon: one project in AWS Frankfurt (`aws-eu-central-1`, Postgres 18) with the Free plan's compute settings (0.25 to 2 CU, scale to zero after 5 minutes), in an organization on a paid plan. One branch and compute per access path, so one path never woke another.
- Supabase: a new project in an organization on the Free plan, in `eu-central-1`, through the Supavisor session and transaction poolers. Both lead to the same project, so we count only the first Supabase connection of each cycle as coming after the full idle gap. The Free plan's direct connection is IPv6 only, and our client has no IPv6 route, like many serverless platforms.
- Prisma Postgres: two temporary databases from `npx create-db` in `eu-central-1`, not claimed into an account, one for the direct and one for the pooled connection string.
- Each cycle left everything alone for 7 minutes, checked through the Neon API that every Neon compute was `idle`, then opened a new connection to each target in a shuffled order and ran one query, then four more on the same connection. A second new connection right after that gave the awake number. 22 cycles, 23 December 2026, about 06:00 to 08:45 UTC.

Every one of the 22 Neon samples per path started from a compute the API reported as idle, and no target returned an error.

```chart
{
  "type": "dots",
  "title": "First query on a new connection after 7 idle minutes",
  "unit": "ms",
  "displayUnit": "s",
  "log": true,
  "showCount": true,
  "caption": "Neon rows started from a compute that had scaled to zero. Supabase and Prisma Postgres do not scale to zero, so their rows are an always-on database after the same wait. Supabase: the first pooler connection of each cycle; Prisma Postgres: direct.",
  "method": "22 cycles of 7 idle minutes; each sample is a new TLS connection plus SELECT count(*) over 10,000 rows, from a client about 45 ms of round trip from eu-central-1. 23 December 2026.",
  "source": { "label": "neon-cold-start-compared", "url": "https://github.com/The-DevOps-Daily/neon-cold-start-compared" },
  "series": [
    { "name": "Neon, after scale to zero", "samples": [936, 961, 4933, 3162, 965, 903, 961, 2192, 940, 1418, 964, 3560, 1373, 1465, 884, 1750, 981, 1430, 938, 3007, 978, 886], "median": 978, "color": "#10b981" },
    { "name": "Neon, awake", "samples": [341, 360, 316, 286, 305, 275, 313, 353, 300, 332, 310, 391, 347, 351, 275, 325, 314, 270, 310, 351, 273, 281], "median": 313, "color": "#94a3b8" },
    { "name": "Supabase Free", "samples": [435, 341, 342, 292, 332, 319, 333, 347, 329, 314, 311, 277, 302, 318, 301, 293, 301, 316, 306, 348, 323, 333], "median": 318 },
    { "name": "Prisma Postgres Free", "samples": [305, 360, 331, 330, 333, 327, 336, 2338, 339, 389, 338, 372, 308, 402, 324, 335, 399, 358, 362, 322, 351, 369], "median": 338 }
  ]
}
```

The wake-up itself was quick. Neon's pricing page says a compute restarts "typically within a few hundred milliseconds", and its operation log agrees: the median `start_compute` on the direct-path branch took 0.46 seconds. From our client, the whole first request (new TCP, TLS and Postgres connection, compute start, first query) took a median of 0.98 seconds, against 0.31 on an awake compute. Twelve of the 22 wakes took 0.88 to 0.98 seconds.

The always-on databases had nothing to wake: Supabase answered a new connection in 0.32 seconds and Prisma Postgres in 0.34, close to their awake numbers. Once awake, all three are close: a query on an open connection took one round trip on each (33 ms on Neon), including the queries right after a wake-up.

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

### The slow tail, and how to avoid it

The other ten wakes took 1.37 to 4.93 seconds, spread over the whole run rather than one bad window, so the p95 was 3.6 seconds. The six slowest first queries were the six with the slowest compute starts in Neon's operation log, which went up to 2.9 seconds. For a preview, a cron job or an internal tool that is fine. For a page a customer is waiting on after a quiet spell, there are three fixes:

- Put Hyperdrive in front of Neon if the app runs on Cloudflare Workers. It had the lower tail of the two paths we timed inside a Worker: p95 1.52 seconds, against 2.89 for a direct connection from the same Worker.
- Keep the production compute warm. On Launch you can turn scale to zero off, and on Scale you can set a longer timeout or keep the compute always on, so a minimum compute stays running and there is no wake-up; you pay for those hours like an always-on server. Branches for previews and tests keep scaling to zero.
- Or send a query more often than every 5 minutes. We measured in [what keeps a Neon compute awake](/posts/what-keeps-a-neon-compute-awake) that a 5-minute health check keeps the smallest compute up all month, 180 CU-hours or about $19 on Launch.

## Which Neon connection path to use

The connection path changes the awake number a lot and the wake-up much less, since starting the compute is the same work on every path.

```chart
{
  "type": "interval",
  "title": "Neon: first query by connection path, after scale to zero and awake",
  "unit": "ms",
  "displayUnit": "ms",
  "log": true,
  "caption": "Direct, pooled and HTTP were measured from the client; the awake HTTP request most likely reused the HTTPS connection of the requests before it. The Worker rows are timed inside a Cloudflare Worker, from opening the client to the first result, so they leave out the trip to the Worker.",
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

Woken from zero, every path landed within a few hundred milliseconds of the others at the median. Awake, they spread out by a factor of eight, and that is the number your users see most of the time.

The serverless driver over HTTP was the fastest from the client once the compute was up: 38 ms for a query. Our awake request ran right after five others from the same process, so it most likely reused their HTTPS connection to Neon's proxy, as a warm function instance would (we did not instrument that), while node-postgres pays for a new TCP, TLS and Postgres handshake on every connection (313 ms direct, 308 ms through PgBouncer). For functions that send a query or two per call, use the HTTP driver; we explained why a connection per request hurts in [serverless killed your connection pool](/posts/serverless-killed-your-connection-pool). The pooled string matters when many clients connect at once, not for the latency of one.

The two Worker rows are timed inside the Worker, so compare them with each other; Hyperdrive won both.

## The ranked list

### 1. Neon: the full serverless set, with a free plan

[Neon](https://neon.com/pricing) is part of Databricks now, and its database product is Lakebase Postgres. It is the one option here with every mark in the scorecard. A compute [scales to zero](https://neon.com/docs/introduction/scale-to-zero) after 5 minutes without queries, the next connection starts it again, and it [autoscales](https://neon.com/docs/introduction/autoscaling) between the limits you set. [Branches](https://neon.com/docs/introduction/branching) are copy-on-write copies with data, so a preview or test database costs storage for what it changes.

The Free plan is the most generous on the list for many small databases: 100 projects, 100 CU-hours per project each month, 1 GB of storage per project (20 GB in total), 10 branches per project and computes up to 2 CU. Scale to zero cannot be turned off on Free (Launch can disable it, Scale can set the timeout), and the plan does not pause projects for inactivity; a compute is suspended only if the project uses up its monthly CU-hours. Launch costs $0.106 per CU-hour and Scale $0.222, both with storage at $0.35 per GB-month and no monthly minimum. A CU is about 4 GB of RAM.

Branching is where it pulls furthest ahead for previews and agents; see [the best branching databases](/posts/best-branching-databases-2027) and [a Neon branch per AI agent task](/posts/neon-branch-per-agent-task).

### 2. Prisma Postgres: no compute to wake, priced per query

[Prisma Postgres](https://www.prisma.io/pricing) has no compute meter at all. You pay per operation, and its [FAQ](https://www.prisma.io/docs/postgres/faq) says there are no cold starts. Our run agrees: after 7 idle minutes, a new connection and first query took a median of 0.34 seconds on the direct string and 0.38 on the pooled one. An immediate second connection took 0.25 seconds, so the quiet minutes cost about a tenth of a second, not a wake. The Free plan has 200,000 operations a month and 2 GB, shared by up to 50 databases, with no card.

The catch is the meter. An operation is usually one SQL statement, and `BEGIN` and `COMMIT` count too, so a transaction with three inserts is five. Starter is $10 for 1 million operations and $8 per extra million; Pro is $49 for 10 million and $2 per extra million. A busy API can pay more here than on a compute meter, and there is no branching. It autoscales on its own, with no limits for you to set. It runs Postgres 17, with a direct and a pooled (PgBouncer) connection string.

### 3. Amazon Aurora Serverless v2: scales to zero inside AWS, wakes in about 15 seconds

Aurora Serverless v2 can now [pause at 0 ACUs](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html) after 5 minutes to a day without connections, and a new connection resumes it. AWS says a resume "might be approximately 15 seconds", and it can take 30 seconds or more after a pause longer than a day, so it asks you to set client timeouts above 15 seconds. That is an order of magnitude slower than the wakes we measured on Neon.

Any open user connection keeps it awake, and so does RDS Proxy. One ACU is about 2 GiB of memory, and [pricing](https://aws.amazon.com/rds/aurora/pricing/) in us-east-1 is $0.12 per ACU-hour on Aurora Standard, plus $0.10 per GB-month and $0.20 per million I/O requests. Clones are copy-on-write with data. There is no permanent free plan, only AWS's time-limited credits, so we did not test it.

### 4. Supabase: always on, with the whole backend around it

[Supabase](https://supabase.com/pricing) is the most complete backend on the list (auth, storage, realtime, functions), but its Postgres is a fixed-size server. It never scales to zero, so it has no cold start: after 7 idle minutes, the first new connection through its pooler took a median of 0.32 seconds. [Compute sizes](https://supabase.com/docs/guides/platform/compute-and-disk) are fixed, and a resize means downtime.

At idle, the Free plan [pauses a project](https://supabase.com/docs/guides/platform/free-project-pausing) after a week of inactivity, and it stays paused until someone resumes it in the dashboard or through the API (a restore is possible for up to a year). When we measured that in [our Supabase alternatives roundup](/posts/supabase-alternatives-2027), the first query came 185 and 201 seconds after the restore request. Paid projects are not paused. Pro is $25 a month with $10 of compute credits, enough for the 1 GB Micro size. Branching is on Pro and above, and a new branch starts without data unless you choose to include it. For a side-by-side of the two, see the [Neon vs Supabase comparison](/comparisons/neon-vs-supabase).

### 5. Xata: copy-on-write branches, pricing in flux

[Xata](https://xata.io/docs/core-concepts/scale-to-zero) scales a branch to zero after 30 minutes by default, and a new direct Postgres connection wakes it. Requests through its HTTP and WebSocket proxy do not: they get a 409 until the branch is reactivated. Branches are copy-on-write with data, and there is PgBouncer plus an HTTP and WebSocket proxy. It runs Postgres 14 to 18.

Its [pricing page](https://xata.io/pricing) showed no prices and no free plan on 23 December 2026, only a note that Xata joined ClickHouse, so we could not price or test it.

### 6. Nile: a database built around tenants

[Nile](https://www.thenile.dev/pricing) is Postgres with tenants as a built-in concept, for B2B apps that want per-tenant isolation inside one database. Its free plan has unlimited databases, 1 GB and 50 million "query tokens" a month. The pricing page says the database never pauses, lists autoscaling and "no cold start" on every plan, and marks branching as coming soon. It runs Postgres 15 per its docs, and Nile publishes no conversion from query tokens to queries or hours, so we could not price the load scenarios. We had no account, so we did not test it.

### 7. PlanetScale Postgres: small always-on nodes

[PlanetScale Postgres](https://planetscale.com/pricing) sells fixed cluster sizes, starting at $5 a month for a single node with 1/16 vCPU and 512 MiB, or $15 with two replicas. A 4 GiB node is $28 a month on arm64. The pricing page lists no free plan and no scale to zero, so it belongs to the always-on group with Supabase, and we did not test it. It runs Postgres 17 and 18, a branch is its own cluster with data from a backup, and PgBouncer is included.

### Cloudflare Hyperdrive: put it in front of Neon on Workers

[Hyperdrive](https://developers.cloudflare.com/hyperdrive/) is not a database. It keeps a pool of connections near your Postgres, so a Cloudflare Worker skips the TLS and Postgres handshake to the origin on each request. It is on the Workers Free plan with 100,000 queries a day, and [caches results for 60 seconds by default](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/); we turned caching off so every query reached Neon.

In front of Neon it did two useful things. It made new connections from a Worker cheap: 91 ms for connect plus first query on an awake compute, against 260 ms straight to Neon from the same Worker. And with 7-minute gaps it did not keep the compute awake: in all 22 cycles, the Neon API reported the branch behind Hyperdrive as idle before the next request, so scale to zero still saved the CU-hours. Queries on an open connection cost a little more through Hyperdrive (46 ms against 29 ms), probably because each one takes an extra hop.

## What we would pick

For a new app, previews, many small databases or anything that is quiet for part of the day, we would pick Neon. It does all five serverless things, its Free plan covers a real app, and $0 at idle cost a compute start of about half a second in our runs. Keep the production compute warm, or put Hyperdrive in front of it, if a slow first request after a quiet spell matters. Use the direct or pooled connection string from long-lived servers, the HTTP driver from functions that send one or two queries, and Hyperdrive in front of it on Cloudflare Workers.

Prisma Postgres suits low, spiky traffic if paying per statement suits you, Supabase suits teams that want the whole backend from one vendor, and Aurora Serverless v2 suits teams deep in AWS who can live with a 15-second resume. For a database busy around the clock, the always-on options cost less per hour in our scenarios.

## What we did not check

- One region (eu-central-1 for all three providers) and one client, about 45 ms of round trip away. Closer clients will see shorter times everywhere.
- Idle gaps of 7 minutes only. We did not test a compute idle for hours or days, or Supabase's one-week pause (we measured its restore in an earlier post).
- Neon ran on an organization on a paid plan with the Free plan's compute settings, not on a Free account.
- A small table (10,000 rows). A large working set makes the first queries after a wake slower, because the cache starts empty.
- No load, throughput or concurrency tests, and no writes.
- Aurora Serverless v2, Xata, Nile and PlanetScale Postgres: from their docs and pricing pages only.
- Prisma Postgres databases from `npx create-db` that we did not claim into an account; a claimed database on a paid plan may behave differently.

## Run it yourself

The repo creates every database, runs the cycles, stamps each result line with a hash of the code, and has a cleanup script that deletes everything (the Prisma databases expire after 72 hours). Keys stay in a private folder outside the repo.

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
