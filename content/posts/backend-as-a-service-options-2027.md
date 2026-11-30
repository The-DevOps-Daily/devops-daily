---
title: 'Backend-as-a-Service Options in 2027: What Each One Includes, and What a Branch Copies'
excerpt: 'A map of the backend-as-a-service options for 2027: Neon, Supabase, Firebase, Convex, Appwrite, Nhost, AWS Amplify and PocketBase, with what each includes and what the first paid plan costs, read from live pages on 30 November 2026. Then we built the same small app on Neon and Supabase and branched it on Neon: about 16 seconds per branch, with the users, rows and files of the parent.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2026-12-07'
publishedAt: '2026-12-07T07:07:00Z'
updatedAt: '2026-12-07T07:07:00Z'
readingTime: '20 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - Backend as a Service
  - Neon
  - Supabase
  - Firebase
  - Convex
  - Postgres
trackCampaign: 'neon'
---

**Short answer:** in 2027 the backend-as-a-service market splits by data model. If you want Postgres, the choice is mostly between **Neon** and **Supabase**, with Nhost as a smaller option. If you want a document store with strong mobile SDKs, **Firebase**. If you want a reactive backend where every query is live by default, **Convex**. **Appwrite**, **AWS Amplify** and **PocketBase** fill the gaps: a self-hostable all-in-one, AWS services under one framework, and one binary on your own server.

What sets Neon apart is that the whole backend branches. Lakebase Postgres, Managed Better Auth, Object Storage, Functions, the AI Gateway and the Data API are declared in one `neon.ts` file, and Neon's docs say a branch forks all of them. We tested that with a small notes app that uses four of them (Postgres, auth, a bucket and a function) and branched it five times. Each branch took a median of **16.3 seconds** from the command to a signed-in read through the branch's own function URL, and every branch had the parent's users, rows and file bytes. Changes on a branch did not reach the parent. The same app on Supabase was ready faster from nothing (12.7 seconds against 23.6 on Neon, in our scripted setup), but a Supabase branch needs a paid plan, and it starts without your data unless you seed it or choose to include data.

This post is the map. If you only care about $0, read [our Supabase alternatives post](/posts/supabase-alternatives-2027), which compares every free plan and what happens when a project goes idle. Here we cover what each backend includes, what you pay when you outgrow the free plan, and what changes when you need a copy of the backend to test on.

## TL;DR

- **Postgres backends:** Neon and Supabase both give you Postgres, auth, file storage, functions, realtime and an HTTP API. Supabase's parts have been generally available for longer, and its core Realtime features (Broadcast, Presence, Postgres Changes) are GA. Neon's parts all branch with the database, and its pricing is usage-based with no monthly minimum.
- **Neon's backend, in one file:** Lakebase Postgres, Managed Better Auth (60,000 monthly active users, MAU, per project on Free), Object Storage (5 GB per project on Free), Functions (Node.js 24, long-running, 15-minute time to first byte), the AI Gateway (prepaid credits from $5), the Data API (on every plan) and Realtime (beta). Functions, Object Storage, the AI Gateway and Realtime run in four AWS regions so far.
- **Measured, from nothing to a working app:** 23.6 seconds median on Neon (5 runs) and 12.7 seconds on Supabase Free (2 runs), with our scripts. About two thirds of Neon's time was the `neon deploy` command, which deploys the function.
- **Measured, branching our notes backend:** one `neon checkout --create` per branch, median 15.2 seconds, then the first signed-in read worked on the first try every time. Tokens from main were rejected on the branch (HTTP 401) and the other way round. A user created on the branch could not sign in on main.
- **One rough edge:** after `neon branches reset --parent`, the rows and users were back at our first check, but the function could not read the bucket (AccessDenied) until about 2 minutes later (first good read at 120 seconds). It recovered with no action from us.
- **First paid plan:** Neon Launch has no minimum ($0.106 per CU-hour). Supabase Pro, Appwrite Pro and Nhost Pro start at $25 a month, and Convex Professional at $25 per developer, with a pay-as-you-go Starter plan below it. Firebase Blaze and AWS are pay as you go.
- **Where Neon is not the pick:** offline-first mobile apps (Firebase), a reactive document model (Convex), Realtime with row-level security today (Supabase), or a project outside Neon's four backend regions.

## Prerequisites

- An idea of what your app needs: a database only, or also sign-in, file uploads, server code, realtime updates or model calls
- To repeat the measurements: Node.js 20.19 or newer, a Neon API key, and optionally a Supabase access token for a Free organization

## How we compared

**Products and prices.** Every product name, limit and price below comes from the vendor's own pricing page or docs, read on 30 November 2026 (verified on 2026-11-30). The sources are linked in each section. These pages change often; Neon's plans page, for example, was updated the day before we read it. Check the linked page before you commit.

**Measurements.** We ran one Node.js script per stage from a 4 vCPU VM in DigitalOcean's Frankfurt region, with both backends in AWS eu-central-1 (Frankfurt), on 30 November 2026 (UTC). The scripts and every raw result, including the earlier runs, are in the repo linked below.

1. **Neon, from nothing to a working app (5 runs).** Create a project through the API with the Free plan's compute settings (autoscaling 0.25 to 2 CU, suspend after 5 minutes), then `neon link`, `neon deploy`, create the table, sign up a user, and send one signed-in request that writes a row and a 64 KiB file through the function and reads both back. Our Neon organization is on a paid plan, so these are the Free plan's settings, not a Free account. The CLI ran through `npx`, so each command includes CLI start-up (0.7 to 0.9 seconds for `npx neon --version`).
2. **Neon, branching (5 branches).** From the last project, `neon checkout feature-N --create`, then sign in on the branch's own auth URL as the user created on main, and read the notes through the branch's own function URL. A branch passed only if it returned the same rows and the same file bytes (by SHA-256). On the last branch we also checked isolation in both directions and reset it from its parent.
3. **Supabase, from nothing to a working app (2 runs).** The same app on a Supabase Free organization, all through the Management API: create a project, wait until auth, database, REST and storage report healthy, create the table, the bucket and an Edge Function, create a user and sign in, then the same write and read. Supabase sends a confirmation email on sign-up by default and rejects `example.com` addresses, so the script created a confirmed user with the service key instead of a public sign-up.

What we did not measure: Supabase branching (it needs the Pro plan), the AI Gateway (it needs prepaid credits), Realtime, and every vendor other than Neon and Supabase. Those rows come from the docs.

## The backends at a glance

Most "backend-as-a-service" lists compare features one by one. The first question is simpler: what kind of database do you want? Everything else (auth, files, functions, realtime) is built around it, and it is the hardest part to move later.

| Backend (verified 2026-11-30) | Database                                            | Auth                                        | Files                          | Server code                          | Realtime                               | AI                                       | Branch of the backend                                            |
| ----------------------------- | --------------------------------------------------- | ------------------------------------------- | ------------------------------ | ------------------------------------ | -------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------- |
| **Neon**                      | Lakebase Postgres                                   | Managed Better Auth, users in your database | Object Storage (S3-compatible) | Functions (Node.js 24, long-running) | Realtime live queries (beta)           | AI Gateway (one credential, many models) | Postgres, auth, files, functions and gateway together, with data |
| **Supabase**                  | Postgres                                            | Supabase Auth                               | Storage                        | Edge Functions (Deno)                | Realtime (core features GA)            | Vector, AI integrations                  | Pro plan; starts without data by default                         |
| **Firebase**                  | Firestore (documents), SQL Connect on Cloud SQL     | Firebase Authentication                     | Cloud Storage (Blaze plan)     | Cloud Functions (Blaze plan)         | Firestore listeners, Realtime Database | Firebase AI Logic (Gemini)               | None documented; separate projects                               |
| **Convex**                    | Convex documents, reactive                          | Convex Auth or a provider                   | File storage                   | Queries, mutations, actions          | Built in                               | Vector search, AI Gateway                | Preview deployments (beta) you seed yourself                     |
| **Appwrite**                  | TablesDB; dedicated Postgres or MySQL on paid plans | Appwrite Auth                               | Storage                        | Functions                            | Realtime                               | Embeddings                               | None documented                                                  |
| **Nhost**                     | Postgres with Hasura GraphQL                        | Nhost Auth                                  | Storage                        | Functions                            | GraphQL subscriptions                  | AI toolkit add-on                        | None documented                                                  |
| **AWS Amplify**               | DynamoDB; PostgreSQL also offered                   | Cognito                                     | S3                             | Lambda                               | AppSync subscriptions                  | Amazon Bedrock (AI kit)                  | Per-developer sandboxes; a backend per Git branch                |
| **PocketBase**                | SQLite, self-hosted                                 | Built in                                    | Local disk or S3               | Go or JavaScript hooks               | Built in                               | None built in                            | None documented                                                  |

Three groups come out of that table:

- **Postgres backends: Neon, Supabase, Nhost.** Your data is in Postgres, so your schema, SQL and ORM move with you if you leave. On Neon and Supabase, auth users sit in a schema in the same database, so you can join them to your tables.
- **Vendor data models: Firebase, Convex, Appwrite.** Firestore documents, Convex's reactive documents and Appwrite's default TablesDB. Faster to start for some apps, especially mobile (Firebase) or live dashboards (Convex), but moving to Postgres later means remodeling. Appwrite's paid plans can also run a dedicated Postgres or MySQL.
- **Kits: AWS Amplify and PocketBase.** Amplify provisions separate AWS services from TypeScript, each billed on its own. PocketBase is one [MIT-licensed](https://github.com/pocketbase/pocketbase/blob/master/LICENSE.md) binary you run yourself.

## Neon: the backend that branches

[Neon](https://neon.com/docs/get-started/why-neon), part of Databricks, describes itself as a complete set of cloud backend primitives built around Lakebase Postgres. The backend became generally available in September 2026 (Realtime followed as a public beta on 16 October), and every service is available on every plan, including Free. Each one is a key in `neon.ts`, and `neon deploy` provisions it and writes its credentials to your env file.

- **Lakebase Postgres.** The database: Postgres with autoscaling, scale to zero, instant restore and copy-on-write branches. Free: 100 projects, 1 GB per project (20 GB in total), 100 CU-hours per project a month (a CU, compute unit, is about 1 vCPU and 4 GB of RAM). Launch: $0.106 per CU-hour and $0.35 per GB-month, no minimum.
- **Managed Better Auth.** Hosted [Better Auth](https://www.better-auth.com/). Users, sessions and configuration live in the `neon_auth` schema of your database, so they branch with your data, and each branch gets its own auth URL. 60,000 MAU per project on Free and 1 million on paid plans, with no separate charge. It works in every Neon AWS region.
- **Object Storage.** S3-compatible buckets that branch copy-on-write with the database. 5 GB per project on Free, then $0.023 per GB-month, with no per-request charge. One region per project and no CDN, so put your own CDN in front of public files.
- **Functions.** Node.js 24 functions deployed onto a branch, with `DATABASE_URL`, the auth URLs and the storage credentials injected. They are long-running: a handler has 15 minutes to start responding, and WebSocket and streaming responses stay open while data flows. Triggers run a function on a schedule or when an object is uploaded. Free: 1 million invocations, 10 active and 400 waiting capacity-hours per project a month.
- **AI Gateway.** One Neon credential for models from several providers, with OpenAI-compatible endpoints and a separate endpoint per branch. It needs prepaid credits ($5 minimum), which you can buy on the Free plan without upgrading.
- **Data API.** A PostgREST-compatible HTTP API over your tables, which validates JWTs from Managed Better Auth or another provider and enforces your row-level security policies. Included on every plan; its queries count as database compute.
- **Realtime (beta).** Any read-only, deterministic SQL query (so no `now()`) as a live subscription. Free during the beta, apart from the compute and transfer it causes. It needs Postgres 18 and does not yet support tables with row-level security.

Functions, Object Storage, the AI Gateway and Realtime run in four AWS regions: N. Virginia, Ohio, Frankfurt and Singapore. Postgres and Managed Better Auth run in every Neon AWS region.

This is the whole backend of the app we measured:

```typescript
import { defineConfig } from '@neon/config/v1';

// Lakebase Postgres is on by default. `neon deploy` provisions the rest
// on the linked branch and writes the credentials to .env.local.
export default defineConfig({
  auth: true,
  buckets: { attachments: {} },
  functions: {
    notes: { name: 'notes api', source: './functions/notes.ts' },
  },
});
```

And the function that uses all of it. Neon injects the database URL, the auth JWKS URL (where the public keys that verify its tokens live) and the S3 credentials for whichever branch the function runs on, so the same code works on every branch without a config change:

```typescript
import { Pool } from 'pg';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
const jwks = createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL!));
const issuer = new URL(process.env.NEON_AUTH_BASE_URL!).origin;
const s3 = new S3Client({ forcePathStyle: true }); // reads the injected AWS_* variables

// Inside the handler, for POST /notes:
const { payload } = await jwtVerify(token, jwks, { issuer }); // Managed Better Auth
const key = `${payload.sub}/${crypto.randomUUID()}`;
await s3.send(new PutObjectCommand({ Bucket: 'attachments', Key: key, Body: bytes })); // Object Storage
await pool.query('insert into notes (user_id, title, file_key) values ($1, $2, $3)', [
  payload.sub,
  title,
  key,
]); // Lakebase Postgres
```

The full handler, with the read path and the SHA-256 check, is in the repo.

## Measured: from nothing to a working app

On Neon, the app was answering a signed-in write and read a median of **23.6 seconds** after the first API call (5 runs, 22.7 to 26.3 s). This is what `neon deploy` printed on the first run. The CLI still calls Managed Better Auth "Neon Auth":

```terminal
{
  "title": "neon deploy, first run",
  "prompt": "$",
  "steps": [
    {
      "comment": "neon.ts declares auth, one bucket and one function; Postgres is on by default"
    },
    {
      "cmd": "npx neon deploy -y",
      "output": "Applied changes\n  + Neon Auth\n  + bucket attachments\n  + function notes\n\nFunction URLs\n  • notes: https://br-silent-glitter-bhvmpy30-notes.compute.c-10.eu-central-1.aws.neon.tech/\n\nUtilized services: Postgres, Neon Auth, Object Storage, Functions"
    }
  ]
}
```

The same app on Supabase Free, created through the Management API, took **12.2 and 13.1 seconds**. The new project reported auth, database, REST and storage healthy after 7.1 and 7.2 seconds, and deploying the Edge Function took about 1.1 seconds.

```chart
{
  "type": "dots",
  "title": "From nothing to a working signed-in write and read",
  "unit": "s",
  "caption": "Each dot is one run, from the first API call to a verified read of the row and the 64 KiB file. Neon: project with Free plan compute settings, neon link, neon deploy, table, sign-up, request (5 runs). Supabase Free: project, keys, table, bucket, Edge Function, user, request (2 runs). Both in AWS eu-central-1, client in Frankfurt, 30 November 2026.",
  "series": [
    {
      "name": "Neon (paid organization, Free plan compute settings)",
      "samples": [24.9, 26.3, 22.8, 22.7, 23.6],
      "median": 23.6,
      "color": "#10b981"
    },
    {
      "name": "Supabase Free organization",
      "samples": [13.1, 12.2],
      "median": 12.7,
      "color": "#94a3b8"
    }
  ]
}
```

So Supabase was faster to the first working request here. These are two scripted workflows, not a controlled speed test of the products: Neon ran through its CLI on a paid organization with Free plan settings, and Supabase through its Management API on a Free organization, with the user created by an admin call instead of a public sign-up. On Neon, the `neon deploy` command was about two thirds of the time (15.5 of 23.6 seconds at the median); its output says it waits for the function build, but we did not time the build separately. Either way you have a working backend in under half a minute, so setup speed is not a reason to pick one over the other. What the numbers do not show is the shape of the work: on Neon the backend is a short `neon.ts` in your repo plus `neon deploy`, and the same file sets up every branch later. On Supabase it was a series of Management API calls, which you would usually do in the dashboard or with the Supabase CLI.

## Measured: branching the whole backend

This is where the two differ most. On Neon, a branch is one command:

```bash
neon checkout feature-1 --create   # branch the backend, deploy its function, pull the branch's credentials
```

The script runs that, then signs in on the branch's own auth URL as the user created on main and reads the notes through the branch's own function URL:

```terminal
{
  "title": "branch the backend, 5 times",
  "prompt": "$",
  "steps": [
    {
      "comment": "main has one user, one note and one 64 KiB file"
    },
    {
      "cmd": "node scripts/02-neon-branch.mjs 5",
      "output": "feature-mx3d6gff-1: ok checkout 15234 ms, sign-in 608 ms, read 463 ms\nfeature-mx3d6gff-2: ok checkout 15825 ms, sign-in 240 ms, read 530 ms\nfeature-mx3d6gff-3: ok checkout 12931 ms, sign-in 273 ms, read 615 ms\nfeature-mx3d6gff-4: ok checkout 23865 ms, sign-in 256 ms, read 442 ms\nfeature-mx3d6gff-5: ok checkout 13457 ms, sign-in 240 ms, read 541 ms\nisolation ok reset: first correct poll at 119899 ms"
    }
  ]
}
```

`neon checkout --create` created the branch, deployed the function onto it, and pulled the branch's own credentials: a different auth URL, a different function URL, a different storage endpoint. We did not run `neon deploy` again. On the Free plan a project can have 10 branches including main, and their computes share the project's 100 CU-hours; on Launch, 10 are included and each extra one is $1.50 a month, prorated by the hour.

```chart
{
  "type": "dots",
  "title": "Neon: one checkout per branch, then a signed-in read on the branch",
  "unit": "s",
  "caption": "5 branches of the same project. Checkout: neon checkout feature-N --create (branch, function deploy and credentials). To verified read: checkout plus sign-in on the branch's auth URL plus a read through the branch's function that returned the parent's rows and file bytes. 30 November 2026, aws-eu-central-1.",
  "series": [
    {
      "name": "Checkout",
      "samples": [15.2, 15.8, 12.9, 23.9, 13.5],
      "median": 15.2,
      "color": "#10b981"
    },
    {
      "name": "Checkout to verified read",
      "samples": [16.3, 16.6, 13.8, 24.6, 14.2],
      "median": 16.3,
      "color": "#0ea5e9"
    }
  ]
}
```

The checkout took a median of **15.2 seconds** (12.9 to 23.9 s). Signing in on the branch as the user created on main took a median of 256 ms, and the read through the branch's function took 530 ms, both on the first attempt every time. All five branches returned the parent's note (same ID and title) with a file whose SHA-256 matched the original upload, and the user ID on the branch was the same as on main. In two earlier full runs of the same script the checkout medians were 14.2 and 13.1 seconds. Across the three runs, 2 of 15 checkouts were slow (26.5 and 23.9 seconds); we did not find out why. The checkout output says it waits for the function build on the new branch; we did not time the steps inside it. The database branch itself is copy-on-write and took about 2.7 seconds at 1.58 GB in our [RDS alternatives measurements](/posts/rds-alternatives-postgres-measured).

```diagram
{
  "type": "graph",
  "columns": [
    [
      { "id": "main", "label": "main", "sub": "1 user, 1 note, 1 file", "icon": "branch", "tone": "green" }
    ],
    [
      { "id": "pg", "label": "Lakebase Postgres", "sub": "copy-on-write", "icon": "database", "tone": "violet", "detail": "Your rows and the neon_auth schema come with the branch, copy-on-write: nothing is copied up front." },
      { "id": "auth", "label": "Managed Better Auth", "sub": "own auth URL", "icon": "lock", "tone": "blue", "detail": "Same users and passwords as main. Tokens from main get a 401 on the branch." },
      { "id": "s3", "label": "Object Storage", "sub": "copy-on-write", "icon": "box", "tone": "amber", "detail": "The branch sees main's objects. A delete on the branch does not touch main." },
      { "id": "fn", "label": "Function", "sub": "own URL", "icon": "cpu", "tone": "accent", "detail": "Deployed by neon checkout --create, with the branch's credentials injected." }
    ],
    [
      { "id": "br", "label": "feature-N", "sub": "same data, isolated", "icon": "branch", "tone": "green" }
    ]
  ],
  "edges": [
    ["main", "pg"],
    ["main", "auth"],
    ["main", "s3"],
    ["main", "fn"],
    ["pg", "br"],
    ["auth", "br"],
    ["s3", "br"],
    ["fn", "br"]
  ]
}
```

### Is the branch really separate?

On the last branch we checked isolation in both directions:

| Check (feature-5)                                                | Result                                                                                             |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A token issued on main, sent to the branch's function            | 401                                                                                                |
| A token issued on the branch, sent to main's function            | 401                                                                                                |
| Write a new note on the branch, then read on main                | Main still has 1 note                                                                              |
| Delete the original note's file on the branch, then read on main | The file on main is intact (SHA-256 matches)                                                       |
| Sign up a new user on the branch, then sign in as them on main   | Refused (401)                                                                                      |
| `neon branches reset feature-5 --parent`                         | Extra note and user gone at the first check; the deleted file readable again after about 2 minutes |

The tokens fail because each branch has its own auth URL, and our function checks the token's issuer, as the example in Neon's docs does. The issuer check is doing the work. The signing keys are copied to the branch with the rest of the `neon_auth` schema, and a separate script confirmed it: main and the branch served the same key ID, and a token from main verified against the branch's JWKS when we left the issuer check out, and failed with it. So whatever verifies tokens in your functions, check `iss` as well as the signature.

### The reset gap

The reset command returned in 1.8 seconds. We then polled every 2 seconds (plus the time of each request). At the first poll, 5.4 seconds after we started the command, the branch was still `resetting`, but the rows were already back to main's state: the extra note was gone and the branch-only user could not sign in. The branch reported `ready` from the next poll, at 8.8 seconds.

The files took longer. Every read of the bucket from the function failed with `AccessDenied` until the poll at 116.3 seconds; the next poll, at 119.9 seconds, read the original file with the right SHA-256, and so did the two after it. We did nothing in between: no redeploy, no new credentials.

It was not a one-off. In three earlier full runs of the same script, the first good read came at 117.1, 116.9 and 114.3 seconds, and in a first manual trial reads still failed about 50 seconds after the reset and worked about 110 seconds after it. All of these are times we observed while polling, not the exact moment it recovered. We do not know the cause. If you reset a preview branch in CI, wait for a successful read of a known object, not only for the branch state, before you run tests against it.

## The same idea on the other backends

Branching a backend matters when you want a preview environment per pull request, a copy of production to test a migration on, or a sandbox per AI agent run. Here is what each backend offers for it, from its docs:

- **Supabase** has [branching](https://supabase.com/docs/guides/deployment/branching) on paid plans, at $0.01344 per branch per hour. A branch is a new project that copies the base project's settings and deployed Edge Functions. Its schema is built from your migrations, and by default it starts with no rows and no storage objects, which Supabase does on purpose to keep production data out of branches. To start with data, use a seed file or, for branches created in the dashboard, the "Include data" option. Auth secrets get placeholder values until you set branch secrets. We could not time this without a Pro plan.
- **Convex** has [preview deployments](https://docs.convex.dev/production/hosting/preview-deployments) (in beta) on every plan, seeded by a function you write, and deleted after 5 days (14 on Professional).
- **Firebase** documents no backend branching. The usual pattern is a separate project per environment.
- **Appwrite, Nhost and PocketBase** document no backend branching either. You create another project or run another instance.
- **AWS Amplify** gives each developer a cloud sandbox and can deploy a backend per Git branch, as separate stacks of AWS resources.

## What you pay after the free plan

The free plans are in [our Supabase alternatives comparison](/posts/supabase-alternatives-2027). This is the step after it: the first paid plan, as each vendor lists it.

| First paid plan (verified 2026-11-30) | Base price                                                               | What it includes                                                                                       | Then                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Neon Launch**                       | None; pay for usage                                                      | 100 projects, 10 branches per project, 500 GB egress per project, 1M auth MAU per project              | $0.106 per CU-hour, $0.35 per GB-month, storage $0.023 per GB-month, functions $0.60 per million invocations plus capacity-hours |
| **Supabase Pro**                      | From $25 a month, $10 of compute credits included                        | 100,000 MAU, 8 GB disk per project, 250 GB egress, 100 GB file storage, 2M Edge Function invocations   | Compute from $10 a month per project; branches $0.01344 an hour                                                                  |
| **Firebase Blaze**                    | None; pay as you go                                                      | Spark's no-cost limits, plus Cloud Functions (2M invocations no-cost) and Cloud Storage                | SQL Connect: a 3-month trial for the first default Cloud SQL instance, then from $9.37 a month (varies by region and size)       |
| **Convex Starter / Professional**     | Starter: $0 base, pay for usage. Professional: $25 per developer a month | Professional: 25M function calls, 50 GB database, 100 GB file storage                                  | $2 per extra million calls on Professional (US East rates as listed)                                                             |
| **Appwrite Pro**                      | From $25 a month                                                         | 200,000 MAU, unlimited members, $10 of compute credits. A $10 Start plan exists in 19 listed countries | Extra projects $15; dedicated databases from $10 a month each                                                                    |
| **Nhost Pro**                         | From $25 a month, $15 of compute credits included                        | 10 GB database, 50 GB storage, 50 GB egress, daily backups; point-in-time recovery from $100 a month   | $0.20 per extra GB of database                                                                                                   |
| **AWS Amplify**                       | None; pay per AWS service                                                | New accounts: up to $200 of credits over 6 months on the AWS Free plan                                 | Cognito, AppSync, DynamoDB, Lambda and S3 at their own prices                                                                    |
| **PocketBase**                        | Your server                                                              | Everything, on one machine                                                                             | Your time for backups, upgrades and email delivery                                                                               |

The shape of the bill differs more than the headline. Neon, Firebase and AWS have no base fee, so a small or idle app costs little, and Neon's compute scales to zero after 5 minutes on Launch (you can turn that off). Neon's pricing page puts typical Launch spend at $15 a month for an app with intermittent load and 1 GB of data. Supabase, Appwrite and Nhost charge a base fee that includes some compute, and each extra always-on project adds compute. Convex Professional charges per developer, and its Starter plan is pay as you go. For the Postgres pair at three sizes, see our [Neon vs Supabase pricing post](/posts/neon-vs-supabase-scaling-costs) and the [Neon vs Supabase comparison](/comparisons/neon-vs-supabase).

## The other backends, honestly

**[Supabase](https://supabase.com/pricing)** is Postgres with an auto-generated REST and GraphQL API, Auth, Storage, Edge Functions, Realtime, vector search, Cron and Queues, with mature client SDKs and a large community. Its Realtime [Postgres Changes work with row-level security](https://supabase.com/docs/guides/realtime/postgres-changes) today, which Neon's beta does not. The trade-offs are the ones above: 2 active free projects that pause after a quiet week, a base fee per paid organization plus compute per project, and branches that are paid and start without data by default.

**[Firebase](https://firebase.google.com/pricing)** is, in our view, still the best fit for mobile apps that must work offline: Firestore's SDKs [cache data on the device](https://firebase.google.com/docs/firestore/manage-data/enable-offline) for offline use and sync when the network returns. Authentication is no-cost on the free Spark plan, with 50,000 monthly active users (MAU) included when you use Identity Platform features (50 for SAML and OIDC). Cloud Storage and Cloud Functions need the Blaze plan and a billing account. If you want SQL, SQL Connect runs on Cloud SQL for PostgreSQL. The data model is the lock-in: moving a Firestore app to Postgres means redesigning it, as we cover in our [Firebase alternatives guide](/posts/firebase-alternatives-2026).

**[Convex](https://www.convex.dev/pricing)** is a reactive backend: its docs say it is [automatically realtime](https://docs.convex.dev/realtime): query results in the client libraries update when the data changes, mutations run as transactions, and the database, file storage, scheduling, vector search and auth are in one TypeScript codebase. For a collaborative app or a live dashboard it removes a lot of code. You give up SQL and Postgres tools. Above the free tier, Starter is pay as you go and Professional is priced per developer.

**[Appwrite](https://appwrite.io/pricing)** is an all-in-one backend you can also [self-host](https://appwrite.io/docs/advanced/self-hosting), with auth, its TablesDB database, storage, functions, realtime and messaging. On paid plans, dedicated Postgres or MySQL databases cost from $10 a month each. Free projects are paused after a week of inactivity.

**[Nhost](https://nhost.io/pricing)** is a dedicated Postgres with Hasura GraphQL, auth, storage and functions. It is the closest in shape to Supabase and fits teams that want GraphQL first. The free Starter plan allows 1 active project, paused after a week of inactivity.

**[AWS Amplify](https://aws.amazon.com/amplify/pricing/)** builds a backend from Cognito, AppSync, DynamoDB, Lambda and S3, defined in TypeScript, and manages them from one console. You get the AWS ecosystem and IAM, and each of those services is billed separately.

**[PocketBase](https://pocketbase.io/)** is one binary (v0.42.3 at the time of writing) with SQLite, auth, file storage, realtime and an admin UI. It costs what your server costs, scales vertically on one machine, and is still before version 1.0.

## Where Neon is not the pick

- **You need Realtime with row-level security now.** Neon's Realtime is in beta and rejects tables with RLS; Neon aims to support it by GA. Supabase's works today.
- **Your users are outside the four backend regions.** Functions, Object Storage, the AI Gateway and Realtime run in N. Virginia, Ohio, Frankfurt and Singapore. Postgres and auth run in more regions.
- **You build offline-first mobile apps.** Firestore's mobile SDKs have offline persistence built in. Neon's Realtime beta has instant local writes and can use TanStack DB's local persistence, but it is a web-first beta, not a set of mobile SDKs.
- **You want the longest track record for hosted auth.** Managed Better Auth is a newer hosted service, built on the open source Better Auth library. Supabase Auth has been in production for longer.
- **Your free project never idles.** 100 CU-hours covers a 0.25 CU compute for 400 of the roughly 730 hours in an average month.

## Which one should you pick?

- **You want Postgres and a backend that branches with your data:** Neon. One `neon.ts`, one command per branch, and the branch has your users, rows and files.
- **You want Postgres with every backend part generally available today:** Supabase.
- **You build a mobile app that must work offline:** Firebase.
- **You build a live, collaborative app and are happy with a document model in TypeScript:** Convex.
- **You want GraphQL over Postgres:** Nhost.
- **You are already deep in AWS:** Amplify.
- **You want to own everything on one server:** PocketBase, or self-hosted Appwrite or Supabase.

For an app that agents or CI copy and throw away many times a day, we think the branch row matters most: our notes backend, with its users, rows and files, was branched and answering in about 16 seconds, with nothing to seed.

## Run it yourself

```github
https://github.com/The-DevOps-Daily/neon-backend-branch
```

The repo has the `neon.ts`, the function, the Supabase version of the same function, and one script per stage. The core of the branch check is short:

```javascript
// Create the branch: database, auth, bucket and function, with the parent's data.
const name = `feature-${tag}-${i}`; // unique per run, so a rerun never reuses a branch
sh('npx', ['neon', 'checkout', name, '--create']);
const env = loadEnv('.env.local'); // the branch's own URLs and credentials

// Sign in on the branch's auth URL with the user and password created on main.
const { jwt } = await jwtFor(env.NEON_AUTH_BASE_URL, user);

// Read through the branch's own function URL: same rows, same file bytes?
const fn = `https://${env.NEON_BRANCH_ID}-notes${env.NEON_FUNCTION_HOST_SUFFIX}`;
const res = await fetch(`${fn}/notes`, { headers: { authorization: `Bearer ${jwt}` } });
```

To go further on single parts of this stack, see [auth for a Postgres app without a separate service](/posts/neon-auth-without-a-separate-service), [object storage that branches with your database](/posts/neon-object-storage-branches-with-your-database), and [giving every pull request its own Postgres database](/posts/postgres-database-per-pull-request-preview).

What we did not measure: Supabase branching (Pro plan), the AI Gateway (prepaid credits), Realtime, idle and cold starts (covered in [the Supabase alternatives post](/posts/supabase-alternatives-2027)), and any vendor other than Neon and Supabase. One region, one day, a small app; larger databases, more functions or another region will change the numbers.
