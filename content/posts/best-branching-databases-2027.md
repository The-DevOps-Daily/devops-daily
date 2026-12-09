---
title: 'Best Branching Databases in 2027: What a Branch Copies, How Fast It Is, and What 100 Branches Cost'
excerpt: 'Neon, Xata, Supabase, PlanetScale and Turso all say they branch, but a branch means something different on each: the data, the schema only, or an empty database. We compared what each one copies, how it is made, whether it expires on its own and what 20 to 100 branches cost, from live pricing pages on 9 December 2026. Then we timed Neon on a 5 GB database: a new branch answered in 1.5 seconds, a reset to the parent took 3 seconds, and a branch from a past point in time took 2.4 seconds.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2026-12-14'
publishedAt: '2026-12-14T07:07:00Z'
updatedAt: '2026-12-14T07:07:00Z'
readingTime: '20 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Neon
  - Postgres
  - Database Branching
  - Supabase
  - PlanetScale
  - Xata
  - Turso
trackCampaign: 'neon'
coverArt: blueprint
---

**Short answer:** "branch" means three different things in 2027. On **Neon** and **Xata**, a branch is a copy-on-write clone of a Postgres database, with the parent's schema and data, made in seconds at any size. On **Supabase**, it is a new project built from your migrations, with no data unless you pay for point-in-time recovery and turn on "Include data". On **PlanetScale**, a development branch starts empty (Postgres) or with the schema only (Vitess), and data comes from a backup restore. On **Turso**, a branch is a new SQLite-compatible database that shares the parent's storage copy-on-write, with the data.

Neon is the only one of the five with all five marks in the scorecard below. Xata misses a time-based expiry and a free plan; Turso is not Postgres and its branches do not expire. We checked Neon on a real project with a **5.07 GB** database: a new branch answered its first query in a median of **1.49 seconds**, resetting a branch to the parent's latest data took **3.05 seconds**, and a branch from a past point in time took **2.42 seconds**, with exactly the rows from that moment. Branches with a three-minute expiry deleted themselves, and an idle branch compute shut down about a minute after its last query.

Neon is not the cheapest everywhere. At list prices, **Xata** costs less for many branches kept open all month, because it has no per-branch fee, and Turso has no compute charge at all. The numbers are below.

**Scorecard** (from the comparison table below, verified on 2026-12-09):

| Service         | Data in the branch         | Copy-on-write     | Expires on its own  | No compute bill when idle | Free plan with branching |
| --------------- | -------------------------- | ----------------- | ------------------- | ------------------------- | ------------------------ |
| **Neon**        | ● Yes                      | ● Yes             | ● Yes, `expires_at` | ● Yes, after 5 min        | ● Yes, 10 per project    |
| **Xata**        | ● Yes                      | ● Yes             | ◐ On PR close only  | ● Yes, hibernates         | ○ No, free trial         |
| **Supabase**    | ◐ Only with "Include data" | ○ No, new project | ◐ On PR close only  | ○ No                      | ○ No, Pro plan           |
| **PlanetScale** | ◐ Only from a backup       | ○ No, new cluster | ○ No                | ○ No                      | ○ No, card required      |
| **Turso**       | ● Yes                      | ● Yes             | ○ No                | ● Yes, no compute charge  | ● Yes, 100 databases     |

● yes, ◐ partly, ○ no. "On PR close only" means the GitHub integration deletes a preview branch when its pull request closes; that is cleanup on an event, not a time limit. "Include data" on Supabase needs the point-in-time recovery add-on. Turso is SQLite-compatible, not Postgres.

## TL;DR

- **What a branch copies.** Neon: schema and data (schema-only is an option). Xata: schema and data. Supabase: schema from your migrations, no data by default. PlanetScale Postgres: nothing, or schema and data restored from a backup. PlanetScale Vitess: schema only, or data from the latest backup. Turso: schema and data.
- **How it is made.** Copy-on-write on Neon, Xata and Turso, so size does not change the time to create. A new project or cluster on Supabase and PlanetScale, with data only through a backup restore.
- **Expiry.** Neon branches take an `expires_at` time up to 30 days ahead, then Neon deletes them; in the Neon Console, a new branch deletes itself after 1 day unless you untick it. Supabase and Xata delete preview branches when their pull request closes. PlanetScale and Turso document no expiry.
- **Idle compute.** Neon suspends a branch compute after 5 minutes by default and charges no compute while it is suspended. Xata hibernates after 30 minutes by default. Supabase and PlanetScale bill a branch for every hour it runs. Turso has no compute charge.
- **Reset and past data.** On Neon, a reset to the parent's latest data took 3.05 seconds at 5 GB, and a branch from a past timestamp 2.42 seconds. On Supabase and PlanetScale, data from an earlier time means restoring a backup into a new project or branch.
- **100 short-lived preview branches a month** (the usual use of branching), each deleted after 48 hours and no more than 9 alive at once: Neon $11.60 (expiry does the cleanup), Xata $7.29, PlanetScale $33 to $46, Supabase $64.51, Turso $0 to $6.74.
- **20 to 100 branches kept open all month** (less common, branch costs only): Neon Launch $39 to $249, Xata $12 to $61, PlanetScale Postgres $100 to $500, PlanetScale Vitess $180 to $980, Supabase $196 to $981, Turso $0 to $68. On Neon, a few branches that you reset cost less than many that stay open.

## Prerequisites

- A database you want to copy for previews, tests, migration rehearsals or AI agent runs
- To repeat the Neon measurements: Node.js 20.19 or newer, a Neon API key and `psql` (optional)

## How we compared

**Prices and limits** come from each vendor's live pricing page or docs, read on 9 December 2026 (verified on 2026-12-09) and linked in each section. They change often: Neon's plans page changed the day before we read it, and Xata and Turso are both changing owners. Check the linked page before you commit.

**Measurements.** We measured Neon only. Supabase branching needs Pro, PlanetScale needs a card, and Xata Cloud is a free trial. Turso has a free plan with branching, but we had no account and did not open one. Rows for those four come from their docs.

On Neon, we used a project in AWS Frankfurt (`aws-eu-central-1`, Postgres 18) in an organization on the Scale plan; branching works the same on Free, with a 10-branch limit. It had two parent branches: **small**, 100,000 rows and 40 MB (`pg_database_size`), and **large**, 15 million rows and 5.07 GB. The client was a small Linux machine on a home connection in Europe, outside AWS. A new connection plus one query to a running compute took about 330 ms from there, and every number below includes it.

1. **Create (10 branches per parent).** From the API request that creates the branch with its own compute (0.25 to 1 CU; a CU, compute unit, is about 1 vCPU and 4 GB of RAM) until a first connection returns the parent's last row ID. Each branch was deleted before the next run.
2. **Cold start (15 wake-ups).** Suspend a branch compute through the API, wait for `idle`, then time a new connection and one query.
3. **Expiry (2 branches).** `expires_at` three minutes ahead, set at creation on one and by `PATCH` on the other, polling every 5 seconds until the API returned 404.
4. **Idle (1 branch, 6 minutes).** A 60-second suspend timeout, one query, then no traffic, polling the compute state every 15 seconds.
5. **Reset from parent (7 resets at 5 GB).** Write rows on a child and on its parent, reset the child, and time until a new connection sees the parent's new rows.
6. **Branch from a past time (7 branches at 5 GB).** Read the parent's clock, insert 1,000 rows, branch from a timestamp before the insert, and check which rows the branch has.

Tests 1 to 4 ran early on 9 December 2026 (UTC). Tests 5 and 6 ran later that day on a new project built by the same scripts, with the same 5.07 GB parent. The scripts and raw results are in the repo at the end.

## Three kinds of branch

Before comparing prices, know which of three things a product means by "branch":

```diagram
{
  "type": "graph",
  "columns": [
    [
      { "id": "parent", "label": "Parent database", "sub": "schema + data", "icon": "database", "tone": "violet" }
    ],
    [
      { "id": "cow", "label": "Copy-on-write", "sub": "Neon, Xata, Turso", "icon": "branch", "tone": "green", "detail": "The branch points at the parent's data pages. Nothing is copied up front, so a 5 GB parent branches as fast as a 40 MB one. You pay only for what the branch changes." },
      { "id": "restore", "label": "Restore or copy", "sub": "PlanetScale with data, Supabase with data", "icon": "server", "tone": "amber", "detail": "Data comes from a backup restored into a new cluster or project. The time can grow with size, and the new instance is billed on its own." },
      { "id": "empty", "label": "Schema or nothing", "sub": "Supabase default, PlanetScale default", "icon": "box", "tone": "slate", "detail": "The branch is built from your migrations, or starts empty. You seed test data yourself. Production data stays out, which is the point for some teams." }
    ],
    [
      { "id": "branch", "label": "Your branch", "sub": "preview, test, agent run", "icon": "check", "tone": "accent" }
    ]
  ],
  "edges": [
    ["parent", "cow", "pointer"],
    ["parent", "restore", "backup"],
    ["parent", "empty", "migrations"],
    ["cow", "branch"],
    ["restore", "branch"],
    ["empty", "branch"]
  ]
}
```

- **Copy-on-write, with data.** The branch points at the parent's storage at a moment in time. Nothing is copied when you create it, and writes go to new pages that only the branch sees. Time to create does not depend on size, and storage grows only with what the branch changes.
- **Restore from a backup, with data.** A backup is restored into a new instance. The time can depend on size, and the instance is billed like any other.
- **Schema only, or nothing.** A new database built from your migrations, or an empty one. Fast and safe, but your tests run on the seed data you write.

None of the three is wrong. A schema-only branch keeps production data out of previews, which is why Supabase made it the default. But the word "branch" alone does not tell you which one you get.

## The comparison

| Service (verified 2026-12-09)                                                          | What a branch has                                                       | How it is made                               | Time to create                                                           | Expires on its own                                                        | Branches per plan                                                                              | Idle branch compute                                                              |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **[Neon](https://neon.com/docs/introduction/branching)**                               | Parent's schema and data, from now or a past time; schema-only optional | Copy-on-write                                | **Measured:** 1.49 s at 5.07 GB, 1.92 s at 40 MB (median to first query) | **Yes:** `expires_at`, up to 30 days ahead                                | Free: 10 per project. Launch: 10 included, Scale: 25, then $1.50 per branch-month; up to 5,000 | Suspends after 5 min by default; no compute charge while suspended               |
| **[Xata](https://xata.io/docs/core-concepts/branching)**                               | Parent's schema and data                                                | Copy-on-write                                | Docs: "seconds even for terabyte-scale databases" (not measured)         | No TTL; the GitHub App deletes previews when the PR closes                | Not published for Xata Cloud                                                                   | Hibernates after 30 min by default; storage only while hibernated                |
| **[Supabase](https://supabase.com/docs/guides/deployment/branching)**                  | Schema from your migrations; no data unless "Include data" (needs PITR) | A new project per branch                     | Not documented; the health check waits up to 2 minutes                   | Preview branches: deleted when the PR is merged or closed. Persistent: no | Pro plan and up; no limit documented                                                           | Billed per hour while running ($0.01344 on Micro); no automatic sleep documented |
| **[PlanetScale Postgres](https://planetscale.com/docs/postgres/branching)**            | Nothing, or schema and data restored from a backup                      | A new cluster; data by backup restore        | Not documented                                                           | No                                                                        | 100 development branches by default, up to 5,000                                               | $5 a month per development branch, billed while running                          |
| **[PlanetScale Vitess](https://planetscale.com/docs/vitess/schema-changes/branching)** | Schema only; Data Branching restores the latest backup                  | Schema copy; data by backup restore          | Not documented                                                           | No                                                                        | No development branch limit stated                                                             | Billed while running, about $0.014 an hour after the included hours              |
| **[Turso](https://docs.turso.tech/features/branching)**                                | Schema and data, from now or a past time                                | A new database; copy-on-write, metadata only | Not documented ("metadata-only operation")                               | No; you delete it                                                         | Counts as a database: 100 on Free, unlimited on paid plans                                     | No compute charge; idle databases cost storage only                              |

Prisma Postgres is not in the table: its [preview deployments](https://www.prisma.io/docs/compute/deploy-on-push) on Prisma Compute provision new databases rather than branches, and "No production data is copied into a preview". That is the third kind above.

## Neon: branches measured

[Neon](https://neon.com/docs/introduction/branching), part of Databricks, describes a branch as "a copy-on-write clone of your data", created "from a current or past state". The database is Lakebase Postgres; a branch also copies sequences and identity columns, so inserts continue where the parent left off. Auth users, object storage, functions and the AI Gateway endpoint branch with it, which we tested in our [backend-as-a-service comparison](/posts/backend-as-a-service-options-2027); this post covers the database branch.

### Time to create, at 40 MB and at 5 GB

Each dot is one branch, timed from the create request to the first query that returned the parent's last row:

```chart
{
  "type": "dots",
  "title": "Neon: create a branch, then query it",
  "unit": "ms",
  "caption": "10 branches per parent, each with its own new compute (0.25 to 1 CU). Clock: from the API request to the first query on the branch that returned the parent's last row ID. Postgres 18, aws-eu-central-1, client outside AWS (about 330 ms per new connection to a running compute). 9 December 2026.",
  "series": [
    { "name": "40 MB parent (100k rows)", "samples": [2000, 1964, 1918, 1928, 1368, 1970, 1744, 1917, 1961, 1871], "median": 1923 },
    { "name": "5.07 GB parent (15M rows)", "samples": [1587, 1893, 1439, 1886, 1503, 1419, 1511, 1481, 1434, 1412], "median": 1492, "color": "#f59e0b" }
  ]
}
```

| Parent              | API response (median) | Operations finished (median) | First query (median) | Range          | Parent's rows on the branch |
| ------------------- | --------------------- | ---------------------------- | -------------------- | -------------- | --------------------------- |
| 40 MB, 100,000 rows | 0.55 s                | 2.19 s                       | **1.92 s**           | 1.37 to 2.00 s | 10 of 10                    |
| 5.07 GB, 15 M rows  | 0.54 s                | 1.82 s                       | **1.49 s**           | 1.41 to 1.89 s | 10 of 10                    |

The 5 GB branches were not slower than the 40 MB ones. That is what copy-on-write predicts: creating the branch copies no data, so the time is the API call plus starting a compute. Every branch reported the same `pg_database_size` as its parent (5,072,289,792 bytes on the large one) and the same last row ID. The first query often succeeded before Neon's create operations reported finished, because the connection itself starts the compute.

An earlier test in our [RDS alternatives post](/posts/rds-alternatives-postgres-measured), from a different client with 1 CU computes, found the same pattern: 2.70 seconds at 0.16 GB and 2.72 seconds at 1.58 GB.

With the Neon CLI, a branch with an expiry is `neon branches create --name preview-pr-123 --expires-at 2026-12-16T07:00:00Z`. The GitHub Actions file in the cost section below does the same on every pull request.

### Expiry: branches that delete themselves

Neon's [branch expiration](https://neon.com/docs/guides/branch-expiration) takes an `expires_at` time when you create a branch or later, up to 30 days ahead. "A background process monitors branches and deletes them after their expiration time is reached", with their computes. In the Console, "Automatically delete branch after" is checked by default with 1 day selected (presets: 1 hour, 1 day, 7 days). Through the API and CLI, "there is no default". A default or protected branch cannot expire, nor can a branch with children, and resetting a branch from its parent restarts the countdown.

We gave two branches of the 5 GB parent a three-minute expiry, one at creation and one through `PATCH`:

```terminal
{
  "title": "branch expiry, 3 minutes",
  "prompt": "$",
  "steps": [
    { "comment": "branch A: expires_at set at creation; branch B: expires_at set by PATCH" },
    { "cmd": "node scripts/05-expiry.mjs 3", "output": "expires_at on create: gone at 2026-12-09T00:45:46.714Z, 39 s after expires_at, endpoint gone: true\nexpires_at by PATCH: gone at 2026-12-09T00:45:47.287Z, 35 s after expires_at, endpoint gone: true\nwrote results/expiry.json" }
  ]
}
```

Both were gone within 40 seconds of the deadline (we polled every 5 seconds), and so were their computes. The API returned `ttl_interval_seconds` of 179 and 180, so you can read back how long a branch was meant to live. Two branches is a small sample; the point is that cleanup happened without a delete call. That matters for cost: a forgotten branch on Neon keeps its storage and, beyond the included count, $1.50 a month, so a TTL on every preview branch stops them from piling up. Staying under the included count also depends on how many are alive at once.

### Idle: the compute shuts down

Each Neon branch has its own compute, and an unused compute is suspended: after 5 minutes on Free (always on) and Launch (you can turn it off), and after anything from 1 minute to 1 week on Scale. The plans page says "Computes that are suspended do not accrue CU-hours."

We created a branch whose compute suspends after 60 seconds, ran one query, then left it alone. The compute reported `active` at 63 seconds and `idle` at 79 seconds after the query (we polled every 15 seconds), and stayed idle for the remaining five minutes. The next query wakes it: after a suspend, the first query took a median of **962 ms** on the 5 GB branch (10 wake-ups, up to 1.41 s) and 937 ms on the 40 MB branch (5 wake-ups, two of them about 3 seconds), against about 330 ms on a running compute.

So an idle Neon branch costs its storage, which for a child branch is only what it changed ("billed on the minimum of the data changes since creation or the logical data size"), plus $1.50 a month if it is beyond the plan's included branches. No compute.

### Reset from parent: a long-lived branch with today's data

A branch that lives for weeks drifts from its parent. [Reset from parent](https://neon.com/docs/guides/reset-from-parent) replaces all of a branch's databases with "the latest schema and data from its parent branch" in a single operation. The branch keeps its name, ID and compute, so its connection string does not change. Its own changes are lost, and open connections drop during the reset. In the CLI it is `neon branches reset <branch> --parent`; in the API, `POST /projects/{project_id}/branches/{branch_id}/restore` with the parent as `source_branch_id`.

We kept one child of the 5 GB parent and ran seven rounds: insert 100 rows on the child and 1,000 on the parent, reset the child, then poll it with new connections until one sees the parent's new rows.

| 5.07 GB parent, 7 resets                  | Median     | Range          |
| ----------------------------------------- | ---------- | -------------- |
| API response                              | 0.54 s     | 0.46 to 0.60 s |
| Operations finished                       | 3.11 s     | 2.66 to 3.15 s |
| New connection sees the parent's new rows | **3.05 s** | 2.88 to 3.10 s |

In all seven, the child then had the parent's 1,000 new rows and last row ID, its own 100 rows were gone, and its compute host was the same. The first connection after the request waited for the compute to restart and then succeeded.

This is the Neon answer to the long-lived case in the cost section, if your team can share a few branches: rather than many branches that stay open, keep up to nine, per developer or environment, and reset them from `main` when you need fresh data. Within the included branch count there is no branch fee, and a 5 GB reset takes about three seconds. It does not replace 100 environments that must exist at the same time.

### A branch from a past time: restore in seconds

Neon keeps a history window for each project: 6 hours on Free (up to 1 GB of history), 1 day by default on Launch and Scale, configurable up to 7 and 30 days. A new branch can start at any timestamp or LSN in that window (`parent_timestamp` or `parent_lsn` in the create request, `--parent <timestamp>` in the CLI). Neon maps the time to an LSN and builds the branch from its history, copy-on-write, without restoring a backup.

We read the 5 GB parent's clock, waited 3 seconds, inserted 1,000 rows, then created a branch at that clock time plus one second. Seven times:

| 5.07 GB parent, 7 branches from a past time | Median     | Range          |
| ------------------------------------------- | ---------- | -------------- |
| API response                                | 0.58 s     | 0.54 to 0.73 s |
| Operations finished                         | 2.19 s     | 1.70 to 2.42 s |
| First query on the branch                   | **2.42 s** | 1.91 to 2.60 s |

Every branch had the parent's rows up to that moment (the same last row ID as before the insert) and none of the 1,000 rows inserted after it. In the same session, five branches from the parent's current state took a median of 2.05 seconds, so a past point added a few tenths of a second. (That session was slower overall than the morning runs above.) Five more branches from a point 13 minutes back took a median of 2.05 seconds (1.82 to 2.93 s) and had none of the 7,000 rows inserted after it. We did not test points days back in the window.

So restoring a 5 GB database to a chosen moment took about two and a half seconds, next to production rather than over it. Neon can also restore a branch in place; our [Neon vs Supabase benchmarks](/posts/neon-vs-supabase-operational-benchmarks) timed that at 5.6 to 6.9 seconds. On Supabase, "Include data" copies current data into a branch; data from an earlier time means [restoring to a new project](https://supabase.com/docs/guides/platform/clone-project), with a time picker only with the $100-a-month PITR add-on, and a restore time that "can vary depending largely on the volume of data". On PlanetScale, it means restoring a backup into a new branch, on its own cluster. Turso documents a `--timestamp` option for point-in-time branches (not measured).

### What a Neon branch does not do for you

A branch with production data has production data in it, including personal data. Neon also offers schema-only branches and [anonymized branches](/posts/neon-anonymized-branches-what-masking-misses), which mask columns at creation; our test of those found what masking misses. On the Free plan, all branches of a project share its 100 CU-hours a month and its 1 GB of storage, and the eleventh branch is refused.

## The other four, from their docs

None of these were measured. Quotes are from the linked pages, read on 9 December 2026.

### Xata: copy-on-write, no expiry, joining ClickHouse

[Xata](https://xata.io/docs/core-concepts/branching) branches the way Neon does. "A child branch contains the exact schema and data of its parent at the moment of creation", and Xata "uses Copy-on-Write (CoW) at the storage layer", so a branch "completes in seconds even for terabyte-scale databases". The pricing page bills only the changes a branch makes.

Idle branches [hibernate](https://xata.io/docs/core-concepts/scale-to-zero) after a period you set (30 minutes by default), and "You only pay for storage, not compute costs." A Postgres connection wakes a hibernated branch, in about a second on Xata Cloud; requests through Xata's HTTP or WebSocket proxy get a `409 BRANCH_HIBERNATED` error until you wake it.

[Pricing](https://xata.io/pricing): no per-branch fee, a micro instance at $0.012 an hour while it runs, storage at $0.28 per GB-month. There is no free plan, only a free trial (no card) or the open source version on your own servers. Xata documents no time-based expiry, but its [GitHub App](https://xata.io/docs/automations/github-app) creates a preview branch per pull request and deletes it "When a pull request is closed". It publishes no branch limit for Xata Cloud. Also weigh this: Xata's pricing page says "Xata is joining ClickHouse!", and its [announcement](https://xata.io/blog/xata-is-joining-clickhouse) says it will "eventually migrate Xata customers to ClickHouse Managed Postgres".

### Supabase: a project per branch, no data by default

On [Supabase](https://supabase.com/docs/guides/deployment/branching), each branch is "a separate environment with its own Supabase instance and API credentials". "The database schema isn't cloned": a GitHub-connected branch builds it from your migrations, and "By default, new branches do not start with any data or storage objects from your base project." Copying production data needs the Point-in-Time Recovery add-on ($100 a month for 7 days of retention) and the "Include data" option, and then the branch "matches the compute size of your project, which increases its cost."

Preview branches "are automatically deleted when a PR is merged or closed", a real form of cleanup if you use the GitHub integration. Persistent branches stay until you delete them.

A branch [is billed](https://supabase.com/docs/guides/platform/manage-your-usage/branching) per hour like a project: "A branch running on the default Micro Compute size starts at $0.01344 per hour", and "Branches are not covered by the Spend Cap." A Supabase [support article](https://supabase.com/kb/troubleshooting/stopping-compute-charges-for-unused-projects-and-database-branches-6705ea) updated on 4 December 2026 says branches "run on dedicated compute instances that do not support pausing", so persistent branches "accrue compute charges continuously" until deleted. The CLI still has pause commands for preview branches; we could not confirm how a paused preview is billed. Branching needs the Pro plan ($25 a month), and compute credits do not apply to branch compute.

### PlanetScale: empty or schema-only branches, data from backups

PlanetScale has [no free plan](https://planetscale.com/docs/planetscale-plans), and "A payment card is required before the first database."

On [PlanetScale Postgres](https://planetscale.com/docs/postgres/branching), a branch from the Branches page "does not include schema or data"; a branch from a backup "includes both the schema and the data for the selected backup". Each branch runs on its own cluster: a single-node development cluster from $5 a month (prorated, by region), or, for a branch from a backup, "The cluster size, and therefore cost, is inherited from your main parent branch." A database allows 100 development branches by default, adjustable from 1 to 5,000.

On [PlanetScale Vitess](https://planetscale.com/docs/vitess/schema-changes/branching), "only the schema is copied. A new development branch will not have any data stored in it unless you restore from a backup." [Data Branching](https://planetscale.com/docs/vitess/schema-changes/data-branching) creates a branch "with both the schema and data from the latest backup", treated as a production branch. Each database includes twice the hours in the month of development branch time (1,460 hours in an average month), then about $0.014 an hour.

Neither engine documents branch expiry or idle suspension. PlanetScale's branches are built around its schema change workflow (deploy requests), a strong reason to use them on Vitess.

### Turso: copy-on-write SQLite databases

[Turso](https://docs.turso.tech/features/branching) is SQLite-compatible (Turso Cloud runs both libSQL and Turso's Rust rewrite of SQLite), not Postgres, so it fits only if your app can use it. A branch is `turso db create <new> --from-db <parent>`, optionally with `--timestamp` for a point in time: "a separate database instance" with the parent's data. "Branches count towards your plan's database quota" (100 on Free, unlimited on paid plans), and "You will need to manually delete the database branch when you no longer need it."

[Turso says](https://turso.tech/what-is-turso) "Branching a database is a metadata-only operation": a branch shares the parent's storage segments until they diverge, which is copy-on-write. We could not find whether a branch counts toward the storage quota by its changes or its full size, so we price both. Turso has no compute charge: "Idle databases cost only storage", and branching does "not add usage cost". The Free plan needs no card. On 2 October 2026 Supabase [announced it is acquiring Turso](https://supabase.com/blog/supabase-is-acquiring-turso), and says "For existing users, nothing changes."

## What 20 and 100 branches cost

A branch that keeps a compute running bills all month, used or not. A branch that scales to zero bills only while used. We priced two patterns, branch costs only (on top of production), at list prices verified on 2026-12-09 (US dollars, 730-hour month, default regions):

- **Short-lived previews, the usual use of branching:** 100 preview branches a month, one per pull request, each alive 48 hours (then deleted or expired) and used 4 hours in 4 sessions. They are spread over the month, so no more than 9 are alive at once.
- **Long-lived branches, less common:** 20 or 100 development branches alive all month, each used about 40 hours in about 20 sessions.

Every branch runs on the smallest compute and changes about 50 MB. No egress and no charges beyond these:

- **Neon Launch:** 0.25 CU at $0.106 per CU-hour, each session plus the 5-minute suspend tail; 10 branches included per project (the root counts), extra ones $1.50 per branch-month metered hourly; storage $0.35 per GB-month on the changes.
- **Xata Cloud:** micro at $0.012 an hour, each session plus a 30-minute hibernation tail; storage $0.28 per GB-month on the changes.
- **Supabase Pro:** Micro at $0.01344 an hour for every hour the branch exists; no branch disk charge assumed (it counts toward the plan's quota).
- **PlanetScale:** Postgres $5 a month per development branch, prorated. Vitess $10 per 730 hours, after 1,460 included hours.
- **Turso:** plan fee plus storage; low end if a branch counts only its changes, high end if each is a full 1 GB copy. Rows read and written stay within the plan's allowance.

| Service              | 100 previews, 48 h each | 20 branches, all month | 100 branches, all month | Plan needed                                |
| -------------------- | ----------------------: | ---------------------: | ----------------------: | ------------------------------------------ |
| **Neon Launch**      |              **$11.60** |             **$38.93** |             **$248.67** | Launch (no minimum); Free fits 10 branches |
| Xata Cloud           |                   $7.29 |                 $12.28 |                  $61.40 | Pay as you go, no free plan                |
| PlanetScale Postgres |                  $32.88 |                $100.00 |                 $500.00 | A paid database (from $5 a month)          |
| PlanetScale Vitess   |                  $45.75 |                $180.00 |                 $980.00 | A paid database (from $39 a month)         |
| Supabase Pro         |                  $64.51 |                $196.22 |                 $981.12 | Pro ($25 a month)                          |
| Turso (SQLite)       |             $0 to $6.74 |           $0 to $14.99 |         $5.99 to $67.50 | Free, Developer or Scaler                  |

The model is in the repo (`npm run costs`), with every price and its source, so you can change the hours and sizes to match your team.

### Short-lived previews

- **With expiry, Neon's branch fee mostly disappears.** 100 previews of 48 hours average about 7 alive at a time, and we assumed never more than 9. With the root, that stays within Neon's 10 included branches, so you pay compute and storage only: $11.60. If all 100 were open at once, the extra branch-hours would add $8.98, for $20.57. A 48-hour `expires_at` does the cleanup.
- **Xata is cheaper, at $7.29:** no per-branch fee and a lower hourly rate. Supabase and Xata delete previews when the pull request closes; on PlanetScale and Turso you need your own cleanup job.
- **Supabase and PlanetScale bill each preview for all 48 hours it exists,** used or not: $33 to $65.
- **On free plans,** only Neon (10 branches per project, with data) and Turso (branches count against 100 databases) let you branch at all. This pattern nearly fits Neon Free: the branches fit, but 108 CU-hours is just over the Free plan's 100 per project.

This workflow gives every pull request its own Neon branch with a 48-hour expiry, runs your migrations and tests on it, comments the branch name (never the password), and deletes the branch when the pull request closes:

```yaml
# .github/workflows/preview-db.yml
name: preview-db

on:
  pull_request:
    types: [opened, reopened, synchronize, closed]

concurrency:
  group: preview-db-${{ github.event.pull_request.number }}
  cancel-in-progress: false

permissions:
  contents: read
  pull-requests: write

env:
  BRANCH: preview/pr-${{ github.event.pull_request.number }}

jobs:
  preview:
    # Fork and Dependabot pull requests get no Actions secrets; closed ones go to cleanup.
    if: >-
      github.event.action != 'closed' && github.actor != 'dependabot[bot]' &&
      github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false

      - name: Expiry, 48 hours from now
        run: echo "EXPIRES_AT=$(date -u -d '+48 hours' +%Y-%m-%dT%H:%M:%SZ)" >> "$GITHUB_ENV"

      # Creates the branch on the first push and returns the same branch on later pushes.
      - name: Create the Neon branch
        id: branch
        uses: neondatabase/create-branch-action@fb620d43d4c565abaf088b848a4e28e5c4ea4d9c # v6 (6.3.1)
        with:
          project_id: ${{ vars.NEON_PROJECT_ID }}
          api_key: ${{ secrets.NEON_API_KEY }}
          branch_name: ${{ env.BRANCH }}
          parent_branch: main
          expires_at: ${{ env.EXPIRES_AT }}

      - name: Comment the branch, not the password
        if: steps.branch.outputs.created == 'true'
        env:
          GH_TOKEN: ${{ github.token }}
          PR: ${{ github.event.pull_request.number }}
          DB_HOST: ${{ steps.branch.outputs.db_host }}
        run: |
          gh pr comment "$PR" --repo "$GITHUB_REPOSITORY" --body "Preview database: Neon branch \`$BRANCH\` on \`$DB_HOST\`, deleted when this PR closes or at $EXPIRES_AT. Get the connection string with \`neon connection-string $BRANCH\`."

      # The action's outputs are not secrets, and a step's env is printed in its log header.
      # So fetch the connection string here and mask it before anything can print it.
      - name: Connection string, masked
        env:
          NEON_API_KEY: ${{ secrets.NEON_API_KEY }}
          PROJECT_ID: ${{ vars.NEON_PROJECT_ID }}
          BRANCH_ID: ${{ steps.branch.outputs.branch_id }}
        run: |
          uri=$(printf 'Authorization: Bearer %s\n' "$NEON_API_KEY" | curl -sf -H @- \
            "https://console.neon.tech/api/v2/projects/$PROJECT_ID/connection_uri?branch_id=$BRANCH_ID&database_name=neondb&role_name=neondb_owner&pooled=false" |
            jq -r .uri)
          case "$uri" in postgresql://*) ;; *) echo "no connection string"; exit 1 ;; esac
          rest=${uri#*://}; pw=${rest#*:}; pw=${pw%%@*}
          echo "::add-mask::$pw"
          echo "::add-mask::$uri"
          echo "DATABASE_URL=$uri" >> "$GITHUB_ENV"

      - name: Migrate and test
        run: |
          npm ci
          npm run migrate # your migration command, using DATABASE_URL
          npm test

  cleanup:
    if: >-
      github.event.action == 'closed' && github.actor != 'dependabot[bot]' &&
      github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Delete the Neon branch
        # Fails if the 48-hour expiry got there first, which is fine.
        continue-on-error: true
        uses: neondatabase/delete-branch-action@4468d825d5a88ef4012f1705a82f02ec3072f776 # v3.2.1
        with:
          project_id: ${{ vars.NEON_PROJECT_ID }}
          api_key: ${{ secrets.NEON_API_KEY }}
          branch: ${{ env.BRANCH }}
```

- **The expiry is the backstop.** The action sets `expires_at` only when it creates the branch, so the 48 hours count from the first push. If the close event never runs, Neon deletes the branch anyway; a push after that creates a new one.
- **No password in logs or comments.** The action's outputs, including `password` and `db_url`, are not registered as secrets (we checked its v6 source), and GitHub prints a step's `env:` values in its log. So the workflow never passes `db_url` to a step: it fetches the connection string from the Neon API, masks it, and only then puts it in the job's environment. The comment has the branch and host; anyone with access to the Neon project gets the connection string from the CLI or the Console.
- **Forks and Dependabot are skipped,** because their runs get no Actions secrets. Do not switch to `pull_request_target` to get them: it runs with your secrets on untrusted code.
- **Not executed for this post.** We checked the file with `actionlint` but did not run this exact file. Our post on [a Postgres database for every pull request](/posts/postgres-database-per-pull-request-preview) ran a longer version end to end, with schema diffs, a cleanup sweep and what to do when a migration changes.

### Branches kept open all month

Some teams keep a branch per developer or per environment open all month. It is a less common use of branching than previews, and the one where idle compute and per-branch fees show:

```chart
{
  "type": "bar",
  "title": "Branch costs a month, long-lived development branches",
  "unit": "$",
  "caption": "Branches alive all month, used about 40 h each on the smallest compute, ~50 MB of changes each. Branch costs only, on top of production. List prices verified 2026-12-09; assumptions and sources in the post. Turso omitted: it has no compute charge and depends on how branch storage is counted ($0 to $68).",
  "rows": [
    { "label": "Xata", "value": 12.28, "series": "20 branches" },
    { "label": "Xata", "value": 61.4, "series": "100 branches" },
    { "label": "Neon Launch", "value": 38.93, "series": "20 branches" },
    { "label": "Neon Launch", "value": 248.67, "series": "100 branches" },
    { "label": "PlanetScale Postgres", "value": 100, "series": "20 branches" },
    { "label": "PlanetScale Postgres", "value": 500, "series": "100 branches" },
    { "label": "PlanetScale Vitess", "value": 180, "series": "20 branches" },
    { "label": "PlanetScale Vitess", "value": 980, "series": "100 branches" },
    { "label": "Supabase Pro", "value": 196.22, "series": "20 branches" },
    { "label": "Supabase Pro", "value": 981.12, "series": "100 branches" }
  ],
  "series": [
    { "name": "20 branches", "color": "#38bdf8" },
    { "name": "100 branches", "color": "#f59e0b" }
  ]
}
```

- **Idle compute is the big line.** Supabase and PlanetScale bill each branch for all 730 hours, so 100 branches cost $500 to $981 a month. On Neon and Xata, compute bills only for the hours used. Supabase's support article says persistent branches cannot be paused, so the way to stop the charge is to delete the branch.
- **Xata wins this case at list price.** Neon's cost at 100 branches is mostly the branch fee: 91 extra branches at $1.50 is $136.50 of the $248.67, with compute at $110.42 and storage $1.75. Xata has no per-branch fee and a lower hourly rate: $61.40.
- **On Neon, reset instead of keeping more branches open, if 9 are enough.** Up to 9 long-lived branches plus the root fit the 10 included on Launch, so there is no branch fee, and [a reset from the parent](#h3-reset-from-parent-a-long-lived-branch-with-todays-data) brings one up to date in about three seconds at 5 GB. If you need 100 separate environments at once, the numbers above stand.
- **Turso is cheap because it is a different kind of database.** A SQLite-compatible database has no server process of its own to keep running, so nothing bills while idle. If your app is on Postgres, it is not a drop-in option.

## Which one should you pick?

- **You want branches with your real data, fast at any size, that clean themselves up, on Postgres:** Neon. It is the only one of the five with copy-on-write, data, built-in expiry, scale to zero and a Free plan with branching, and it can reset a branch or branch from a past time in seconds. If your app also uses auth, files or functions, those branch with it.
- **You keep many long-lived Postgres branches open and want the lowest list price:** Xata. Copy-on-write with data and hibernation, no per-branch fee. Weigh its announced move to ClickHouse; its GitHub App cleans up preview branches, and you delete the rest yourself.
- **You do not want production data in previews at all:** Supabase's default (schema from migrations, seed data you write) is built for that, and preview branches follow your pull requests. On Neon, schema-only branches do the same.
- **You run MySQL on Vitess, or want deploy requests for schema changes:** PlanetScale. Its branches are a schema workflow first; data comes from backups.
- **You use SQLite or many small databases at the edge:** Turso. Branches are copy-on-write databases with no compute bill, and the Free plan allows 100.

For the Postgres backends side by side, see our [Neon vs Supabase comparison](/comparisons/neon-vs-supabase); for their free plans, the [Supabase alternatives post](/posts/supabase-alternatives-2027); and for rehearsing a schema change on a copy of production, [rehearse migrations on a Neon branch](/posts/rehearse-migrations-on-a-neon-branch).

## Run it yourself

```github
https://github.com/The-DevOps-Daily/neon-branching-measured
```

The repo has one script per measurement, the raw results from 9 December 2026, and the cost model. You need a Neon API key in `NEON_API_KEY` and an organization ID in `NEON_ORG_ID`; the scripts create one project with the two parents, run the tests, and `npm run cleanup` deletes it. Each timing script starts the clock at the API request, then polls Neon's operations and queries the branch in parallel, and counts a run only if the branch returns the rows it should. The reset and past-time scripts use `POST .../branches/{id}/restore` and `parent_timestamp`.

What we did not measure: branches on Xata, Supabase, PlanetScale and Turso (their rows come from docs), databases larger than 5 GB, concurrent branch creation, past-time branches more than 14 minutes back, and regions other than Frankfurt. Our client was outside AWS, so a client in the same region would see lower numbers. Prices are list prices; discounts, credits and committed-use deals change them.
