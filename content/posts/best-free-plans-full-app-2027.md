---
title: 'Best Free Plans to Build a Full App in 2027: Hosting, Database, Auth, Files, Email and Cron, Scored'
excerpt: "A real app needs seven things: a place for the frontend, server code, a database, sign-in, file storage, email and scheduled jobs. We scored the free plans of Neon, Supabase, Firebase, Appwrite, Convex, Cloudflare, Vercel, Netlify and Render on each layer from their live pages on 11 December 2026, with idle rules, hard caps, card and commercial-use terms. Then we ran a scheduled job on Neon for an hour: every 10 minutes, it uses about 95 of a Free project's 100 CU-hours."
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2026-12-16'
publishedAt: '2026-12-16T07:07:00Z'
updatedAt: '2026-12-16T07:07:00Z'
readingTime: '19 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Neon
  - Free Tier
  - Postgres
  - Cloudflare
  - Vercel
  - Supabase
  - Serverless
trackCampaign: 'neon'
---

**Short answer:** no single free plan covers a whole app in 2027, but two of them come close, and the gaps are easy to fill with other free plans. **Neon** covers the backend: on one Free project you get Lakebase Postgres, Managed Better Auth (60,000 monthly active users), 5 GB of Object Storage, Functions with 1 million invocations, and Function Triggers that run a job on a cron schedule, for up to 100 projects, with no card and no pause when the app goes quiet. It does not host websites, and its built-in auth email is for development only. **Cloudflare's** free Workers plan covers the frontend, server code, a SQLite database, file storage and cron, but has no managed auth, and its email service sends only to addresses you have verified. **Appwrite** scores highest on paper, with every layer present, but it gives you 2 projects, with shared limits, that pause after a week of inactivity.

The free stack we would ship on: **Neon** for the backend, a **static host** with no commercial-use restriction (Cloudflare or Netlify) for the frontend, and an **email API's free plan** plugged into Managed Better Auth as custom SMTP. Avoid **Vercel Hobby** for anything you sell (its terms allow personal, non-commercial use only) and **Render's free Postgres** for anything you keep (it expires after 30 days).

The usual free-tier lists compare one product type at a time: databases with databases, hosts with hosts. That tells you little when your app needs a frontend, an API, Postgres, sign-in, uploads, password reset emails and a nightly job, and every one of them has to stay free. So we scored each free plan on all seven layers, read the rules that decide whether the app survives (idle, limits, card, commercial use), and measured the one Neon cost that the pricing page cannot tell you: what a scheduled job does to a Free project's compute hours.

**Scorecard** (verified on 2026-12-11, details in the tables below):

| Free plan          | Frontend hosting | Server code      | Database      | Auth      | File storage | Email           | Cron / jobs      |
| ------------------ | ---------------- | ---------------- | ------------- | --------- | ------------ | --------------- | ---------------- |
| **Neon**           | ○ None           | ● Functions      | ● Postgres    | ● 60K MAU | ● 5 GB       | ◐ Dev SMTP      | ● Any cron       |
| **Cloudflare**     | ● Pages          | ● Workers        | ● D1 (SQLite) | ○ None    | ● R2 10 GB   | ◐ Verified only | ● 5 triggers     |
| **Supabase**       | ○ None           | ● Edge Functions | ● Postgres    | ● 50K MAU | ● 1 GB       | ◐ 2 per hour    | ● Supabase Cron  |
| **Appwrite**       | ● Sites          | ● Functions      | ● TablesDB    | ● 75K MAU | ● 2 GB       | ◐ Branded       | ◐ Hourly at most |
| **Convex**         | ◐ Component      | ● Functions      | ● Documents   | ◐ Beta    | ● 1 GB       | ○ None          | ● Crons          |
| **Firebase Spark** | ● Hosting        | ○ Blaze only     | ● Firestore   | ● 50K MAU | ○ Blaze only | ◐ Auth only     | ○ Blaze only     |
| **Netlify**        | ● Credits        | ● Credits        | ● Credits     | ○ None    | ◐ Blobs beta | ○ None          | ● Scheduled      |
| **Vercel Hobby**   | ● Hosting        | ● Functions      | ○ Marketplace | ○ None    | ● Blob 1 GB  | ○ None          | ◐ Daily          |
| **Render**         | ● Static sites   | ◐ Sleeps         | ◐ 30 days     | ○ None    | ○ None       | ○ None          | ○ Paid           |

● covered on the free plan, ◐ partly (limits that change how you build), ○ not on the free plan. "Dev SMTP" and "2 per hour": the built-in sender is for development, and you add your own SMTP server on the free plan for production. Supabase's Cron docs name no plan restriction. Neon, Supabase and Appwrite need a frontend host; most of the others need an auth provider.

```chart
{
  "type": "bar",
  "title": "Layers of a full app covered by one free plan",
  "unit": " of 7",
  "caption": "● counts as 1, ◐ as 0.5, ○ as 0, from the scorecard above (verified on 2026-12-11). A higher number is not a better plan by itself: Appwrite's top score comes with 2 projects and a pause after a week, and Vercel Hobby allows no commercial use.",
  "rows": [
    { "label": "Appwrite Free", "value": 6, "series": "Others" },
    { "label": "Neon Free", "value": 5.5, "series": "Neon" },
    { "label": "Cloudflare Workers Free", "value": 5.5, "series": "Others" },
    { "label": "Supabase Free", "value": 5.5, "series": "Others" },
    { "label": "Convex Free", "value": 5, "series": "Others" },
    { "label": "Netlify Free", "value": 4.5, "series": "Others" },
    { "label": "Vercel Hobby", "value": 3.5, "series": "Others" },
    { "label": "Firebase Spark", "value": 3.5, "series": "Others" },
    { "label": "Render Free", "value": 2, "series": "Others" }
  ],
  "series": [
    { "name": "Neon", "color": "#10b981" },
    { "name": "Others", "color": "#94a3b8" }
  ]
}
```

## TL;DR

- **Backend on one free plan:** Neon, Supabase and Appwrite each cover server code, database, auth and files. Neon allows 100 projects that never pause; Supabase allows 2 active projects that pause after a week; Appwrite allows 2 projects with shared limits that pause after a week of inactivity.
- **Frontend:** Neon and Supabase do not host websites. Cloudflare Pages, Netlify, Firebase Hosting, Appwrite Sites, Render static sites and Vercel do. Vercel Hobby is personal and non-commercial use only.
- **Email:** no backend's built-in sender is meant for production. Neon's shared sender is rate-limited, Supabase's sends 2 emails an hour to your team only, Firebase limits password resets to 150 a day. Neon and Supabase take your own SMTP server on the free plan (Appwrite's custom SMTP is paid), and the free plans of Resend and SMTPfast send 3,000 emails a month.
- **Cron:** Neon Function Triggers run on any five-field cron schedule down to every minute, retried for up to 72 hours. Cloudflare allows 5 Cron Triggers per account, Vercel Hobby one run a day (within the hour), Appwrite every 60 minutes at most, Firebase none without Blaze.
- **Measured on Neon:** a schedule trigger every 10 minutes, with no users at all, kept Postgres awake about 5.2 minutes per run, which adds up to about 95 of the Free plan's 100 CU-hours a month. Hourly uses about 16. The first request after the compute scaled to zero took a median of 1.06 seconds (6 runs); one more wake took 117 seconds and the request timed out.
- **At a limit:** Neon, Cloudflare, Convex, Netlify and Vercel Hobby stop or pause instead of billing you. Fly.io is the exception in the other direction: once a carded account uses its $5, the whole month is billed.
- **Where Neon loses:** it has no website hosting, its Functions and Object Storage run in four AWS regions, a job that runs every few minutes can use up 100 CU-hours, and Appwrite's 75,000 MAU and Cloudflare's daily-reset quotas suit some apps better.

## Prerequisites

- A list of what your app needs: a frontend, an API, a database, sign-in, file uploads, emails and scheduled jobs, and a rough idea of traffic
- To repeat the Neon measurement: Node.js 20.19 or newer and a Neon API key

## How we compared

**Limits and terms.** Every number and rule below comes from the vendor's own pricing page, docs or terms, read on 11 December 2026 (verified on 2026-12-11). Each section links the pages we used. Where a page did not say something, such as whether a card is needed or whether commercial use is allowed, the table says "not stated" instead of guessing.

**Scoring.** A layer gets ● when the free plan includes it in a form you can ship, ◐ when it is there with a limit that changes how you build (a daily-only cron, a database that expires, an email sender for development only), and ○ when the free plan does not include it. We did not score speed, SDK quality or paid plans. For the databases in more detail, see our [Supabase alternatives post](/posts/supabase-alternatives-2027), which compares free database plans and times what happens when a project goes idle, and the [backend-as-a-service map](/posts/backend-as-a-service-options-2027) for what each backend includes and costs on paid plans.

**Measurement.** We deployed a small app as a full backend on Neon (Postgres, Managed Better Auth, a bucket, one function and a schedule trigger) with the Free plan's compute settings: autoscaling from 0.25 to 2 CU and scale to zero after 5 minutes. Our Neon organization is on a paid plan, so these are the Free plan's settings, not a Free account. For an hour we let a trigger call the function every 10 minutes with no other traffic, and polled the Postgres compute's state every 5 seconds through the Neon API. On a child branch with its own compute and its own copy of the function, we sent one request every 10 minutes after the compute had scaled to zero. All of it ran in AWS eu-central-1 from a client about 45 ms of round trip away, on 11 December 2026 (UTC).

## The seven layers, and where each plan stops

The scorecard compresses a lot. These are the numbers behind it.

| Free plan (verified 2026-12-11) | Server code                                                                           | Database                                                           | Auth                                        | File storage                     |
| ------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------- | -------------------------------- |
| **Neon**                        | Functions: 1M invocations, 10 active and 400 waiting capacity-hours per project       | Postgres, 1 GB per project (20 GB total), 100 CU-hours             | Managed Better Auth, 60,000 MAU per project | 5 GB per project                 |
| **Cloudflare Workers**          | 100,000 requests a day, 10 ms CPU per request                                         | D1 (SQLite): 5 GB, 5M rows read and 100K written a day             | None                                        | R2: 10 GB, free egress           |
| **Supabase**                    | Edge Functions: 500K invocations                                                      | Postgres, 500 MB                                                   | 50,000 MAU                                  | 1 GB                             |
| **Appwrite**                    | 750K executions, 2 functions per project                                              | TablesDB: 500K reads, 250K writes a month                          | 75,000 MAU, shared by 2 projects            | 2 GB shared, 50 MB per file      |
| **Convex**                      | 1M function calls, 20 GB-hours of actions                                             | 0.5 GB of documents                                                | Convex Auth (beta)                          | 1 GB                             |
| **Firebase Spark**              | None (Cloud Functions need Blaze)                                                     | Firestore: 1 GiB, 50K reads and 20K writes a day                   | 50,000 MAU                                  | None (Cloud Storage needs Blaze) |
| **Netlify**                     | Functions from 300 credits a month (10 credits per GB-hour)                           | Netlify Database: 3 databases, compute from the same credits       | None                                        | Netlify Blobs (beta)             |
| **Vercel Hobby**                | 1M invocations, 4 hours of active CPU                                                 | None first-party (Marketplace providers)                           | None                                        | Blob: 1 GB, 10 GB transfer       |
| **Render**                      | A web service that spins down after 15 minutes idle; 750 instance hours per workspace | Postgres, 1 GB, deleted 30 days after creation plus 14 days' grace | None                                        | None                             |

And the three layers that most "free backend" comparisons skip:

| Free plan          | Frontend hosting                                                                       | Email                                                                                                        | Cron and background jobs                                                                    |
| ------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| **Neon**           | None: "Neon Functions do not support hosting websites"                                 | Shared sender for development; add your own SMTP server for production                                       | Function Triggers: any cron down to every minute, plus a trigger on file upload             |
| **Cloudflare**     | Pages: 500 builds a month; Pages Functions count toward the 100,000 daily requests     | Email Sending (beta) to verified addresses only; any other recipient needs Workers Paid                      | 5 Cron Triggers per account, 15 minutes of wall time per run                                |
| **Supabase**       | None: a custom domain "isn't intended for hosting frontend apps"                       | 2 emails an hour, to your team's addresses only; custom SMTP included on Free                                | Supabase Cron (pg_cron), 10 minutes or less per job recommended; no plan restriction stated |
| **Appwrite**       | Sites: unlimited sites, 1 domain per organization                                      | Auth email from Appwrite's sender with its branding (custom SMTP is paid); Messaging needs your own provider | Function schedules every 60 minutes or more                                                 |
| **Convex**         | The static-hosting component; every file read counts as a function call                | None built in; the Resend component sends through your Resend account                                        | Built-in crons and scheduled functions                                                      |
| **Firebase Spark** | Hosting: 10 GB stored, 360 MB a day of transfer                                        | Auth emails only: 1,000 verifications and 150 password resets a day                                          | None (scheduled functions need Blaze)                                                       |
| **Netlify**        | Hosting from the 300 credits: 15 credits per production deploy, 20 per GB of bandwidth | None                                                                                                         | Scheduled functions, 30 seconds per run; background functions up to 15 minutes              |
| **Vercel Hobby**   | 100 GB of transfer, 1M CDN requests, 100 deploys a day                                 | None                                                                                                         | Cron jobs once a day at most, run within the hour (±59 min)                                 |
| **Render**         | Static sites                                                                           | None                                                                                                         | None: cron jobs cost at least $1 a month                                                    |

Two numbers in there are easy to miss. Netlify charges 15 credits for each production deploy, so 20 deploys use the whole month's 300 credits before a single visitor arrives (deploy previews and branch deploys are free). And Cloudflare's database and request quotas are **daily**: they reset at 00:00 UTC, which is kinder to a traffic spike than a monthly cap, but a busy afternoon can still take the app down until midnight UTC. We pushed a small app past those Cloudflare limits in [Cloudflare Workers free plan limits, measured](/posts/cloudflare-workers-free-plan-limits-measured).

## The rules that decide whether the app survives

Coverage is half of it. The other half is what happens when nobody uses the app for a week, when it gets popular for a day, and whether you are allowed to charge for it.

| Free plan          | When the app goes idle                                                        | At a limit                                                                   | Card to sign up                       | Commercial use                                             |
| ------------------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| **Neon**           | Compute scales to zero after 5 min, wakes on the next query; no project pause | Compute suspended until next month (CU-hours, egress); writes fail past 1 GB | No                                    | No restriction stated                                      |
| **Cloudflare**     | Nothing sleeps                                                                | Requests get error 1027, D1 and KV calls fail until 00:00 UTC                | Not stated (R2 needs a checkout step) | Not stated                                                 |
| **Supabase**       | Project paused after 1 week of inactivity; you restore it                     | Notified, then restrictions: read-only, paused projects or HTTP 402          | Not stated                            | Not stated                                                 |
| **Appwrite**       | Paused after 1 week of inactivity; deleted after 90 days paused               | Project frozen, Console read-only                                            | Not stated                            | Not stated ("perfect for personal hobby projects")         |
| **Convex**         | No pause documented                                                           | Hard caps; may return HTTP errors                                            | Not stated                            | Not stated ("for personal projects and prototypes")        |
| **Firebase Spark** | No pause documented                                                           | That product is shut off for the rest of the month                           | No                                    | Allowed, "even if you have several million users"          |
| **Netlify**        | Nothing sleeps                                                                | Every project on the account paused until the next cycle                     | Not stated                            | No restriction found in the terms                          |
| **Vercel Hobby**   | Nothing sleeps                                                                | Team paused; resumes only after 30 days or an upgrade                        | Not stated                            | **Personal or non-commercial use only**                    |
| **Render**         | Web service spins down after 15 min, about 1 minute to wake                   | Free services suspended for the rest of the month                            | No ($1 check if you add one)          | Not stated ("Do not use them for production applications") |

Three of these rows change the decision more than any limit in the coverage tables:

- **Vercel Hobby is personal use only.** Section 4 of Vercel's terms says you "shall only use the Services under a Hobby plan for your personal or non-commercial use". A side project with a payment button is commercial. The frontend can move to Cloudflare Pages or Netlify without changing the backend; our [Vercel vs Netlify vs Cloudflare Pages comparison](/comparisons/vercel-vs-netlify-vs-cloudflare-pages) covers the differences.
- **A pause is an outage, scale to zero is a slow first request.** A paused Supabase or Appwrite project answers nothing until someone restores it. A Neon compute that has scaled to zero usually answers the next query about a second later, on its own (we measured it below). Render's free web service is in between: it wakes on the next request, in about a minute.
- **Render's free Postgres is a trial.** It is deleted 30 days after you create it, plus a 14-day grace period, and it has no backups.

What about **Railway** and **Fly.io**? Both are credit plans rather than free plans. Railway's Free plan gives $5 of usage credit a month for 1 project and up to 3 services, with no card, and services stop when the credit is gone. Fly.io gives a one-time $1 credit that expires after 7 days without a card, or $5 a month with a card, and its docs say that once a carded organization uses the $5, "the whole month's usage is billed at standard rates from the first cent". That is the opposite of a hard cap, so we left both out of the scorecard.

## Neon: five of the seven layers on one Free project

[Neon](https://neon.com/pricing) describes itself as a complete set of cloud backend primitives built around Lakebase Postgres, and every one of them is on the Free plan. For a full app, one Free project can be the database, the sign-in, the file store, the API and the scheduler. Per project, every month, with no card:

- **Database:** Lakebase Postgres, 1 GB per project (20 GB across your projects), 100 CU-hours of compute, autoscaling up to 2 CU, and scale to zero after 5 minutes. Up to 100 projects.
- **Auth:** Managed Better Auth, up to 60,000 MAU per project. Users and sessions live in the `neon_auth` schema of your own database, so you can join them to your tables.
- **Files:** Object Storage, 5 GB per project, S3-compatible.
- **Server code:** Functions on Node.js 24, 1 million invocations, 10 active and 400 waiting capacity-hours per project. A handler has 15 minutes to start its response, and WebSocket and SSE connections stay open while data flows.
- **Background jobs:** Function Triggers call a function on a cron schedule (five fields, UTC, down to every minute) or when an object lands in a bucket. They fire while the compute is scaled to zero, and Neon retries a failed delivery for up to 72 hours.
- **HTTP API:** the Data API, on every plan.
- **Branches:** 10 per project, and auth, files and functions branch with the database.

The allowances are per project, so each app (or each customer demo) gets its own 100 CU-hours, 5 GB of egress, 60,000 MAU and 1 million invocations. Postgres storage is the one limit with an account-wide total, 20 GB.

Two layers are missing, and Neon's docs say so:

- **Website hosting.** "Neon Functions do not support hosting websites." They are for APIs, agents, webhooks and WebSocket or SSE servers. Put the frontend on a static host and call the functions from it, or host a full-stack framework elsewhere and move only the long-running parts to a function.
- **Production email.** Managed Better Auth sends its emails from a shared address (`auth@mail.myneon.app`) that is rate-limited, meant for development and testing, and cannot send verification links (only codes). The [production checklist](https://neon.com/docs/auth/production-checklist) tells you to add your own SMTP server, which takes one form in the Console or one CLI command.

Functions are also not a job queue. Neon's docs say that queued work with its own lifecycle and retries, such as a welcome email after sign-up, still needs something like QStash or Inngest, and that a native queue is "a separate, upcoming offering". A nightly cleanup, a digest or a 15-minute sync is what a trigger is for.

At a limit, Neon stops instead of billing you: when a project uses up its 100 CU-hours or its 5 GB of egress, its compute is suspended until the next month, and writes that would grow it past 1 GB fail. Your other projects keep running, and no data is deleted. The pricing page does not say what happens when a project uses up its Functions allowance.

This is the whole backend of the app we measured, in `neon.ts`. In the repo the schedule comes from an environment variable; for the test it ran every 10 minutes, and a real app would more likely run nightly:

```typescript
import { defineConfig } from '@neon/config/v1';

// One Free project as the backend. Lakebase Postgres is on by default;
// `neon deploy` provisions the rest and writes the credentials to .env.local.
export default defineConfig({
  auth: true, // Managed Better Auth
  buckets: { uploads: {} }, // Object Storage
  functions: {
    app: { name: 'app api', source: './functions/app.ts' },
  },
  triggers: {
    // The background job: Neon POSTs to /cron on this schedule (UTC).
    job: { type: 'schedule', function: 'app', cron: '0 3 * * *', functionPath: '/cron' },
  },
});
```

And the job's side of the function, trimmed. Neon strips any `X-Neon-*` header that a client sends, so the trigger's invocation id header proves the call came from Neon, and the same id makes a retried delivery safe to run twice:

```typescript
if (req.method === 'POST' && url.pathname === '/cron') {
  const id = req.headers.get('x-neon-trigger-invocation-id');
  if (!id) return new Response('unauthorized', { status: 401 });
  const { data } = await req.json(); // { scheduled_at: "2026-12-11T11:00:00Z" }
  await pool.query(
    `insert into job_runs (invocation_id, scheduled_at) values ($1, $2)
     on conflict (invocation_id) do nothing`, // a retry of the same run is a no-op
    [id, data.scheduled_at]
  );
  // ... the job itself: delete expired rows, build a digest, call an API
  return Response.json({ ok: true });
}
```

## Measured: what a scheduled job costs a Free project

A Free project's compute budget is 100 CU-hours a month. Neon's trigger docs say a trigger "fires even when the compute is scaled to zero". What the pricing page cannot tell you is how much compute each run costs, because the run wakes Postgres and Postgres then stays up until it has been idle for 5 minutes. So we measured it.

For an hour, a schedule trigger called our function every 10 minutes (`*/10 * * * *`), and nothing else touched the project. Each run counted 1,000 rows and wrote one row to a log table. We polled the compute's state through the Neon API every 5 seconds.

```terminal
{
  "title": "the report, trimmed to the summary lines",
  "prompt": "$",
  "steps": [
    { "cmd": "node scripts/04-report.mjs results/measure-2026-12-11T10-55-08-411Z.jsonl results/after-2026-12-11T12-03-43-547Z.jsonl", "output": "cron compute awake intervals (s): 10:55:09 232.331, 11:00:08 310.444, 11:10:03 317.954, 11:20:04 317.691, 11:30:08 310.94, 11:40:07 312.387, 11:50:08 310.572\n  per trigger run: median 311.6635 s, min 310.444, max 317.954 (n=6)\n  median 1063 ms total, db 738 ms (n=6)\nweb, warm: median 58 ms total, db 2.5 ms (n=30)\ncounters cron after: active 2212 s, compute 565 s" }
  ]
}
```

(The first interval is the end of the setup, before the first run. The last run, at 12:00, was not followed to the end.)

- **Every delivery arrived.** All 7 runs from 11:00 to 12:00 UTC reached the function, 1.7 to 4.7 seconds after the scheduled minute (median 2.6 s). The query inside the job, which had to wake the compute first, took 611 to 1,730 ms (median 665 ms).
- **Each run kept Postgres awake for about 5.2 minutes**: 310 to 318 seconds (median 312, from polls 5 seconds apart). The work itself took under 2 seconds; the rest is the 5-minute scale-to-zero timeout, which the Free plan does not let you shorten. The branch's counters agreed: 2,212 seconds active (setup included) and 565 compute-seconds, which is the 0.25 CU minimum the whole time.

That makes the cost of a schedule easy to work out: about 312 seconds at 0.25 CU per run, or 0.022 CU-hours. Over a 730-hour month:

```chart
{
  "type": "bar",
  "title": "CU-hours a month used by a scheduled job alone, Neon Free settings",
  "unit": " CU-hours",
  "caption": "From the measured 312 s of awake compute per run at 0.25 CU (median of 6 runs, Neon Free compute settings, aws-eu-central-1, 11 December 2026), times the runs in a 730-hour month. At every 5 minutes or more often, the compute never reaches its 5-minute timeout, so it runs all month. The Free plan's allowance is 100 CU-hours per project. No user traffic is included.",
  "rows": [
    { "label": "Daily", "value": 0.7, "series": "Fits" },
    { "label": "Hourly", "value": 15.8, "series": "Fits" },
    { "label": "Every 30 min", "value": 31.6, "series": "Fits" },
    { "label": "Every 15 min", "value": 63.2, "series": "Tight" },
    { "label": "Every 10 min", "value": 94.8, "series": "Tight" },
    { "label": "Every 5 min", "value": 182.5, "series": "Over" }
  ],
  "series": [
    { "name": "Fits", "color": "#10b981" },
    { "name": "Tight", "color": "#f59e0b" },
    { "name": "Over", "color": "#ef4444" }
  ],
  "refs": [{ "value": 100, "label": "Free: 100 CU-hours per project" }]
}
```

A job every 10 minutes, with no users at all, uses about **95 of the 100 CU-hours**. An hourly job uses about 16, and a nightly one less than 1. A job every 5 minutes or more often keeps the compute up all the time (182.5 CU-hours at 0.25 CU), so the project would run out after about 17 days and be suspended until the next month. We saw the same arithmetic from the outside in [what keeps a Neon compute awake](/posts/what-keeps-a-neon-compute-awake), where a health check every 5 minutes kept the smallest compute running about 180 CU-hours a month. A trigger is a cleaner way to run the job, but it pays the same 5-minute tail.

Two ways to keep a frequent job cheap on the Free plan: run it when the app is busy anyway (a run during traffic adds nothing, the compute is already up), or put the frequent part somewhere that does not touch Postgres and wake the database only when there is work. And user traffic shares the same 100 CU-hours, so leave room for it.

### The first request after a quiet stretch

On a child branch with its own compute and its own copy of the function, we sent one request every 10 minutes, after the compute had scaled to zero, then 5 more a second apart. The function runs one query, so this is the first page view after a quiet stretch, through the whole Neon stack: function, then Postgres.

```chart
{
  "type": "dots",
  "title": "Neon: request through a Function to a scaled-to-zero Postgres compute",
  "unit": "ms",
  "caption": "Client to function in aws-eu-central-1, about 45 ms of round trip. Each cold sample came 10 minutes after the previous request, with the compute suspended. One more cold request, at 12:00:37 UTC, timed out after 30 s (see text) and is not plotted. Neon Free compute settings on a paid-plan organization, 11 December 2026.",
  "series": [
    { "name": "First request, compute scaled to zero", "samples": [2968, 1011, 1083, 1017, 3783, 1043], "median": 1063, "color": "#10b981" },
    { "name": "Next requests, compute awake", "samples": [145, 53, 60, 51, 52, 83, 179, 167, 59, 65, 413, 62, 56, 54, 109, 137, 52, 55, 56, 57, 54, 111, 48, 58, 55, 115, 56, 58, 58, 52], "median": 58, "color": "#94a3b8" }
  ]
}
```

Six first requests took 1,011 to 3,783 ms (median **1,063 ms**). Inside the function, the query, including the wake and a new connection, took 619 to 3,370 ms (median 738 ms). Once awake, requests took a median of 58 ms end to end and the query 2.5 ms. The function itself never had a cold start in this test: every request, from both branches, found a function instance already running, up to 66 minutes old. So these numbers are the Postgres wake, not a function boot.

The seventh did not work. At 12:00:37 UTC our request waited 30 seconds and timed out. Two more requests by hand also failed (no answer in 40 seconds, then an HTTP 502 after 35 seconds), and the next one answered in 2.1 seconds. Neon's operations list for the project shows that this compute start took **117 seconds**; the other 15 compute starts in the hour took 0 to 3 seconds. Neon's status page showed no incident for the region. One slow start in 16 is a small sample, and we cannot say how often it happens, but it is a reason to give the first request after idle a retry and a timeout longer than a few seconds, on any platform that scales to zero.

## The free stacks that work

Put together, three combinations get a complete app to production for $0 without breaking anyone's terms.

**1. Neon for the backend, a static host for the frontend.** Neon Free for Postgres, auth, files, the API and the jobs; Cloudflare Pages or Netlify for the frontend; an email API's free plan as Managed Better Auth's SMTP server. Nothing pauses for being idle, every limit is a hard stop, and no plan in it restricts commercial use on the pages we read. The costs are a slower first request after a quiet stretch, the four Functions regions, and keeping the job schedule loose enough that the compute can scale to zero.

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "Browser", "icon": "globe", "tone": "slate" },
    { "label": "Static host", "sub": "Cloudflare Pages or Netlify", "icon": "cloud", "tone": "amber" },
    { "label": "Neon Function", "sub": "API, 1M invocations", "icon": "cpu", "tone": "green" }
  ],
  "groups": [
    {
      "label": "One Neon Free project",
      "sub": "per-project allowances, no pause",
      "icon": "database",
      "tone": "green",
      "nodes": [
        { "label": "Lakebase Postgres", "sub": "1 GB, 100 CU-hours", "icon": "database", "tone": "green" },
        { "label": "Managed Better Auth", "sub": "60K MAU", "icon": "lock", "tone": "violet" },
        { "label": "Object Storage", "sub": "5 GB", "icon": "box", "tone": "blue" },
        { "label": "Function Trigger", "sub": "cron, UTC", "icon": "activity", "tone": "amber" }
      ]
    },
    {
      "label": "Email API free plan",
      "sub": "custom SMTP for auth emails",
      "icon": "net",
      "tone": "slate",
      "nodes": [{ "label": "3,000 emails a month", "sub": "Resend or SMTPfast", "icon": "queue", "tone": "slate" }]
    }
  ]
}
```

**2. Cloudflare for almost everything.** Pages for the frontend, Workers for the API, D1 for data, R2 for files, Cron Triggers for jobs. It is the most complete single account for an app that fits in SQLite and 10 ms of CPU per request. You bring your own auth (a library inside the Worker, with its tables in D1) and an email API, because Cloudflare's free email sending only reaches addresses you have verified. If you want Postgres instead of SQLite, a Worker can query Neon over HTTP with the Neon serverless driver.

**3. Supabase or Appwrite with a frontend host.** Both cover the backend layers. Both pause a free project after a quiet week, so this stack fits an app that someone uses every week. Supabase includes custom SMTP on Free; Appwrite does not, so its auth emails carry Appwrite's branding until you pay. Our [Neon vs Supabase comparison](/comparisons/neon-vs-supabase) covers the two Postgres backends side by side.

**Firebase Spark** fits a different app: a client-only app that talks to Firestore and Firebase Auth from the browser or a phone, with no server code, no file uploads and no scheduled jobs. The moment you need any of those three, it needs the Blaze plan and a billing account.

## Email: the layer every free stack borrows

No backend in this list sends production email on its free plan, so the email layer comes from an email API. The free plans, read on the same day:

| Email API (verified 2026-12-11) | Free allowance                                       | Daily cap                 | Card to sign up |
| ------------------------------- | ---------------------------------------------------- | ------------------------- | --------------- |
| **Resend**                      | 3,000 a month, 3 domains                             | 100 a day                 | Not stated      |
| **SMTPfast** (ours)             | 3,000 a month, 1 domain                              | None stated               | Not stated      |
| **Brevo**                       | Not stated on the page                               | 300 a day, after approval | No              |
| **Mailgun**                     | 100 a day, 1 domain                                  | 100 a day                 | Not stated      |
| **Postmark**                    | 100 a month, no overage                              | None stated               | No              |
| **SendGrid**                    | No free plan since 2025; a 60-day trial at 100 a day | 100 a day (trial)         | No (trial)      |

For an app's sign-in emails, the daily cap matters more than the monthly number: a launch day with 150 sign-ups goes past Resend's 100 a day. Postmark's 100 a month is for testing. Whichever you pick, point Managed Better Auth (or Supabase Auth) at its SMTP settings:

```bash
# Neon: switch Managed Better Auth from the shared sender to your own SMTP server.
# The password is a command-line argument here; on a shared machine, use the Console or the API instead.
neon neon-auth config email-provider update --type standard \
  --host smtp.your-provider.example --port 587 \
  --username "$SMTP_USER" --password "$SMTP_PASSWORD" \
  --sender-email noreply@yourapp.example --sender-name "Your App"
```

## Cron: the layer with the most fine print

Scheduled jobs are where free plans differ most, and where the differences are hardest to see from a pricing page:

- **Neon:** any five-field cron in UTC down to every minute, on any plan, retried for up to 72 hours with the same invocation id. A trigger wakes a scaled-to-zero compute, which is the cost we measured above.
- **Cloudflare:** 5 Cron Triggers per account (not per Worker), each run limited to 15 minutes of wall time and the same 10 ms CPU limit as a request.
- **Supabase:** Supabase Cron runs jobs inside Postgres (its docs recommend 10 minutes or less per job) and can call an Edge Function. It runs only while the project is not paused.
- **Netlify:** scheduled functions on every plan, 30 seconds per run, paid from the same 300 credits.
- **Vercel Hobby:** once a day at most, and "per-hour" precision: a job set for 03:00 can run any time up to 03:59. A deploy with a more frequent schedule fails.
- **Appwrite:** function schedules every 60 minutes or more on Free.
- **Firebase Spark, Render:** none on the free plan.
- **External schedulers** fill the gaps: Upstash QStash gives 1,000 messages a day and 10 schedules, Inngest 50,000 step executions a month, and Trigger.dev $5 of credit a month. GitHub Actions schedules run at most every 5 minutes, can be delayed or dropped under load, and are disabled in a public repository after 60 days without activity, so they are a poor fit for a job your app depends on.

## Where Neon is not the pick

- **You want one account for the frontend too.** Neon does not host websites. Cloudflare, Appwrite and Firebase include hosting.
- **Your region is outside four AWS regions.** Functions, Object Storage, the AI Gateway and Realtime run in N. Virginia, Ohio, Frankfurt and Singapore so far. Postgres and Managed Better Auth run in every Neon AWS region.
- **Your app is busy around the clock, or its job runs every few minutes.** 100 CU-hours covers about 400 hours a month at 0.25 CU, and a month has about 730. Anything that wakes the compute every 5 minutes or more often keeps it running, as the measurement shows.
- **You need more than 60,000 MAU on one free project.** Appwrite lists 75,000 (shared by its 2 projects).
- **Your traffic comes in spikes.** Cloudflare's daily quotas reset every night; Neon's monthly CU-hours do not come back until the next month.
- **You want a mobile app with offline sync.** Firebase's SDKs are still the strongest at that.

## Which one should you pick?

- **A Postgres app you might charge for:** Neon Free for the backend, Cloudflare Pages or Netlify for the frontend, Resend or SMTPfast for email.
- **Everything in one account, and SQLite is fine:** Cloudflare Workers Free, plus an auth library and an email API.
- **Many small apps or one per customer:** Neon. 100 projects, each with its own allowances, none of them paused.
- **An app people use every week, and you want the most built in:** Appwrite or Supabase, if the weekly pause and the 2 projects are fine.
- **A client-only mobile or web app:** Firebase Spark, until you need server code, uploads or jobs.
- **A personal project on Next.js:** Vercel Hobby, with a database from elsewhere. Not for anything commercial.

Whatever you pick, check four rows before the storage numbers: what idle does, what a limit does, whether you need a card, and whether you can charge money.

## Run it yourself

The scripts, the function and every raw result are in the companion repo:

```github
The-DevOps-Daily/neon-free-full-app
```

```bash
git clone https://github.com/The-DevOps-Daily/neon-free-full-app && cd neon-free-full-app
npm ci
cp .env.example .secrets.env       # NEON_API_KEY and NEON_ORG_ID; keys stay out of argv
node scripts/01-setup.mjs          # project + neon deploy, trigger every 10 minutes (set CRON to change)
node scripts/02-web-branch.mjs     # the child branch for the first-request test
node scripts/03-measure.mjs 72     # about 72 minutes
node scripts/05-after.mjs <start time>   # the trigger's log, counters and compute operations
node scripts/04-report.mjs results/measure-<stamp>.jsonl results/after-<stamp>.jsonl
node scripts/99-cleanup.mjs        # deletes the project
```

What we did not measure: a real Free account (our organization is on a paid plan, so these are the Free plan's settings), a function that had been idle long enough to be evicted, sign-in through Managed Better Auth after idle, the other vendors (their rows come from their docs), and more than one hour in one region. Your numbers will differ by region and by day.

Sources, all read on 11 December 2026: Neon [pricing](https://neon.com/pricing), [plans](https://neon.com/docs/introduction/plans), [Functions](https://neon.com/docs/compute/functions/overview), [runtime limits](https://neon.com/docs/compute/functions/reference/runtime-limits), [Function Triggers](https://neon.com/docs/compute/functions/triggers/overview), [schedule triggers](https://neon.com/docs/compute/functions/triggers/schedule), [Managed Better Auth](https://neon.com/docs/auth/about), [auth production checklist](https://neon.com/docs/auth/production-checklist), [Object Storage](https://neon.com/docs/storage/overview), [scale to zero](https://neon.com/docs/introduction/scale-to-zero), [regions](https://neon.com/docs/introduction/regions); Cloudflare [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [Pages limits](https://developers.cloudflare.com/pages/platform/limits/), [Email Sending pricing](https://developers.cloudflare.com/email-service/platform/pricing/); Supabase [pricing](https://supabase.com/pricing), [billing FAQ](https://supabase.com/docs/guides/platform/billing-faq), [auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [custom domains](https://supabase.com/docs/guides/platform/custom-domains), [Cron](https://supabase.com/docs/guides/cron); Firebase [pricing](https://firebase.google.com/pricing), [pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans), [Hosting quotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing), [Storage changes](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024), [Auth limits](https://firebase.google.com/docs/auth/limits); Appwrite [pricing](https://appwrite.io/pricing), [Free plan](https://appwrite.io/docs/advanced/billing/free), [paused project deletion](https://appwrite.io/changelog/entry/2026-06-29), [email messaging](https://appwrite.io/docs/products/messaging/send-email-messages); Convex [pricing](https://www.convex.dev/pricing), [limits](https://docs.convex.dev/production/state/limits), [static hosting](https://www.convex.dev/components/static-hosting); Netlify [credit plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/), [how credits work](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/), [scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/); Vercel [Hobby plan](https://vercel.com/docs/plans/hobby), [terms](https://vercel.com/legal/terms), [fair use](https://vercel.com/docs/limits/fair-use-guidelines), [cron jobs](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Blob](https://vercel.com/docs/vercel-blob/usage-and-pricing); Render [free instances](https://render.com/docs/free), [cron jobs](https://render.com/docs/cronjobs); [Railway pricing](https://railway.com/pricing); Fly.io [pricing](https://docs.fly.io/about/pricing); email: [Resend](https://resend.com/pricing), [SMTPfast](https://smtpfa.st/pricing), [Brevo](https://www.brevo.com/pricing/), [Mailgun](https://www.mailgun.com/pricing/), [Postmark](https://postmarkapp.com/pricing), [SendGrid free plan change](https://www.twilio.com/en-us/changelog/changes-coming-to-sendgrid-s-free-plans); jobs: [QStash](https://upstash.com/pricing/qstash), [Inngest](https://www.inngest.com/pricing), [Trigger.dev](https://trigger.dev/pricing), [GitHub Actions schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
