---
title: 'Unleash Self-Hosted: How Fast a Flag Flip Reaches 100 Clients'
excerpt: 'We ran self-hosted open-source Unleash with 100 Node SDK clients, timed 148 flag flips and killed the server in 8 outage runs. A flip reached the last client in 15.3 s at the default interval and 1.6 s at 1 s, running clients kept their values through every outage, but a 502 from a proxy delayed the first flip after recovery to 89 s and startUnleash() threw on every server-down start without a bootstrap file.'
category:
  name: 'CI/CD'
  slug: 'ci-cd'
date: '2026-12-19'
publishedAt: '2026-12-19T07:07:00Z'
updatedAt: '2026-12-19T07:07:00Z'
readingTime: '20 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - CI/CD
  - Unleash
  - Feature Flags
  - Node.js
  - Self-Hosting
  - Reliability
  - Docker
---

**Short answer:** open-source Unleash has no push to backend SDKs, so a flag flip reaches your
services about one polling interval later. With the Node SDK defaults (15 s), the last of 100
clients had the new value **15.3 seconds** after the flip in the median flip and **16.0
seconds** at worst; a 1 s interval brought that down to **1.6 seconds**, at 15 times the
requests. When the server died, none of the 100 running clients lost its flag data during
the ten-minute outage. The weak spots were elsewhere: behind a proxy that answers 502, the SDK
backs off so hard that the first flip after recovery took **89 seconds** to reach the last
client, and with the server refusing connections and no bootstrap file, `await startUnleash()`
threw in all 60 starts, including the 20 that had a good backup file.

Feature flags move risk from deploys to runtime. That only works if you know two things about
your flag system: how long a change takes to reach every instance, and what your code does
when the flag server is gone. We ran self-hosted **Unleash** 8.4.0 (open source) with 100
Node.js SDK clients on a throwaway server, timed 148 flag flips, killed the server in eight
outage runs, and started fresh clients 140 times with the server up and down. Every measured
number below comes from those runs; where a number comes from the SDK source or from
arithmetic, the text says so. The scripts and raw logs are public.

If you are new to flags, start with our guide to [progressive delivery with feature
flags](/posts/how-to-implement-progressive-delivery-with-feature-flags) and the [progressive
delivery checklist](/checklists/progressive-delivery-feature-flags). This post is about what
happens after you have picked a tool.

## TLDR

- Open-source Unleash 8.4.0 has no streaming endpoint: `/api/client/streaming` returns 404,
  and the Node SDK's streaming mode quietly falls back to polling.
- A flip reached every client in about one `refreshInterval` plus up to about 1 s of server
  delay: last client at 15.3 s (p50 over 30 flips) at the default 15 s, 5.45 s at 5 s, 1.62 s
  at 1 s.
- 100 clients sent 6.7 SDK requests per second at 15 s and 99 at 1 s.
- Running clients kept their flag data through every outage: 0 of 100 received new data or
  changed value in any of 8 outages (two of ten minutes, six of about one minute).
- Behind a proxy that returns 502, the SDK backs off up to 11 intervals. The first flip after
  a ten-minute outage took 74.5 to 89.1 s to reach the clients (median 82.6 s), against at
  most 15.5 s with no proxy.
- A client that starts during an outage serves its backup file, a bootstrap file, or the
  fallback. With a refused connection, `await startUnleash()` threw after 3 s in 60 of 60
  starts that had no bootstrap file. A stale bootstrap file beat a fresh backup 20 of 20
  times by default, and 2 of 20 times with `bootstrapOverride: false`.
- Write a fallback for every flag, give pods a backup on a volume, and wait for flags with a
  timeout instead of `startUnleash()`.

## Prerequisites

- A self-hosted Unleash server (the open-source Docker image is enough to follow along)
- A service using an Unleash server-side SDK; the examples use the Node SDK, `unleash-client`
- Docker Compose, if you want to run the lab
- To reproduce the numbers: a DigitalOcean account and `doctl` (the lab ran on one droplet for
  2 hours 13 minutes, about $0.16)

## How we tested

Everything ran on one throwaway DigitalOcean droplet (`s-4vcpu-8gb`, Ubuntu 24.04, fra1) with
Docker: Postgres 17.7, **Unleash 8.4.0** (the open-source `unleashorg/unleash-server` image)
and nginx 1.29 as a plain reverse proxy. The clients were **100 separate Node.js processes**,
each running the official Node SDK, `unleash-client` 6.12.2, on the same droplet. They were
not Kubernetes pods. A process per client gives each one its own event loop, its own poll timer
and its own HTTP connection, which is what decides propagation time. What it does not give you
is real network distance between the clients and the server; more on that under the limits.

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "flipper", "sub": "admin API", "icon": "gear", "tone": "amber" },
    { "label": "Unleash 8.4.0", "sub": ":4242", "icon": "server", "tone": "blue" },
    { "label": "100 SDK clients", "sub": "poll /api/client/features", "icon": "box", "tone": "green" }
  ],
  "groups": [
    {
      "label": "One droplet",
      "sub": "s-4vcpu-8gb, Docker",
      "icon": "cloud",
      "tone": "slate",
      "nodes": [
        { "label": "Postgres 17.7", "icon": "database", "tone": "violet" },
        { "label": "Unleash 8.4.0 OSS", "icon": "server", "tone": "blue" },
        { "label": "nginx :8080", "sub": "502 when Unleash is down", "icon": "net", "tone": "red" },
        { "label": "probe", "sub": "raw API every 50 ms", "icon": "activity", "tone": "amber" },
        { "label": "100 Node processes", "sub": "unleash-client 6.12.2", "icon": "box", "tone": "green" }
      ]
    }
  ]
}
```

Each client logs a timestamped line every time a poll comes back and every time the value of
`demo-flag` changes. A small script flips the flag through the admin API at random gaps (seeded,
so a re-run gets the same gaps) and logs when it sent each call. Every process reads the same
host clock, so **lag** here means: from the moment the admin API call was sent to the moment a
client logs the new value. Each client's launch is delayed by a random amount inside one
polling interval, and starting 100 Node processes at once stretched the spread further (in
the propagation runs, the first and last client started 8.5 to 15.1 seconds apart), so their
poll timers are not in step. A separate probe polls the raw API every 50 ms without the SDK,
which estimates how long the server takes before a poll can see the change. Usage metrics
were turned off in the clients (`disableMetrics: true`), so the request counts below are flag
fetches only.

## Is there push in open-source Unleash?

No. The Node SDK has an `experimentalMode: { type: 'streaming' }` option that opens a
server-sent events connection to `/api/client/streaming`. The [Unleash API
reference](https://docs.getunleash.io/api/connect) labels that endpoint "Enterprise feature"
and "[BETA]", and the open-source server's client API router has no streaming route. Our
server confirmed it:

```terminal
{
  "title": "unleash-prop-lab",
  "prompt": "$",
  "steps": [
    {
      "comment": "the SDK's streaming endpoint, then the polling endpoint (src/check-streaming.mjs)"
    },
    {
      "cmd": "node src/check-streaming.mjs",
      "output": "GET /api/client/streaming -> 404 application/json; charset=utf-8 | {\"id\":\"8378a013-5a3e-4f98-8102-81d0fc6f81cc\",\"name\":\"NotFoundError\",\"message\":\"The path you were looking for (/api/client/streaming) is not available.\",\"details\nGET /api/client/features -> 200 application/json; charset=utf-8 | {\"version\":2,\"features\":[{\"name\":\"demo-flag\",\"type\":\"release\",\"enabled\":false,\"project\":\"default\",\"strategies\":[{\"name\":\"flexibleRollout\",\"constraints\":[],\"para"
    }
  ]
}
```

So what happens if you turn streaming on anyway? We ran 100 clients with
`experimentalMode: { type: 'streaming' }` against the same server. The SDK treats a 404 from
the stream as a reason to fall back at once (its failover code lists 401, 403, 404, 429 and
501 as "hard" failures). Each client logged a single warning, `Not Found`, and its first
successful response from `/api/client/features` came a median of 23 ms later (at most 79 ms). From then on they behaved
exactly like the default polling clients: over 10 flips, the per-client median lag was **8.04 s** and the slowest
client per flip took a median of **15.21 s**, against 7.94 s and 15.32 s for plain polling.
Nothing else tells you that streaming is off: the mode switch is emitted inside the SDK's
repository, but the `Unleash` object does not forward it, so a `mode` listener on your client
never fires. If you see `Not Found` warnings from the SDK, this is a likely cause.

The [Unleash Edge](https://github.com/Unleash/unleash-edge) repository has the same split: its
streaming code lives in `crates/enterprise/`, under a commercial license. On the open-source
server with this SDK, the knob we could turn for propagation speed was `refreshInterval`.

## Measured: how fast a flip reaches 100 clients

With the SDK defaults, the last of 100 clients had the new value **15.3 seconds** after the
flip in the median flip, and **16.0 seconds** in the worst of 30. Shorter intervals move the
whole distribution down with them:

| Interval       | Flips | Samples | Per-client p50 |     p95 |     p99 |     max | Last client per flip, p50 |     p95 |     max |
| -------------- | ----: | ------: | -------------: | ------: | ------: | ------: | ------------------------: | ------: | ------: |
| 15 s (default) |    30 |   3,000 |         7.94 s | 14.84 s | 15.43 s | 16.02 s |                   15.32 s | 15.95 s | 16.02 s |
| 5 s            |    40 |   4,000 |         3.06 s |  5.31 s |  5.66 s |  5.98 s |                    5.45 s |  5.87 s |  5.98 s |
| 1 s            |    60 |   6,000 |         1.05 s |  1.69 s |  1.89 s |  2.01 s |                    1.62 s |  1.96 s |  2.01 s |

No client missed a flip in any polling run, and no poll failed.

```chart
{"type":"dots","title":"Time until the last of 100 clients had the new value, per flip","unit":"s","caption":"Unleash 8.4.0 OSS, unleash-client 6.12.2, 100 Node processes on one droplet. Each dot is one flip: 30 flips at 15 s, 40 at 5 s, 60 at 1 s. Measured from the admin API call.","series":[{"name":"15 s interval (default)","samples":[16.02,15.36,15.09,15.26,15.73,15,15.36,15.8,15.25,15.22,15.25,15.31,15.61,15.37,15.04,15.37,15.32,15.15,15.33,15.66,15.23,14.99,15.29,15.53,15.51,15.95,15.05,15.42,15.45,15.03]},{"name":"5 s interval","samples":[5.26,5.88,5.37,5.35,5.72,5.42,5.28,5.42,5.45,5.51,5.31,5.76,5.87,5.98,5.72,5.84,5.67,5.22,5.62,5.66,5.81,5.52,5.01,5.14,5.42,5.86,5.31,5.3,5.48,5,5.47,5.11,4.99,5.23,5.34,5.58,5.76,5.24,5.61,5.57]},{"name":"1 s interval","samples":[1.75,1.79,1.36,1.67,1.69,2.01,1.57,1.47,1.29,1.72,1.45,1.09,1.4,1.73,1.66,1.43,1.15,1.17,1.71,1.89,1.31,1.4,1.79,1.94,1.62,1.06,1.64,1.8,1.65,1.1,1.69,1.17,1.71,1.4,1.63,1.37,1.56,1.31,1.74,1.63,1.96,2.01,1.22,1.65,1.56,1.85,1.24,1.69,1.2,1.51,1.09,1.26,1.98,1.69,1.14,1.74,1.64,1.83,1.61,1.4]}]}
```

The shape is what polling predicts. A flip lands at a random point in each client's poll
cycle, so the wait for the next poll is spread roughly evenly between zero and one interval,
and the median client waits about half an interval. Add the server delay below and the
slowest client per flip lands close to one full interval plus a fraction of a second, because
with 100 clients some client has almost always just polled when the flip lands.

```chart
{
  "type": "interval",
  "title": "Per-client lag: p50, p95, p99 and max",
  "unit": "s",
  "caption": "Every client for every flip: 3,000 samples at 15 s, 4,000 at 5 s, 6,000 at 1 s. Unleash 8.4.0 OSS, unleash-client 6.12.2, 100 Node processes on one droplet.",
  "source": { "label": "Benchmark repository", "url": "https://github.com/The-DevOps-Daily/unleash-flag-propagation" },
  "rows": [
    { "label": "15 s (default)", "n": 3000, "p50": 7.94, "p95": 14.84, "p99": 15.43, "max": 16.02 },
    { "label": "5 s", "n": 4000, "p50": 3.06, "p95": 5.31, "p99": 5.66, "max": 5.98 },
    { "label": "1 s", "n": 6000, "p50": 1.05, "p95": 1.69, "p99": 1.89, "max": 2.01 }
  ]
}
```

On top of the interval sits the server's own delay. The probe that polled the raw API every
50 ms saw the change a median of **0.52 to 0.66 seconds** after the admin call in the three
polling runs, and never later than **1.09 seconds**. The probe timestamps a change after its
own response arrives, so this is an estimate, and in 58 of 130 flips some SDK client logged
the new value a little before the probe did. It matches the server source: Unleash
recomputes the revision id behind its client API on a 1-second schedule, so a change can wait
up to about a second before a poll sees it. At a 1 s interval this delay is most of the lag;
at 15 s it is noise.

### What the shorter interval costs

Each client sends one request per interval, so 100 clients send 100 / interval requests per
second, changed or not. When nothing changed, the SDK sends the last ETag and the server
answers 304 with no body. We measured:

| Interval          | SDK requests per second (100 clients) | Unleash container CPU, average |
| ----------------- | ------------------------------------: | -----------------------------: |
| none (no clients) |                                     0 |               1.9% of one core |
| 15 s              |                                   6.7 |                           9.9% |
| 5 s               |                                    20 |                          11.2% |
| 1 s               |                                  99.2 |                          28.2% |

CPU is the `docker stats` figure for the Unleash container, sampled about every 7 seconds
between the first and the last flip of each run, so read it as a rough guide. During those
runs the probe also sent about 20 requests per second without an ETag (a full response each
time), so part of the jump from the no-clients row is the probe. The step from 15 s to 1 s,
with the probe constant, is the clearer signal: about 93 more requests per second coincided with about 18 percentage
points more CPU of one core (the 1 s run also flipped the flag more often, so it sent more full
responses). The no-clients row is 24 samples taken after all runs.

For one small flag, 100 requests per second was not a problem for a 4 vCPU droplet. It scales
with your fleet, though: 1,000 pods at 1 s is 1,000 requests per second to a service that
otherwise sees almost no traffic. Unleash 8.4.0 also applies a rate limit to `/api/client`
(`SDK_API_RATE_LIMIT_PER_MINUTE`, default 20,000 requests a minute, about 333 a second). We
stayed far under it and did not test how it counts requests or what clients do above it.

## Measured: what running clients do when the server dies

We started 100 clients at the default 15 s interval, turned the flag on, waited until every
client had it, and then killed the Unleash container (`docker compose kill unleash`) for ten
minutes. We ran it twice: once with the clients talking to Unleash directly, so a dead server
means a refused connection, and once through nginx, so a dead server means `502 Bad Gateway`,
which is what a reverse proxy answers when its backend is gone. When `/health` answered
again, we flipped the flag off at once and timed how long each client took to see it.

|                                               | Direct (connection refused) | Through nginx (502) |
| --------------------------------------------- | --------------------------: | ------------------: |
| Server down                                   |                     608.5 s |             610.0 s |
| Clients serving the flag as `on` when it died |                  100 of 100 |          100 of 100 |
| Clients that got new data or changed value    |                           0 |                   0 |
| Poll outcomes per client during the outage    |                    33 or 34 |                   8 |
| Longest gap between poll outcomes, p50        |         18.0 s (max 19.0 s) |             123.1 s |
| First flip after recovery, per-client p50     |                      5.30 s |             82.64 s |
| p95                                           |                     15.15 s |             88.31 s |
| max                                           |                     15.54 s |             89.07 s |

The good news first: **running clients do not care that the server is gone.** All 100 had the
flag on when Unleash died, and none of them received new flag data or logged a value change
during the ten minutes, in both setups. We did not call `isEnabled` on a timer during the outage; the client logged a value whenever
its flag data changed, and it never did. The SDK keeps the flag definitions in memory,
evaluates from that copy, and replaces it only when a poll succeeds, so for a flag like ours
(100% rollout, no constraints) unchanged data means unchanged answers. Your logs fill up (3,332 `ECONNREFUSED`
errors across the direct run, plus 48 "Socket keep alive error" warnings while the server was
restarting), but the values stay put.

The surprise is the recovery. With a refused connection, the first flip after the server came
back reached every client in about one interval (at most 15.54 s), just like a normal flip. Through nginx, the
same flip took **74.5 to 89.1 seconds** (median 82.6 s). The reason is in the SDK's polling
code: it backs off only on HTTP status codes (404, 429, 500, 502, 503, 504), adding one interval to the wait for
each failure in a row, up to 10. A connection error is not a status code, so it does not count.

```chart
{
  "type": "line",
  "title": "Seconds between poll attempts while Unleash was down (one client)",
  "unit": "s",
  "caption": "Client 1 of 100, 15 s interval, 10-minute outage. Every client showed the same pattern. Behind nginx each 502 adds one interval to the wait; a refused connection does not.",
  "x": ["1", "2", "3", "4", "5", "6", "7"],
  "series": [
    { "name": "through nginx (502)", "data": [33.0, 48.0, 63.0, 78.1, 93.0, 108.1, 123.1] },
    { "name": "direct (connection refused)", "data": [18.0, 18.0, 18.0, 18.0, 18.0, 18.0, 18.0] }
  ]
}
```

In both cases we tested, each failed poll also took about 3 seconds before the SDK reported it, because its HTTP client retries a refused connection or a 5xx
response up to twice, waiting 1 s and then 2 s. That is why the direct client polled
every 18 s instead of every 15 s, and why the backoff steps are 33, 48, 63 s and so on.

```diagram
{
  "type": "sequence",
  "title": "One failed poll behind nginx while Unleash is down (15 s interval)",
  "actors": [
    { "id": "sdk", "label": "Node SDK client" },
    { "id": "nginx", "label": "nginx", "sub": "Unleash killed" }
  ],
  "messages": [
    { "from": "sdk", "to": "nginx", "label": "GET /api/client/features" },
    { "from": "nginx", "to": "sdk", "label": "502 Bad Gateway", "kind": "error" },
    { "from": "sdk", "to": "nginx", "label": "Same request again", "kind": "retry", "duration": "after 1 s" },
    { "from": "nginx", "to": "sdk", "label": "502 Bad Gateway", "kind": "error" },
    { "from": "sdk", "to": "nginx", "label": "Same request again", "kind": "retry", "duration": "after 2 s" },
    { "from": "nginx", "to": "sdk", "label": "502 Bad Gateway", "kind": "error" },
    { "from": "sdk", "to": "sdk", "label": "Back off one more interval per failure in a row", "duration": "gaps 33, 48, 63 s" }
  ]
}
```

After ten minutes behind nginx, every client had failed 8 times in a row, so its next poll was
135 s after its last failure. The backoff also unwinds slowly: each successful poll removes
only one step, so the poll after the first success came **120 s** later, for all 100 clients.
By the SDK's arithmetic it then takes seven more successful polls, 525 seconds of gaps
(120 + 105 + 90 + 75 + 60 + 45 + 30), to get back to polling every 15 s. We measured the
first of those steps; the rest follow from the code. During that time, a flag flip, including
the kill switch you are flipping because of the incident, can reach your clients minutes late.

The 15 s pair ran once each, so each column is 100 clients and one recovery flip. To check
that the pattern repeats, we ran a shorter version three times per setup: a 1 s interval and
a 60-second outage (69 to 72 seconds of actual downtime, including the restart).

| Run | Setup       | Changed during outage | Longest gap between poll outcomes, p50 | Recovery flip, per-client p50 |    max |
| --- | ----------- | --------------------: | -------------------------------------: | ----------------------------: | -----: |
| 1   | direct      |              0 of 100 |                                 4.04 s |                        1.60 s | 2.18 s |
| 2   | direct      |              0 of 100 |                                 4.04 s |                        1.33 s | 1.69 s |
| 3   | direct      |              0 of 100 |                                 4.02 s |                        1.29 s | 1.62 s |
| 1   | nginx (502) |              0 of 100 |                                12.03 s |                        8.95 s | 9.48 s |
| 2   | nginx (502) |              0 of 100 |                                11.02 s |                        1.28 s | 8.00 s |
| 3   | nginx (502) |              0 of 100 |                                11.02 s |                        8.06 s | 8.50 s |

Same result six times: no client got new data or changed value during the outage, the direct
clients picked up the recovery flip within about two intervals, and the flip behind nginx
took **8.0 to 9.5 seconds** to reach the last client, eight to nine and a half times the
interval you configured. These outages were shorter than the 15 s ones, so the two sizes are
not a clean comparison of intervals; what carries over is that the backoff is counted in
intervals. (In run 2 behind nginx,
most clients got a successful response right after the restart, from the retries of a poll
that had started just before it, so the median was low,
but the slowest client still took 8.0 s.)

### What to do about it

- If a proxy or ingress sits in front of Unleash, the backoff is part of your recovery time.
  Know the number: at the default interval, after a ten-minute outage, the first flip took
  75 to 89 seconds to arrive. The backoff is counted in intervals, so a shorter interval
  shortens it too: at 1 s, the same pattern cost 8 to 9.5 seconds.
- Do not plan on a kill switch reaching clients quickly right after an Unleash outage. If the
  kill switch matters during incidents, give it a second path (an environment variable or a
  config map your service re-reads) that does not depend on the flag server being healthy.
- Track the time since each client's last successful poll (the SDK emits `changed` or
  `unchanged` for every successful one) and alert when it grows past a few intervals (a bootstrap file also emits `changed` once at
  start). The `warn` and `error` events also fire for other reasons, such as a failed backup
  write, so they are a noisy signal on their own.

## Measured: starting a client while the server is down

Running clients are fine. The risk is a client that **starts** while Unleash is down: a pod
rescheduled during the outage, a deploy, an autoscaler adding capacity because the incident
made things slow. We started a fresh SDK process 20 times for each case below, with the live
flag set to `on`, and recorded what `isEnabled` returned and what `await startUnleash()` did.
The server-down cases ran interleaved, one of each in turn, so they shared the same conditions.

| Server | Backup file  | Bootstrap file                            | Value served after 1 s (20 starts) | `await startUnleash()`          |
| ------ | ------------ | ----------------------------------------- | ---------------------------------- | ------------------------------- |
| up     | none         | none                                      | `on` x20                           | resolved, p50 38 ms             |
| down   | none         | none                                      | `off` x20 (the default fallback)   | **threw** after 3.0 s, 20 of 20 |
| down   | none         | none, fallback `true` passed              | `on` x20                           | **threw** after 3.0 s, 20 of 20 |
| down   | `on`         | none                                      | `on` x20                           | **threw** after 3.0 s, 20 of 20 |
| down   | none         | `on`                                      | `on` x20                           | resolved, p50 29 ms             |
| down   | `on` (fresh) | `off` (stale), default settings           | `off` x20                          | resolved, p50 30 ms             |
| down   | `on` (fresh) | `off` (stale), `bootstrapOverride: false` | `on` x18, `off` x2                 | threw x18, resolved x2          |

Five things in that table are worth knowing before your next outage:

1. **`await startUnleash()` throws when the server refuses connections, even if the client
   has good values.** It waits for the `synchronized` event with Node's `events.once()`,
   which rejects as soon as the SDK emits `error`. The first poll fails after about 3 seconds
   of retries, and the promise rejects with `ECONNREFUSED`. If your service awaits it at startup without a
   `try`, the process dies on the unhandled rejection, and under a restart policy it keeps
   dying for as long as Unleash is down, even with a good backup file on disk. Our own
   cold-start script crashed exactly this way on an earlier attempt (the log is in the repo).
   A bootstrap file avoids this because loading it emits `synchronized`; a backup file does
   not. We tested only refused connections here. Behind a proxy that answers 502, the SDK
   emits `warn` instead of `error` for a failed poll, so by its source `startUnleash()` would
   keep waiting instead of throwing. Either way, do not put it on your startup path without a
   timeout.
2. **A flag read right after `initialize()` returns the fallback.** In all 140 starts,
   including the 20 with the server up, an `isEnabled` call made immediately after starting
   the SDK returned the fallback. The SDK loads everything asynchronously, so code that reads
   a flag at module load time gets the fallback even on a healthy day. With the server up,
   the SDK was ready after a median of 38 ms.
3. **The default backup location does not survive a new container.** The SDK writes its
   backup to `os.tmpdir()` (`/tmp` in most images), and a rescheduled pod or a recreated
   container starts with the image's `/tmp`, which holds no backup. Point `backupPath` at a volume. The SDK also does not create the directory: with a
   missing `backupPath` it logged one `ENOENT` error and kept no backup at all.
4. **A bootstrap file beats a newer backup by default.** With the default
   `bootstrapOverride: true`, the stale bootstrap won 20 times out of 20. A bootstrap file baked
   into an image is as old as the image.
5. **`bootstrapOverride: false` is a race.** The SDK reads the backup and the bootstrap file
   at the same time and keeps whichever sets it ready first. The backup won 18 times out of 20;
   twice the stale bootstrap won and stayed for the whole 10 seconds. If you ship both files,
   choose one in your own code before you start the SDK (the code below does that).

## The safe-defaults pattern

The fallback is the value your code runs with when the SDK knows nothing about the flag. That
happens more often than it sounds: before the first fetch, after a restart during an outage
with no backup file, and when the flag is missing from the server's response. So pick it per flag, on
purpose, and keep the choices in one place.

```javascript
// flags.js: one place that says what each flag means when Unleash cannot answer
import { mkdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { initialize } from 'unleash-client';

// The safe value is the one you would want with Unleash down for an hour.
const SAFE = {
  'new-checkout': false, // new code path: off until we hear otherwise
  'recommendations-enabled': true, // on today: keep it on
  'kill-switch-pdf-export': false, // a kill switch: false means "not killed"
};

const APP = 'checkout';
// The default is os.tmpdir(), which is empty in a new container. Use a volume,
// and create the directory: the SDK does not.
const BACKUP_DIR = '/var/lib/checkout/unleash';
try {
  mkdirSync(BACKUP_DIR, { recursive: true });
} catch (err) {
  console.error('unleash: no backup dir, running without one:', err.message);
}

// A backup counts only if it parses and holds flags. A half-written or empty
// file must not stop us from using the bootstrap file.
function hasUsableBackup() {
  try {
    const data = JSON.parse(readFileSync(`${BACKUP_DIR}/unleash-backup-${APP}.json`, 'utf8'));
    return Array.isArray(data.features) && data.features.length > 0;
  } catch {
    return false;
  }
}

export const unleash = initialize({
  appName: APP,
  url: process.env.UNLEASH_URL,
  customHeaders: { Authorization: process.env.UNLEASH_API_TOKEN },
  backupPath: BACKUP_DIR,
  // A snapshot of /api/client/features baked into the image, used only when there is
  // no usable backup. Choosing here avoids the bootstrap-vs-backup race.
  ...(hasUsableBackup() ? {} : { bootstrap: { filePath: '/app/unleash-bootstrap.json' } }),
});

// 'ready' fires for fetched, backed-up or bootstrapped values. Unlike startUnleash(),
// this never rejects and never waits forever.
const ready = new Promise((resolve) => unleash.once('ready', resolve));
export const flagsReady = (ms = 2000) => Promise.race([ready, sleep(ms)]);

// Every successful poll emits 'changed' or 'unchanged'. Export the age of the last
// one as a metric and alert when it grows past a few intervals.
export let lastRefresh = Date.now(); // a bootstrap file also emits 'changed', once, at start
for (const ev of ['changed', 'unchanged']) unleash.on(ev, () => (lastRefresh = Date.now()));
unleash.on('warn', (msg) => console.warn('unleash:', msg));
unleash.on('error', (err) => console.error('unleash:', err.message));

export function isOn(name, context) {
  if (!Object.hasOwn(SAFE, name)) throw new Error(`unknown flag ${name}: add it to SAFE first`);
  return unleash.isEnabled(name, context, SAFE[name]);
}
```

Then, at startup, wait a bounded time for real values before taking traffic, and never read
flags at module load time:

```javascript
// server.js
import { flagsReady, isOn } from './flags.js';

await flagsReady(); // at most 2 s, then serve with backup, bootstrap or SAFE values
app.post('/checkout', (req, res) => {
  const flow = isOn('new-checkout', { userId: req.user.id }) ? newCheckout : oldCheckout;
  return flow(req, res);
});
```

Three rules sit behind that code:

- **Write the fallback down for every flag.** `isEnabled(name, context, fallback)` uses the
  fallback only when the SDK does not know the flag at all: before the first load, after a
  restart with nothing on disk, or when the flag is missing from the server's response. A
  disabled flag still returns `false`. So the fallback is your behaviour during the worst minutes, and it should be
  a decision, not the library default.
- **Name kill switches so that the fallback is the normal state.** `kill-switch-pdf-export`
  with a fallback of `false` means "keep working" when Unleash cannot answer. A flag called
  `pdf-export-enabled` with the default fallback turns the feature off on every cold start
  with nothing on disk during an outage.
- **Give pods something on disk.** A bootstrap file baked into the image covers the first
  start; a backup on a volume covers restarts. Without either, every pod that starts during
  an outage runs on fallbacks alone.

We ran the SDK behaviour behind this code, not this exact file; treat it as a pattern to adapt.

## What we could not conclude

- **No network between clients and server.** All 100 processes and Unleash shared one
  droplet and talked over loopback, with negligible latency, no packet loss and no DNS. On a
  real network the propagation numbers grow by the network time of a poll, which is small next
  to a 15 s interval. A server
  that hangs instead of refusing or answering 502 (a blackholed route, a stuck load balancer)
  is a different failure we did not test: the SDK's request timeout is 10 s and each failed
  poll is retried up to twice.
- **Processes, not pods.** We did not run Kubernetes. "A pod restarted during the outage" is
  modelled as a new process with an empty backup directory, which is what a container with no
  volume gets.
- **One SDK, metrics off.** Only the Node SDK, `unleash-client` 6.12.2, with usage metrics
  turned off, so the request counts leave out metrics traffic. The Go, Java, Python and other
  SDKs have their own backoff and backup code; do not assume they behave the same.
- **One small flag, one server.** A payload with thousands of flags, several Unleash replicas
  behind a load balancer, or Unleash Edge in front would all change the server side. We
  measured none of them.
- **No Enterprise features, no delta polling.** We could not test streaming against a server
  that supports it, so we cannot say how fast it is. The SDK also has a delta polling format,
  which we did not test.
- **Outage evaluation is inferred from data changes.** During outages the clients logged
  every poll outcome and every change to their flag data, and nothing changed; they did not
  call `isEnabled` on a timer. The SDK source shows evaluation reads only that data.
- **Sample sizes.** The 15 s outage runs ran once per setup (100 clients, one recovery flip
  each). The 1 s outage runs ran three times per setup. Polling propagation runs had 30 to 60
  flips each, the streaming run 10. The CPU figures are `docker stats` samples about every
  7 seconds, not a profile.

## Run it yourself

Every measurement above came from the scripts in the demo repo, and the raw logs of every
run (every poll outcome and every value change of every client) are in its `results/` folder.

```github
https://github.com/The-DevOps-Daily/unleash-flag-propagation
```

```bash
git clone https://github.com/The-DevOps-Daily/unleash-flag-propagation
cd unleash-flag-propagation
SSH_KEY_ID=<your DigitalOcean key id> scripts/00-provision.sh
scripts/05-prove-closed.sh && scripts/10-push.sh
. scripts/lib.sh
ssh_to bash /root/lab/remote/20-setup.sh
ssh_to bash /root/lab/remote/60-suite.sh   # about 2 hours
ssh_to bash /root/lab/remote/70-extras.sh  # streaming endpoint check, idle CPU baseline
scripts/80-pull.sh && node src/summarize.mjs
scripts/90-destroy.sh
```

The whole lab, trial and failed runs included, ran on one `s-4vcpu-8gb` droplet for 2 hours 13
minutes, about $0.16 at its hourly rate. The scripts set up a DigitalOcean firewall and `ufw`
before anything is installed, bind Unleash and nginx to `127.0.0.1`, keep Postgres inside the
Compose network, and generate fresh random API tokens into a `.env` file on the droplet.

## Summary

- **There is no push on open source.** In our runs, a flip took about one `refreshInterval`
  plus up to a second of server delay to reach the last client. Pick the interval from how long you can wait for a kill switch, then
  multiply your pod count by 1 / interval to see the request rate you are signing up for.
- **Running clients are the strong part.** None of them lost or changed its flag data in any
  outage we caused, ten minutes included.
- **Recovery is slower than it looks behind a proxy.** Each 502 in a row adds an interval to
  the wait, up to 11 intervals in total, and it unwinds one step per successful poll.
- **Startup is the weak part.** Do not `await startUnleash()` without handling the rejection,
  never read flags at module load, put the backup on a volume and create its directory, and
  pick bootstrap or backup in your own code instead of relying on `bootstrapOverride`.
- **Decide every fallback on purpose.** It is the value your service runs with in the worst
  minutes of an outage.

Feature flags pair well with gradual rollouts; if you are choosing a rollout strategy, see the
[blue-green vs canary comparison](/comparisons/blue-green-vs-canary-deployments). For another
look at what keeps working when a control plane goes away, see [what kept working when we took
down our mesh VPN control plane](/posts/mesh-vpn-control-plane-outage-what-keeps-working).
