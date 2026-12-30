---
title: 'Best Database for Next.js and Vercel Apps in 2027'
excerpt: "Neon, Supabase, Prisma Postgres, Turso, PlanetScale and Upstash compared for a Next.js app on Vercel: the Marketplace integration, what a preview deployment gets as its database, how each one handles connections from Vercel Functions, and what the free plan and the first paid step cost, from the vendors' pages on 30 December 2026."
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2027-01-15'
publishedAt: '2027-01-15T07:07:00Z'
updatedAt: '2027-01-15T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Next.js
  - Vercel
  - Neon
  - Postgres
  - Supabase
  - Serverless
trackCampaign: 'neon'
---

**Short answer:** for most Next.js apps on Vercel, we would pick **Neon**. It is Postgres, it is a native Vercel Marketplace integration billed on your Vercel invoice, each Git branch you preview can get its own copy-on-write database branch with your data, and its HTTP driver fits functions that run one or two queries per request. The Free plan does not pause an idle project: the compute scales to zero and wakes on the next query.

Pick Supabase instead if you want auth, file storage and realtime from the same vendor with mature client SDKs. Pick Turso if your data fits SQLite and you want a database per user. Prisma Postgres and PlanetScale are good databases with different trade-offs, covered below, and Upstash Redis fits next to any of them for caching and rate limits.

Vercel no longer sells its own database. Its [Postgres docs](https://vercel.com/docs/postgres) say existing Vercel Postgres databases were moved to Neon in December 2024, and new projects install a provider from the Marketplace. So the question for a new Next.js app is which Marketplace provider, and that is what this post compares.

## TL;DR

| Vercel fit (30 Dec 2026) | Engine            | Preview deployments get                            | Free plan                                                | First paid step                         |
| ------------------------ | ----------------- | -------------------------------------------------- | -------------------------------------------------------- | --------------------------------------- |
| Neon                     | Postgres          | A copy-on-write branch with your data (opt-in)     | 100 projects, 1 GB each (20 GB total), 100 CU-hours each | Launch: usage only, no monthly minimum  |
| Supabase                 | Postgres          | A branch built from migrations, no data by default | 2 active projects, 500 MB, paused after a week idle      | Pro: $25 a month                        |
| Prisma Postgres          | Postgres          | An empty database per Git branch (opt-in)          | 200,000 operations, 2 GB, 50 databases                   | Starter: $10 a month                    |
| Turso                    | SQLite (libSQL)   | No automatic preview branches in its docs          | 100 databases, 5 GB                                      | Developer: $4.99 a month, billed yearly |
| PlanetScale              | Postgres or MySQL | Empty or schema-only branches                      | None                                                     | PS-5 single node: $5 a month            |
| Upstash Redis            | Redis             | Key-value; usually next to a SQL database          | 500,000 commands, 250 MB                                 | $0.20 per 100,000 commands              |

## Prerequisites

- A Next.js app deployed on Vercel, or about to be
- Node.js 22 or newer locally if you want to try the code below

## How we compared

Every price, limit and behavior here comes from the vendors' pricing pages and docs, read on 30 December 2026, and each section links the pages we used. We did not deploy or time anything for this post. Where we quote a measured number, it is from an earlier post of ours and we link it. Pricing pages change often, so check the linked page before you commit.

We looked at the four things that decide how a database feels inside a Vercel project:

1. How it connects from Vercel Functions, which are short-lived and scale out to many instances.
2. Whether it runs in the same AWS region as your functions. New Vercel projects run functions in Washington, D.C. (`iad1`) by [default](https://vercel.com/docs/functions/configuring-functions/region), and Vercel's own advice is to put them near your database.
3. What a preview deployment uses as its database: production, a shared staging database, or its own copy.
4. What the free plan does when the app goes quiet, and what the first paid step costs.

## Connections from Vercel Functions

The connection model matters more on Vercel than on a long-running server. A function instance can be suspended between requests and many instances can run at once, so a classic pool of TCP connections per process can run a database out of connections. Our post on [how serverless broke the connection pool](/posts/serverless-killed-your-connection-pool) measured what a connection costs cold and warm.

There are two answers that work, and Neon supports both:

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Vercel Function", "sub": "iad1", "icon": "cloud", "tone": "blue" },
    { "label": "How many queries?", "icon": "gear", "tone": "slate" }
  ],
  "branch": [
    { "label": "One or two per request: HTTP driver, neon()", "variant": "good" },
    { "label": "Interactive transactions: pg Pool on the -pooler host", "variant": "good" }
  ]
}
```

For one or two queries per request, the [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver) sends each query as an HTTP request, so there is no connection to open, keep or leak:

```tsx
// app/posts/page.tsx: a Server Component querying over HTTP
import { connection } from 'next/server';
import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL!);

export default async function Page() {
  await connection(); // render on each request, not once at build time
  const posts = await sql`SELECT id, title FROM posts ORDER BY created_at DESC LIMIT 20`;
  return (
    <ul>
      {posts.map((p) => (
        <li key={p.id}>{p.title}</li>
      ))}
    </ul>
  );
}
```

For interactive transactions, use a regular `pg` pool on Fluid compute, created outside the handler, pointed at Neon's pooled connection string, and run every statement of a transaction on the same checked-out client. Vercel's [connection pooling guide](https://vercel.com/guides/connection-pooling-with-functions) adds `attachDatabasePool`, which closes idle connections before Vercel suspends the instance:

```ts
// lib/db.ts
import { Pool } from 'pg';
import { attachDatabasePool } from '@vercel/functions';

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL, // the -pooler host
  max: 5, // per instance; keep instances x max under your limit
  idleTimeoutMillis: 5000,
});

attachDatabasePool(pool);
```

The pooled string goes through PgBouncer in transaction mode, which accepts up to 10,000 client connections per the [pooling docs](https://neon.com/docs/connect/connection-pooling). Session state such as `SET`, `LISTEN` and session-level advisory locks does not survive it, so use `DATABASE_URL_UNPOOLED` for those and for migrations.

Supabase and Prisma Postgres also give you a pooled endpoint (Supabase's Medium compute allows 600 pooler clients, Prisma Postgres Free allows 500 pooled connections). Turso and Upstash both have HTTP clients, so you do not need a pool for them.

## Neon: a database branch per preview

Neon's Vercel integration is the main reason we pick it. Install it from the Marketplace, select Preview under "Create database branch for deployment", and each Git branch you preview gets its own Neon branch named `preview/<git-branch>`. It is a copy-on-write copy of the project's default branch, which holds your production data unless you changed it. The [integration docs](https://neon.com/docs/guides/vercel-managed-integration) list what it injects for each environment, plus more variables for Managed Better Auth, Realtime and the other features you turn on:

```text
DATABASE_URL            pooled connection string (PgBouncer)
DATABASE_URL_UNPOOLED   direct connection string, for migrations
PGHOST, PGHOST_UNPOOLED, PGUSER, PGDATABASE, PGPASSWORD
POSTGRES_*              legacy names for Vercel Postgres templates
NEON_PROJECT_ID
```

Because the preview has real data, a pull request that adds a migration runs it against production-shaped rows, not a seed file. If production holds personal data, point previews at a masked copy instead; our post on [anonymized Neon branches](/posts/neon-anonymized-branches-what-masking-misses) covers what masking misses. Later deployments of the same Git branch reuse the branch, and Managed Better Auth data branches with it, so preview users are the same as on the parent. Add your preview domains to the trusted domains if you use OAuth redirects. When we timed branch creation in December, a branch of a 5 GB database answered its first query in 1.5 seconds ([method and numbers](/posts/best-branching-databases-2027)).

There are two integrations, and they differ in billing and cleanup ([overview](https://neon.com/docs/guides/vercel-overview)):

| Neon on Vercel (Neon docs, Dec 2026) | Vercel-managed (native)                        | Neon-managed (connectable account)                                               |
| ------------------------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------- |
| Billed by                            | Vercel, on your Vercel invoice                 | Neon                                                                             |
| Account                              | Created through Vercel                         | Your existing Neon account                                                       |
| Preview branch deleted when          | The branch's last Vercel deployment is removed | Cleanup is on and the Git branch is gone; checked at the next preview deployment |

The cleanup row is the one to watch. Vercel's [retention policy](https://vercel.com/docs/deployment-retention) deletes preview deployments after 30 days by default on Hobby and Pro (180 days on Enterprise), and keeps the latest preview of any branch with an open pull request. So with the native integration a Neon branch can outlive its pull request by about a month. On the Free plan a project has 10 branches, and every branch's compute draws on the same 100 CU-hours, so a busy repo fills that up. Neon's [cleanup guide](https://neon.com/docs/guides/vercel-branch-cleanup) deletes `preview/<git-branch>` from a GitHub Action when the pull request closes; our [branch-per-pull-request workflow](/posts/postgres-database-per-pull-request-preview) does the same for branches it creates itself, named `preview/pr-<n>`, so change the name if you reuse it.

### What Neon costs as the app grows

The Free plan gives each project 1 GB of storage and 100 CU-hours of compute a month, enough for a 0.25 CU compute running 400 hours. Computes scale to zero after 5 minutes without queries, and Neon's docs put the wake-up at a few hundred milliseconds. Nothing pauses for inactivity, so a demo that nobody opened for a month still answers. A Free project's compute is suspended only if it uses up its 100 CU-hours or 5 GB of transfer in a month, and storage is capped at 20 GB across all projects.

Launch has no monthly minimum: $0.106 per CU-hour and $0.35 per GB-month of storage ([pricing](https://neon.com/pricing)). An app that keeps a 0.25 CU compute awake 12 hours a day uses about 91 CU-hours, which is $9.67 a month, plus $0.35 for each GB stored and $0.20 per GB-month of restore history (a 1-day window by default). Scale ($0.222 per CU-hour) adds an uptime SLA, up to 30 days of restore history and more branches per project.

Create the project in `aws-us-east-1` to sit next to `iad1`, or move your Vercel function region to match a Neon [region](https://neon.com/docs/introduction/regions) nearer your users.

## Supabase: the most complete backend

Supabase is Postgres plus auth, file storage, realtime and edge functions, with client SDKs that have been in production for years. If your app needs most of those, Supabase gives you them in one project, and its realtime works with row-level security today. Our [Neon vs Supabase comparison](/comparisons/neon-vs-supabase) goes through the differences feature by feature.

For Vercel, three things differ from Neon. The automatic Vercel previews need the GitHub integration, and branching is a paid-plan feature whose compute starts at $0.01344 per branch per hour, plus disk and other usage ([pricing](https://supabase.com/pricing)). A branch is built from your migrations and by default starts without production data; branches created in the dashboard can include data when point-in-time recovery is enabled. And the [Vercel preview docs](https://supabase.com/docs/guides/integrations/vercel-preview-branches) note that Vercel can start a deployment before Supabase has set the branch's variables, which Supabase handles by redeploying.

The Free plan allows 2 active projects with 500 MB each and pauses a project after a week without activity. Pro is $25 a month per organization and includes $10 of compute credits, enough for one Micro compute (1 GB of RAM). Each extra project or larger compute adds to that.

## Prisma Postgres: priced per query

Prisma Postgres is managed Postgres from the Prisma team, with a pooler in front and pricing by operations: one operation is one SQL statement. The [Free plan](https://www.prisma.io/pricing) includes 200,000 operations and 2 GB of storage across up to 50 databases, and it stops reads and writes at the limit instead of billing you. Starter is $10 a month with 1 million operations and $8 per extra million.

Operation pricing is easy to predict for a small app and adds up fast for a chatty one. A page that runs 10 queries per view uses the Free plan's month in 20,000 views. Its [Vercel integration](https://www.prisma.io/docs/guides/postgres/vercel) can create a preview database per Git branch, on every plan including Free. The option is off by default, and each preview database starts empty: no production data is copied, so you seed it in the build. Deleting the branch's last preview deployment removes it.

## Turso: SQLite and a database per tenant

Turso runs libSQL, a fork of SQLite, as a hosted service, and it makes sense when you want many small databases, such as one per customer. The Free plan includes 100 databases, 5 GB of storage and 500 million rows read a month ([pricing](https://turso.tech/pricing)). Developer is $4.99 a month billed yearly.

A Turso [branch](https://docs.turso.tech/features/branching) is a separate database that counts against your database quota, and you delete it yourself. Turso has a Vercel Marketplace integration, but its branching docs show a GitHub Actions workflow, not automatic preview branches. You also give up Postgres: extensions, most ORMs' Postgres features and the tooling around them. We compared the per-tenant case in [Neon vs Turso for a database per tenant](/posts/database-per-tenant-neon-vs-turso).

## PlanetScale: production Postgres without a free plan

PlanetScale now sells Postgres as well as its Vitess-based MySQL. The smallest Postgres node, PS-5, is $5 a month (1/16 vCPU, 512 MiB of RAM) in us-east-1, and $15 with two replicas for high availability ([pricing](https://planetscale.com/pricing)). There is no free plan. Its branches start empty or with the schema only, and data comes from backups, as we found in our [branching comparison](/posts/best-branching-databases-2027). It suits a team that wants a fixed-size production cluster more than a database per preview.

## Upstash: the cache next to your database

Upstash Redis persists its data and some apps use it as their main store, but for relational data it sits next to one of the databases above, usually for rate limiting, sessions or caching. It has an HTTP client as well as regular Redis clients, and it is priced per command. The [Free plan](https://upstash.com/pricing/redis) has 500,000 commands a month and 250 MB of data, and pay as you go is $0.20 per 100,000 commands plus $0.25 per GB of storage. Pair it with whichever database you pick.

## Which one should you pick?

For a new Next.js app on Vercel with relational data, start on Neon through the native integration. You get Postgres with no monthly minimum, a database branch with real data for every Git branch you preview, and two connection paths that both suit Vercel Functions. Set up branch cleanup on day one, and put the project in the region your functions run in.

Choose Supabase when you want its auth, storage and realtime more than per-preview data, and you are fine with a $25 base fee once you outgrow 500 MB or need preview branches. Choose Turso when your data model is many small SQLite databases. Prisma Postgres fits a small Prisma app whose query count you can predict, and PlanetScale fits a production database you size up front. Add Upstash when you need a cache or rate limits.
