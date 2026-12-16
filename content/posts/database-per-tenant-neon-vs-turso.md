---
title: 'Database per Tenant in 2027: Neon vs Turso, Measured, and What 1,000 Tenants Cost'
excerpt: 'One database per customer, per user or per agent: how Neon and Turso create one, wake it, migrate it, isolate it, restore it and delete it, with prices for 10, 100 and 1,000 tenants read on 11 December 2026. We measured Neon: a new tenant project answered its first query in a median of 3.5 seconds, a tenant branch in 1.9 seconds, and one migration reached 50 tenants in 9.9 seconds.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2026-12-15'
publishedAt: '2026-12-15T07:07:00Z'
updatedAt: '2026-12-15T07:07:00Z'
readingTime: '21 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Neon
  - Turso
  - Postgres
  - SQLite
  - Multi-tenancy
  - Database
  - Supabase
trackCampaign: 'neon'
---

**Short answer:** if your tenants need **Postgres**, use **Neon** with one project per tenant. A project is a full Lakebase Postgres database with its own compute, which scales to zero when the tenant is quiet and wakes on the next query. In our tests a new tenant project answered its first query in a median of **3.5 seconds**, a tenant that had scaled to zero answered in **0.96 seconds** (connection included), a deleted tenant came back with all its rows in **1.4 seconds**, and the Free plan holds **100 tenants** at $0. If your app can run on **SQLite** and most of your tenants are small and quiet, **Turso** costs less: it has no compute charge at all, so 1,000 active tenants come to about **$92 a month** on its Scaler plan, against about **$916** at Neon's Agent plan rate and **$1,858** on Neon Scale. **Supabase** is the expensive way to do this: every project bills its compute around the clock, so 1,000 tenants cost about **$10,015** a month.

"A database per tenant" used to mean a fleet of servers to patch. Now it is an API call, and the platforms that sell it (Retool Database, Zite, Vercel's old Postgres product, AI app builders that give every generated app a backend) run tens or hundreds of thousands of them. The hard parts moved: how long a new tenant waits for its database, what a quiet tenant costs, how you roll one schema change out to a thousand databases, and what happens when one tenant goes wild. We read both vendors' pricing and docs on 11 December 2026 and measured Neon with a script, so the numbers below are ones you can repeat.

**Scorecard** (verified on 2026-12-11; Neon rows measured where marked, Turso rows from its docs):

|                              | **Neon** (Lakebase Postgres)                                                                | **Turso** (SQLite-compatible)                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| A tenant database is         | A project (recommended) or a branch of a template project                                   | A database in a group                                                                |
| Create one                   | `POST /projects`: **3.5 s** to first query, measured                                        | `POST /databases` (not measured)                                                     |
| When the tenant is quiet     | Compute scales to zero after 5 minutes; next query wakes it (**0.96 s**, measured)          | No compute to stop; Free plan archives a database after 10 days without activity     |
| Free plan                    | 100 projects, each 100 CU-hours and 1 GB (20 GB in total)                                   | 100 databases, 5 GB, 500M rows read and 10M written in total                         |
| Tenants per paid plan        | Launch 100 projects, Scale 1,000 (more on request), Agent plan no fixed cap                 | Unlimited databases on Developer and up                                              |
| Schema change on N tenants   | Your runner loops over tenants (measured: 50 in 9.9 s)                                      | Your runner loops over tenants; multi-database schemas are deprecated for new users  |
| One tenant's load            | Runs on that tenant's own compute, with a CU cap and usage quotas per project               | Per-database size limit and read/write blocks; row allowances are shared by the plan |
| Restore one tenant           | In place, to any point in the history window (6 h Free, up to 7 days Launch, 30 days Scale) | Into a new database from a point in time (1, 10, 30 or 90 days by plan)              |
| Undo a deletion              | 7 days (**1.4 s** to first query, measured)                                                 | 5 days, paid plans only                                                              |
| 1,000 active tenants a month | $916 (Agent plan rate) to $1,858 (Scale)                                                    | $92 (Scaler)                                                                         |

## TL;DR

- **Neon's recommended shape is a project per tenant.** Its [multitenancy guide](https://neon.com/docs/guides/multitenancy) says so, and our run shows why: a project per tenant gets its own compute, its own restore history, its own usage numbers, and its own limit on active computes. Branch per tenant is faster to create (**1.9 s** median, with the template's data) but puts every tenant under one project's limits.
- **Creating a tenant:** a new Neon project answered its first query in **2.9 to 4.4 seconds** (median 3.5 s, 20 projects). Loading our schema and 21,000 rows took another 0.5 s. If 3.5 s is too long for a signup, keep a small pool of ready projects, as Retool does.
- **A quiet tenant:** after its compute scaled to zero, the first query on a new connection took a median of **0.96 s**, against 0.31 s once awake. The wake adds about 0.65 s. Turso bills no compute, and its docs describe no wake on paid plans.
- **Schema changes:** neither vendor applies one migration to all tenants for you any more (Turso's multi-database schemas are deprecated for new users). We rolled a migration across 50 Neon tenants, 10 at a time, in 9.9 seconds, every tenant woken from zero.
- **Noisy neighbours:** while one tenant ran 8 connections of CPU-heavy queries on its own compute, another tenant's queries stayed at 40.7 ms (p50), against 41.8 ms with no load. The same load inside the second tenant's own database pushed its p50 to 48.7 ms.
- **Cost at list prices:** for active tenants (an hour a day, 150 MB each), 10 tenants are free on both. 100 tenants are free on Neon's Free plan (the whole 100-project allowance), $92 on Neon Launch and $10 on Turso. 1,000 tenants: Neon $916 to $1,858, Turso $92, Supabase $10,015.
- **Pick Neon** when tenants need Postgres, real compute per tenant, per-tenant restore in place and an API that platforms already run at 300,000 databases. **Pick Turso** when SQLite fits and the bill for thousands of small, quiet tenants matters most.

## Prerequisites

- A rough idea of your tenants: how many, how big, and how many hours a month each one is in use
- To repeat the measurements: Node.js 20.19 or newer and a Neon API key for an organization on a paid plan (the scripts create and delete projects and branches)

## How we compared

**Prices and limits** come from Neon's [pricing](https://neon.com/pricing) and [plans](https://neon.com/docs/introduction/plans) pages, Turso's [pricing](https://turso.tech/pricing) and docs, and Supabase's [pricing](https://supabase.com/pricing), all read on 11 December 2026 (verified on 2026-12-11). Sources are linked in each section and listed at the end.

**Measurements are Neon only.** We had no Turso account and did not open one, so Turso rows come from its docs. Supabase appears as a reference line in the cost model; it is not measured here (our [Supabase alternatives post](/posts/supabase-alternatives-2027) timed a paused Supabase project's restore).

**Setup.** Every tenant got the same schema: `customers` (1,000 rows), `invoices` (20,000 rows) and a `schema_migrations` table. Tenant computes ran Launch-like settings: autoscaling from 0.25 to 1 CU and scale to zero after 5 minutes. Our Neon organization is on the Scale plan. We created, measured and deleted 20 tenant projects one at a time, and created 50 tenant branches of one template project for the migration and noisy-neighbour tests. Everything ran in AWS eu-central-1 from a client about 45 ms of round trip away, on 11 December 2026 (UTC), through `node-postgres` on direct (unpooled) connections. Every script and raw result is in the [companion repo](#run-it-yourself).

## Three ways to give a tenant its own database on Neon

```diagram
{
  "type": "graph",
  "columns": [
    [
      { "id": "app", "label": "Your app", "sub": "tenant id -> connection string", "icon": "globe", "tone": "slate", "detail": "The app keeps a small table that maps each tenant to its connection string, in its own database." }
    ],
    [
      { "id": "proj", "label": "Project per tenant", "sub": "recommended", "icon": "database", "tone": "green", "detail": "Each tenant is a Neon project: its own Postgres, compute, restore history, usage numbers and quotas. 3.5 s to first query in our test." },
      { "id": "branch", "label": "Branch per tenant", "sub": "one template project", "icon": "branch", "tone": "blue", "detail": "Each tenant is a branch of a template with its own compute. Starts with the template's schema and data in 1.9 s, but shares one project's limits." },
      { "id": "schema", "label": "Shared database", "sub": "tenant_id + row-level security", "icon": "shield", "tone": "violet", "detail": "One database, every row carries a tenant id. Cheapest, but one compute and one restore history for everyone." }
    ],
    [
      { "id": "cu", "label": "Compute per tenant", "sub": "scales to zero", "icon": "cpu", "tone": "amber" },
      { "id": "one", "label": "One compute for all", "sub": "busy tenants share it", "icon": "server", "tone": "red" }
    ]
  ],
  "edges": [["app", "proj"], ["app", "branch"], ["app", "schema"], ["proj", "cu"], ["branch", "cu"], ["schema", "one"]]
}
```

- **A project per tenant** is what Neon recommends: "We recommend setting up one project per user, rather than, for example, using a branch per customer." Each project is a complete Lakebase Postgres with its own compute, its own point-in-time history, its own usage counters in the [consumption API](https://neon.com/docs/guides/consumption-metrics), and its own [quotas](https://neon.com/docs/guides/consumption-limits). There is no per-project fee on any plan. This is how [Retool](https://neon.com/blog/how-retool-uses-retool-and-the-neon-api-to-manage-300k-postgres-databases) runs RetoolDB ("one Neon project per every end user", over 300,000 databases with one engineer) and how [Zite](https://neon.com/blog/how-zite-provisions-isolated-postgres-databases-for-every-user) deploys "thousands of new databases per day". Vercel Postgres ran on Neon too, until Vercel [moved its databases to Neon's native integration](https://neon.com/docs/guides/vercel-postgres-transition-guide) at the turn of 2025.
- **A branch per tenant** of one template project starts each tenant with the template's schema and seed data, copy-on-write, in about 2 seconds. Each branch gets its own compute. The catch is that all tenants share one project: one set of [branch limits](https://neon.com/docs/introduction/plans) (5,000 branches per project on paid plans, extra branches at $1.50 a month each), and one [limit on concurrently active computes](https://neon.com/docs/manage/computes#concurrently-active-compute-limit), which we ran into below.
- **A shared database** with a `tenant_id` on every row is the cheapest, and row-level security makes it safer; our [row-level security post](/posts/postgres-row-level-security-multi-tenant) covers how to do it on Neon and what breaks. It is not a database per tenant: one compute, one restore history and one blast radius for all of them.

## Turso: a database per tenant in a group

[Turso](https://docs.turso.tech/api-reference/introduction) is SQLite-compatible, not Postgres. Turso Cloud runs libSQL (its SQLite fork) or Turso Database (its Rust rewrite of SQLite, an opt-in beta on Turso Cloud according to its [feature status page](https://docs.turso.tech/feature-status), last updated 29 November 2026). Its docs pitch the same pattern: "Provision a dedicated database per user or per AI agent", with a [Create Database](https://docs.turso.tech/api-reference/databases/create) call in a group and a token scoped to that database.

What its docs say about running many of them:

- **Databases live in groups.** A group has a primary location. "Creating more than one group is limited to Scaler, Pro and Enterprise plans" ([group create](https://docs.turso.tech/cli/group/create)).
- **Free databases are archived after 10 quiet days.** "Databases get archived after 10 days of inactivity for users on a free plan", and you unarchive the group with a CLI or API call ([group unarchive](https://docs.turso.tech/cli/group/unarchive)). The docs mention this for the Free plan only.
- **No compute bill.** "Idle databases cost only storage, so a large fleet of mostly-idle databases stays cheap" ([pricing](https://turso.tech/pricing)). You pay a plan fee, storage, and rows read and written above the plan's allowance, all counted across the whole organization.
- **Schema databases are gone for new users.** Turso's [multi-DB schemas](https://docs.turso.tech/features/multi-db-schemas) let one parent schema update every child database. Since January 2025 the feature "is now deprecated for all new users. Existing paid users can continue to use Multi-DB Schemas" ([announcement](https://turso.tech/blog/upcoming-changes-to-the-turso-platform-and-roadmap)). New users loop over their databases like on Neon.
- **Ownership.** Supabase [announced it is acquiring Turso](https://supabase.com/blog/supabase-is-acquiring-turso) on 2 October 2026, and the pricing page now says "Your use of Turso is governed by the Supabase Terms of Service." Supabase says "For existing users, nothing changes."

The question to answer before the prices: can your app run on SQLite? If it uses Postgres types, extensions, `LISTEN/NOTIFY`, row-level security or an ORM setup built for Postgres, Turso is a rewrite, not a switch. See our [SQLite vs PostgreSQL comparison](/comparisons/sqlite-vs-postgresql) for what changes.

## Measured: creating a tenant

The signup path decides how long a new customer waits, so we timed from the API call to the first answered `SELECT 1` on a new connection.

```chart
{
  "type": "dots",
  "title": "Neon: new tenant database, API call to first answered query",
  "unit": "ms",
  "caption": "20 tenant projects (created one at a time) and 50 tenant branches of one template project, 0.25 to 1 CU, aws-eu-central-1, client about 45 ms of round trip away, 11 December 2026. A branch starts with the template's schema and 21,000 rows; a project starts empty.",
  "series": [
    { "name": "Project per tenant", "samples": [3904, 3015, 3007, 3537, 3485, 3909, 3072, 3873, 3893, 2933, 3542, 3415, 4308, 3938, 2962, 4052, 4427, 3122, 4163, 3015], "median": 3540, "color": "#10b981" },
    { "name": "Branch per tenant", "samples": [1932, 2333, 4041, 3556, 3960, 2729, 3828, 1339, 2383, 2566, 1392, 2828, 3422, 2141, 1793, 1856, 1888, 3819, 1942, 1408, 1834, 1962, 1785, 1330, 1814, 1948, 1916, 1833, 1917, 1426, 1395, 1909, 1925, 2364, 1790, 1884, 1812, 1329, 1378, 1852, 1354, 3284, 3293, 1828, 1806, 1557, 1313, 5276, 1858], "median": 1899, "color": "#38bdf8" }
  ]
}
```

- **A tenant project** answered its first query in **2.9 to 4.4 seconds** (median **3.5 s**, 20 projects). The `POST /projects` call itself returned in a median of 1.2 s with the connection string; the rest is the new compute starting. Loading the tenant schema and 21,000 rows took another 0.5 s.
- **A tenant branch** answered in a median of **1.9 seconds** (9 in 10 within 3.8 s, 50 branches), and it already had the template's tables and all 21,000 rows: nothing to load. The API call returned in a median of 0.5 s.
- **Deleting a tenant project** took a median of 0.6 s.

If a new customer must not wait 3.5 seconds, do what Retool describes: keep a small pool of projects created ahead of time, hand one out at signup, and create a replacement in the background. The other option is to create the project at signup but load the tenant's first page from your own database while it starts.

Here is the call. The request picks the region and the tenant's compute settings, and the response carries the connection string, so the tenant is usable without a second request:

```javascript
// scripts/lib/tenant.mjs (trimmed). The API key comes from .secrets.env, never argv.
const res = await api('POST', '/projects', {
  project: {
    name: `tenant-${tenantId}`,
    org_id: process.env.NEON_ORG_ID,
    region_id: 'aws-eu-central-1',
    default_endpoint_settings: {
      autoscaling_limit_min_cu: 0.25, // smallest compute
      autoscaling_limit_max_cu: 1, // the most one tenant can use
      suspend_timeout_seconds: 300, // scale to zero after 5 idle minutes
    },
  },
});
const connectionString = res.connection_uris[0].connection_uri; // store it per tenant
```

## Measured: the first query after a tenant goes quiet

Most tenants in a per-tenant setup are idle most of the time. On Neon an idle compute scales to zero and costs nothing for compute; the price is the first query after a quiet stretch. We suspended each tenant's compute through the API, waited 5 seconds, then opened a new connection and ran one query.

```chart
{
  "type": "dots",
  "title": "Neon: new connection plus one query, tenant compute scaled to zero vs awake",
  "unit": "ms",
  "caption": "Connect + `SELECT count(*) FROM invoices WHERE NOT paid` on a new TLS connection, direct (unpooled) endpoint. Cold: compute suspended through the API 5 s earlier, 20 tenant projects and 20 samples on 10 tenant branches. Awake: the first of the next 5 queries after each cold one, each on its own new connection (40 shown; all 200 had a median of 307 ms). aws-eu-central-1, client about 45 ms of round trip away, 11 December 2026.",
  "series": [
    { "name": "Scaled to zero, project", "samples": [961, 960, 1536, 1374, 925, 916, 1006, 969, 926, 1549, 949, 951, 902, 1981, 889, 993, 972, 907, 891, 973], "median": 960, "color": "#10b981" },
    { "name": "Scaled to zero, branch", "samples": [953, 945, 944, 942, 1404, 951, 904, 946, 930, 1012, 903, 893, 900, 2074, 2048, 943, 914, 948, 911, 924], "median": 944, "color": "#38bdf8" },
    { "name": "Awake, new connection", "samples": [308, 304, 303, 314, 327, 295, 302, 311, 298, 357, 311, 300, 288, 299, 306, 325, 334, 301, 300, 310, 314, 324, 330, 312, 299, 302, 304, 314, 296, 399, 427, 330, 294, 331, 302, 302, 300, 301, 284, 303], "median": 307, "color": "#94a3b8" }
  ]
}
```

A tenant project that had scaled to zero answered in a median of **0.96 seconds** (20 tenants), and a tenant branch in **0.94 seconds** (20 samples). The same new connection and query on an awake compute took a median of **0.31 s**, most of it the TLS and authentication round trips from a client 45 ms away. So the wake costs a tenant about **0.65 seconds**, once, after at least 5 quiet minutes. These line up with the 0.7 to 3.4 seconds we measured for a Free project in the [Supabase alternatives post](/posts/supabase-alternatives-2027).

Two things keep that wake cheap:

- **Do not ping tenant databases.** A health check every few minutes keeps a compute from ever scaling to zero, and a thousand of them is a real bill. Our [post on what keeps a Neon compute awake](/posts/what-keeps-a-neon-compute-awake) measured it: a check every 5 minutes keeps the smallest compute running about 180 CU-hours a month. Check your control plane, not each tenant.
- **Give the first query a timeout longer than a few seconds**, on any platform that scales to zero.

Turso has no compute per database, so its docs describe no wake on paid plans. The documented pause is the Free plan's archive after 10 days without activity.

## Measured: one migration across 50 tenants

With one database per tenant, a schema change is N schema changes. Neither vendor does that for you in 2027: Neon's multitenancy guide runs migrations per project from CI, and Turso's schema databases are closed to new users. So the runner is yours. Ours applies a migration to each tenant in one transaction, records it in `schema_migrations`, and skips tenants that already have it, so a re-run finishes whatever failed:

```javascript
// scripts/lib/fanout.mjs (trimmed): `concurrency` tenants at a time
await withClient(tenant.uri, async (c) => {
  await c.query('BEGIN');
  await c.query("SET LOCAL lock_timeout = '5s'"); // fail fast instead of queueing behind a long query
  const has = await c.query('SELECT 1 FROM schema_migrations WHERE version = $1 FOR UPDATE', [
    version,
  ]);
  if (has.rowCount > 0) return c.query('ROLLBACK'); // already applied: a re-run skips it
  await c.query(sql); // ALTER TABLE ... ADD COLUMN, CREATE INDEX, INSERT INTO schema_migrations
  await c.query('COMMIT');
});
await suspendCompute(tenant); // see below
```

The migration adds a column with a default and a partial index, on the 20,000-row `invoices` table of each of the 50 tenant branches. Before each run, every tenant's compute had scaled to zero, so each one had to wake first: the worst case for a deploy that lands at night.

```terminal
{
  "title": "migration v2 across 50 tenants, every compute starting from zero",
  "prompt": "$",
  "steps": [
    { "cmd": "node scripts/06-report.mjs results/migrate-*.jsonl", "output": "migrate c10 #1: wall 8.5 s, applied 50/50, failed 0, per tenant median 1183 ms (connect 850), max 2285, versions after {\"2\":50}\nmigrate c10 #2: wall 13.5 s, applied 50/50, failed 0, per tenant median 1361 ms (connect 1027), max 5146, versions after {\"2\":50}\nmigrate c10 #3: wall 9.9 s, applied 50/50, failed 0, per tenant median 1197 ms (connect 842), max 4341, versions after {\"2\":50}\nmigrate c1 #1: wall 86.5 s, applied 50/50, failed 0, per tenant median 1120 ms (connect 808), max 5153, versions after {\"2\":50}\nmigrate no-suspend #1: wall 4.0 s, applied 20/50, failed 30, per tenant median 1285 ms (connect 947), max 1983, versions after {\"1\":30,\"2\":20}\n  first error: You have exceeded the limit of concurrently active endpoints. Please suspend some endpoints and try again.\nmigrate re-run: wall 9.1 s, applied 30/50, failed 0, per tenant median 1122 ms (connect 803), max 3081, versions after {\"2\":50}" }
  ]
}
```

- **10 tenants at a time:** all 50 tenants were on version 2 after **8.5 to 13.5 seconds** in 3 runs (median 9.9 s). Each tenant took a median of about 1,200 ms, of which about 850 ms was waking the compute and connecting.
- **One at a time:** 86.5 seconds. At 10 at a time, 1,000 tenants would take about 3 to 4 minutes; raise the concurrency for more, as long as your runner and the API keep up.

**The branch-per-tenant catch.** A Neon project limits how many computes can be active at once on its non-default branches. Our first branch run stopped at the 21st tenant branch with "You have exceeded the limit of concurrently active endpoints": the 20 branches before it were still awake inside their 5-minute timeout, and that project allowed 20. A migration wakes every tenant, so it hits the same wall. The fix in our runner is the `suspendCompute(tenant)` line: once a tenant is migrated, it asks Neon to suspend that compute, and suspending computes do not count. Without it, a pass with 10 at a time left 30 of 50 tenants on version 1 with that error, and the re-run brought them all to version 2 in 9.1 s. With a project per tenant, each project has its own limit, which is one more reason Neon recommends that shape ([concurrently active compute limit](https://neon.com/docs/manage/computes#concurrently-active-compute-limit); Scale plan users can ask for a higher limit).

Three rules for any per-tenant migration runner, on either platform:

1. **Make every migration additive and backwards compatible**, because for a while some tenants have it and some do not. Your app must work with both.
2. **Record the version in each tenant** and make the runner idempotent, so a re-run is the retry. On Turso, `PRAGMA user_version` is read-only; its [limitations page](https://docs.turso.tech/cloud/limitations) says to use a `_schema_version` table instead.
3. **Rehearse on copies first.** On Neon, branch a few real tenants and run the migration there; our post on [rehearsing migrations on a Neon branch](/posts/rehearse-migrations-on-a-neon-branch) shows the workflow.

## Measured: noisy neighbours

The point of a database per tenant is that one tenant's month-end report does not slow everyone else. We checked it on two tenant branches, each with its own compute (0.25 to 1 CU). Tenant B ran a small query 5 times a second on one connection, while 8 connections ran a CPU-heavy query (`SELECT sum(x) FROM generate_series(1, 3000000) x`) in a loop: first nowhere, then on tenant A's compute, then on tenant B's own compute, which is what the same load would do to B in a shared database. Three cycles of 20 seconds per phase.

```chart
{
  "type": "bar",
  "title": "Tenant B's query latency while a heavy load runs",
  "unit": "ms",
  "caption": "Bar: p50, tick: p95. Tenant B: `SELECT count(*) FROM invoices WHERE customer_id = $1` five times a second on one open connection, client about 45 ms of round trip away. Load: 8 connections running a CPU-bound query in a loop. 3 cycles x 20 s per phase, two Neon tenant branches with their own computes (0.25 to 1 CU), aws-eu-central-1, 11 December 2026.",
  "rows": [
    { "label": "No load", "value": 41.8, "series": "p50", "tick": 54.4 },
    { "label": "Load on tenant A's compute", "value": 40.7, "series": "p50", "tick": 43.7 },
    { "label": "Load on B's own compute (shared database)", "value": 48.7, "series": "p50", "tick": 59.9 }
  ],
  "series": [{ "name": "p50", "color": "#10b981" }]
}
```

- **Load on another tenant changed nothing.** With tenant A's compute running the heavy loop, tenant B's p50 was 40.7 ms against 41.8 ms with no load (about 300 samples each). Most of those 41 ms is the network round trip to the client; the query itself is a few milliseconds.
- **The same load on B's own compute** raised B's p50 to 48.7 ms and its p95 to 59.9 ms, in all three cycles (48.4, 48.7 and 48.8 ms). B's compute scaled up and took the load, so a light query like ours slowed only a little; a tenant running heavier queries on a shared compute splits the CPU with everyone on it.

The bar marks the p50 and the tick the p95. The quiet phase's p95 includes the first queries of the run, right after the compute woke.

Two Neon settings turn that into a policy per tenant:

- **`autoscaling_limit_max_cu`** caps how far one tenant's compute can scale, which caps what one tenant can cost you per hour.
- **Project quotas** (`settings.quota`) cap a tenant's monthly `active_time_seconds`, `compute_time_seconds`, `written_data_bytes` and `data_transfer_bytes`. When a tenant passes one, "all active computes for that project are automatically suspended" until the next billing period or until you raise it ([consumption limits](https://neon.com/docs/guides/consumption-limits)). A `logical_size_bytes` quota on a branch blocks writes but keeps reads working. That is how a free tier per tenant is built.

On Turso, each database can have a `size_limit`, and you can set `block_reads` or `block_writes` on it through the [configuration API](https://docs.turso.tech/api-reference/databases/update-configuration). The rows read and written that you pay for are counted for the whole organization, so one busy tenant spends the plan's allowance for everyone; the [per-database usage API](https://docs.turso.tech/api-reference/databases/usage) is how you find which one. Turso's docs do not describe how much compute one database can use on the shared service.

## Backups, restore and deletion, per tenant

A tenant who deletes their data by mistake wants their data back, not everyone's. Both platforms restore one tenant at a time; they differ in how.

- **Neon restores in place.** Each project has its own history window: 6 hours on Free (1 GB of changes), up to 7 days on Launch and 30 days on Scale (1 day by default on paid plans). [Instant restore](https://neon.com/docs/postgres/backup-restore/branch-restore) puts the tenant's branch back to a chosen moment, down to the millisecond, on the same branch and connection string, and creates a backup branch of the state before the restore so you can undo it. History on root branches bills at $0.20 per GB-month.
- **Turso restores into a new database.** [Point-in-time recovery](https://docs.turso.tech/features/point-in-time-recovery) "creates a new database. You will need to update your application to use the new database connection string", plus a new token. The window is 1 day on Free, 10 on Developer, 30 on Scaler and 90 on Pro, at no extra cost.

**Deleting a tenant**, for GDPR erasure or a cancelled account, is one API call on both. Undoing a mistaken delete:

- **Neon** keeps a deleted project recoverable for **7 days** ([manage projects](https://neon.com/docs/manage/projects)): `GET /projects?recoverable=true` lists them, and `POST /projects/{id}/recover` brings one back. We deleted 5 tenant projects, recovered them 5 seconds later, and they answered with all 21,000 rows in **1.37 to 1.57 seconds** (median 1.4 s), on the same connection string. Projects with HIPAA compliance enabled cannot be recovered.
- **Turso** keeps deleted databases for **5 days** on paid plans, restored by UUID with the same name and data ([recover deleted databases](https://docs.turso.tech/features/recover-deleted-databases)). A database deleted on the Free plan cannot be restored. Turso also has **delete protection** per database, which stops a script, or an agent, from deleting it at all.

If a tenant asks for erasure, remember the recovery window: their data still exists for 7 (Neon) or 5 (Turso) days after the delete. Say so in your data processing terms.

## What 10, 100 and 1,000 tenants cost

All prices are list prices verified on 2026-12-11, in US dollars, for a 730-hour month, monthly billing, no egress and no taxes. The model is in the repo (`npm run costs`) with every price and its source, so you can change the tenant profile.

**An active tenant**, the example on Neon's own pricing page: in use about an hour a day on the smallest compute, 150 MB of data. We count 30 sessions of 60 minutes plus Neon's 5-minute scale-to-zero tail (8.1 CU-hours at 0.25 CU), 10 MB of restore history, and for Turso 3 million rows read and 50,000 written a month.

|   Tenants |                 Neon Free |   Neon Launch, project each | Neon Scale, project each | Neon Agent plan rate | Neon Launch, branch each |                  Turso | Supabase Pro, project each |
| --------: | ------------------------: | --------------------------: | -----------------------: | -------------------: | -----------------------: | ---------------------: | -------------------------: |
|    **10** |                    **$0** |                       $9.16 |                   $18.58 |                $9.16 |                   $10.64 |          **$0** (Free) |                       $115 |
|   **100** | **$0** (all 100 projects) |                      $91.57 |                  $185.83 |               $91.57 |                  $227.88 | **$10.49** (Developer) |                     $1,015 |
| **1,000** |              not possible | not possible (100 projects) |                $1,858.25 |              $915.75 |                $2,400.25 |    **$92.00** (Scaler) |                    $10,015 |

```chart
{
  "type": "bar",
  "title": "1,000 active tenant databases, a month at list prices",
  "unit": "$",
  "caption": "Each tenant in use about 1 hour a day on the smallest compute (8.1 CU-hours a month on Neon) with 150 MB of data; Turso: 3M rows read and 50k written per tenant. Supabase: a Pro project per tenant with Micro compute running all month. US dollars, list prices verified 2026-12-11, monthly billing. Assumptions and sources in the post.",
  "rows": [
    { "label": "Turso Scaler", "value": 92, "series": "Turso" },
    { "label": "Neon, Agent plan rate", "value": 915.75, "series": "Neon" },
    { "label": "Neon Scale, project each", "value": 1858.25, "series": "Neon" },
    { "label": "Neon Launch, branch each", "value": 2400.25, "series": "Neon" },
    { "label": "Supabase Pro, project each", "value": 10015, "series": "Supabase" }
  ],
  "series": [
    { "name": "Turso", "color": "#38bdf8" },
    { "name": "Neon", "color": "#10b981" },
    { "name": "Supabase", "color": "#94a3b8" }
  ]
}
```

**A quiet tenant**, who signs in a few times a month (4 sessions of 30 minutes, 50 MB): Neon costs $0.08 a tenant on Launch rates, so 100 quiet tenants are $7.97 on Launch and 1,000 are $79.73 at the Agent plan rate or $147.40 on Scale. Turso is $0 for 100 (Free, if none of them goes 10 days without activity) and $36.74 for 1,000 (Developer). Supabase does not change: $10 a project, used or not.

How each one adds up:

- **Neon** has no per-project fee, so a project per tenant costs what the tenant uses: compute while awake at $0.106 per CU-hour (Launch) or $0.222 (Scale), storage at $0.35 per GB-month, and restore history at $0.20 per GB-month. The **Free plan** fits 100 tenants of this size at $0, each with its own 100 CU-hours and 1 GB, but 6 hours of history, no consumption API (Free organizations get a 403) and no room left for a project of your own in that organization. **Launch** stops at 100 projects. **Scale** allows 1,000 projects (a soft limit; more on request) at twice Launch's compute rate. The [Agent plan](https://neon.com/docs/introduction/agent-plan), for platforms that create databases for their users, needs an approved Scale account, has no fixed project cap, bills $0.106 per CU-hour, and comes with up to $25,000 in credits, which would cover this 1,000-tenant bill for more than two years.
- **Branch per tenant on Neon** costs more, not less: beyond the 10 branches a Launch project includes (the template counts as one), each costs $1.50 a month, so 1,000 tenant branches add $1,486.50 of branch fees to the same compute. Within those 10 branches it costs about the same as a project per tenant.
- **Turso** charges a plan fee, storage above the plan's allowance ($0.75 per GB on Developer, $0.50 on Scaler), and rows above it. With no compute charge, a 1,000-tenant fleet is mostly a storage bill: 150 GB on Scaler is $29 plus $63. If your tenants run heavy queries, the row counts decide it: every billion rows read above the allowance is $0.80 on Scaler.
- **Supabase** bills each project's compute for every hour it exists, since paid projects do not pause: Micro is $10 a month per project, after the $10 credit that covers the first. That is why a project per tenant there costs 10 to 100 times more than on the other two. Its [pricing page](https://supabase.com/pricing) lists additional projects "from $10/mo"; our [Neon vs Supabase comparison](/comparisons/neon-vs-supabase) covers the two side by side for a single app.

The comparison is not like for like, and the price gap is the cost of that difference: a Neon tenant is a Postgres server that can scale up to 1 CU (or more) for that tenant alone, while a Turso tenant is a SQLite file served from shared infrastructure.

## Where Neon wins

- **Your tenants need Postgres.** Extensions, Postgres types, `LISTEN/NOTIFY`, row-level security, a Postgres ORM, or a customer who wants a real connection string for their BI tool. Turso is SQLite-compatible; Supabase is Postgres but bills every tenant around the clock.
- **Compute per tenant.** Each tenant gets its own compute that scales up for that tenant alone and down to zero when it is quiet, with a CU cap and usage quotas you set per project through the API.
- **Restore in place.** A tenant's database goes back to a moment in its history with the same connection string. On Turso, a restore is a new database and a new connection string to roll out.
- **A deleted tenant comes back for 7 days,** in about 1.4 seconds in our test, on the same connection string. Turso's 5-day recovery needs a paid plan.
- **The free plan holds 100 tenants** with 100 CU-hours and 1 GB each and nothing archived after 10 quiet days.
- **The API is proven at this scale.** Retool manages over 300,000 Postgres databases on Neon through it, a project per end user; Zite creates thousands a day.
- **A new tenant can start from a template** with its data already in place, as a branch, in about 2 seconds, when that fits better than an empty project.

## Where Neon is not the pick

- **Your app runs on SQLite, and your tenants are small and mostly idle.** Turso's price for 1,000 active tenants is about a tenth of Neon's best rate, because there is no compute to pay for. Turso also syncs a tenant's database into the app or device itself ([Turso Sync](https://docs.turso.tech/sync/usage), in beta), which Neon does not do.
- **You need more than 100 tenant projects without talking to anyone.** Launch stops at 100; Scale allows 1,000 at twice the compute rate; past that, it is a request in the console or the Agent plan application. Turso's paid plans have no database cap.
- **You put every tenant on branches of one project.** The active-compute limit and the per-branch fee both work against that at scale. Use a project per tenant.
- **A new tenant cannot wait 3.5 seconds and you do not want to keep a pool.** A Turso database has no compute of its own to start; we did not measure how fast one is created, so check it yourself.

## Which one should you pick?

- **A SaaS where each customer gets a Postgres database** (B2B, data apps, internal tools, an AI app builder that hands every app a backend): Neon, a project per tenant. Start on Free (100 tenants), move to Launch for history and usage data, and move to Scale and apply for the Agent plan before you pass 100.
- **Per-user or per-agent SQLite with thousands of small, quiet databases:** Turso. Check that your Free databases are not archived, and plan your migration runner, since schema databases are deprecated.
- **A few large tenants with compliance needs:** a Neon project per tenant on Scale, in the tenant's region, with history up to 30 days.
- **Many small tenants that never need their own database:** neither shape. One Neon database with [row-level security](/posts/postgres-row-level-security-multi-tenant) costs the least.
- **Supabase:** only if you want a full Supabase backend per tenant and the $10 a month each is fine.

Whichever you choose, write down four things before you start: how a tenant is created (and whether you need a pool), how a migration reaches every tenant (and how a failed one is retried), what stops one tenant from spending your month, and how you restore or erase one tenant.

## Run it yourself

The scripts, the SQL and every raw result are in the companion repo:

```github
The-DevOps-Daily/neon-per-tenant
```

```bash
git clone https://github.com/The-DevOps-Daily/neon-per-tenant && cd neon-per-tenant
npm ci
cp .env.example .secrets.env           # NEON_API_KEY and NEON_ORG_ID; keys stay out of argv
node scripts/01-projects.mjs 20        # project per tenant: create, scale to zero, delete, recover
node scripts/02-branches.mjs 50        # a template project and 50 tenant branches
node scripts/03-cold.mjs 10 2          # first query after scale to zero, on 10 branches, twice
node scripts/04-migrate.mjs 3          # migration v2 across all tenant branches
node scripts/05-noisy.mjs 3 20         # noisy neighbour, 3 cycles of 20 s phases
node scripts/06-report.mjs results/*.jsonl
node scripts/costs.mjs                 # the cost model; edit the profiles at the top
node scripts/99-cleanup.mjs            # deletes every project the scripts created
```

What we did not measure: Turso and Supabase (no account was opened; their rows come from their docs), a Neon Free organization (ours is on Scale, with Launch-like compute settings), more than 50 tenants at once, the pooled connection endpoint, and more than one day in one region. Your numbers will differ by region and by day.

Sources, all read on 11 December 2026: Neon [pricing](https://neon.com/pricing), [plans](https://neon.com/docs/introduction/plans), [multitenancy](https://neon.com/docs/guides/multitenancy), [Agent plan](https://neon.com/docs/introduction/agent-plan), [consumption limits](https://neon.com/docs/guides/consumption-limits), [consumption metrics](https://neon.com/docs/guides/consumption-metrics), [manage projects](https://neon.com/docs/manage/projects), [computes and the active compute limit](https://neon.com/docs/manage/computes#concurrently-active-compute-limit), [instant restore](https://neon.com/docs/postgres/backup-restore/branch-restore), [Retool](https://neon.com/blog/how-retool-uses-retool-and-the-neon-api-to-manage-300k-postgres-databases), [Zite](https://neon.com/blog/how-zite-provisions-isolated-postgres-databases-for-every-user), [Vercel Postgres transition](https://neon.com/docs/guides/vercel-postgres-transition-guide); Turso [pricing](https://turso.tech/pricing), [Platform API](https://docs.turso.tech/api-reference/introduction), [create database](https://docs.turso.tech/api-reference/databases/create), [database configuration](https://docs.turso.tech/api-reference/databases/update-configuration), [database usage](https://docs.turso.tech/api-reference/databases/usage), [multi-DB schemas](https://docs.turso.tech/features/multi-db-schemas), [platform changes, January 2025](https://turso.tech/blog/upcoming-changes-to-the-turso-platform-and-roadmap), [group create](https://docs.turso.tech/cli/group/create), [group unarchive](https://docs.turso.tech/cli/group/unarchive), [point-in-time recovery](https://docs.turso.tech/features/point-in-time-recovery), [recover deleted databases](https://docs.turso.tech/features/recover-deleted-databases), [limitations](https://docs.turso.tech/cloud/limitations), [feature status](https://docs.turso.tech/feature-status); Supabase [pricing](https://supabase.com/pricing), [Turso acquisition](https://supabase.com/blog/supabase-is-acquiring-turso).
