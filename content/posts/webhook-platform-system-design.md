---
title: 'Webhook Platform System Design: How Svix Delivers Events'
excerpt: 'A webhook looks like one POST request. A platform that sends them for all of your customers is an ingest API, a durable queue, a fan-out worker, a retry scheduler, a signer and a delivery log. We walk through each part with diagrams, using the open-source Svix server and its docs as the worked example, and mark where the design is generic and where it is what Svix actually does.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-07'
publishedAt: '2027-01-07T07:07:00Z'
updatedAt: '2027-01-07T07:07:00Z'
readingTime: '15 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Webhooks
  - System Design
  - Svix
  - Reliability
  - Architecture
coverArt: general-blueprint
sponsorCampaign: 'svix'
---

Sending one webhook takes ten lines of code. Sending webhooks as a product, to every endpoint your customers register, is a different system.

It has to accept events without losing or doubling them, fan each one out, and retry for a day without flooding anyone. It also has to sign every attempt, keep one broken endpoint from slowing the rest, and show your customers what happened.

This post takes that system apart one component at a time. Our worked example is [Svix](https://go.devops-daily.com/svix), because its server is open source under the MIT license and its delivery rules are documented in public.

We read the [svix-webhooks](https://github.com/svix/svix-webhooks) source at commit `3e76618` (23 December 2026) and the Svix docs. Each section says what Svix does and what is a generic design that any webhook platform needs.

Our view after reading it: retries are the easy part. The parts that decide whether a webhook platform works are per-endpoint isolation, a clear line between "our bug" and "their endpoint is down", and a delivery log your customers can read without opening a ticket.

Svix sponsors DevOps Daily and paid for this post. Every Svix behavior below comes from Svix's public docs, blog or open-source repository, checked on 28 December 2026. Where we could not confirm how the hosted service works inside, we say so and describe a generic design instead.

## The numbers that shape the design

A few published defaults drive most of the decisions in this post.

| Setting                       | Value                        | Where it comes from                               |
| ----------------------------- | ---------------------------- | ------------------------------------------------- |
| Delivery attempts per message | 8, over about 27 hours       | Svix retry docs and the server's defaults         |
| Request timeout               | 30 s, then the attempt fails | Svix retry docs, `worker_request_timeout`         |
| Endpoint auto-disable         | After 5 days of failing      | Svix retry docs, `endpoint_failure_disable_after` |
| Idempotency key retention     | Up to 12 hours, `POST` only  | Svix idempotency docs and middleware              |
| Signature timestamp tolerance | 5 minutes                    | `TOLERANCE_IN_SECONDS` in Svix's libraries        |

## Prerequisites

- You know what a webhook is and have written a handler for one.
- You know the basics of a message queue: enqueue, consume, acknowledge.
- Optional: Rust reading skills, if you want to follow the source links into the [Svix server](https://github.com/svix/svix-webhooks/tree/main/server).

## The whole system on one page

A webhook platform is a write path that stores the event and a delivery path that drains a queue toward customer endpoints. Everything else hangs off those two paths.

```diagram
{
  "type": "graph",
  "layout": "auto",
  "direction": "LR",
  "nodes": [
    { "id": "app", "label": "Your backend", "sub": "message.create", "icon": "box", "tone": "blue", "detail": "Sends one event per business action, with an eventId and an Idempotency-Key." },
    { "id": "api", "label": "Ingest API", "sub": "auth, idempotency", "icon": "server", "tone": "accent", "detail": "Stores the message and its payload in one Postgres transaction, then enqueues one task." },
    { "id": "db", "label": "Postgres", "sub": "messages, attempts", "icon": "database", "tone": "violet", "detail": "The source of truth: messages, endpoints and one row per delivery attempt." },
    { "id": "queue", "label": "Task queue", "sub": "Redis or RabbitMQ", "icon": "queue", "tone": "amber", "detail": "Carries IDs only. With Redis, delayed tasks wait in a sorted set until their retry time." },
    { "id": "worker", "label": "Workers", "sub": "fan-out, sign, send", "icon": "cpu", "tone": "accent", "detail": "Load the endpoints, filter by event type and channel, and send to each one concurrently." },
    { "id": "ep", "label": "Customer endpoints", "sub": "HTTPS", "icon": "globe", "tone": "green", "detail": "Any 2xx within 30 s is a success. Anything else is retried while attempts remain." },
    { "id": "portal", "label": "App Portal", "sub": "logs, replay", "icon": "activity", "tone": "slate", "detail": "Your customers read attempts and replay failures here." },
    { "id": "ops", "label": "Operational webhooks", "sub": "to you", "icon": "shield", "tone": "slate", "detail": "message.attempt.exhausted, endpoint.disabled and other events." }
  ],
  "edges": [
    ["app", "api", "POST"],
    ["api", "db", "insert"],
    ["api", "queue", "enqueue"],
    ["queue", "worker", "consume"],
    ["worker", "db", "attempt rows"],
    ["worker", "ep", "signed POST"],
    ["worker", "queue", "retry later"],
    ["db", "portal", "read"],
    ["worker", "ops", "notify"]
  ]
}
```

Most boxes are real components of the open-source server. The App Portal is the exception: it is hosted-only, and a self-hosted server returns a docs link in its place.

Svix's README says the hosted service is "quite complex due to our scale", and that some of its features and optimizations are not yet in the open-source build. So read the diagram as a reference architecture, not a map of the hosted service.

The same `svix-server` binary can run the API, the workers, or both, through `api_enabled` and `worker_enabled`. That split matters later: you scale the workers with delivery load and the API with ingest load.

## Ingest: store each event once, even on retries

The ingest API has to store each event once, even when your own backend retries a call that timed out. Svix handles this in two layers.

The first layer is the `Idempotency-Key` header. The Svix docs say it works on `POST` requests and keeps the first successful result for up to 12 hours. The official SDKs generate a UUIDv4 key for you when you do not pass one.

In the open-source middleware, the cache key is a Blake2b hash of the auth token, the key and the URL, so two customers cannot collide on the same key.

Concurrent duplicates are the tricky case. The middleware first writes a `Start` marker with a 5 second expiry.

A second request with the same key finds the marker and polls every 200 ms until the first one finishes, then returns the stored response. If the marker expires first, it tries to take the lock itself.

Only 2xx responses are cached, so a request that failed can be retried for real.

The default cache lives in process memory. With more than one API node, configure the Redis cache so the nodes share keys.

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "app", "label": "Your backend", "tone": "blue" },
    { "id": "api", "label": "Ingest API", "tone": "accent" },
    { "id": "cache", "label": "Idempotency cache", "tone": "amber" },
    { "id": "db", "label": "Postgres", "tone": "violet" }
  ],
  "messages": [
    { "from": "app", "to": "api", "label": "POST /msg, Idempotency-Key: k1" },
    { "from": "api", "to": "cache", "label": "set k1 = Start if absent", "duration": "5 s lock" },
    { "from": "api", "to": "db", "label": "insert message + payload, one transaction" },
    { "from": "api", "to": "cache", "label": "store 2xx response under k1", "duration": "12 h" },
    { "from": "api", "to": "app", "label": "response lost in a timeout", "kind": "error" },
    { "from": "app", "to": "api", "label": "same POST, same key", "kind": "retry" },
    { "from": "api", "to": "cache", "label": "k1 found, finished" },
    { "from": "api", "to": "app", "label": "first response, no second message", "kind": "return" }
  ]
}
```

The second layer is the event ID. You can attach your own `eventId` to a message. Svix's API reference says a duplicate returns `409 Conflict`, and that the hosted service checks this for about a day.

In the open-source schema the rule is a partial unique index, so the database enforces it even if two API nodes race:

```sql
-- From the svix-server migrations: one eventId (uid) per application
CREATE UNIQUE INDEX ix_message_uid_unique_app_cond
  ON message USING btree (app_id, uid)
  WHERE (uid IS NOT NULL);
```

The idempotency key protects one API call, and the event ID protects the business event, even if a different code path sends it again a few minutes later. Use both. We covered the server side of this pattern in depth in [how Stripe avoids double-charging with idempotency keys](/posts/how-stripe-avoids-double-charging-idempotency-keys).

### Store first, then enqueue a pointer

In the open-source server, the message and its payload are written in one Postgres transaction. After the commit, the API enqueues one batch task, and only when at least one endpoint matches the event. When nothing matches, the docs say the message is saved but not sent.

The queue task carries IDs, never the payload. This is how a batch task serializes, with `triggerType` 0 for a scheduled send and 1 for a manual one:

```json
{
  "type": "messageBatch",
  "msgId": "msg_2KWPBgLlAfxdpx2AI54pPJ85f4W",
  "appId": "app_1srOrx2ZWZBpBUvZwXKQmoEYga2",
  "forceEndpoint": null,
  "triggerType": 0
}
```

Small tasks keep the queue cheap to hold during a backlog, and the payload lives in one place with one retention rule. In the open-source server, `payloadRetentionPeriod` defaults to 90 days (5 to 90 allowed), and a background cleaner empties expired payloads while keeping the message rows for pagination.

There is a gap in any design that writes to a database and then to a queue: a crash between the commit and the enqueue leaves a stored message with no task.

If you build this yourself, close it with a transactional outbox: write a dispatch row in the same transaction, and have a relay enqueue it and mark it done. Searching for messages with no attempts is not enough, because a message that matched no endpoint has none either.

That advice is generic. We did not look for how Svix's hosted service handles it.

## The queue: durable, delayed, and not the dead-letter queue you think

The open-source server supports five queue backends: in-memory for tests, Redis, Redis Cluster, Redis Sentinel and RabbitMQ. The source marks RabbitMQ "use with caution", tested only in development, and it needs a delayed-message plugin that RabbitMQ archived in September 2026.

The Redis implementation is the one to read, because it builds three structures out of plain Redis types.

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "Ingest API", "icon": "server", "tone": "accent" },
    { "label": "Main stream", "icon": "queue", "tone": "amber" },
    { "label": "Workers", "icon": "cpu", "tone": "accent" }
  ],
  "groups": [
    {
      "label": "Redis",
      "sub": "svix-server queue",
      "icon": "database",
      "tone": "red",
      "nodes": [
        { "label": "Main stream", "sub": "consumer group, workers race", "icon": "queue", "tone": "amber" },
        { "label": "Delayed set", "sub": "ZSET scored by due time", "icon": "gear", "tone": "violet" },
        { "label": "DLQ", "sub": "after 3 failed receives", "icon": "shield", "tone": "slate" }
      ]
    }
  ]
}
```

The main queue is a Redis stream with one consumer group. Every worker uses the same consumer name, so workers race for tasks instead of getting them round robin.

A task that is not acknowledged within 45 seconds can be claimed again, even if a slow worker is still on it. Retries go into a sorted set scored by their due time, and a background task moves due entries to the stream.

The dead-letter queue catches tasks that fail inside the worker three times, such as a database error while processing. It is not where failed webhooks go.

The README asks you to watch the `svix.queue.depth_dlq` metric, keep it at zero, and redrive with `POST /api/v1/admin/redrive-dlq/`. It also asks for Redis persistence and a `maxmemory-policy` of `noeviction` or a `volatile-` policy, because an evicted key is a lost task.

That split is a design rule worth copying: infrastructure failures go to a DLQ that your team drains. Customer endpoint failures stay in Postgres as failed attempts with their responses, and the customer replays them. Mixing the two makes both harder to operate.

## Fan-out: one message becomes one task per endpoint

A worker that picks up a batch task loads the application and its endpoints (cached for 30 seconds), drops disabled and deleted endpoints, and keeps the ones that match the event type and channels. Then it sends to all of them at once and records one attempt row per endpoint.

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Batch task", "sub": "msgId + appId", "icon": "queue", "tone": "amber" },
    { "label": "Load endpoints", "sub": "cached 30 s", "icon": "database", "tone": "violet" },
    { "label": "Filter", "sub": "event type, channels, disabled", "icon": "branch", "tone": "accent" }
  ],
  "branch": [
    { "label": "2xx: attempt row, done", "variant": "good" },
    { "label": "Failure: per-endpoint task with a delay", "variant": "bad" }
  ]
}
```

The important detail is what happens after a failure. The worker enqueues a new task that names one endpoint and carries the attempt count. From then on, that endpoint's retries are independent of every other endpoint that already got the message.

A customer with three endpoints, one of them down, sees two successes immediately and one retry schedule.

Filtering before sending is what Standard Webhooks recommends too, and it is the cheapest load reduction you have. In Svix, endpoints subscribe to event types, and [channels](https://docs.svix.com/channels) add a second filter for the intended recipient.

Each worker process stops polling the queue once it holds `worker_max_tasks` tasks, 500 by default. It is a soft cap, since a batch already fetched can take it a little over.

That cap is the first back-pressure point in the system: the API keeps accepting and storing events, and the queue absorbs the difference until workers catch up.

## Retries: exponential backoff with jitter

Svix's retry schedule is published: the first attempt goes immediately, then waits of 5 seconds, 5 minutes, 30 minutes, 2 hours, 5 hours, 10 hours and 10 hours. Each wait starts after the previous attempt fails.

A 2xx response within 30 seconds is a success, and every other result, including a 3xx redirect, is a failure.

```chart
{
  "type": "line",
  "title": "Svix retry schedule: wait before each attempt and total elapsed time",
  "unit": "s",
  "log": true,
  "x": ["Attempt 2", "Attempt 3", "Attempt 4", "Attempt 5", "Attempt 6", "Attempt 7", "Attempt 8"],
  "series": [
    { "name": "Wait before this attempt", "data": [5, 300, 1800, 7200, 18000, 36000, 36000] },
    { "name": "Time since first failure", "data": [5, 305, 2105, 9305, 27305, 63305, 99305], "dash": "6 5" }
  ],
  "caption": "Published schedule, ignoring the time each failed attempt takes and the jitter. The last attempt lands about 27.6 hours after the first failure.",
  "summary": "Waits grow from 5 seconds to 10 hours, so the eighth attempt comes about 27 hours after the first.",
  "source": { "label": "Svix retry schedule docs", "url": "https://docs.svix.com/retries" }
}
```

The short early waits cover a deploy or a dropped connection. The long late waits cover an outage that lasts overnight. The open-source server ships the same schedule as its default, `retry_schedule = [5,300,1800,7200,18000,36000,36000]`, and you can change it.

The code that turns a schedule entry into a real delay is short, and each line handles a case you will meet in production:

```rust
// Simplified from svix-server/src/worker.rs (imports and error types left out)
const JITTER_DELTA: f32 = 0.2;          // up to 20% either way
const OVERLOAD_PENALTY_SECS: u64 = 60;  // floor after a timeout or 429

fn calculate_retry_delay(duration: Duration, err: &Error, retry_after: Option<DateTime<Utc>>) -> Duration {
    // A timeout or 429 means the receiver is overloaded: wait at least 60 s
    let duration = if is_timeout(err) || is_429(err) {
        max(duration, Duration::from_secs(OVERLOAD_PENALTY_SECS))
    } else {
        duration
    };
    // Honor Retry-After, but only between the scheduled delay and twice that
    let duration = match retry_after {
        Some(at) => (at - Utc::now()).to_std().unwrap_or(Duration::ZERO).clamp(duration, duration * 2),
        None => duration,
    };
    // Jitter spreads retries so a recovering endpoint is not hit all at once
    rand::random_range(duration.mul_f32(1.0 - JITTER_DELTA)..=duration.mul_f32(1.0 + JITTER_DELTA))
}
```

Jitter is there for the moment an endpoint comes back. Without it, messages that failed together would retry together and could knock the endpoint over again. With 20% jitter, a batch due in 5 minutes spreads over a 2 minute window.

The jitter comes after the floor, so a timeout leads to a wait of 48 to 72 seconds. In the commit we read, only the timeout half of that check works. A 429 reaches this function as a generic error, so it gets the normal schedule.

`Retry-After` is honored as a hint. The Svix docs accept seconds, an RFC 2822 date or an RFC 3339 date, cap the delay at 7 days and call it best effort.

The open-source worker clamps it between the scheduled delay and twice that, before jitter, so a receiver cannot use it to make retries faster or push them out by a week.

A receiver can also stop retries for one message. The docs describe a `webhook-delivery: abort-message` response header for that, which helps when the payload itself is the problem. We did not find this header in the open-source worker, so treat it as a hosted feature.

If you want to see a schedule like this play out, with backoff, signatures and redelivery, try our [Webhook Delivery Simulator](/games/webhook-delivery-simulator).

## Signing every attempt with Standard Webhooks

Every attempt is signed so the receiver can prove it came from you and has not been changed. Svix led the [Standard Webhooks](https://www.standardwebhooks.com/) spec, and its default signing follows it: HMAC-SHA256 over the message ID, the attempt timestamp and the raw body, joined by dots.

Three headers carry it: `webhook-id`, `webhook-timestamp` and `webhook-signature`. Svix's own docs show `svix-` prefixed names, and paid plans can switch to the `webhook-` prefix; the open-source server has a `whitelabel_headers` flag for the same choice.

The signature header is a space-separated list of `v1,<base64>` entries, so during key rotation one request carries signatures from both the old and the new secret.

```tabs
{
  "title": "Standard Webhooks signing, both sides",
  "tabs": [
    {
      "label": "Sender: sign one attempt",
      "lang": "javascript",
      "code": "import crypto from 'node:crypto';\n\nfunction signAttempt(secret, msgId, body) {\n  const key = Buffer.from(secret.slice('whsec_'.length), 'base64'); // decode the part after whsec_\n  const timestamp = Math.floor(Date.now() / 1000).toString(); // new for every attempt\n  const sig = crypto\n    .createHmac('sha256', key)\n    .update(`${msgId}.${timestamp}.${body}`) // id, timestamp and raw body, joined by dots\n    .digest('base64');\n  return {\n    'webhook-id': msgId, // the same on every retry\n    'webhook-timestamp': timestamp,\n    'webhook-signature': `v1,${sig}`, // space-separated list during key rotation\n  };\n}"
    },
    {
      "label": "Receiver: verify before parsing",
      "lang": "javascript",
      "code": "import crypto from 'node:crypto';\n\nconst TOLERANCE_SECONDS = 5 * 60; // the default in Svix's libraries\n\nfunction verify(secret, headers, rawBody) {\n  const id = headers['webhook-id'];\n  const timestamp = headers['webhook-timestamp'];\n  const now = Math.floor(Date.now() / 1000);\n  if (!/^\\d+$/.test(timestamp) || Math.abs(now - Number(timestamp)) > TOLERANCE_SECONDS) {\n    throw new Error('timestamp outside tolerance'); // limits replays to the 5 minute window\n  }\n  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');\n  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest(); // rawBody: Buffer or string\n  for (const entry of headers['webhook-signature'].split(' ')) {\n    const [version, sig] = entry.split(',');\n    if (version !== 'v1' || !sig) continue;\n    const given = Buffer.from(sig, 'base64');\n    if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) {\n      return id; // dedupe on this id before acting\n    }\n  }\n  throw new Error('no valid signature');\n}"
    }
  ]
}
```

We ran both functions together in Node: a valid request returns its ID, a body with one extra space fails, and a timestamp 10 minutes old fails. In production, use the Svix SDK or a Standard Webhooks library instead.

This code shows the core rules the libraries enforce, and assumes lowercase `webhook-` headers and a valid `whsec_` secret. The SDKs also check for missing headers and accept the `svix-` names.

### The replay window and the dedupe window are different

The timestamp is inside the signed content, so an attacker who captures a request cannot change it. After 5 minutes the receiver rejects the request, and that is the replay window.

Deduplication needs a much longer memory. Every retry keeps the same `webhook-id` but gets a new timestamp and signature, and the last scheduled retry comes about 27 hours after the first attempt. A manual replay can come days later.

So a receiver should record processed IDs in its database for as long as it keeps the data they changed, not in a 5 minute cache.

The open-source server also supports Ed25519 signatures, sent as `v1a`. Its README says symmetric HMAC is about 50 times faster to sign and 160 times faster to verify, which is why HMAC is the default. In November 2026 the spec deprecated `v1a` in favor of a new asymmetric scheme, `v2a`.

## Protecting receivers: throttling and ordering

A sender that can fan out thousands of events per second can flatten a customer running one small container. Svix's answer is endpoint throttling: a `throttleRate` in messages per second, set on the application or on one endpoint and enforced per endpoint.

The docs say messages over the rate are delayed to hold a steady rate. The real rate can briefly go a little above it, for example 1,050 per second on a 1,000 limit.

The open-source API accepts and stores `throttleRate`, but we did not find it applied in the open-source dispatch path. That fits the README's note about hosted-only features.

If you build it yourself, use a token bucket per endpoint in Redis. A task that finds the bucket empty goes back to the delayed set and is acknowledged only after that write, so it is not dropped. You can compare bucket algorithms under bursts in our [rate limit simulator](/games/rate-limit-simulator).

### Ordering costs throughput

Regular Svix endpoints deliver in order on a best-effort basis. A retry does not hold back newer messages, so a message that fails once can land after one created later.

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "w", "label": "Worker", "tone": "accent" },
    { "id": "ep", "label": "Customer endpoint", "tone": "green" }
  ],
  "messages": [
    { "from": "w", "to": "ep", "label": "msg 1: order.created" },
    { "from": "ep", "to": "w", "label": "503", "kind": "error" },
    { "from": "w", "to": "w", "label": "msg 1 waits for its retry", "duration": "5 s ± 20%" },
    { "from": "w", "to": "ep", "label": "msg 2: order.updated" },
    { "from": "ep", "to": "w", "label": "200", "kind": "return" },
    { "from": "w", "to": "ep", "label": "msg 1 retry: order.created", "kind": "retry" },
    { "from": "ep", "to": "w", "label": "200, but now out of order", "kind": "return" }
  ]
}
```

For strict order, Svix offers FIFO endpoints, released in February 2025. Svix's own post on them is clear about the cost: a failed delivery blocks the whole endpoint until it succeeds, or until the endpoint disables itself after its retries run out.

Svix's post also says 40 to 50 ms of network latency per delivery limits a FIFO endpoint to about 20 messages per second at best. That is why FIFO endpoints deliver in configurable batches.

That is head-of-line blocking, and it comes with strict order on any system. Our advice matches Svix's: design events so the receiver does not need order.

Put a version number in each payload, and have the receiver apply an event only if it is newer than the state it holds. Dedupe on the message ID as well, because a duplicate carries the same version.

## Noisy neighbours: one bad endpoint must not slow everyone

In a multi-tenant sender, a common failure is one customer's endpoint making everyone else late. A hanging endpoint holds a worker slot for the full 30 second timeout.

With the open-source default of 500 task slots per worker, a burst of 500 messages for a customer whose endpoint hangs can fill every slot for 30 seconds while healthy endpoints wait.

Svix's blog post [Webhook Fanout Is a Scheduling Problem](https://www.svix.com/blog/webhook-fanout-is-a-scheduling-problem/) lists the fixes: cap how many deliveries one endpoint can have in flight, and schedule so every endpoint gets a turn.

It also recommends a circuit breaker on endpoints that keep failing, and tracking each delivery with its own attempt count and next retry time. The post does not describe Svix's internal scheduler, so the diagram below is a generic design.

```diagram
{
  "type": "graph",
  "layout": "auto",
  "direction": "LR",
  "nodes": [
    { "id": "q", "label": "Shared task queue", "icon": "queue", "tone": "amber" },
    { "id": "s", "label": "Fair scheduler", "sub": "round robin per endpoint", "icon": "gear", "tone": "accent", "detail": "Takes the next task from the next endpoint that is under its in-flight cap." },
    { "id": "a", "label": "Endpoint A", "sub": "healthy, 2 in flight", "icon": "globe", "tone": "green", "status": "ok" },
    { "id": "b", "label": "Endpoint B", "sub": "slow, at its cap of 10", "icon": "globe", "tone": "amber", "status": "warn" },
    { "id": "c", "label": "Endpoint C", "sub": "circuit open", "icon": "globe", "tone": "red", "status": "down", "detail": "Failing tasks go back to the delayed set instead of holding workers." },
    { "id": "d", "label": "Delayed set", "sub": "retry later", "icon": "gear", "tone": "violet" }
  ],
  "edges": [
    ["q", "s"],
    ["s", "a", "send"],
    ["s", "b", "wait for a slot"],
    ["s", "d", "C skipped"],
    ["d", "q", "when due"]
  ],
  "legend": [
    { "tone": "red", "label": "Circuit open, tasks parked" },
    { "tone": "amber", "label": "At its in-flight cap" }
  ]
}
```

Some of these defenses are visible in the open-source code. Every attempt has a 30 second ceiling, and a timeout pushes the next retry to about 60 seconds. Retries are tracked per endpoint, and endpoints that fail for days get disabled.

Throttling, from the previous section, caps the rate one endpoint can absorb.

Tenant isolation also applies to data. Svix's FAQ says consumer applications are isolated from each other at the database level. Its docs also tell you to create a separate application for each security context, because every endpoint in an application can see every message sent to it.

On the network side, the open-source server blocks deliveries to private IP ranges by default, because a customer-supplied URL is the classic SSRF hole in a webhook system. The `whitelist_subnets` setting opens specific ranges when you need them.

## When an endpoint stays down: disable, notify, replay

A message that fails all 8 attempts is marked failed for that endpoint, and Svix sends you a `message.attempt.exhausted` operational webhook. When operational webhooks are configured, the open-source server also sends `message.attempt.failing` on the fourth failure, so you can warn a customer before the schedule runs out.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Attempts fail", "sub": "8 over ~27 h", "icon": "activity", "tone": "amber" },
    { "label": "Message failed", "sub": "attempt.exhausted", "icon": "shield", "tone": "amber" },
    { "label": "Failing 5 days", "sub": "no success at all", "icon": "activity", "tone": "red" },
    { "label": "Endpoint disabled", "sub": "endpoint.disabled", "icon": "lock", "tone": "red" },
    { "label": "Customer fixes it", "sub": "re-enables", "icon": "gear", "tone": "blue" },
    { "label": "Recover Failed", "sub": "replay since a time", "icon": "check", "tone": "green" }
  ]
}
```

Endpoint disabling is a circuit breaker on a long timer. The Svix docs say an endpoint is disabled when all attempts to it have failed for 5 days. The clock starts only after several failures within 24 hours spanning at least 12 hours.

You can turn the behavior off. When it fires, you get an `endpoint.disabled` operational webhook, and the docs suggest emailing your customer when it arrives.

The open-source version shows a cheap way to build it. When a message runs out of retries, the worker stores the endpoint's first failure time in the cache, with a time to live of twice the 120 hour window. Any successful delivery deletes that key.

If another message runs out of retries more than 120 hours after the stored time, the endpoint is disabled. There is no counter to maintain, and an endpoint that still succeeds now and then is never disabled, because each success clears the key.

Recovery is the other half. From the App Portal or the API, a customer can resend one message, use Recover Failed to retry everything that failed since a chosen time, or use Replay Missing to send messages that were never attempted to that endpoint.

The open-source server has resend and Recover Failed, limited to 10,000 messages and 14 days per call. Replay Missing is hosted-only.

Because failed messages stay in Postgres with their attempts, replay is a query plus new tasks, and no dead-letter queue is needed for customer failures.

## Observability: the delivery log is the product

Every attempt is a row with the status code, the timing and the response body, which the open-source worker cuts at 20,000 bytes.

That row answers the support question "did you send it?" with evidence: we attempted at this time, your endpoint returned 503 with this body, the next try is at that time.

Svix puts those rows in front of your customers through the [App Portal](https://docs.svix.com/app-portal), which can be embedded in your dashboard. Your backend asks the API for a single-use magic link, and the customer lands in a portal to add endpoints, read attempts, filter logs and replay, without a Svix account.

For your own team there are three signals. Operational webhooks tell you about exhausted messages and disabled endpoints, and Enterprise plans can stream OpenTelemetry traces with a `message_attempt` span and an `http_attempt` span per delivery.

The open-source server exports OpenTelemetry traces and metrics, including the depth of the main, delayed and dead-letter queues (`svix.queue.depth_main`, `svix.queue.depth_delayed`, `svix.queue.depth_dlq`).

### Back-pressure, end to end

Every stage of this design has a way to say "slow down" and keep the work for later. The API stores the event and returns, so your backend is never blocked by a slow customer. Workers stop polling at their task cap, and the queue holds the backlog.

Throttling holds each endpoint to its rate, and `Retry-After` and the 60 second timeout floor slow retries to a struggling receiver. A disabled endpoint takes itself out of the fan-out.

The metric that ties it together is queue lag: the age of the oldest due task. If lag grows while endpoints are healthy, add workers. If one tenant's backlog makes other tenants late, the isolation is not working, and more workers will not fix it.

## Build vs buy

Everything above is buildable, and the [webhook delivery post](/posts/reliable-webhook-delivery-retries-signatures-idempotency) walks through a sender and receiver in a few hundred lines. The question is what the rest costs to build and run.

| Part                     | If you build it                                         | With Svix                             |
| ------------------------ | ------------------------------------------------------- | ------------------------------------- |
| Idempotent ingest        | Key cache with a lock, unique index, outbox             | `Idempotency-Key` and `eventId`       |
| Queue, delays and DLQ    | Run Redis with persistence, drain the DLQ               | Managed, or self-host the MIT server  |
| Retries with jitter      | A few hundred lines, plus `Retry-After` and abort rules | Published 8-attempt schedule          |
| Signing and key rotation | Standard Webhooks code and a secret rotation flow       | Built in, with SDKs in nine languages |
| Throttling and FIFO      | Token buckets, an ordered delivery mode                 | `throttleRate`, FIFO endpoints        |
| Disable, notify, replay  | Breaker, emails, a replay API                           | Built in, with operational webhooks   |
| Customer-facing logs     | A small product with its own roadmap                    | App Portal, embeddable                |

The last row is the one teams underestimate. In our test run in [Stop Building Webhook Retries Yourself](/posts/stop-building-webhook-retries-yourself), the retries, signatures, replay and portal came with Svix. The code we wrote was a test receiver and about sixty lines of driver scripts.

If you are choosing between services, our [best webhook services for 2027](/posts/best-webhook-services-2027) compares Svix, Hookdeck, Convoy and Hook0 on features, licenses and prices. The [Svix vs Hookdeck comparison](/comparisons/svix-vs-hookdeck) goes deeper on those two.

## What we would do

If webhooks are part of your product, we would start on [Svix](https://go.devops-daily.com/svix) and spend the engineering time on the events themselves. That means clear event types, small payloads with an `updatedAt`, and an `eventId` taken from your own data.

The free plan is enough to build against, and the self-hosted MIT server is there if a customer contract requires it, though without the App Portal.

If you build anyway, copy the open-source server's shape. Store first and enqueue IDs, and keep customer failures in the database and infrastructure failures in a DLQ. Retry per endpoint with jitter and an overload floor, and give every endpoint its own in-flight limit before you need it.

Then budget for the log your customers will read, because that is the part they judge you on.

## What we did not check

- We did not run the open-source server or load test it for this post; the descriptions come from reading the source at commit `3e76618`.
- Svix does not publish its hosted architecture in detail, so the internals of the hosted service (its scheduler, queue and region layout) are not described here.
- We did not test FIFO endpoints, throttling or the abort header; those details come from Svix's docs and blog.
