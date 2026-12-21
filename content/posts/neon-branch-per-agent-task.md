---
title: 'Neon Branch per AI Agent Task: 20 Parallel Agents, Measured'
excerpt: 'We gave every AI agent task its own Neon branch of production-like data and timed the whole lifecycle, one agent at a time and 20 at once: create, first query, migration, schema diff, scale to zero, merge or throw away, delete. One branch answered in 1.9 seconds and 20 at once all answered within about 22. The limits that shaped the design were a project cap of 20 running agent computes and a cold first pass on every new branch.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2026-12-22'
publishedAt: '2026-12-22T07:07:00Z'
updatedAt: '2026-12-22T07:07:00Z'
readingTime: '16 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Neon
  - Postgres
  - AI Agents
  - Database Branching
  - FinOps
trackCampaign: 'neon'
coverArt: blueprint
---

Coding agents now run in parallel. You hand five or twenty tasks to Claude Code, Codex or a CI bot, each one gets its own git worktree, and each one wants to run a migration and the tests against real data without stepping on the others. A shared staging database does not survive that. A database branch per task does, if it is cheap and fast enough to create and throw away all day.

So we built the loop and measured it on Neon. Every agent task gets its own branch of main with its own compute, runs its migration and tests there, waits for review with its compute scaled to zero, and is then merged into main or thrown away, and its branch deleted. We ran it one task at a time and 20 tasks at once, five runs each, against a main with 200,000 orders.

The short version: a single branch answered its first query in a median of 1.9 seconds, and 20 branches created at the same moment were all answering within about 22 seconds. The delete call answered in a third of a second, and the branch was gone from the API in about 0.6. We would use this pattern for agents today. Plan for two things the docs do not spell out in numbers: our project ran at most 20 agent computes at once, and the first pass of a migration on a fresh branch was far slower than on main.

## Key numbers

| What we measured                                   | One agent at a time | 20 agents at once |
| -------------------------------------------------- | ------------------: | ----------------: |
| Create call answered (median)                      |              0.52 s |             8.3 s |
| First successful query on the new branch (median)  |               1.9 s |            17.6 s |
| Slowest first query                                |               8.4 s |            22.0 s |
| First query after scale to zero (median)           |              0.93 s |             3.3 s |
| Branch gone after the delete call (median)         |              0.61 s |            0.61 s |
| Agent computes running at once before Neon refused |         not reached |                20 |

The 20-agent column covers 100 tasks in five batches. After every batch, main had as many new tables as tasks merged, no constraint from a failed task, and its 200,000 orders.

## Prerequisites

- A Neon account and an API key. We ran everything on an organization on the Scale plan; the free plan stops at 10 branches per project.
- Node.js 20.19 or newer, for the companion scripts.
- Basic Postgres: a migration, a foreign key, `EXPLAIN`.

## Why agents need a branch each

An agent that changes the schema needs somewhere to be wrong. Most agent tasks that touch a database end with a migration, and the honest test of a migration is production-shaped data: real row counts, real foreign keys, real values that break assumptions. Fixtures pass migrations that production rejects, which our [migration rehearsal post](/posts/rehearse-migrations-on-a-neon-branch) showed five times out of six.

Neon branches are copy-on-write: a new branch shares main's data until it writes, so creating one does not copy 28 MB or 5 GB. Our [comparison of branching databases](/posts/best-branching-databases-2027) covers what each vendor's branch copies and costs. That post timed one branch at a time. Agents do not arrive one at a time, so this time we measured the whole lifecycle under concurrency.

## The lifecycle we measured

Each task is one agent. It creates `agent/<task>` from main, does its work there, and ends in one of two ways.

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Branch from main", "sub": "own compute, expires in 2 h", "icon": "branch", "tone": "blue" },
    { "label": "Migration + tests", "sub": "on production-like data", "icon": "database", "tone": "violet" },
    { "label": "Review", "sub": "schema diff, compute at zero", "icon": "check", "tone": "amber" }
  ],
  "branch": [
    { "label": "Tests pass: run the migration on main, delete the branch", "variant": "good" },
    { "label": "Tests fail: delete the branch, main never sees it", "variant": "bad" }
  ]
}
```

The steps, as the script runs them:

1. Create the branch with the API, with a read-write compute that autoscales from 0.25 to 1 CU and scales to zero after 5 minutes idle. We set `expires_at` two hours ahead, so a branch that cleanup misses still goes away.
2. Run the task in one transaction: a new rollup table backfilled from `orders`, then tests that compare it with `orders`. Every fourth task carries a migration that adds `CHECK (amount < 400)`, an assumption the real data breaks (SQLSTATE 23514). Those tasks fail and are thrown away.
3. Suspend the compute while the pull request waits, and fetch the schema diff against main from Neon's `compare_schema` endpoint, the diff a reviewer reads.
4. Wake the compute with one query, as an agent answering a review comment would.
5. Merge a passing task by running its migration on main, one task at a time, as a CI job does after the pull request merges. Then delete the branch.

Main held 10,000 customers and 200,000 orders, 28 MB, on Lakebase Postgres 18 in AWS Frankfurt. The client was a small Linux machine in Europe outside AWS, using `node-postgres` on direct connections. Each run did 10 tasks one at a time and 20 at once, and we alternated which went first.

## One agent: a branch in under 2 seconds

Alone, an agent's branch is ready before the agent has finished planning. The create call answered in a median of 0.52 seconds, and the first `SELECT 1` on the new branch succeeded at 1.9 seconds. Across 50 tasks the first query never needed a retry, and 47 of them answered within 4 seconds.

After the task, suspending the compute took 1.4 seconds, and the next query woke it in 0.93 seconds. That is the cost of letting an idle agent branch scale to zero while a human reviews it. The schema diff came back in 1.4 seconds: 29 added lines for our rollup table, its keys and its owner.

Cleanup was the fastest step. The delete call answered in 0.34 seconds, the branch returned 404 at 0.61 seconds, and Neon's operations for it had finished at 2.5 seconds.

## 20 agents at once: the project queues the work

Twenty agents asking for a branch in the same second all got one, but not at once. Neon allows only so much overlapping work on one project, and while it is busy the API answers [423 Locked](https://neon.com/docs/manage/operations); the docs say to retry with a growing delay. We retried each refused call after a random 0.25 to 1 second and counted the refusals: 119 refused create requests over five batches, about 24 per batch. The create times include those waits, because an agent waits for them too.

Half the agents got their branch at once and then waited for its compute: their create call answered in a median of 2.1 seconds and their first query came 12.8 seconds later. The other half were refused one to four times, got their branch at 14.7 seconds, and their compute answered 4.9 seconds after that. Both paths ended in the same place: every agent was answering queries between 8.5 and 22.04 seconds after the batch started.

```chart
{
  "type": "dots",
  "title": "Seconds from the create call to the first successful query",
  "unit": "s",
  "caption": "Every task from five runs: 50 agents one at a time, 100 agents in batches of 20. Neon, AWS eu-central-1, 21 December 2026.",
  "series": [
    { "name": "One at a time", "samples": [2.5,1.78,1.9,1.88,1.89,1.88,1.83,1.82,1.87,1.38,1.4,2.45,1.77,5.37,1.83,1.92,1.9,1.79,1.34,1.96,2.48,1.86,1.38,2.38,1.88,1.92,1.43,3.5,1.78,1.89,1.66,1.98,1.78,1.87,1.81,2.39,1.81,3.75,2.4,1.99,3.39,6.04,3.05,3.54,8.44,1.9,3.61,1.89,1.9,1.85], "median": 1.89 },
    { "name": "20 at once", "samples": [15.05,21.26,19.59,21.19,13.79,20.75,13.55,20.14,21.66,20.68,15.45,22.04,13.7,20.65,14.73,17.27,21.04,16.9,16.98,13.84,20.2,17.57,21.93,20.36,10.06,19.14,16.42,19.39,8.58,20.27,13.67,14.7,20.89,18.27,20.7,14.12,18.4,15.77,17.38,8.54,20.35,21.46,19.61,17.58,21.12,13.73,20.39,13.57,15.76,16.33,21.62,21.96,19.85,15.18,9.09,8.57,14.81,19.79,18.56,17.01,19.2,17.64,16.42,19.21,18.27,20.61,13.68,15.67,17.58,19.48,16.97,13.68,13.71,17.15,13.52,14.01,15.27,18.66,17.45,14.82,19.59,9.76,15.29,13.86,21.25,19.34,19.89,21.83,20.17,8.72,20.24,17.73,20.15,17.17,8.82,19.48,14.3,21.34,15.81,16.65], "median": 17.57 }
  ]
}
```

For an agent that will spend minutes on its task, 20 seconds is a short wait. It does change one design choice: create the branch as the first thing the agent does, in parallel with reading the code, not at the moment it needs to run a migration.

The later steps slowed down less, and deletes not at all:

| Step (median)                             | One at a time | 20 at once |
| ----------------------------------------- | ------------: | ---------: |
| Schema diff from `compare_schema`         |         1.4 s |      2.9 s |
| Suspend the compute                       |         1.4 s |      1.6 s |
| First query after scale to zero           |        0.93 s |      3.3 s |
| Migration on main (merge)                 |        0.14 s |     0.14 s |
| Wait for the merge queue                  |           0 s |      1.7 s |
| Delete call answered                      |        0.34 s |     0.34 s |
| Neon's operations for the delete finished |         2.5 s |      6.5 s |

Twenty computes waking at the same moment took a median of 3.3 seconds over 93 wake-ups, with the slowest at 8.4; that time includes the client's connection retries every 0.25 seconds until one got through. No delete call was refused in any batch, the delete call answered in 0.34 seconds and the branch returned 404 at about 0.6, but Neon's operations for the delete took a median of 6.5 seconds to finish, against 2.5 alone.

All 20 agents had finished their migration and tests a median of 28 seconds after the batch started. The whole batch, to the last delete, took 80 seconds, but that number is set by our script, not by Neon: the 20 agents wait for each other after each phase, and the batch also waits out the 21st-agent probe described below. In the 20-agent runs, 68 of the 75 passing tasks merged. The other 7 stopped when the schema diff call returned HTTP 408 in two of the five batches. The script deleted their branches; their earlier steps are in the numbers above, and a retry on 408 is in our recommendations below.

## The ceiling: 20 running agent computes per project

A Neon project limits how many computes can run at once on branches other than the default one, and the [compute docs](https://neon.com/docs/manage/computes) describe what happens at the limit: creating the branch still works, but its compute stays suspended. The docs do not give the number. On our Scale organization it was 20.

We checked it twice. In every 20-agent batch, once all 20 agents had finished their task and before any of them suspended, the script created a 21st agent's branch. The branch was created in about half a second each time, and its connection was refused for the full 30 seconds we waited, five times out of five:

```terminal
{
  "title": "agent 21, while 20 agent computes run",
  "prompt": "$",
  "steps": [
    { "cmd": "node scripts/02-agents.mjs par 20 r1", "output": "extra agent 21: {\"type\":\"extra\",\"activeAgents\":20,\"created\":true,\"apiMs\":542.1924770000005,\"firstQuery\":false,\"queryError\":\"no answer after 58 attempts: You have exceeded the limit of concurrently active endpoints. Please suspend some endpoints and try again.\"}\n...\nbatch par 20: 81 s, main {\"mergedTables\":15,\"badConstraints\":0,\"orders\":200000}, branches left 1" }
  ]
}
```

Then a separate probe started 18, 19 and 20 agent computes, asked for a schema diff, and started one more agent. At 19 and 20 the result was the same in all three runs:

| Agent computes running | Schema diff                           | One more agent's first query |
| ---------------------: | ------------------------------------- | ---------------------------- |
|                     18 | 2 of 3 answered, one HTTP 408         | answered                     |
|                     19 | answered                              | refused                      |
|                     20 | `422 ACTIVE_ENDPOINTS_LIMIT_EXCEEDED` | refused                      |

The row for 19 is the interesting one. The diff worked, and right after it a 20th agent could not start, in all three runs. That looks like the schema diff holding a compute slot of its own for a while, which the docs do not mention, but we did not measure how long or how many. With 20 agent computes running, `compare_schema` returned the 422 limit error every time. An earlier version of our script asked for the diff while the agents' computes were still running, and every diff in that batch failed; we kept that run in the repo but not in the numbers. The final version asks after the agent's compute is suspended, and no diff got the limit error.

The practical rule: per project, budget 20 running agent computes, and leave headroom below that for schema diffs. Suspend an agent's compute as soon as it is waiting on a human, which costs about a second to undo. Past that, Scale plan users can ask Neon for a higher limit, or you can spread agents over more than one project.

## The first pass on a new branch is slow, and pg_prewarm fixes most of it

The surprise was in the work itself. The rollup migration took a median of 0.14 seconds on main. On a fresh agent branch, the same migration took a median of 4.4 seconds one at a time and 5.4 seconds in the batches of 20, ranging from 0.6 to 14.5 seconds between runs. The tests that ran right after it took about 0.12 seconds, and 0.07 seconds when run again.

We wrote a probe to find where the time went. It creates a branch, creates the rollup table and runs its backfill `INSERT` under `EXPLAIN (ANALYZE, BUFFERS, WAL)` in a rolled-back transaction, does it again, and does the same on main. The times below are Postgres's execution time for that `INSERT`. Five fresh branches told the same story. The scan of `orders` was not the problem: everything outside the foreign-key check, including reading all 1,552 blocks of `orders`, took under 0.2 seconds. Nearly all the time was in the foreign-key check, 8.6 to 11.3 seconds on the first run and about 0.05 seconds on the second. Each of the 10,000 new rows looks up its customer in the `customers` primary key, and Postgres does those lookups one at a time.

A new branch has a new compute, and a new compute starts with an empty cache; its pages come from Neon's storage layer, as described in [Neon's architecture overview](https://neon.com/docs/introduction/architecture-overview). Our best explanation is that each of those single lookups waits for a page the compute has not read yet. We did not measure where each read was served from, so treat that as a hypothesis. What we did measure is that loading the table first fixes most of it:

```sql
-- On main, once. Every branch created afterwards has it.
CREATE EXTENSION IF NOT EXISTS pg_prewarm;

-- On the agent's branch, right after it is created.
SELECT pg_prewarm('customers'), pg_prewarm('customers_pkey');
```

`pg_prewarm` reads a whole table or index in order instead of one lookup at a time. On five more fresh branches it took a median of 2.8 seconds as seen from the client, and the backfill after it took 0.28 seconds.

```chart
{
  "type": "bar",
  "title": "Rollup backfill on a fresh agent branch",
  "unit": " s",
  "caption": "Median of 5 fresh branches per bar: Postgres execution time of the backfill INSERT, in a rolled-back transaction. The prewarm bar adds pg_prewarm on customers and its primary key, timed from the client, to the backfill after it.",
  "rows": [
    { "label": "Same backfill on main", "value": 0.12, "series": "main" },
    { "label": "First run on a new branch", "value": 10.11, "series": "cold" },
    { "label": "pg_prewarm, then the backfill", "value": 3.13, "series": "prewarm" },
    { "label": "Second run on the same branch", "value": 0.12, "series": "main" }
  ]
}
```

That cut the first pass by about two thirds. Started right after the branch is created, the prewarm can run while the agent is still planning. The cold first pass also drifted: within each probe it grew from branch to branch, from 8.7 to 11.4 seconds in the final one, and between the full runs the migration's median ranged from 0.7 to 12 seconds. We do not know why, so we report the range and not a cause.

## Review, merge and cleanup

The merge step is ordinary: the migration that passed on the branch runs on main, one at a time. In the batches of 20 that queue added a median of 1.7 seconds per task. After every batch, the script checked main: the number of new tables matched the tasks that merged, no failed task's constraint was there, and `orders` still had 200,000 rows.

The discarded tasks are the point of the pattern. The `CHECK (amount < 400)` migration failed on all 35 branches that ran it, because the production-like data has orders up to 504.29, and main never saw it. Against fixtures without large orders, the same migration would have passed.

Cleanup has three layers in the companion scripts:

- The agent deletes its own branch at the end of the task, merged or not, and also when the task crashes part-way. Every branch from all 150 tasks was deleted.
- Each branch has `expires_at` set two hours ahead, so a branch whose agent died is removed by Neon anyway. Our [branching databases post](/posts/best-branching-databases-2027) timed how that works.
- `99-cleanup.mjs` deletes every branch named `agent/*` and can run from cron as a sweeper.

The naming matters as much as the code. With every agent branch under `agent/`, a sweeper can delete them all without touching main, preview or long-lived branches. If agents also hold credentials, scope them; our [read_only role post](/posts/neon-read-only-role-agent-probes) covers what a restricted role still allows.

## What it costs

On Neon, an agent branch costs compute while its compute runs and a branch fee if the project has more branches than the plan includes. Prices from [Neon's pricing page](https://neon.com/pricing), read on 21 December 2026: compute is $0.106 per CU-hour on Launch and $0.222 on Scale, and a project includes 10 branches on Launch and 25 on Scale, then $1.50 per branch-month, prorated hourly.

Our measured batches cost almost nothing. If all 20 computes ran for the whole 80-second batch at 0.25 CU, that is about one cent of compute on Launch and two and a half cents on Scale, and a twentieth of a cent of branch fees on Launch for the 11 branches over the included 10. That is an estimate from our timings and list prices; we did not read Neon's meter for it.

A real agent works for minutes, so here is a working month: 20 agents at once, 30-minute tasks, 8 batches a day for 21 days, each compute running for the whole task at 0.25 CU.

| Scenario, per month (totals)                      |    Launch |     Scale |
| ------------------------------------------------- | --------: | --------: |
| 3,360 tasks, branches deleted when done           |    $46.42 |    $93.24 |
| Same, deleted only after a 5-minute idle tail     |    $53.84 |   $108.78 |
| Same, never deleted and no `expires_at` (month 1) | $2,558.44 | $2,592.78 |

The first row is 420 CU-hours, plus $1.90 of branch fees on Launch. The second adds 70 CU-hours of idle compute (and about $0.32 of branch fees on Launch, not in the table). Deleting the branch beats letting it scale to zero, because a branch you leave behind keeps its 5-minute idle tail of compute. The last row, with no cleanup and no `expires_at`, is the one to fear. Suspended computes cost nothing, but branches do: a month of agent branches nobody deleted is about 1,680 branches on average, $1.50 each, and the project reaches its 5,000-branch limit in about six weeks. The two-hour `expires_at` alone keeps it to a few hours of branch fees per task.

Storage is the changes each branch writes, at $0.35 per GB-month, and a branch that lives for minutes writes little. Each passing task wrote one 10,000-row table. For how Neon's compute meter behaves on a bigger compute, see our [autoscaler measurements](/posts/neon-autoscaler-measured).

## What we would do

We would give every agent task its own Neon branch, created first thing and named `agent/<task>`, with `expires_at` set to a few hours past the longest task you expect. One branch is ready in about 2 seconds and 20 in about 20, and that is fast enough to stop sharing a staging database between agents.

Around that, we would keep agents under 20 running computes per project, with headroom for schema diffs, and suspend an agent's compute whenever it waits on review. We would retry `compare_schema` on 422 and 408, and retry create calls on 423 with a short backoff. We would prewarm the tables a task's migration will scan or check, right after the branch is created. And we would delete the branch when the task ends, whichever way it ends, with a sweeper and the TTL as backstops.

If you run more agents than that, split them across projects, or ask Neon to raise the limit on Scale. For one database per customer instead of per task, see [database per tenant on Neon vs Turso](/posts/database-per-tenant-neon-vs-turso), and for how Neon compares on cost and features with its closest rival, the [Neon vs Supabase comparison](/comparisons/neon-vs-supabase).

## What we did not check

- One region (AWS Frankfurt), one day, one Scale organization, from a client outside AWS. A client in the same region might see lower times.
- A 28 MB main. Our branching post found creation time barely changed between 40 MB and 5 GB, but we did not test how the first pass of a migration grows with size.
- The limit on other plans. We saw 20 running agent computes on Scale; we did not test Launch or Free.
- Real agents. Our tasks are scripted, so they wait on nothing; a real agent spends most of its time thinking, which the cost table assumes but we did not measure.
- Why the first-pass time drifted over the session.
- Neon's own meter for the session's compute; the costs above come from our timings and the list prices.

## Run it yourself

```github
https://github.com/The-DevOps-Daily/neon-agent-branches
```

The repo has one script per stage: project setup, the agent lifecycle (`seq` or `par`), the limit probe, the cache probe with and without `pg_prewarm`, the report and the cost model, and the cleanup sweeper. All raw results from 21 December 2026 are committed, including the superseded runs from earlier versions of the scripts. You need a Neon API key and an organization ID in `.secrets.env`; `node scripts/99-cleanup.mjs --project` deletes everything the scripts created.
