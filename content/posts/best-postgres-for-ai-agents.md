---
title: 'Best Postgres for AI Agents in 2027: Branches, MCP and Cost'
excerpt: "Neon, Supabase, Prisma Postgres, Aurora Serverless v2 and Xata compared on what an AI agent needs from a database: a database without a human signing up, a copy of the data per task, an MCP server you can lock down, an undo button, and no bill while it sits idle. With a monthly price for 20 agents, from the vendors' pages on 30 December 2026."
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2027-01-20'
publishedAt: '2027-01-20T07:07:00Z'
updatedAt: '2027-01-20T07:07:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - AI Agents
  - Postgres
  - Neon
  - MCP
  - Supabase
  - Serverless
trackCampaign: 'neon'
---

**Short answer:** for AI agents that need Postgres, we would pick **Neon**. An agent can get a database without anyone signing up, give every task its own copy-on-write branch of real data that deletes itself, work through an MCP server you can pin to one project, read-only access and one Postgres role, and roll a mistake back from history. Idle databases scale to zero, and the first query after a wake took about a second in our runs.

The others fit narrower cases. Prisma Postgres is the cheapest paid option here for many small, fresh databases that run few queries. Supabase is the pick when the agent builds full apps that need auth and storage from the same vendor, and you accept a compute bill per project. Aurora Serverless v2 fits when everything else is already in AWS and a 15-second wake-up is fine.

This post compares the five on the database features that matter most for agents, and prices one workload: 20 agents, each with its own database.

## TL;DR

| Agent fit (30 Dec 2026) | Database without a signup     | Copy of the data per task          | Idle compute                  | 20 agents, per month (our model) |
| ----------------------- | ----------------------------- | ---------------------------------- | ----------------------------- | -------------------------------- |
| Neon                    | Yes, claim it within 72 hours | Copy-on-write branch with data     | Scales to zero after 5 min    | $0 on Free, $28.77 on Launch     |
| Prisma Postgres         | Yes, 30 minutes to 72 hours   | A new database, or a restored copy | No operation charges          | $10 on Starter                   |
| Aurora Serverless v2    | No, an AWS account            | A clone of the cluster             | Pauses at 0 ACU, ~15 s resume | $59.60                           |
| Supabase                | No, an account                | A branch built from migrations     | Paid compute runs all month   | $211.22 on Pro                   |
| Xata                    | No, an account (free trial)   | Copy-on-write branch with data     | Branches hibernate            | Current pricing not published    |

## Prerequisites

- An agent that runs SQL, either through an MCP server or with a connection string
- A Postgres-compatible app; every option here speaks the Postgres wire protocol

## How we compared

Every limit and price comes from the vendors' docs and pricing pages, read on 30 December 2026, and each section links what we used. We did not create databases for this post. The timings we quote for Neon come from our earlier [branch per agent task](/posts/neon-branch-per-agent-task) measurements; the other vendors' timings are what their docs say. Prices change often, so check the linked page before you commit.

We looked at five database features that matter more for agents than for most apps:

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Get a database", "sub": "no human in the loop", "icon": "rocket", "tone": "blue" },
    { "label": "Copy per task", "sub": "real data, isolated", "icon": "branch", "tone": "violet" },
    { "label": "Work via MCP", "sub": "scoped, read-only first", "icon": "gear", "tone": "slate" },
    { "label": "Undo", "sub": "restore or reset", "icon": "shield", "tone": "amber" },
    { "label": "Sleep", "sub": "no compute bill idle", "icon": "database", "tone": "green" }
  ]
}
```

An agent creates databases in bulk, at any hour, and most of them sit idle afterwards. It works on data it should not be able to destroy, and it makes mistakes someone has to roll back. A database that is great for a human-run production app can be a poor fit on several of them.

## A database without a human signing up

Neon and Prisma Postgres both let an agent create a working Postgres database with no account and no card, and hand the human a link to keep it. That matters for coding agents that start a project before anyone has decided on a vendor.

[Claimable Neon](https://neon.com/docs/reference/claimable-neon) creates a project from the Neon CLI or an HTTP API. The project runs Postgres 18 and lasts 72 hours unless someone claims it to an account, with a 100 MB storage cap and 1 GB of transfer until then:

```bash
# Creates a project and writes its credentials to the local env file
neon claim create --env-pull

# Add Managed Better Auth and the Data API if the app needs them
neon claim create --service auth --service data-api --env-pull
```

An agent that cannot run the CLI starts from `https://neon.com/auth.md`, which describes the HTTP flow. The human has to claim the project within the 72 hours; the claim link itself is valid for 15 minutes and can be issued again. After the claim, fetch fresh credentials: it is now an ordinary Neon project with everything below.

Prisma's [`npx create-db`](https://www.prisma.io/docs/postgres/npx-create-db) does the same for Prisma Postgres. The database is deleted after 72 hours unless claimed, and `--ttl` shortens that to as little as 30 minutes. There is an HTTP endpoint and a create-db MCP server, rate limited to 5 databases per minute per IP over HTTP and 20 over MCP. Prisma's own guidance for agents is one database per task.

Supabase, Aurora and Xata start from an account. Supabase and Aurora have full management APIs, so a platform can create databases for its users, but someone has to sign up first and hold the credentials.

For platforms that create databases for their users at scale, Neon has an [Agent Plan](https://neon.com/docs/introduction/agent-plan). You need an active Scale plan, a card on file and Neon's approval. You then get a paid organization at the Launch compute rate of $0.106 per CU-hour with up to $25,000 in credits and, if you need it, a free one where Neon pays for your free-tier users' databases. Neon raises the project limit as you grow.

## A copy of the data for each task

An agent that changes a schema or rewrites rows should do it on its own copy, with credentials that reach only that copy, so a bad task never touches production and two agents never step on each other. The vendors mean very different things by a copy, as our [branching databases comparison](/posts/best-branching-databases-2027) found.

On Neon, a [branch](https://neon.com/docs/introduction/branching) is a copy-on-write copy of the parent's schema and data. It stores only what the agent changes, and the API can give it an expiry, up to 30 days ahead, so a task that crashes still cleans up after itself:

```bash
# A branch for one agent task that deletes itself in 2 hours
EXPIRES=$(date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)
curl --request POST \
  --url "https://console.neon.tech/api/v2/projects/$PROJECT_ID/branches" \
  --header "Authorization: Bearer $NEON_API_KEY" \
  --header 'Content-Type: application/json' \
  --data '{
    "branch": { "name": "agent/task-42", "expires_at": "'"$EXPIRES"'" },
    "endpoints": [{ "type": "read_write" }]
  }'
```

When we timed this with production-like data, a new branch answered its first query in a median of 1.9 seconds with one agent at a time. With 20 agents creating branches at once, the median was 17.6 seconds and the slowest took 22 seconds. We also hit a limit there: our Scale project allowed 20 computes running at once on branches other than the default one. Plan for it by suspending a compute when its agent waits on a human, or by spreading agents over more than one project.

The others:

- Xata branches the same way, copy-on-write with the parent's data, and says agents can create branches "through the API or MCP". Idle branches hibernate and use no compute.
- Supabase branches are separate instances whose schema is built from your migrations. They start without production data by default: you seed them from seed files, or tick "Include data" on a dashboard branch, which needs point-in-time recovery. Each one bills compute by the hour while it exists.
- Prisma Postgres has no copy-on-write branches. An agent gets a new database and seeds it, or restores a backup or point in time into a separate database.
- Aurora can [clone](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Managing.Clone.html) a cluster with copy-on-write storage, up to 15 copy-on-write clones per source; after that a clone is a full copy. Each clone is a new cluster that needs its own instance before it answers.

Copy-on-write with data is the useful kind for agents. An agent that tests a migration against an empty database learns little about whether it will lock a table of 10 million rows. If production holds personal data, branch from a masked copy instead; our post on [anonymized branches](/posts/neon-anonymized-branches-what-masking-misses) covers what masking misses.

## An MCP server you can lock down

When an agent reaches the database through an MCP server, the guardrails on that server sit next to the database's own permissions. Of the three servers below, Neon's [MCP Server](https://neon.com/docs/ai/neon-mcp-server) documents the most of the controls we looked for:

| What you can restrict (30 Dec 2026) | Neon MCP Server   | Supabase MCP        | AWS Labs Postgres MCP (Aurora)         |
| ----------------------------------- | ----------------- | ------------------- | -------------------------------------- |
| Read-only switch                    | `readonly=true`   | `read_only=true`    | Read-only unless `--allow_write_query` |
| One project only                    | `projectId=<id>`  | `project_ref=<id>`  | One cluster per pinned secret          |
| Fewer tools                         | `category=<name>` | `features=<groups>` | Not documented                         |
| SQL as a chosen Postgres role       | `roleName=<role>` | Not documented      | The role in the pinned secret          |
| Redact credentials in tool results  | `secrets=none`    | Not documented      | Not documented                         |

For an agent that only needs to look at the data, we would start from a URL like this one. It scopes the connection to one project, limits the tools to SQL and schema inspection, and runs SQL in read-only transactions as `app_reader`, a role you create on each branch with read grants only:

```json
{
  "mcpServers": {
    "neon": {
      "type": "http",
      "url": "https://mcp.neon.tech/mcp?projectId=<project-id>&readonly=true&category=querying&category=schema&roleName=app_reader"
    }
  }
}
```

Use the switch and the role together. When we gave an agent a [read_only Neon role](/posts/neon-read-only-role-agent-probes) over a direct connection, Postgres defaults granted to `PUBLIC` still let four durable writes through, such as calling a `SECURITY DEFINER` function. The MCP Server with `readonly=true` and the role pinned stopped every durable write we tried, though a long read could still hold up a migration.

`secrets=none` hides the credentials Neon issues, not secrets your own data holds. The hosted server supports OAuth; if you build your own MCP server on Neon, our post on [OAuth for MCP servers on Neon](/posts/neon-mcp-server-oauth) shows how. Neon's docs also recommend MCP for development and testing and say never to connect MCP agents to production databases.

The [Supabase MCP server](https://supabase.com/docs/guides/getting-started/mcp) is good too: read-only mode runs SQL as a read-only Postgres user, `project_ref` scopes it to one project, and its branching tools (experimental, paid plans) create, merge and reset branches. Supabase's own docs say to connect it to production "only when the task requires production evidence". AWS's [Postgres MCP server](https://awslabs.github.io/mcp/servers/postgres-mcp-server) blocks write queries by default, which its docs call a best-effort, defense-in-depth mechanism and not a security boundary, and it normally connects to a cluster only through a Secrets Manager secret you pin to it. Whether an agent should use an MCP server or a CLI is a separate question; we compared the two in [CLI vs MCP](/comparisons/cli-vs-mcp).

## An undo button

Agents make mistakes at machine speed. In April 2026 a coding agent deleted a production database volume with one API call, and its backups looked gone with it until the hosting platform recovered the data from separate backups. When we [rebuilt that setup](/posts/ai-agent-deleted-database-and-backups-what-survives), backups on the same volume were gone in under a second. What you need is a restore the agent's credentials cannot reach, and a fast way to go back a few minutes.

Neon keeps a history window for [instant restore](https://neon.com/docs/introduction/plans): 6 hours (up to 1 GB of changes) on Free, up to 7 days on Launch and up to 30 days on Scale, at $0.20 per GB-month of history on paid plans. A branch can be reset to its parent or restored to a point in time in seconds. For "undo the last thing the agent did" in an app builder, Neon's [snapshots](https://neon.com/docs/ai/ai-database-versioning) restore a saved version onto the root branch and keep its connection string; paid plans allow 100 manual snapshots per project, stored at $0.09 per GB-month.

Prisma Postgres includes point-in-time recovery on every plan: 12 hours on Free, 24 hours on Starter and up to 30 days on Business ([pricing](https://www.prisma.io/pricing)). Supabase sells it as an add-on at $100 a month for 7 days of retention ([pricing](https://supabase.com/pricing)). Aurora restores a point in time to a new cluster, which you then point the app at.

## No bill while it sits idle

An agent's databases spend most of their life doing nothing, so what idle costs decides the bill. By default, Neon suspends a compute after 5 minutes without activity and bills nothing for compute while it sleeps. In our agent runs, the first query after a suspend came back in a median of 0.93 seconds with one agent and 3.3 seconds with 20 waking at once. Storage still bills.

[Aurora Serverless v2](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html) can now pause at 0 ACUs after at least 5 minutes idle. AWS says a resume takes about 15 seconds, and 30 seconds or longer after more than 24 hours paused, so set client timeouts above that. A pause also needs every user connection closed: an RDS Proxy or a forgotten `psql` session keeps the instance awake, logical replication keeps the writer awake, and `pg_cron` jobs do not wake it.

Prisma Postgres bills per operation, so "an idle database adds no operation charges, only storage". Supabase's Free plan pauses a project after a week of low activity, but paid compute runs, and bills, all month whether anyone uses it or not.

## What 20 agents cost a month

We priced one workload on each: 20 agents, each with its own database of 400 MB, working 2 hours a day in 4 sessions, on 21 working days a month, on the smallest compute. Prices are list prices from the vendors' pages on 30 December 2026, in US dollars, before tax:

- Neon: one project per agent, 0.25 CU while working plus a 5-minute tail after each session, so 49 hours a month at 0.25 CU each. Launch is $0.106 per CU-hour and $0.35 per GB-month of storage.
- Prisma Postgres: 1,000 SQL statements per working hour per agent, 840,000 operations in total. Starter is $10 a month with 1 million operations and 10 GB.
- Aurora Serverless v2: a cluster per agent at 0.5 ACU while awake, $0.12 per ACU-hour and $0.10 per GB-month in US East, with the same 5-minute tail. I/O is extra and not included.
- Supabase: a project per agent on Pro, $25 a month plus Micro compute at $0.01344 an hour (about $10 a month) per project, less the plan's $10 of compute credits.

```chart
{
  "type": "bar",
  "title": "20 agents with a database each, per month",
  "unit": "$",
  "precision": 2,
  "caption": "Our model, list prices read on 30 December 2026, 730-hour month: 400 MB per database, 2 hours of work a day on 21 days, smallest compute. Neon Launch is before restore history. Aurora excludes I/O and assumes 0.5 ACU while awake. Xata is left out because its current pricing is not published.",
  "method": "Neon: 20 projects x 49 h x 0.25 CU x $0.106 plus 8 GB x $0.35 (neon.com/pricing). Prisma: 840,000 operations on Starter (prisma.io/pricing). Aurora: 20 x 49 h x 0.5 ACU x $0.12 plus 8 GB x $0.10 (aws.amazon.com/rds/aurora/pricing). Supabase: $25 Pro plus 20 x 730 h x $0.01344, less $10 credits (supabase.com/pricing).",
  "source": { "label": "Vendor pricing pages, listed under Method", "url": "https://neon.com/pricing" },
  "rows": [
    { "label": "Neon Free", "value": 0 },
    { "label": "Prisma Postgres Starter", "value": 10 },
    { "label": "Neon Launch", "value": 28.77 },
    { "label": "Aurora Serverless v2", "value": 59.6 },
    { "label": "Supabase Pro", "value": 211.22 }
  ]
}
```

On Neon this workload fits the Free plan: 20 of its 100 projects, 12.25 of 100 CU-hours each, and 8 GB of the 20 GB account total. On Free, each project also has to stay within 5 GB of transfer a month. On Launch it is $25.97 of compute and $2.80 of storage, about $1.44 per agent, plus restore history at $0.20 per GB-month of changes kept in the window (1 day by default).

Prisma Postgres is the cheapest paid plan here while each agent stays near 1,000 statements an hour. Its price moves with queries, not time: at 5,000 statements an hour the same 20 agents use 4.2 million operations, which is $35.60 on Starter at $8 per extra million. Agents that loop over the database run up that count quickly, so measure your own before you pick on price.

Aurora's $59.60 is the low end. AWS's own example resumes an instance at 2 ACU, not 0.5, maintenance can wake a paused instance and keep it up for at least 20 minutes, and we assumed billed storage equals the data size. Supabase is high here because a paid project has no idle state; for a handful of always-busy agents that gap closes.

Xata's [pricing page](https://xata.io/pricing) now says Xata "recently joined ClickHouse" and points to sales, so we could not price it from a current offer. Its branching is a good technical fit for agents; check where the joint offering lands before you build on it.

## Which one should you pick?

For coding agents and agent platforms on Postgres, start on Neon. An agent can get a database before anyone signs up, every task can get an expiring branch with real data, the MCP server can be pinned to one project, read-only access and one role, and an idle database costs storage only. Check your project's limit on running branch computes (ours was 20 on Scale) and leave headroom, and look at the Agent Plan if you create databases for your own users.

Pick Prisma Postgres when each agent needs a small, fresh database and runs few queries, and you are happy to seed it. Pick Supabase when the agent builds whole apps that need auth, storage and realtime from one vendor and the per-project compute fits your margins; our [Neon vs Supabase comparison](/comparisons/neon-vs-supabase) goes through the rest. Pick Aurora Serverless v2 when the agent's data has to live in your AWS account and a 15-second wake is fine. If the agent also needs many SQLite databases, one per user, our [Neon vs Turso](/posts/database-per-tenant-neon-vs-turso) post covers that case.
