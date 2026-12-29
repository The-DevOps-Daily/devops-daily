---
title: 'Webhook Signature Verification: Svix vs 9 APIs, Tested'
excerpt: 'We verified webhooks the way Svix, Stripe, GitHub, Shopify, Slack, Twilio, Square, Paddle, Zoom and Linear document it, then attacked each verifier with replays, edited bodies, swapped delivery IDs and two-key rotation. Every scheme stopped a forged body. Only half stopped a replay a day later.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-11'
publishedAt: '2027-01-11T07:07:00Z'
updatedAt: '2027-01-11T07:07:00Z'
readingTime: '15 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Webhooks
  - Security
  - Svix
  - Stripe
  - GitHub
  - API
sponsorCampaign: 'svix'
coverArt: security-blueprint
---

We wrote a verifier for ten webhook signature schemes from each provider's docs and attacked it with 17 cases. The ten are Svix (Standard Webhooks), Stripe, GitHub, Shopify, Slack, Twilio, Square, Paddle, Zoom and Linear. Every applicable case also ran against the provider's own Node library.

Every scheme rejected an edited body and a wrong secret. They split on replays. A delivery captured and sent again 24 hours later was rejected by Svix, Stripe, Slack, Paddle and Linear, and it verified for GitHub, Shopify, Twilio, Square and Zoom.

If you are building an API that sends webhooks, we would use [Standard Webhooks](https://www.standardwebhooks.com/), the open spec that [Svix](https://go.devops-daily.com/svix) implements. It signs the message ID and timestamp with the body, sends several signatures during key rotation, and has reference libraries in nine languages. Stripe's scheme passed the same cases.

Svix sponsors DevOps Daily and paid for this post. Scheme details come from the providers' public docs, read on 28 December 2026, and library details from the installed source. Every result comes from the open-source test suite below, and where the docs said nothing, we say so.

## Key numbers

| Result                                                  | Value                     |
| ------------------------------------------------------- | ------------------------- |
| Schemes tested, each also with its own Node library     | 10                        |
| Cases per scheme                                        | 17                        |
| Rejected a replay 24 hours later                        | 5 of 10                   |
| Dedupe ID we used sits outside the signature            | 2 of 10 (GitHub, Shopify) |
| Several signatures in one header during rotation, today | 2 of 10 (Svix, Stripe)    |
| Cases where a library and our verifier differed         | 5 of 137                  |

## How we tested

Each scheme in the repo plays both sides. It signs a delivery the way the provider documents it, and it verifies one the way the docs tell a receiver to, with a timestamp check only where the docs give one. Secrets are fake, and nothing is sent to any provider.

```github
https://github.com/The-DevOps-Daily/webhook-signature-tests
```

A verifier written from the docs proves little on its own, so each stage runs its own checks and fails the run if one does not hold:

- Published example values: GitHub, Slack, Svix and Square print a secret, a body and the expected signature in their docs. All four verified with our code and the provider's library, and both rejected them with one byte changed. The Standard Webhooks spec's ed25519 example also verified. Only the library's own rejection counts, and any other exception fails the stage.
- Random deliveries: 200 seeded deliveries per provider, with emoji, tabs and different indentation. Every library accepted our signatures and rejected a one-character change. Where we compared signers (Svix, Stripe, GitHub, Shopify, Twilio), the library's signature matched ours 200 of 200 times.
- Controls: the attack stage refuses to write results unless the genuine delivery is accepted by both verifiers. There, a library exception that is not its own rejection is recorded as an error.
- What counts as a library rejection: its verification error or a `false` result. Two adapters need a rule of their own. For Octokit we count its documented missing-argument error, and for Zoom's Rivet any non-200 answer.

```terminal
{
  "title": "npm run all (excerpt)",
  "prompt": "$",
  "steps": [
    { "cmd": "npm run all", "output": "svix     sdk accepted 200/200, tampered rejected ours 200/200 sdk 200/200, identical signatures 200\nstripe   sdk accepted 200/200, tampered rejected ours 200/200 sdk 200/200, identical signatures 200\nshopify  sdk accepted 200/200, tampered rejected ours 200/200 sdk 200/200, identical signatures 200\n...\n170 rows, 137 applicable, 5 where our verifier and the library differ (3 of them library errors), 25 rows differing from the safe expectation\n  disagree slack sig-missing: ours=reject (missing header) sdk=error (threw TypeError: Cannot read properties of undefined (reading 'split'))\n  disagree paddle sig-missing: ours=reject (missing header) sdk=error (threw TypeError: Cannot read properties of undefined (reading 'split'))\n  disagree paddle rotation-new-receiver-newfirst: ours=accept (accepted) sdk=reject (returned false)\n  disagree paddle rotation-old-receiver-oldfirst: ours=accept (accepted) sdk=reject (returned false)\n  disagree linear sig-missing: ours=reject (missing header) sdk=error (threw TypeError: The first argument must be of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object. Recei)\n28 mistake/scheme pairs and 1 fix, 0 where the prediction was wrong" }
  ]
}
```

The README reports a full run in under two minutes on a Raspberry Pi. The clock is pinned and the random inputs are seeded, so a rerun should write the same results. The 25 rows are the attacks that verified, such as the replays below, plus the five differences.

## What each provider signs

All ten use HMAC, which mixes a shared secret into a hash so only the key holders can produce a valid tag. Our [hashing and HMAC guide](/guides/cryptography-essentials/02-hashing) covers the primitive. The schemes differ in what goes into the HMAC besides the body.

| Provider                 | Signed content                       | Timestamp window                         | Dedupe ID, and is it signed?              |
| ------------------------ | ------------------------------------ | ---------------------------------------- | ----------------------------------------- |
| Svix (Standard Webhooks) | `id.timestamp.body`                  | 5 min, either direction (Svix libraries) | `svix-id` header (`webhook-id`), signed   |
| Stripe                   | `timestamp.body`                     | 5 min (library default)                  | `id` in the body, signed                  |
| Paddle                   | `ts:body`                            | 5 s (SDK default)                        | `event_id` in the body, signed            |
| Slack                    | `v0:timestamp:body`                  | 5 min (docs)                             | `event_id` in the body, signed            |
| Linear                   | body, with `webhookTimestamp` inside | 1 min (docs)                             | the signature itself (SDK advice)         |
| Zoom                     | `v0:timestamp:body`                  | none in docs or library                  | none described                            |
| Square                   | notification URL + body              | no timestamp check                       | `event_id` in the body, signed            |
| Twilio                   | URL + sorted form parameters         | no timestamp                             | `MessageSid` parameter, signed            |
| GitHub                   | body                                 | no timestamp                             | `X-GitHub-Delivery` header, not signed    |
| Shopify                  | body                                 | none (`X-Shopify-Triggered-At` unsigned) | `X-Shopify-Webhook-Id` header, not signed |

The dedupe column is the ID our simulated receiver used, picked from each provider's docs. Linear also sends an unsigned `Linear-Delivery` UUID, but its SDK says to skip requests with a `linear-signature` you already saw. Zoom's docs describe no stable dedupe key.

Twilio's row is for incoming Messaging webhooks, where `MessageSid` identifies the message. Square's signed body carries `created_at`, but its docs suggest no age check, so we made none.

The Standard Webhooks spec puts all three parts a receiver cares about under one signature. The ID makes deduplication safe, the timestamp bounds replays, and the body is what you act on.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "webhook-id", "sub": "msg_2KWPBgLl...", "icon": "box", "tone": "blue" },
    { "label": "webhook-timestamp", "sub": "1674087231", "icon": "activity", "tone": "blue" },
    { "label": "raw body", "sub": "exact bytes received", "icon": "database", "tone": "blue" },
    { "label": "HMAC-SHA256", "sub": "key: base64 after whsec_", "icon": "lock", "tone": "violet" },
    { "label": "webhook-signature", "sub": "v1,<base64> [v1,<base64> ...]", "icon": "shield", "tone": "green" }
  ]
}
```

## Every scheme stops a forged body

The first four attacks are what people usually mean by "verify the signature". We changed one payload value from 4200 to 4201, removed the signature header, signed with a secret the receiver never had, and signed only with a secret that had been rotated out.

All ten verifiers rejected all four. The libraries rejected them too, except on the missing header: there, Slack's `verifySlackRequest`, Paddle's `isSignatureValid` and Linear's `verify` threw a `TypeError` instead of their own verification error.

That matters when you call those functions yourself and map errors to status codes. Bolt's Express receiver and Linear's `createHandler` check for the header first and answer 401 and 400. GitHub's Octokit throws a `TypeError` too, but on purpose, as its documented argument check.

## Replays split the field

A replay is a real delivery that someone captured and sends again, unchanged. The signature is valid because the provider made it. A signed timestamp can tell the receiver it is stale, and a dedupe store can tell it the delivery was already processed.

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "p", "label": "Provider", "tone": "blue" },
    { "id": "a", "label": "Attacker", "tone": "red" },
    { "id": "r", "label": "Your receiver", "tone": "green" }
  ],
  "messages": [
    { "from": "p", "to": "r", "label": "invoice.paid, signed at T0" },
    { "from": "a", "to": "a", "label": "captures it from a log or proxy" },
    { "from": "a", "to": "r", "label": "same request again", "duration": "T0 + 10 min", "kind": "retry" },
    { "from": "r", "to": "a", "label": "rejected if the timestamp is signed and checked", "kind": "error" }
  ]
}
```

We replayed each provider's delivery at three ages, then tried two tricks on top: setting the timestamp to now, and changing the dedupe ID so an ID store would see a new delivery.

| Case (signature check only)      | Svix | Stripe | Slack | Paddle | Linear | Zoom | Square | Twilio | GitHub | Shopify |
| -------------------------------- | ---- | ------ | ----- | ------ | ------ | ---- | ------ | ------ | ------ | ------- |
| Replay 2 min later               | pass | pass   | pass  | stop   | stop   | pass | pass   | pass   | pass   | pass    |
| Replay 10 min later              | stop | stop   | stop  | stop   | stop   | pass | pass   | pass   | pass   | pass    |
| Replay 24 h later                | stop | stop   | stop  | stop   | stop   | pass | pass   | pass   | pass   | pass    |
| 24 h later, timestamp set to now | stop | stop   | stop  | stop   | stop   | stop | n/a    | n/a    | n/a    | n/a     |
| Dedupe key changed               | stop | stop   | stop  | stop   | stop   | n/a  | stop   | stop   | pass   | pass    |

"Pass" means the forged request verified. Our verifiers and the provider libraries gave the same answer in every cell.

For Linear the dedupe key is the signature itself, so changing it breaks the signature. The full matrix, with the recorded rejection reasons, is in [results/summary.md](https://github.com/The-DevOps-Daily/webhook-signature-tests/blob/main/results/summary.md).

### A signed timestamp bounds the replay window

Refreshing the timestamp failed for every scheme that has one, because the timestamp is inside the HMAC. So for Svix, Stripe, Slack, Paddle and Linear, with clocks in sync, the oldest replay that can work is as old as the window: 5 minutes, 5 seconds or 1 minute.

Inside the window, the signature alone does not help: the 2-minute replay verified for Svix, Stripe and Slack. The spec covers that gap by telling receivers to use `webhook-id` as an idempotency key.

So the repo also runs a simulated receiver: our verifier plus an ID store that already holds the original delivery's ID. With it, seven of the ten stopped every attack in the table. GitHub, Shopify and Zoom are the exceptions.

### Unsigned delivery IDs

GitHub's best-practices page says you "can use the `X-GitHub-Delivery` header to ensure that each delivery is unique per event". The signature covers only the body, so that header can be changed freely. A replay with a fresh GUID verified and looked new to the ID store.

Shopify's docs say to dedupe on `X-Shopify-Webhook-Id`, and it behaved the same way. For both, the ID store stops an attacker who replays a delivery as captured, but not one who edits a header first.

### Zoom signs a timestamp but sets no window

Zoom puts `x-zm-request-timestamp` in the signed message, so the refreshed-timestamp trick failed. But neither Zoom's webhook docs nor its Rivet library check the age, and the docs describe no signed ID that stays the same across retries, so every replay verified.

Adding our own 5-minute window on that timestamp stopped the 10-minute and 24-hour replays, as the mistakes stage below confirms. The 2-minute replay would still need an ID, or a cache of seen signatures, which we did not test.

### Without a timestamp window, the ID store needs a long memory

Square and Twilio sign an ID an attacker cannot change, so the ID store stopped every replay. The catch is retention: without a window, a captured request stays valid as long as the secret does, so any ID you expire can be replayed.

With an enforced window, a captured request dies with the window, and the store covers replays inside it plus real retries. Svix's published retries span a little over 27 hours. This part is reasoning, not a measurement, because our ID store never expired anything.

### Tight windows cost clock tolerance

Paddle's SDK allows 5 seconds in both directions, which stopped the 2-minute replay that got past Svix, Stripe and Slack. It also rejected a genuine delivery when the receiver clock ran 30 seconds ahead, which every other scheme accepted. Run NTP if you use a short window.

## Key rotation without downtime

Rotating a webhook secret has a race, because the sender and every receiver switch at different moments. Standard Webhooks solves it in the header: the signature is a space-delimited list, and during rotation the sender signs with both keys, so a receiver on either key finds a match.

Stripe does the same with one `v1=` entry per active secret for up to 7 days after you roll one. We built four two-signature deliveries for each: either key listed first, with a receiver on either secret. Our verifiers and the Svix and Stripe libraries accepted all four.

Paddle describes the same format as a plan: "We may add support for secret rotation in the future", with more than one `h1` returned during rotation. The Paddle Node SDK 3.13.0 keeps only the last `h1` it reads, so it accepted two of our four deliveries.

Today this is only a note for the future, since Paddle's docs describe this rotation as a possible future feature. For the other seven, we found no documented way to send signatures from two active secrets in one request, so rotation moves to the receiver.

Shopify's docs say to check the new client secret first and fall back to the old one, because deliveries can take up to an hour to switch. GitHub's `@octokit/webhooks-methods` exports `verifyWithFallback` for the same job. We did not test either, and both need every receiver to know about the rotation.

## What the provider libraries do differently

Most of the libraries do what their docs say. These differences are worth knowing before you rely on one.

| Library                        | Compare       | Timestamp check            | Note                                                     |
| ------------------------------ | ------------- | -------------------------- | -------------------------------------------------------- |
| svix 2.11.2 / standardwebhooks | constant-time | 5 min, past and future     | accepts `svix-` and `webhook-` header names              |
| stripe 23.4.0                  | constant-time | 5 min, past only           | verifies with the `t` and `v1` entries only              |
| @slack/bolt 5.2.1              | constant-time | 5 min, past only           | `TypeError` without a signature header                   |
| @paddle/paddle-node-sdk 3.13.0 | constant-time | 5 s, past and future       | reads only the last `h1`; `TypeError` without the header |
| @linear/sdk 104.3.0            | constant-time | 60 s, from the signed body | ignores the unsigned `Linear-Timestamp` header           |
| square 47.0.0                  | `===`         | none                       | Square's docs say support varies by SDK                  |
| @zoom/rivet 0.4.0              | `===`         | none                       | hashes `JSON.stringify` of the parsed body               |

The GitHub, Shopify and Twilio libraries also compare in constant time and have no signed timestamp to check. We read the compare functions in the installed source and did not attempt a timing attack.

Zoom's docs and Rivet both build the message from `JSON.stringify(request.body)`. So for Zoom alone, a body with changed whitespace or an extra newline still verified. A delivery verifies only if what Zoom signed equals `JSON.stringify` of the parsed body, so we signed Zoom bodies as compact JSON.

## Six mistakes we made on purpose

The attack cases only mean something if they can catch a broken verifier. So the repo injects six common receiver mistakes and fails unless exactly the predicted cases change verdict. All 28 mistake and scheme pairs matched their prediction, and so did one fix for Zoom.

- Skipping the timestamp check let the 10-minute and 24-hour replays through for Svix, Stripe, Slack, Paddle and Linear.
- Treating a missing signature header as "nothing to check" accepted the unsigned request for all ten.
- Computing the HMAC over `JSON.stringify(JSON.parse(body))` rejected every genuine pretty-printed delivery for the eight JSON schemes that sign raw bytes.
- Checking only the first signature broke two of the four two-signature cases for Svix, Stripe and Paddle.
- Using a `whsec_` secret as text instead of base64-decoding it rejected every genuine Svix delivery.
- For Linear, reading the age from the unsigned `Linear-Timestamp` header let a 24-hour-old replay through with only that header refreshed.

Re-serialization is a documented pitfall. Middleware such as `express.json()` parses the body before your handler runs, and Stripe's docs list the frameworks that do it. Verify the raw bytes, then parse; our earlier post on [delivering webhooks in production](/posts/reliable-webhook-delivery-retries-signatures-idempotency) has the Express setup.

## A Standard Webhooks receiver example

The library handles the timestamp and the signature list. You add a durable record of the signed ID, written before you answer 200.

If the receiver crashes before the insert commits, the event comes back only with the sender's next retry. The primary key stops a second row, and the worker that processes rows still has to be idempotent.

```tabs
{
  "title": "Verify, then record the signed ID",
  "tabs": [
    {
      "label": "Node (svix)",
      "lang": "javascript",
      "code": "import express from 'express';\nimport pg from 'pg';\nimport { Webhook } from 'svix';\n\nconst wh = new Webhook(process.env.WEBHOOK_SECRET); // whsec_...\nconst db = new pg.Pool();\nconst app = express();\n\n// Raw body on this route only: the HMAC is over the exact bytes.\napp.post('/webhooks', express.raw({ type: 'application/json' }), async (req, res) => {\n  let event;\n  try {\n    // Checks the timestamp (5 min either way), then each signature in the list.\n    wh.verify(req.body, req.headers);\n    event = JSON.parse(req.body);\n  } catch {\n    return res.sendStatus(400);\n  }\n  const id = req.header('svix-id') ?? req.header('webhook-id');\n  // The ID is signed and stays the same on retries. If the insert fails,\n  // Express 5 answers 500 and the sender retries later.\n  await db.query(\n    'INSERT INTO webhook_inbox (msg_id, payload) VALUES ($1, $2) ON CONFLICT (msg_id) DO NOTHING',\n    [id, JSON.stringify(event)],\n  );\n  res.sendStatus(200); // a worker processes inbox rows\n});\n\napp.listen(Number(process.env.PORT ?? 3000));"
    },
    {
      "label": "Python (standardwebhooks)",
      "lang": "python",
      "code": "import json\nimport os\n\nimport asyncpg\nfrom fastapi import FastAPI, HTTPException, Request, Response\nfrom standardwebhooks.webhooks import Webhook, WebhookVerificationError\n\napp = FastAPI()\nwh = Webhook(os.environ[\"WEBHOOK_SECRET\"])  # whsec_...\n\n@app.on_event(\"startup\")\nasync def startup():\n    app.state.db = await asyncpg.create_pool(os.environ[\"DATABASE_URL\"])\n\n@app.post(\"/webhooks\")\nasync def receive(request: Request):\n    body = await request.body()  # raw bytes, not request.json()\n    try:\n        # Expects webhook-* headers and returns the parsed JSON.\n        event = wh.verify(body, dict(request.headers))\n    except (WebhookVerificationError, ValueError):  # ValueError: body is not JSON\n        raise HTTPException(status_code=400)\n    await app.state.db.execute(\n        \"INSERT INTO webhook_inbox (msg_id, payload) VALUES ($1, $2) \"\n        \"ON CONFLICT (msg_id) DO NOTHING\",\n        request.headers[\"webhook-id\"], json.dumps(event),\n    )\n    return Response(status_code=200)  # a worker processes inbox rows"
    }
  ]
}
```

Both assume a table such as `webhook_inbox (msg_id text PRIMARY KEY, payload jsonb, received_at timestamptz DEFAULT now())`. Keep rows for at least the sender's retry horizon; the [webhook delivery simulator](/games/webhook-delivery-simulator) shows retries arriving with the same ID.

For a provider without a signed timestamp, the same handler needs an ID store keyed on an ID inside the signature, which keeps IDs for as long as a captured request stays valid.

For GitHub and Shopify, the documented ID is outside it, so lean on idempotent processing of the event itself, IP allowlists and secret rotation.

## What we would do

If you send webhooks, adopt Standard Webhooks rather than inventing a header format. You get a signed ID, a signed timestamp, rotation in the header, and libraries your customers can already use. [Svix](https://go.devops-daily.com/svix) implements it as a service and as an MIT-licensed server, which our [comparison of webhook services](/posts/best-webhook-services-2027) covers.

If you receive webhooks, check each provider you integrate against the table above. Where the scheme has a window, keep it, and dedupe on the signed ID for at least the provider's retry horizon.

Where it has none, dedupe on a signed ID and keep IDs for as long as a replay would hurt. Treat unsigned ID headers as hints only.

The [Svix vs Hookdeck comparison](/comparisons/svix-vs-hookdeck) and our walkthrough of [how a webhook platform is designed](/posts/webhook-platform-system-design) cover the sending side in more depth. For retries seen from the receiver, see [Stop Building Webhook Retries Yourself](/posts/stop-building-webhook-retries-yourself).

## What we did not check

- Real deliveries. We tested what each provider documents and what its Node library does, not traffic from the providers themselves.
- Libraries in other languages. Paddle's last-`h1` behavior and Rivet's re-serialization are facts about the Node packages at the versions above.
- Newer or optional schemes: Shopify's Web Bot Auth signatures (which carry `created` and `expires` times), Twilio shared keys with HMAC-SHA256, and Standard Webhooks `v2a` signing beyond the spec's example.
- Other dedupe policies. The simulated receiver uses one ID per provider (none for Zoom) and a store that never expires.
- The receiver examples above. The suite tests verifiers, not those handlers.
- IP allowlists, which GitHub, Stripe and Linear publish and which limit who can send a replay.
- Timing attacks on the compare functions.
