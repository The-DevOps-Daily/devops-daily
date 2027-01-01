---
title: 'Heroku Postgres Alternatives in 2027: What You Pay and Get'
excerpt: "Heroku Postgres plans next to Neon, Supabase, Amazon RDS and DigitalOcean Managed PostgreSQL at three sizes, from each vendor's pricing page on 30 December 2026: monthly price, restore window, connection limits, branching and failover. Then the move itself: why Neon's import assistant does not take Heroku, and the dump, restore and cutover steps that do."
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2027-01-14'
publishedAt: '2027-01-14T15:00:00Z'
updatedAt: '2027-01-14T15:00:00Z'
readingTime: '17 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Postgres
  - Heroku
  - Neon
  - Supabase
  - AWS RDS
  - DigitalOcean
  - Database Migration
trackCampaign: 'neon'
---

**Short answer:** for most apps leaving Heroku Postgres, we would move to **Neon**. A side project fits its Free plan, a small production app usually costs about the same as Heroku Standard-0 on the Launch plan, and you get three things Heroku's Essential, Standard and Premium plans do not have: a copy-on-write copy of the database, with its data, for every pull request in seconds; compute that scales down when traffic drops; and storage priced per GB instead of tied to a plan size. Neon is not the cheapest home for a database that runs flat out 24 hours a day with a standby node. DigitalOcean and Amazon RDS win that case, and we show the numbers below.

In February 2026 Heroku announced a move to a sustaining engineering model. Its [update post](https://www.heroku.com/blog/an-update-on-heroku/), revised on 4 December 2026, says existing customers keep their pricing and service, and new Enterprise contracts are offered only in limited cases. Heroku Postgres still ships changes, including the new Advanced tier. Nothing is forcing you off it this month, but a lot of teams are pricing the exit, so this is what the move costs and what you get for it.

This post is about the database only. For where to run the app itself, see our [Heroku alternatives for apps](/posts/heroku-alternatives-2026).

## TL;DR

| Monthly price (USD, 30 Dec 2026)      | Side project: 0.5 to 1 GB | Small production: 4 GB RAM, 20 GB data | With failover: 8 GB RAM, 100 GB data |
| ------------------------------------- | ------------------------- | -------------------------------------- | ------------------------------------ |
| Heroku Postgres                       | $5 (Essential-0)          | $50 (Standard-0, no failover)          | $350 (Premium-2)                     |
| Neon                                  | $0 (Free)                 | $45.69 to $84.38 (Launch)              | $197.06 to $359.12 (Scale)           |
| Supabase                              | $25 (Pro)                 | $76.50 (Pro + Medium)                  | $136.50 (Pro + Large, no standby)    |
| Amazon RDS for PostgreSQL (us-east-1) | $13.98 (db.t4g.micro)     | $49.75 (db.t4g.medium)                 | $269.01 (db.m7g.large Multi-AZ)      |
| DigitalOcean Managed PostgreSQL       | $15.15 (1 GiB)            | $60.90 (4 GiB)                         | $244.20 (8 GiB + standby)            |

The two Neon numbers in each paid column are a compute that autoscales and averages half its maximum size, and a compute that runs at its full size all month. Every assumption is in [How we priced it](#how-we-priced-it).

## Prerequisites

- A Heroku app with a Heroku Postgres add-on, and the [Heroku CLI](https://devcenter.heroku.com/articles/heroku-cli) logged in
- `pg_dump` and `pg_restore` from a PostgreSQL client at least as new as your Heroku database's major version
- A Neon account: the Free plan covers a rehearsal of a database under 1 GB; anything larger needs Launch, billed by usage

## How we priced it

Every price and limit comes from the vendors' own pages, read on 30 December 2026: the [Heroku pricing page](https://www.heroku.com/pricing/) and [Heroku Postgres plans article](https://devcenter.heroku.com/articles/heroku-postgres-plans), [Neon pricing](https://neon.com/pricing) and [Neon plans](https://neon.com/docs/introduction/plans), [Supabase pricing](https://supabase.com/pricing), the [AWS Price List API](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/us-east-1/index.csv) for RDS (publication date 18 December 2026, because the RDS pricing page renders its tables in the browser), and [DigitalOcean's PostgreSQL pricing docs](https://docs.digitalocean.com/products/databases/postgresql/details/pricing/). We did not run any of these databases for this post, so there are no latency or throughput numbers here.

On the Heroku side we price the Essential, Standard and Premium plans, which is what most apps run today. Heroku's newer Advanced tier (compute and storage billed separately, 100 GB included and extra storage per GB) lists no prices on the pages above, so it is not in the table.

A month is 730 hours. Prices are on-demand list prices in USD, before tax, credits, free trials and reserved-instance discounts. Data transfer is left out: Heroku includes it, Neon Launch and Scale include 500 GB a month per project, Supabase includes 250 GB, RDS bills data transfer out under AWS rules, and DigitalOcean's docs say database traffic does not count against its bandwidth billing.

The three sizes:

- Side project: between 500 MB and 1 GB of data, traffic a few hours a day, no failover. Supabase's Free plan stops at 500 MB, so it needs Pro here; below 500 MB, Supabase Free and Neon Free both cost $0.
- Small production: a 4 GB RAM database with 20 GB of data, always reachable. Neon Launch is priced two ways: autoscaling between 0.25 and 1 CU and averaging 0.5 CU (365 CU-hours), or fixed at 1 CU all month (730 CU-hours). One CU is about 4 GB of RAM. Supabase is Pro ($25, which includes $10 of compute credits) plus the Medium compute at its listed $60 a month, plus 12 GB of disk over the included 8 GB.
- With failover: 8 GB of RAM and 100 GB of data on a plan with an uptime SLA or a standby. Neon Scale is priced averaging 1 CU (autoscaling up to 2 CU) and fixed at 2 CU. RDS is Multi-AZ with gp3 storage at $0.23 per GB-month. DigitalOcean is the Standard 8 GiB, 4 vCPU node plus one standby at the same price. DigitalOcean is rolling out a change that stops new Standard clusters from going above 4 GiB or adding standby nodes, for now on a subset of accounts ([plan changes](https://docs.digitalocean.com/release-notes/upcoming/dbaas-plan-changes/)). If your account is affected, the Advanced edition starts at $130 per 8 GiB node, so two nodes are at least $260 plus storage at $0.115 per GiB.

Storage is priced at the data size. Supabase, RDS and DigitalOcean bill provisioned disk, which needs headroom for WAL and growth, so their real storage line is somewhat higher than shown; Neon bills the data stored plus restore history, at $0.20 per GB-month of changed data. Neither the headroom nor the history is in the table.

## What you get at each price

Price is half the decision. The other half is what a plan does on a bad day: how far back you can restore, how many connections your dynos can open, and what happens to the bill when the data grows.

| Small production tier (30 Dec 2026) | Heroku Standard-0                | Neon Launch                                      | Supabase Pro + Medium                           | RDS db.t4g.medium                  | DigitalOcean 4 GiB            |
| ----------------------------------- | -------------------------------- | ------------------------------------------------ | ----------------------------------------------- | ---------------------------------- | ----------------------------- |
| Restore to a past time              | 4 days (rollback)                | Up to 7 days (instant restore)                   | 7 days of daily backups; PITR $100/mo           | Automated backups, up to 35 days   | 7 days PITR, included         |
| Connections                         | 200; pooler up to 10,000 clients | 450 at 1 CU; pooler up to 10,000 clients         | 120 direct; 600 pooler clients                  | Set by instance memory             | 97 backend; pools up to 1,000 |
| Storage                             | 64 GB cap, then a bigger plan    | $0.35 per GB-month, no cap                       | 8 GB included, $0.125 per GB after              | $0.115 per GB-month (gp3)          | 60 GiB included, $0.215/GiB   |
| Copies for previews and tests       | Fork (full copy, a new add-on)   | Branches with data, 10 included per project      | Branches, $0.01344 per hour, no data by default | Snapshot restore to a new instance | Fork to a new cluster         |
| Idle cost                           | Full price                       | Scales to zero after 5 minutes (can be disabled) | Full price                                      | Full price                         | Full price                    |

Two rows explain most of our recommendation.

The connection row matters on Heroku more than it looks. Each dyno process runs its own pool, so 10 web dynos with a Puma pool of 5 can open up to 50 connections, and Essential plans allow 20 or 40 with no pooler. Standard-0 allows 200 and offers Heroku's [server-side pooler](https://devcenter.heroku.com/articles/postgres-connection-pooling), which accepts 10,000 clients and uses up to 75% of those 200 slots. Neon's [pooler](https://neon.com/docs/connect/connection-pooling) also accepts 10,000 clients, and a 1 CU compute allows 450 connections behind it (a few are reserved for Neon), so at a similar price you get about twice the backend connections.

The storage row decides when the bill jumps. Heroku ties disk to the plan: Standard-0 holds 64 GB, and the next step up, Standard-2, is $200 a month for 256 GB. On Neon a database that grows from 60 GB to 80 GB adds $7 a month and nothing else changes. RDS and DigitalOcean also sell storage separately, which is one reason they are cheaper than Heroku at the larger sizes.

```chart
{
  "type": "bar",
  "title": "Monthly price, small production database (4 GB RAM, 20 GB data)",
  "unit": "$",
  "precision": 2,
  "caption": "List prices on 30 December 2026, USD, 730-hour month, data transfer excluded. Neon Launch depends on load: the autoscaling row averages 0.5 CU, the fixed row runs 1 CU all month.",
  "method": "Plan prices from each vendor's pricing page; RDS from the AWS Price List API (us-east-1, on-demand, Single-AZ, 20 GB gp3).",
  "source": { "label": "Neon pricing", "url": "https://neon.com/pricing" },
  "summary": "Neon Launch with autoscaling, RDS db.t4g.medium and Heroku Standard-0 cost about the same, while a fixed 1 CU Neon compute costs the most.",
  "rows": [
    { "label": "Neon Launch, autoscaling", "value": 45.69, "series": "Neon" },
    { "label": "RDS db.t4g.medium", "value": 49.75, "series": "Other" },
    { "label": "Heroku Standard-0", "value": 50.0, "series": "Heroku" },
    { "label": "DigitalOcean 4 GiB", "value": 60.9, "series": "Other" },
    { "label": "Supabase Pro + Medium", "value": 76.5, "series": "Other" },
    { "label": "Neon Launch, fixed 1 CU", "value": 84.38, "series": "Neon" }
  ],
  "series": [
    { "name": "Neon", "color": "#10b981" },
    { "name": "Heroku", "color": "#7c3aed" },
    { "name": "Other", "color": "#64748b" }
  ]
}
```

## Neon: the closest fit for a Heroku app

Neon is Postgres (the database product is now called Lakebase Postgres, since Neon joined Databricks) with storage and compute split apart. That split is where its differences from Heroku come from.

### Branches replace forks and seeded review apps

On Heroku, a copy of production is a fork: a new add-on, billed as its own plan, that copies the data before you can use it. Review apps get their own add-ons and start empty unless a script seeds them. A Neon branch is a copy-on-write copy of a project at a point in time, with the data, and it is ready in seconds. When we measured branching in December, a branch of a 5 GB database answered its first query in 1.5 seconds; the full method is in our [branching databases comparison](/posts/best-branching-databases-2027).

That changes how you test migrations. Instead of hoping a schema change behaves on production-sized data, you [rehearse it on a branch](/posts/rehearse-migrations-on-a-neon-branch) and throw the branch away.

### You pay for the compute you use

Heroku bills a fixed plan price, prorated to the second, whether the database is busy or not. Neon bills CU-hours: a compute autoscales between the sizes you set and, on Free and Launch, [scales to zero after 5 minutes](https://neon.com/docs/manage/computes) without queries. Neon's docs put the wake-up at a few hundred milliseconds on the first query. For staging databases, internal tools and apps with office-hours traffic, that is where the savings in the table come from.

### Restore is a branch, not a new database

Heroku Standard rolls back 4 days and Premium 7 days, and a rollback creates a new database that you then promote. Essential plans have no rollback at all; you get logical backups that you schedule (7 daily and 1 weekly kept) and up to 5 manual ones. Neon keeps a history window of up to 7 days on Launch and 30 days on Scale. Inside it you can restore the branch in place, or create a new branch at the exact moment before the mistake, query it next to production, and copy back only the rows you lost.

### Where Neon is not the pick

A database that runs at full size 24 hours a day gets nothing from scale to zero. At a fixed 1 CU, Neon Launch is $84.38 a month in our small production case, against $50 for Heroku Standard-0 and $49.75 for RDS. At the failover size, a fixed 2 CU on Scale is $359.12, the most expensive row in the table.

Neon also handles failure differently from a standby. Its [high availability](https://neon.com/docs/introduction/high-availability) comes from storage replicated across availability zones and a stateless compute that is restarted elsewhere: seconds for a Postgres crash or VM failure, and 1 to 10 minutes if a whole zone fails. There is no hot standby waiting. If your requirement is a standby that is already running, Heroku Premium, RDS Multi-AZ and DigitalOcean with a standby node are built that way, though they are not instant either: Heroku confirms a failure for [two minutes](https://devcenter.heroku.com/articles/heroku-postgres-ha) before it fails over, and AWS documents [60 to 120 seconds](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.Failover.html) for a Multi-AZ failover.

## The other three, briefly

### Supabase: when you want the whole backend

Supabase is the right move if you want more than a database: auth, file storage, realtime and edge functions in one project, with mature client SDKs. Database-only, it costs more than autoscaling Neon at the small size and less than Neon Scale at the failover size, where its row has no standby. Pro is a $25 base fee plus compute per project, and point-in-time recovery is a $100 add-on for 7 days. The Free plan pauses a project after a week without activity. Our [Neon vs Supabase comparison](/comparisons/neon-vs-supabase) covers the differences beyond price.

### Amazon RDS: cheap steady compute, more to run yourself

Amazon RDS for PostgreSQL has the cheapest steady compute in our small production case, and Multi-AZ gives you a standby. You also take on networking that Heroku hid from you (VPC, subnet groups, security groups) and, if you stay on an old major version, Extended Support charges. The `db.t4g` sizes are burstable, and CPU credits above the baseline are billed at $0.075 per vCPU-hour. We compared the options for teams leaving RDS in [RDS alternatives for Postgres](/posts/rds-alternatives-postgres-measured).

### DigitalOcean: fixed prices and a standby

DigitalOcean Managed PostgreSQL is the simplest fixed-price option: one bill per node, storage included up to a point, 7 days of point-in-time recovery included, and a standby at the price of the primary on Standard clusters where your account still allows it. It does not branch, the smallest node allows 22 backend connections, and you get no superuser. If you are moving the app to DigitalOcean as well, our [Heroku to DigitalOcean migration guide](/posts/migrating-from-heroku-to-digitalocean) covers both.

## Moving from Heroku to Neon

On Essential, Standard and Premium plans the move is a dump and a restore. Those plans do not [support logical replication](https://help.heroku.com/TVS8OHTR/does-heroku-postgres-support-logical-replication) to a database outside Heroku, so plan for a short maintenance window and measure it with a rehearsal first. Heroku Postgres Advanced is the exception: Heroku now documents [logical replication to an external Postgres](https://devcenter.heroku.com/articles/logical-replication-on-heroku-postgres-advanced), and Neon can be the [subscriber](https://neon.com/docs/guides/logical-replication-postgres-to-neon), which shrinks the window to the final switch. The steps below are for the classic plans.

Neon's [Import Data Assistant](https://neon.com/docs/import/import-data-assistant) does not take Heroku: its docs list Heroku and Supabase as unsupported sources because of their extensions. [Neon's Heroku guide](https://neon.com/docs/import/migrate-from-heroku) uses `heroku pg:pull`, which runs `pg_dump` and `pg_restore` for you. We run the two tools ourselves, with a named file per run, so the cutover can never restore the rehearsal's dump by mistake; Heroku's own docs also point larger databases to `pg_dump` rather than its PGBackups feature.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Check extensions", "sub": "pg_extension", "icon": "check", "tone": "slate" },
    { "label": "Rehearse", "sub": "dump + restore, timed", "icon": "database", "tone": "green" },
    { "label": "Test on a branch", "sub": "app + migrations", "icon": "branch", "tone": "green" },
    { "label": "Stop all writers", "sub": "maintenance, dynos 0", "icon": "lock", "tone": "amber" },
    { "label": "Final dump + restore", "sub": "--exit-on-error", "icon": "database", "tone": "amber" },
    { "label": "Switch DATABASE_URL", "sub": "verify, reopen", "icon": "rocket", "tone": "blue" }
  ]
}
```

### 1. Check the extensions and the region

List what your Heroku database uses and compare it with [Neon's supported extensions](https://neon.com/docs/extensions/pg-extensions):

```bash
heroku pg:psql -a your-app -c "SELECT extname, extversion, extnamespace::regnamespace FROM pg_extension ORDER BY 1;"
```

Older Heroku databases installed extensions into a `heroku_ext` schema. Heroku [no longer requires that](https://devcenter.heroku.com/articles/heroku-postgres-extensions-postgis-full-text-search), but a database created back then may still have it, and the restore recreates the schema on Neon. Check that your `search_path` and any schema-qualified calls still find the functions after the move.

Then create the Neon project in the AWS region closest to your dynos. Neon runs in `aws-us-east-1`, `aws-us-east-2`, `aws-us-west-2`, `aws-eu-central-1`, `aws-eu-west-2` and three more [regions](https://neon.com/docs/introduction/regions). Heroku's [regions article](https://devcenter.heroku.com/articles/regions) shows how to look up which AWS region your app runs in.

### 2. Rehearse the dump and restore, and time both

Dump from Heroku and restore into Neon with the direct (unpooled) connection string. `pg_restore` needs a real session, so do not use the `-pooler` host here:

```bash
export HEROKU_DB_URL="$(heroku config:get DATABASE_URL -a your-app)"
export NEON_DIRECT_URL='postgresql://neondb_owner:...@ep-xxx.us-east-1.aws.neon.tech/neondb?sslmode=require'

time pg_dump -Fc -d "$HEROKU_DB_URL" -f rehearsal.dump
time pg_restore --verbose --no-owner --no-acl -j 4 -d "$NEON_DIRECT_URL" rehearsal.dump
```

`--no-owner` skips the ownership commands, so the restored objects belong to the role you connect as, and `--no-acl` skips Heroku's grants and revokes. Role names can still appear elsewhere, for example in row-level security policies. `-j 4` runs up to four restore jobs at once, for table data, indexes and constraints.

`pg_restore` keeps going after an error and prints a count at the end. Read every error in the rehearsal and fix its cause, usually a missing extension or a role named in a policy, until the restore runs clean.

### 3. Test the app on a branch

Create a branch from the restored data and run the app's test suite and pending migrations against it. This is where a Neon branch pays off: if a migration breaks, delete the branch and branch again in seconds instead of restoring again. Our guide to [rehearsing migrations on a branch](/posts/rehearse-migrations-on-a-neon-branch) shows the workflow.

While you are here, create a role for the app with only the grants it needs, in the Neon Console or with `CREATE ROLE`, and keep `neondb_owner` for migrations and admin work.

### 4. Stop every writer

Any write that lands on Heroku after the final dump starts is lost. Maintenance mode only stops web traffic at the router; dynos, scheduled jobs and one-off dynos keep running. So stop them too:

```bash
heroku ps -a your-app                          # note the formation, to restore it later
heroku maintenance:on -a your-app
heroku ps:scale web=0 worker=0 -a your-app     # every process type that writes
heroku pg:ps -a your-app                       # wait until no app queries remain
```

Pause Heroku Scheduler jobs and any client outside Heroku that writes to the database, such as a BI tool or a cron job on another host.

### 5. Final dump, restore and switch

Restore into a new, empty database, not the one from the rehearsal. Now that the rehearsal runs clean, add `--exit-on-error` so any new error stops the run before you switch:

```bash
export NEON_CUTOVER_URL='postgresql://neondb_owner:...@ep-xxx.us-east-1.aws.neon.tech/app_prod?sslmode=require'  # new, empty

pg_dump -Fc -d "$HEROKU_DB_URL" -f cutover.dump
pg_restore --exit-on-error --no-owner --no-acl -j 4 -d "$NEON_CUTOVER_URL" cutover.dump
```

Compare row counts for your largest tables on both sides before you go on. Then point the app at Neon. Heroku manages `DATABASE_URL` while the add-on is attached as `DATABASE`, so attach the old database under another name first and then free the name:

```bash
heroku addons:attach postgresql-xxxxx-12345 --as OLD_DATABASE -a your-app
heroku addons:detach DATABASE_CONNECTION_POOL -a your-app    # only if you used Heroku's pooler
heroku addons:detach DATABASE -a your-app
heroku config:set DATABASE_URL='postgresql://app_user:...@ep-xxx.us-east-1.aws.neon.tech/neondb?sslmode=require' -a your-app
heroku config -a your-app | grep -i -E 'postgres|database'   # nothing else should point at Heroku
```

`config:set` creates a new release, so a release-phase migration runs at this point; check that it succeeded with `heroku releases`. Then scale the dynos back to the formation you noted, and turn maintenance mode off.

We start with the direct string because it behaves like Heroku's `DATABASE_URL`: sessions, `SET`, advisory locks and `LISTEN` all work. Move to the pooled `-pooler` host when the dyno count times the pool size gets close to your compute's limit (450 connections at 1 CU). For Rails, that means `advisory_locks: false` or a direct URL for migrations, the same change Heroku's pooler docs ask for.

Keep the old add-on attached as `OLD_DATABASE` for a while. It is a recovery point from before the cutover. Once Neon takes writes, going back means copying those writes back as well, so make the go or no-go call before you turn maintenance mode off.

## What we would do

For a side project on Essential-0, move to Neon Free: it costs nothing, holds 1 GB, and a compute that sleeps when nobody visits is the right shape for that app.

For a small production app on Standard-0, move to Neon Launch if your traffic has quiet hours or you want a database per pull request. Expect a bill close to the $50 you pay now, a restore window of up to 7 days instead of 4, more connections, and no plan jump when the data passes 64 GB. If the database is busy around the clock and you will never use branches, RDS or DigitalOcean are cheaper for that steady compute, and that is a fair reason to pick them.

For Premium plans with high availability, price Neon Scale with your real load before you decide. An autoscaling compute that averages 1 CU comes to $197.06 against Heroku's $350, with an uptime SLA. If your requirement is a standby that is already running, RDS Multi-AZ at $269.01, or DigitalOcean if your account can still add Standard standbys, is closer to what you have today.

Whichever you choose, rehearse on a copy first. The dump and restore time is the largest part of your maintenance window, and no pricing page can tell you what it is for your data.
