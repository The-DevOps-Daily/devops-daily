---
title: 'Best Branching Databases in 2027: What a Branch Copies, How Fast It Is, and What 100 Branches Cost'
excerpt: 'Neon, Xata, Supabase, PlanetScale and Turso all say they branch, but a branch means something different on each: the data, the schema only, or an empty database. We compared what each one copies, how it is made, whether it expires on its own and what 20 to 100 branches cost, from live pricing pages on 9 December 2026. Then we timed Neon: a branch of a 5 GB database answered its first query in 1.5 seconds, an expiring branch deleted itself, and an idle branch compute shut down after its timeout.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2026-12-14'
publishedAt: '2026-12-14T07:07:00Z'
updatedAt: '2026-12-14T07:07:00Z'
readingTime: '19 min read'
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

**Short answer:** the word "branch" covers three different things in 2027. On **Neon** and **Xata**, a branch is a copy-on-write clone of a Postgres database: it has the parent's schema and data, and it takes seconds at any size. On **Supabase**, a branch is a new project built from your migrations, with no data unless you pay for point-in-time recovery and turn on "Include data". On **PlanetScale**, a development branch starts empty (Postgres) or with the schema only (Vitess), and data comes from a backup restore. On **Turso**, a branch is a new SQLite-compatible database that shares the parent's storage copy-on-write, with the data.

Neon is the only one of the five where a branch has the parent's data, is copy-on-write, has a built-in expiry date, has its compute scale to zero when idle, and is available on the Free plan. Xata matches it on everything but a time-based expiry and a free plan; Turso has copy-on-write branches with data on its Free plan, but it is not Postgres and its branches do not expire. We checked each of those on a real Neon project: a branch of a **5.07 GB** database answered its first query in a median of **1.49 seconds**, a branch of a 40 MB database in **1.92 seconds**, and every branch had the parent's rows. Two branches with a three-minute expiry deleted themselves, with their computes, 35 and 39 seconds after the deadline. An idle branch compute shut down about a minute after its last query.

Neon is not the cheapest everywhere. At list prices, **Xata** costs less for many long-lived branches, because it has no per-branch fee. Turso has no compute charge at all. We show the numbers below.

## TL;DR

- **What a branch copies.** Neon: schema and data (schema-only is an option). Xata: schema and data. Supabase: schema from your migrations, no data by default. PlanetScale Postgres: nothing, or schema and data restored from a backup. PlanetScale Vitess: schema only, or data from the latest backup. Turso: schema and data.
- **How it is made.** Copy-on-write on Neon, Xata and Turso, so size does not change the time to create. A new project or cluster on Supabase and PlanetScale, with data only through a backup restore.
- **Expiry.** Neon branches take an `expires_at` time up to 30 days ahead, then Neon deletes them; in the Neon Console, a new branch is set to delete itself after 1 day unless you untick it. Supabase and Xata delete preview branches when their pull request closes, through their GitHub integrations. PlanetScale and Turso document no expiry: you delete branches yourself.
- **Idle compute.** Neon suspends a branch compute after 5 minutes (configurable on paid plans) and charges no compute while it is suspended. Xata hibernates after 30 minutes by default. Supabase and PlanetScale bill a branch for every hour it runs, and document no automatic sleep. Turso has no compute charge.
- **20 to 100 branches, kept all month** (branch costs only, list prices): Neon Launch $39 to $249, Xata $12 to $61, PlanetScale Postgres $100 to $500, PlanetScale Vitess $180 to $980, Supabase $196 to $981, Turso $0 to $68.
- **100 short-lived preview branches a month**, each deleted after 48 hours and no more than 9 alive at once: Neon $11.60 (with expiry doing the cleanup), Xata $7.29, PlanetScale $33 to $46, Supabase $64.51, Turso $0 to $6.74.

## Prerequisites

- A database you want to copy for previews, tests, migration rehearsals or AI agent runs
- To repeat the Neon measurements: Node.js 20.19 or newer, a Neon API key and `psql` (optional)

## How we compared

**Prices and limits.** Every price, limit and quote below comes from the vendor's live pricing page or docs, read on 9 December 2026 (verified on 2026-12-09). Each section links its sources. These pages change often: Neon's plans page was updated the day before we read it, and Xata and Turso are both changing owners (more on that below). Check the linked page before you commit.

**Measurements.** We measured Neon only. It was the only service here where we could create branches without a paid plan of our own for this post: Supabase branching needs Pro, PlanetScale has no free plan and needs a card, and Xata Cloud is a free trial. Turso has a free plan with branching, but we had no account and did not add one for this post. Rows for those four come from their docs and are marked as not measured.

On Neon, we used one project in AWS Frankfurt (`aws-eu-central-1`, Postgres 18) on an organization that is on the Scale plan; branching works the same way on Free, with a 10-branch limit. The project had two parent branches:

- **small:** 100,000 rows, 40 MB on disk (`pg_database_size`)
- **large:** 15 million rows, 5.07 GB on disk

The client was a small Linux machine on a home connection in Europe, outside AWS. A new connection plus one query to an already running compute took about 330 ms from there, so every number below includes that floor.

1. **Time to create (10 branches per parent).** The clock starts at the API request that creates the branch with its own compute (0.25 to 1 CU, where a CU, compute unit, is about 1 vCPU and 4 GB of RAM). It stops when the first connection to the branch has returned the parent's last row ID and closed. In parallel we recorded when Neon's create operations finished. Each branch was deleted before the next run.
2. **Cold start (15 wake-ups).** We suspended a branch compute through the API, waited until it reported `idle`, then timed a new connection and one query.
3. **Expiry (2 branches).** One branch got `expires_at` three minutes ahead when it was created; the other got it later with a `PATCH`. We polled every 5 seconds until the API returned 404.
4. **Idle (1 branch, 6 minutes).** A branch compute with a 60-second suspend timeout, one query, then no traffic while we polled its state every 15 seconds.

The scripts and raw results are in the repo at the end of this post. The measurements ran on 9 December 2026 (UTC).

## Three kinds of branch

Before comparing prices, it helps to know which of three things a product means by "branch":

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

- **Copy-on-write, with data.** The branch starts as a pointer to the parent's storage at a point in time. Nothing is copied when you create it, and writes on the branch go to new pages that only the branch sees. Creation time does not depend on size, and storage grows only with what the branch changes.
- **Restore from a backup, with data.** The service restores a backup into a new instance. You get real data, but the time can depend on size, and the new instance is billed like any other.
- **Schema only, or nothing.** The branch is a new database built from your migrations, or an empty one. It is fast and safe, but your tests run against whatever seed data you write.

Neither the second nor the third kind is wrong. A schema-only branch keeps production data out of preview environments, which is why Supabase made it the default. But "branch" in a product's marketing does not tell you which of the three you get.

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

[Neon](https://neon.com/docs/introduction/branching), part of Databricks, describes a branch as "a copy-on-write clone of your data", created "from a current or past state". The database itself is Lakebase Postgres, and a branch also copies sequences and identity columns, so inserts on the branch continue where the parent left off. Since September 2026 the rest of the Neon backend branches with it: Managed Better Auth users live in the `neon_auth` schema, and each branch gets its own storage namespace, function deployment and AI Gateway endpoint. We tested that whole-backend branch in our [backend-as-a-service comparison](/posts/backend-as-a-service-options-2027); this post looks at the database branch only.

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

The 5 GB branches were not slower than the 40 MB ones; the medians differ by less than half a second, in the other direction. That is what copy-on-write predicts: creating the branch copies no data, so the time is the API call plus starting a compute. Every branch reported the same `pg_database_size` as its parent (5,072,289,792 bytes on the large one), and its last row ID matched. The first query often succeeded before Neon's create operations reported finished, because the connection itself starts the compute.

An earlier measurement in our [RDS alternatives post](/posts/rds-alternatives-postgres-measured), from a different client in Frankfurt with 1 CU computes, found the same pattern: 2.70 seconds at 0.16 GB and 2.72 seconds at 1.58 GB.

This is the call the script makes. One request creates the branch and its compute:

```bash
curl -s -X POST "https://console.neon.tech/api/v2/projects/$PROJECT_ID/branches" \
  -H "Authorization: Bearer $NEON_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
    "branch": { "name": "preview-pr-123", "expires_at": "2026-12-16T07:00:00Z" },
    "endpoints": [{ "type": "read_write", "autoscaling_limit_min_cu": 0.25, "autoscaling_limit_max_cu": 1 }]
  }'
```

With the Neon CLI, the same branch is `neon branches create --name preview-pr-123 --expires-at 2026-12-16T07:00:00Z`. To run that on every pull request from GitHub Actions, see [how to give every pull request its own Postgres database](/posts/postgres-database-per-pull-request-preview).

### Expiry: branches that delete themselves

Neon's [branch expiration](https://neon.com/docs/guides/branch-expiration) takes an `expires_at` time when you create a branch or later. "A background process monitors branches and deletes them after their expiration time is reached", with their computes. The limit is 30 days ahead. In the Console, "Automatically delete branch after" is checked by default with 1 day selected (the presets are 1 hour, 1 day and 7 days). Through the API and CLI, "there is no default": if you do not set it, the branch stays. Three restrictions: a default or protected branch cannot expire, a branch with children cannot expire, and resetting a branch from its parent restarts the countdown.

We gave two branches of the 5 GB parent a three-minute expiry, one at creation and one through `PATCH` afterwards:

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

Both were gone within 40 seconds of the deadline (we polled every 5 seconds), and so were their computes. The API returned `ttl_interval_seconds` of 179 and 180, so you can read back how long a branch was meant to live. Two branches is a small sample; the point is that cleanup happened without a delete call.

This matters for cost as much as for tidiness. A forgotten branch on most services keeps billing. On Neon, an extra branch costs $1.50 a month and a forgotten one keeps its storage, so a TTL on every preview branch is the cheap way to stay under the included branch count.

### Idle: the compute shuts down

On Neon, each branch has its own compute, and a compute that is not used is suspended: after 5 minutes on Free (always on) and Launch (you can turn it off), and after anything from 1 minute to 1 week on Scale. The plans page says "Computes that are suspended do not accrue CU-hours."

We created a branch whose compute suspends after 60 seconds, ran one query, then left it alone. The compute reported `active` at 63 seconds and `idle` at 79 seconds after the query (we polled every 15 seconds), and stayed idle for the remaining five minutes. The next query wakes it. When we suspended a branch compute and then connected, the first query took a median of **962 ms** on the 5 GB branch (10 wake-ups, up to 1.41 s) and 937 ms on the 40 MB branch (5 wake-ups, two of them about 3 seconds), against about 330 ms for a new connection to a running compute.

So an idle Neon branch costs its storage, which for a child branch is only what it changed ("billed on the minimum of the data changes since creation or the logical data size"), plus $1.50 a month if it is beyond the plan's included branches. No compute.

### What a Neon branch does not do for you

A branch with production data has production data in it, including personal data. Neon also offers schema-only branches and [anonymized branches](/posts/neon-anonymized-branches-what-masking-misses), which mask columns at creation; our test of those found what masking misses. On the Free plan, all branches of a project share its 100 CU-hours a month and its 1 GB of storage, and the eleventh branch is refused.

## The other four, from their docs

None of these were measured. Quotes are from the linked pages, read on 9 December 2026.

### Xata: copy-on-write, no expiry, joining ClickHouse

[Xata](https://xata.io/docs/core-concepts/branching) is the closest to Neon in how it branches. "A child branch contains the exact schema and data of its parent at the moment of creation", and Xata "uses Copy-on-Write (CoW) at the storage layer to create branches instantly", so a branch "completes in seconds even for terabyte-scale databases". Branches share storage with their source, and the pricing page bills only the changes a branch makes.

Idle branches [hibernate](https://xata.io/docs/core-concepts/scale-to-zero) after a period you set (30 minutes by default), and "You only pay for storage, not compute costs." A Postgres connection wakes a hibernated branch, in about a second on Xata Cloud; requests through Xata's HTTP or WebSocket proxy get a `409 BRANCH_HIBERNATED` error until you wake it.

The [pricing](https://xata.io/pricing) is the simplest of the five: no per-branch fee, a micro instance at $0.012 an hour while it runs, and storage at $0.28 per GB-month. There is no free plan, only a free trial (no card) or the open source version on your own servers. Xata documents no time-based expiry, but its [GitHub App](https://xata.io/docs/automations/github-app) creates a preview branch per pull request and deletes it "When a pull request is closed". It does not publish a branch limit for Xata Cloud. One more thing to weigh: Xata's pricing page says "Xata is joining ClickHouse!", and Xata's [announcement](https://xata.io/blog/xata-is-joining-clickhouse) says it will "eventually migrate Xata customers to ClickHouse Managed Postgres".

### Supabase: a project per branch, no data by default

On [Supabase](https://supabase.com/docs/guides/deployment/branching), each branch is "a separate environment with its own Supabase instance and API credentials". "The database schema isn't cloned": a GitHub-connected branch builds it from the migrations in your repository, and "By default, new branches do not start with any data or storage objects from your base project." To copy production data, you need the Point-in-Time Recovery add-on ($100 a month for 7 days of retention) and the "Include data" option in the dashboard, and then the branch "matches the compute size of your project, which increases its cost."

Preview branches "are automatically deleted when a PR is merged or closed", which is a real form of expiry if you use the GitHub integration. Persistent branches stay until you delete them.

A branch [is billed](https://supabase.com/docs/guides/platform/manage-your-usage/branching) per hour like a project: "A branch running on the default Micro Compute size starts at $0.01344 per hour", and "Branches are not covered by the Spend Cap." There is no automatic sleep. A Supabase [support article](https://supabase.com/kb/troubleshooting/stopping-compute-charges-for-unused-projects-and-database-branches-6705ea) updated on 4 December 2026 says branches "run on dedicated compute instances that do not support pausing", so persistent branches "accrue compute charges continuously" until you delete them. The CLI still has pause commands for preview branches; we could not confirm how a paused preview is billed. Branching needs the Pro plan ($25 a month), and the billing FAQ says compute credits do not apply to branch compute.

### PlanetScale: empty or schema-only branches, data from backups

PlanetScale has [no free plan](https://planetscale.com/docs/planetscale-plans), and "A payment card is required before the first database."

On [PlanetScale Postgres](https://planetscale.com/docs/postgres/branching), a branch created from the Branches page "does not include schema or data". A branch created from a backup "includes both the schema and the data for the selected backup". Each branch runs on its own cluster. A branch from the Branches page starts on a single-node development cluster, from $5 a month (prorated, depending on region); for a branch from a backup, "The cluster size, and therefore cost, is inherited from your main parent branch." A database allows 100 development branches by default, adjustable from 1 to 5,000.

On [PlanetScale Vitess](https://planetscale.com/docs/vitess/schema-changes/branching), "only the schema is copied. A new development branch will not have any data stored in it unless you restore from a backup." [Data Branching](https://planetscale.com/docs/vitess/schema-changes/data-branching) creates a branch "with both the schema and data from the latest backup", and such branches "are treated as production branches". Each database includes twice the hours in the month of development branch time (1,460 hours in an average month), then about $0.014 an hour.

Neither engine documents branch expiry or idle suspension. PlanetScale's branches are built around its schema change workflow (deploy requests), which is a strong reason to use them on Vitess.

### Turso: copy-on-write SQLite databases

[Turso](https://docs.turso.tech/features/branching) is SQLite-compatible (Turso Cloud runs both libSQL and Turso's own Rust rewrite of SQLite), not Postgres, so it belongs here only if your app can use it. A branch is `turso db create <new> --from-db <parent>`, optionally with `--timestamp` for a point in time, and it is "a separate database instance" with the parent's data. "Branches count towards your plan's database quota" (100 on Free, unlimited on paid plans), and "You will need to manually delete the database branch when you no longer need it."

Under the hood, [Turso says](https://turso.tech/what-is-turso) "Branching a database is a metadata-only operation": a branch shares the parent's storage segments until the two diverge. That is copy-on-write, like Neon and Xata. What we could not find is how a branch counts toward the plan's storage quota, only its changes or its full size, so we price both. Turso has no compute charge: "Idle databases cost only storage", and branching does "not add usage cost". The Free plan needs no card. On 2 October 2026 Supabase [announced it is acquiring Turso](https://supabase.com/blog/supabase-is-acquiring-turso), and says "For existing users, nothing changes."

## What 20 and 100 branches cost

This is where the mechanism turns into money. A branch that keeps a compute running bills all month whether anyone uses it or not. A branch that scales to zero bills only while used.

**Assumptions.** These are the costs of the branches only, on top of what you already pay for production, at list prices verified on 2026-12-09 (US dollars, 730-hour month, default regions):

- **Scenario A, long-lived:** 20 or 100 development branches alive all month. Each is used about 40 hours a month in about 20 sessions, on the smallest compute, and changes about 50 MB of data.
- **Scenario B, short-lived:** 100 preview branches a month, each alive for 48 hours (one per pull request, then deleted or expired), used 4 hours in 4 sessions. They are spread over the month, so no more than 9 are alive at once.
- **Neon Launch:** 0.25 CU at $0.106 per CU-hour, each session plus the 5-minute suspend tail; 10 branches included per project (the root counts), extra ones $1.50 per branch-month metered hourly; storage $0.35 per GB-month on the changes.
- **Xata Cloud:** micro at $0.012 an hour, each session plus a 30-minute hibernation tail; storage $0.28 per GB-month on the changes.
- **Supabase Pro:** Micro at $0.01344 an hour for every hour the branch exists; no branch disk charge assumed (it counts toward the plan's quota).
- **PlanetScale Postgres:** $5 a month per development branch, prorated. **Vitess:** $10 per 730 hours, after 1,460 included hours.
- **Turso:** plan fee plus storage; low end if a branch counts only its changes, high end if each counts as a full 1 GB copy. Rows read and written stay within the plan's allowance.
- **Everyone:** no egress, and no charges beyond the ones listed.

| Service              | 20 branches, all month | 100 branches, all month | 100 previews, 48 h each | Plan needed                                |
| -------------------- | ---------------------: | ----------------------: | ----------------------: | ------------------------------------------ |
| **Neon Launch**      |             **$38.93** |             **$248.67** |              **$11.60** | Launch (no minimum); Free fits 10 branches |
| Xata Cloud           |                 $12.28 |                  $61.40 |                   $7.29 | Pay as you go, no free plan                |
| PlanetScale Postgres |                $100.00 |                 $500.00 |                  $32.88 | A paid database (from $5 a month)          |
| PlanetScale Vitess   |                $180.00 |                 $980.00 |                  $45.75 | A paid database (from $39 a month)         |
| Supabase Pro         |                $196.22 |                 $981.12 |                  $64.51 | Pro ($25 a month)                          |
| Turso (SQLite)       |           $0 to $14.99 |         $5.99 to $67.50 |             $0 to $6.74 | Free, Developer or Scaler                  |

```chart
{
  "type": "bar",
  "title": "Branch costs a month, long-lived development branches",
  "unit": "$",
  "caption": "Scenario A: branches alive all month, used about 40 h each on the smallest compute, ~50 MB of changes each. Branch costs only, on top of production. List prices verified 2026-12-09; assumptions and sources in the post. Turso omitted: it has no compute charge and depends on how branch storage is counted ($0 to $68).",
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

What the numbers say:

- **Idle compute is the big line.** Supabase and PlanetScale bill each branch for all 730 hours, used or not, so 100 branches cost $500 to $981 a month. On Neon and Xata, the same branches bill compute only for the hours they are used. Supabase's own support article says persistent branches cannot be paused, so the way to stop the charge is to delete the branch.
- **Neon's cost at 100 long-lived branches is mostly the branch fee:** 91 extra branches at $1.50 is $136.50 of the $248.67; compute is $110.42 and storage $1.75. Xata has no per-branch fee and a lower hourly rate, so it is cheaper at list price here. That is a real win for Xata if you keep many branches open all month.
- **With expiry, Neon's branch fee mostly disappears.** In scenario B, 100 previews of 48 hours average about 7 alive at a time, and we assumed never more than 9. With the root, that stays within Neon's 10 included branches, so you pay compute and storage only: $11.60. If all 100 were open at once, the extra branch-hours would add $8.98, for $20.57. A 48-hour `expires_at` does the cleanup on Neon. Supabase and Xata delete previews when the pull request closes, through their GitHub integrations; on PlanetScale and Turso you need your own cleanup job.
- **Turso is cheap because it is a different kind of database.** A SQLite-compatible database has no server process of its own to keep running, so there is nothing to bill while idle. If your app is on Postgres, Turso is not a drop-in option.
- **On free plans,** only Neon (10 branches per project, with data) and Turso (branches count against 100 databases) let you branch at all. Scenario B nearly fits Neon Free: with no more than 9 previews at once the branches fit, but 108 CU-hours is just over the Free plan's 100 per project.

The model is in the repo (`npm run costs`), with every price and its source, so you can change the hours and sizes to match your team.

## Which one should you pick?

- **You want branches with your real data, fast at any size, that clean themselves up, on Postgres:** Neon. It is the only one of the five with all of copy-on-write, data, built-in expiry, scale to zero and a Free plan with branching. If your app also uses auth, files or functions, those branch with it.
- **You keep many long-lived Postgres branches open and want the lowest list price:** Xata. Copy-on-write with data and hibernation, no per-branch fee. Weigh the move to ClickHouse it has announced; its GitHub App cleans up preview branches, and you delete the rest yourself.
- **You do not want production data in previews at all:** Supabase's default (schema from migrations, seed data you write) is built for that, and preview branches follow your pull requests. On Neon, schema-only branches do the same.
- **You run MySQL on Vitess, or want deploy requests for schema changes:** PlanetScale. Its branches are a schema workflow first; data comes from backups.
- **You use SQLite or many small databases at the edge:** Turso. Branches are copy-on-write databases with no compute bill, and the Free plan allows 100.

For the Postgres backends side by side, see our [Neon vs Supabase comparison](/comparisons/neon-vs-supabase); for their free plans, the [Supabase alternatives post](/posts/supabase-alternatives-2027); and for rehearsing a schema change on a copy of production, [rehearse migrations on a Neon branch](/posts/rehearse-migrations-on-a-neon-branch).

## Run it yourself

```github
https://github.com/The-DevOps-Daily/neon-branching-measured
```

The repo has one script per measurement, the raw results from 9 December 2026, and the cost model. You need a Neon API key in `NEON_API_KEY` and an organization ID in `NEON_ORG_ID`; the scripts create one project with the two parents, run the tests, and `npm run cleanup` deletes it. The core of the timing loop:

```javascript
const t0 = performance.now();
const res = await api('POST', `/projects/${projectId}/branches`, {
  branch: { name: `bench-${size}-${Date.now()}`, parent_id: parent.branchId },
  endpoints: [{ type: 'read_write', autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 1 }],
});
const apiMs = performance.now() - t0;
// Poll the create operations and, at the same time, query the new branch until it answers.
const [opsMs, q] = await Promise.all([
  waitOps(projectId, res.operations).then(() => performance.now() - t0),
  firstQuery(
    connString(state, res.endpoints[0].host),
    'select max(id)::bigint as max_id from items'
  ),
]);
// Pass only if the branch returns the parent's last row: the data came with it.
```

What we did not measure: branches on Xata, Supabase, PlanetScale and Turso (their rows come from docs), databases larger than 5 GB, concurrent branch creation, and regions other than Frankfurt. Our client was outside AWS, so a client in the same region would see lower numbers. Prices are list prices; discounts, credits and committed-use deals change them.
