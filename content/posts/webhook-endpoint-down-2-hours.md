---
title: 'Your Webhook Endpoint Was Down for 2 Hours: Svix vs DIY, Measured'
excerpt: 'We took a webhook receiver offline for two hours and sent the same 780 events through the open-source Svix server and three do-it-yourself senders. The two with short retry windows gave up on every event sent during the outage. Here is what each sender delivered, how long the backlog took, what order it came in, and what one Recover call changed.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-14'
publishedAt: '2027-01-14T07:07:00Z'
updatedAt: '2027-01-14T07:07:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Webhooks
  - Svix
  - BullMQ
  - Reliability
  - Retries
sponsorCampaign: 'svix'
coverArt: blueprint
---

We took a webhook receiver offline for two hours and sent the same 780 events, one every 10 seconds, through five senders at once: the open-source Svix server twice (once left alone, once with a Recover call when the receiver came back), a hand-written retry loop, and BullMQ with two retry configs. Then we waited until every sender had delivered or given up.

The two senders with short retry windows, 7 and 3 seconds, gave up on every event sent during the outage, 720 of 720. Svix delivered all of them with no retry code on our side. A BullMQ queue tuned to keep retrying for over 4 hours also delivered all of them and finished the backlog sooner than Svix's default schedule, at the cost of 70% more delivery attempts. With one Recover call, the API behind a button in Svix's App Portal, three quarters of the backlog was in within five minutes of the receiver coming back. None of the three senders that delivered the backlog kept it in order.

Our opinion: the number that decides whether webhooks get through an outage is the retry window, and a short one is easy to ship without noticing. If you send webhooks to customers, use a sender whose window is measured in hours or days, and make sure the backlog can be replayed the moment the endpoint is back. Svix comes with both. You can build the same with a queue, but you choose the numbers and build the replay and the delivery history yourself.

Svix sponsors DevOps Daily and paid for this post. We measured the open-source Svix server, `svix/svix-server:v1.107.1`, with its default settings, not Svix Cloud, and we did not use a Svix account. Its default retry schedule is the one the [Svix retry docs](https://docs.svix.com/retries) give for Svix Cloud. Every number below comes from one run on 30 December 2026, and the raw logs are in the repo:

```github
The-DevOps-Daily/webhook-outage-demo
```

## Key numbers

| Sender | Outage events not delivered (of 720) | Backlog delivered within 5 min of recovery | Last backlog event, min after recovery | Duplicates |
| --- | --: | --: | --: | --: |
| Svix, default schedule | 0 | 7% | 140 | 0 |
| Svix + Recover | 0 | 76% | 135 | 44 |
| Retry loop, 4 tries in 7 s | 720 | 0% | - | 0 |
| BullMQ, docs example | 720 | 0% | - | 0 |
| BullMQ, tuned for hours | 0 | 19% | 64 | 0 |

## How we ran it

One small droplet (2 vCPU, 4 GB) ran everything: the receiver, the open-source Svix server with Postgres and Redis, and the DIY senders. A script sent one event every 10 seconds for 130 minutes, 780 events in all, and handed each event to all five senders at the same moment.

```diagram
{
  "type": "graph",
  "layout": "auto",
  "nodes": [
    { "id": "run", "label": "run.js", "sub": "1 event / 10 s", "icon": "gear", "tone": "slate" },
    { "id": "svix", "label": "Svix server", "sub": "v1.107.1, default schedule", "icon": "server", "tone": "violet" },
    { "id": "loop", "label": "Retry loop", "sub": "4 tries in 7 s", "icon": "activity", "tone": "amber" },
    { "id": "docs", "label": "BullMQ docs example", "sub": "3 attempts, 1 s exp.", "icon": "queue", "tone": "amber" },
    { "id": "tuned", "label": "BullMQ tuned", "sub": "10 attempts, 30 s exp.", "icon": "queue", "tone": "amber" },
    { "id": "rx", "label": "Receiver", "sub": "offline 120 min", "icon": "box", "tone": "red", "status": "down" }
  ],
  "edges": [
    ["run", "svix"], ["run", "loop"], ["run", "docs"], ["run", "tuned"],
    ["svix", "rx", "/svix, /svix-recover"], ["loop", "rx", "/diy-loop"], ["docs", "rx", "/bullmq-docs"], ["tuned", "rx", "/bullmq-tuned"]
  ]
}
```

The receiver answered 200 to everything while it was up. Five minutes in, it closed its listening socket and dropped open connections, so connections were refused, the same thing a crashed process or a stopped container gives you. The DIY senders logged `ECONNREFUSED`; Svix logged each attempt as failed with no HTTP status. It reopened 120 minutes later. Then the script waited until every sender had delivered or given up on every event.

The five senders:

- Svix, default schedule: the open-source Svix server, `svix/svix-server:v1.107.1`, with its default retry schedule and timeout. One Svix message per event, with two endpoints subscribed to it.
- Svix + Recover: the second endpoint. One minute after the receiver came back, the script called `endpoint.recover` for it, the API behind the App Portal's "Recover Failed Messages" button. Nothing else differs.
- DIY retry loop: in-process, 4 tries with 1, 2 and 4 seconds between them, then the event is dropped.
- BullMQ, docs example: a Redis-backed queue with the retry settings from the [BullMQ retry guide](https://docs.bullmq.io/guide/retrying-failing-jobs): 3 attempts, exponential backoff from 1 second.
- BullMQ, tuned: the same queue with 10 attempts and exponential backoff from 30 seconds, which keeps retrying for about 4.3 hours. This is the DIY sender built by someone who planned for long outages.

The receiver logged every request it got, and the analysis counts the first delivery of each event per sender. For Svix we also pulled Svix's own attempt log through its API. All timestamps come from one clock on one machine.

## What each sender delivered over time

The chart shows each sender's delivered events, counted at the receiver, against minutes since the outage began. Everything is flat for two hours, because nothing can arrive while the port is closed. What happens after minute 120 is where the senders differ.

```chart
{
  "type": "line",
  "title": "Events delivered over time, 780 sent per sender",
  "x": [
    "0",
    "5",
    "10",
    "15",
    "20",
    "25",
    "30",
    "35",
    "40",
    "45",
    "50",
    "55",
    "60",
    "65",
    "70",
    "75",
    "80",
    "85",
    "90",
    "95",
    "100",
    "105",
    "110",
    "115",
    "120",
    "125",
    "130",
    "135",
    "140",
    "145",
    "150",
    "155",
    "160",
    "165",
    "170",
    "175",
    "180",
    "185",
    "190",
    "195",
    "200",
    "205",
    "210",
    "215",
    "220",
    "225",
    "230",
    "235",
    "240",
    "245",
    "250",
    "255",
    "260",
    "261"
  ],
  "series": [
    {
      "name": "Svix, default schedule",
      "data": [
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        113,
        149,
        184,
        210,
        253,
        281,
        302,
        320,
        343,
        366,
        385,
        416,
        444,
        480,
        514,
        550,
        584,
        610,
        641,
        657,
        679,
        705,
        726,
        745,
        759,
        769,
        774,
        779,
        780
      ],
      "color": "#7c3aed"
    },
    {
      "name": "Svix + Recover",
      "data": [
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        604,
        632,
        659,
        691,
        718,
        735,
        739,
        740,
        743,
        747,
        750,
        750,
        754,
        758,
        761,
        763,
        767,
        771,
        773,
        775,
        776,
        778,
        778,
        779,
        779,
        779,
        779,
        780,
        780
      ],
      "color": "#a78bfa"
    },
    {
      "name": "BullMQ, tuned",
      "data": [
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        195,
        288,
        378,
        444,
        504,
        564,
        606,
        636,
        666,
        696,
        726,
        756,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780,
        780
      ],
      "color": "#0ea5e9"
    },
    {
      "name": "Retry loop",
      "data": [
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60
      ],
      "color": "#f59e0b",
      "dash": "6 5"
    },
    {
      "name": "BullMQ, docs example",
      "data": [
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        30,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60,
        60
      ],
      "color": "#ef4444",
      "dash": "2 4"
    }
  ],
  "annotations": [
    {
      "x": "0",
      "label": "Receiver goes offline"
    },
    {
      "x": "120",
      "label": "Receiver back"
    }
  ],
  "caption": "Minutes since the receiver went offline. Recover was called at minute 121. The retry loop and the BullMQ docs config stop at 60: the 30 events before the outage and the 30 after it.",
  "summary": "Svix and the tuned BullMQ queue delivered all 780 events; the retry loop and the BullMQ docs config delivered 60 and gave up on the 720 sent during the outage.",
  "method": "One event every 10 s for 130 min to all five senders, receiver offline from minute 0 to 120, one run on 30 December 2026. Counts the first delivery of each event, from the receiver's log.",
  "source": {
    "label": "webhook-outage-demo results",
    "url": "https://github.com/The-DevOps-Daily/webhook-outage-demo/tree/main/results/run-2026-12-30"
  }
}
```

The retry loop and the BullMQ docs config never moved past 60 events: the 30 sent before the outage and the 30 sent after it. Each event in between was given up within seconds of being sent, after 4 and 3 failed tries. Their logs show 720 given-up events each, so this is the sender stopping, not a counting error.

The two are not equally final. The loop keeps its retries in memory, so those 720 events are gone. BullMQ keeps exhausted jobs in its failed set unless you configure it to remove them, so someone who notices could still retry them by hand with `queue.retryJobs()`. In the tables, "not delivered" means not delivered by the sender on its own.

The other three got every event through, two without help and Svix + Recover with one call. They differ in how fast, and the reason is the shape of their retry schedules.

## Why the retry loop and the BullMQ example gave up

A sender gives up on an event when its last retry happens while the receiver is still down. So what matters is the time between an event's first attempt and its last, the retry window:

| Sender | Retry window | Where the number comes from |
| --- | --: | --- |
| Retry loop | 7 s | 1 + 2 + 4 s between 4 tries |
| BullMQ, docs example | 3 s | 1 + 2 s between 3 attempts |
| BullMQ, tuned | 4.3 h | 30 s doubling, 10 attempts |
| Svix, default schedule | about 27.6 h | 5 s, 5 min, 30 min, 2 h, 5 h, 10 h, 10 h, before jitter |

These are computed from each sender's settings, not measured. The BullMQ settings are the basic example from the [BullMQ retry guide](https://docs.bullmq.io/guide/retrying-failing-jobs), a generic job example, not advice for webhooks. They suit a job that fails because of a hiccup. A webhook's receiver belongs to someone else and can be down for hours.

With a window of a few seconds, an outage longer than a deploy means events are not delivered. A retry loop inside the web process has a second problem we did not need to test: a deploy or crash during the outage drops every retry still waiting in memory.

The tuned BullMQ queue survived this outage, but its window of 4 hours 15 minutes sets its limit. By the same arithmetic, a 5-hour outage would exhaust the events from roughly its first 45 minutes, because their last attempt would come before the receiver returned. Svix's nominal window is about 27.6 hours; with up to 20% jitter on each wait, the real span varies by hours either way, so count on most of a day rather than an exact figure.

## Svix's schedule, as it played out

The first four retries, the ones this run reached, matched the documented schedule plus jitter. We measured the gap before each retry on the endpoint we left alone:

| Retry | Docs | Measured min | p50 | Max | Messages |
| --: | --: | --: | --: | --: | --: |
| 1 | 5 s | 4.1 s | 5.6 s | 6.6 s | 720 |
| 2 | 5 min | 4.0 min | 5.1 min | 6.0 min | 720 |
| 3 | 30 min | 24.0 min | 29.8 min | 36.0 min | 690 |
| 4 | 2 h | 96.1 min | 119.8 min | 144.0 min | 510 |

The open-source worker adds up to 20% jitter to each wait, which matches the spread; the gaps also include a little scheduling time. Fewer messages reach each later retry because they succeeded at the one before. No message needed a fifth, so the 5-hour and 10-hour steps were not exercised.

That schedule explains the slow catch-up. Event 91 was sent 10 minutes into the outage. Its attempts came at minutes 10.0, 10.1, 15.4 and 44.8, all failed, and the next was due about 2 hours later. The receiver was back at minute 120, but event 91 arrived at minute 178, 58 minutes later. Half of the backlog arrived more than an hour after the receiver was back and the last of it after 140 minutes; 9 events waited more than 3 hours in total.

The tuned BullMQ queue finished in 64 minutes, because by then its gaps were shorter: the events it delivered after the outage succeeded after gaps of 30 seconds to 64 minutes, most of them 16 to 64 minutes. Afterwards we calculated each event's expected delivery from its creation time, the moment the receiver came back and the backoff formula. 743 of the 750 events sent from the outage onward arrived within 0.6 seconds of that. The other 7 had a retry due 3 to 5 milliseconds before the receiver came back; a little processing delay pushed it past that moment, so they arrived one retry earlier than calculated.

The quicker catch-up cost more traffic. The tuned queue made 5,799 delivery attempts against 3,420 for Svix's default schedule, about 70% more, and its busiest minute after the receiver returned had 45 requests against 26.

Long gaps late in the schedule are a deliberate trade. They keep a dead endpoint from being hit all day, and they are why Svix's window spans most of a day. The cost is a slow catch-up when the endpoint comes back, unless someone tells Svix it is back.

## One Recover call delivered most of the rest in seconds

That is what Recover is for. One minute after the receiver came back, the script called `endpoint.recover` on the second Svix endpoint. The [docs](https://docs.svix.com/retries) describe the App Portal version: your customer picks a date and clicks "Recover Failed Messages". This is an assisted result, a person or a script acting on the endpoint, so read it separately from the three senders left alone.

When the call was made, 19 of the 720 outage events had already arrived through scheduled retries, leaving 701 waiting. The open-source server re-sent 497 of them, all within about 1.7 seconds of the API call returning. Counting the scheduled retries that landed in the same minutes, 76% of the backlog was in within five minutes of the receiver coming back, and the median event arrived one minute after it. The busiest 60 seconds on that endpoint had 565 requests, against 26 for the endpoint left alone.

The recovery was not clean. Of those 497 messages, 44 were sent twice, and the other 204 waiting messages got no manual attempt and arrived later on the normal schedule. That is consistent with how the open-source recovery query pages through results: it sorts failed messages by message ID but moves its cursor by attempt ID, which can skip some messages and select others again. Our logs do not record the query's pages, so we cannot prove that is the cause, and Svix Cloud may implement recovery differently; we did not test it. The duplicates carried the same `svix-id`, so a receiver that deduplicates on it processes each event once.

The burst is worth planning for. A receiver that has just come back from an outage gets most of its backlog at once. Ours answered 565 requests in a minute without trouble; a receiver that went down because it was overloaded might not. Svix Cloud documents a per-endpoint throttle rate for this; the open-source server accepts the setting in its API, but we did not find it used in its dispatch code.

A DIY queue has a similar lever. BullMQ's `queue.promoteJobs()` moves delayed jobs to the waiting list so workers pick them up now, and `queue.retryJobs()` re-queues failed ones. We did not test either, and you would still need to build who can trigger them and when.

## Order: none of the three kept it

Events sent after the receiver came back went straight through, while the backlog waited for its retries, so new events overtook old ones in all three. Inside the backlog, the order was mostly gone too. We took the first delivery of each event sent during the outage, compared every pair, and counted how often the two arrived in the opposite order to how they were created: 52% of pairs for Svix's default schedule, 61% for the tuned BullMQ queue and 20% with Recover. A random order would give about 50%.

That is not a defect of any of them. Each event retries on its own timer, so events that failed at different moments come back at different moments. Svix states that regular endpoints deliver in order on a best-effort basis, and it offers [FIFO endpoints](https://docs.svix.com/advanced-endpoints/fifo-endpoints) for strict ordering, which are not part of the free tier according to its [pricing page](https://www.svix.com/pricing/).

The usual fix belongs in the receiver. Put a timestamp or version in each payload and ignore an event older than what you already stored, or treat the webhook as a notification and fetch the current state from the sender's API. We covered how a sender can shape this in [Webhook Platform System Design](/posts/webhook-platform-system-design).

## What you would have had to build

The tuned BullMQ queue matched Svix on delivery in this test. Getting there took a Redis server, a worker process and a retry config we chose ourselves. The queue still has no attempt history you could show a customer and no Recover for them to press, and alerting when an event is finally given up is yours to wire up. Svix's open-source server gave us the retries, the attempt log behind the numbers in this post and Recover, but it is still a service with Postgres and Redis to run. Svix Cloud removes that and adds the App Portal, so customers can see and replay their own deliveries.

We went through that list for a single sender in [Stop Building Webhook Retries Yourself](/posts/stop-building-webhook-retries-yourself), and for a whole platform in the system design post above. If you are still choosing a service, [Best Webhook Services in 2027](/posts/best-webhook-services-2027) and the [Svix vs Hookdeck comparison](/comparisons/svix-vs-hookdeck) cover the options. You can also try backoff, signatures and redelivery in the browser with the [Webhook Delivery Simulator](/games/webhook-delivery-simulator).

## What we would do

Find your sender's retry window and write it down. If it is shorter than an outage one of your customers could plausibly have, a few hours at least, their events will not survive one.

For webhooks to customers, we would use [Svix](https://go.devops-daily.com/svix) rather than tune a queue. The tuned queue delivered as much as Svix here, but a long window, a per-message attempt history and a Recover that customers can press themselves are what you end up building anyway, and with Svix they are already there. If you build it yourself, give the queue a window of a day, keep an attempt history per event, and build the replay before your first customer outage, not during it.

On the receiving side, answer fast, deduplicate on the message ID, and never assume order. Every sender that delivered the backlog reordered it, and the Recover run sent duplicates.

## What we did not check

- Svix Cloud. We measured the open-source server; Cloud documents the same schedule, but its Recover and throttling may behave differently.
- More than one run. Svix's jitter means its catch-up numbers will differ from run to run. The delivery numbers should hold for the same outage, but one run cannot prove it, and different event timing could let the last few outage events through the short windows.
- Other failures. The receiver was cleanly offline. A receiver that is slow, returns 500s or 429s, or drops packets behaves differently.
- Network distance. Sender and receiver shared one machine.
- BullMQ's `promoteJobs()` as a DIY Recover.
