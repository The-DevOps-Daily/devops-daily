---
title: 'Alert Fatigue, Measured: Which Pages Need a Human'
excerpt: 'We ran kube-prometheus-stack and awesome-prometheus-alerts over four simulated weeks of a Kubernetes cluster with a known answer key. In the held-out weeks one stock set paged 13 times a week, mostly for nothing, and neither paged for a real outage. for: 5m plus burn-rate paging cut that to 2.3 pages, all real, but missed a bad release in one held-out week.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-30'
publishedAt: '2026-12-30T15:00:00Z'
updatedAt: '2026-12-30T15:00:00Z'
readingTime: '17 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Prometheus
  - Alertmanager
  - Kubernetes
  - SRE
  - On-Call
  - Alerting
---

We ran two stock Prometheus rule sets over four simulated weeks of a small Kubernetes cluster,
where we know what really happened at every step. In the three held-out weeks
**awesome-prometheus-alerts** paged 13 times a week, 11 of them at night. 28 of its 40 pages
pointed at nothing anyone had to fix (node reboots on a planned patch night, scrape gaps during
the nightly batch job), and 3 more at a failed CronJob that could wait for office hours.
**kube-prometheus-stack** paged once in four weeks.

Neither set paged for the two outages users felt. A bad checkout release failed up to 84% of
checkout requests over 5 minutes, and a payment dependency failed up to a quarter of them for
37 to 51 minutes. kube-prometheus-stack did not even post them to chat.

Two changes fixed most of that. A minimum `for: 5m` with `keep_firing_for: 10m` did most of the
cutting: on the awesome set it took pages from 13.3 to 4.3 a week. Paging on SLO burn rate,
with the other critical alerts except the disk-full ones sent to chat, took that to 2.3
pages, all on a real incident and
none at night, and paged 5 of the 6 outages in the held-out weeks within 15 to 23 minutes. The sixth one breaks
the claim we wrote down before the first run: in one week the bad release stayed under the
burn-rate threshold, nobody was paged, and the `for: 5m` change kept it out of chat too. We
would still make the switch, and we would add one alert for new releases that burn rate does
not cover.

Every week here is synthetic, built by a seeded simulator, and the post says how. The claim,
the simulator, the scripts and every result file are in the companion repo.

| Held-out weeks, mean per week   | awesome stock | awesome + SLO paging | kube-prometheus-stack stock | kube-prometheus-stack + SLO paging |
| ------------------------------- | ------------- | -------------------- | --------------------------- | ---------------------------------- |
| Pages                           | 13.3          | 2.3                  | 0                           | 1.7                                |
| Pages on a real incident        | 22.5%         | 100%                 | none paged                  | 100%                               |
| Night pages                     | 11.3          | 0                    | 0                           | 0                                  |
| Outages paged (of 6 in 3 weeks) | 0             | 5                    | 0                           | 5                                  |
| Chat messages                   | 59            | 51                   | 44                          | 17.7                               |

## Prerequisites

- To read along: Prometheus alerting rules, `for`, and how Alertmanager routes by label
- To run the lab: Linux on arm64 or amd64, Python 3.11 with numpy and PyYAML, and about 1 GB
  of free space for the work directory (we used a RAM disk)
- Time: one simulated week took 20 to 30 minutes on a Raspberry Pi 4; nothing runs in the cloud

```github
https://github.com/The-DevOps-Daily/alert-fatigue
```

```bash
git clone https://github.com/The-DevOps-Daily/alert-fatigue && cd alert-fatigue
scripts/00_fetch.sh                               # Prometheus 3.17.0, Alertmanager 0.35.1, checksums pinned
scripts/run_seed.sh 1                             # simulate, backfill, evaluate, score one week
python3 scripts/80_summary.py                     # results/summary.md
```

## How we built a week that never happened

Every week in this post is **synthetic**. No production cluster was involved, and that is on
purpose: to say whether a page was worth waking up for, you need to know what really happened,
and real alert history never comes with that answer key. So we wrote a simulator that produces
both the metrics and the answer key from one seed.

The simulated cluster is a small shop: three worker nodes plus a monitoring node, a frontend,
checkout, cart, catalog, a payments API with its database, CoreDNS, and the monitoring stack. It
runs at 30-second steps for nine days (two quiet warm-up days, then the measured Monday to
Sunday). At every step it writes what node-exporter, kube-state-metrics, the kubelet's cAdvisor
and the frontend would expose, with the label sets the kube-prometheus-stack ServiceMonitors
attach. A seed fixes every random choice, so the same seed rebuilds the same week.

The timetable of one week mixes three classes of events. An incident needs a human now, a
ticket needs work in office hours, and noise needs nothing:

| Event                                                                                                                         | Class             | When                       |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------------------------- |
| Bad checkout release: the new pods fail 20-40% of their requests, leak memory and get OOM-killed; rolled back after 35-50 min | incident          | a weekday afternoon        |
| Payment dependency degrades: 15-30% errors and slow checkout for 35-55 min; pods stay healthy and use less CPU                | incident          | Friday or Saturday evening |
| Debug logging fills `/` on one node at 1.5-2.2 GiB/h, then DiskPressure and evictions; fixed the next morning                 | incident          | a weekday                  |
| Patch night: every worker drained and rebooted, one at a time                                                                 | noise             | one night, 03:00           |
| Nightly report CronJob (CPU, iowait, temp files), fails one night and the failed Job stays                                    | noise, one ticket | every night, 02:00         |
| Nightly database dump, about 3 deploys a weekday, one slow image pull, scrape failures                                        | noise             | all week                   |
| Evening peaks: checkout HPA at its maximum, cart against its CPU limit, conntrack above 65%                                   | ticket            | most evenings              |

The full list, with every event's time window and the objects it touched (node, instance, pod,
deployment, job), is written next to the data as `ground-truth.json`. A measured week has
about 215 events, most of them single failed scrapes.

### Real Prometheus, ported state machine

The alert rules are not reimplemented. The pipeline backfills the simulated metrics into a TSDB
with `promtool`, backfills the recording rules the alerts read, starts Prometheus 3.17.0 on
that TSDB, and range-queries every alerting rule expression over the week at the same 30-second
step (all but `InfoInhibitor`, which reads the `ALERTS` series). What a rule's expression returned at each step comes from Prometheus itself.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Simulator", "sub": "seeded week + ground truth", "icon": "gear", "tone": "violet" },
    { "label": "promtool", "sub": "backfill TSDB", "icon": "database", "tone": "slate" },
    { "label": "Prometheus 3.17", "sub": "range-query every rule", "icon": "activity", "tone": "amber" },
    { "label": "for / keep_firing_for", "sub": "ported state machine", "icon": "branch", "tone": "blue" },
    { "label": "Alertmanager logic", "sub": "ported routing, grouping", "icon": "queue", "tone": "blue" },
    { "label": "Scorer", "sub": "every alert vs ground truth", "icon": "check", "tone": "green" }
  ]
}
```

Two parts are ported to Python so that one query serves every configuration: the alerting-rule
state machine (`for`, `keep_firing_for`) and the parts of Alertmanager that decide
notifications (routing, `group_wait`, `group_interval`, `repeat_interval`, inhibition and the
notification log). A port is only as good as its check, so we also ran the same simulated
cluster live against a real Prometheus and Alertmanager; that check has its own section below.

The scorer attributes each alert to a ground-truth event by its labels (node, instance, pod,
deployment, job) and time, then counts chat messages and pages. A **page** is counted the way a
pager deduplicates: one incident per Alertmanager group from first firing to all resolved, so a
repeat notification for the same open group is not a second page. Night is 22:00 to 07:00.

### Two rule sets, three configurations each

We loaded two popular rule sets unchanged. kube-prometheus-stack 96.9.4 ships 159 alerting
rules with its default values: 109 `warning`, 41 `critical`, 7 `info`, plus `Watchdog` and
`InfoInhibitor`. The node, kube-state and
Prometheus files of awesome-prometheus-alerts add up to 124 rules, 46 of them `critical`,
and 34 of those critical rules fire after 2 minutes or less.

Both run behind the same Alertmanager: the kube-prometheus-stack default config (grouping by
namespace, its inhibition rules) plus the two routes most teams add first, `critical` to the
pager and `warning` to a chat channel. `info` goes nowhere. On top of the stock setup we
tried two changes that touch no upstream expression:

1. **hygiene**: every rule waits at least 5 minutes (`for: 5m`) and keeps firing for 10 minutes
   after its expression clears (`keep_firing_for: 10m`, Prometheus 2.42 and later).
2. **slo**: hygiene, plus multiwindow burn-rate alerts on three objectives (checkout
   availability 99.5%, checkout latency under 1 s for 99%, browse availability 99.5%), the
   burn rates from the [Google SRE workbook](https://sre.google/workbook/alerting-on-slos/). Only the burn-rate alerts and the "disk will be
   full" rules keep `severity: critical`; every other critical alert is relabelled `warning`
   and goes to chat.

The slo configuration is the one the [SLO, SLI and error budget
guide](/posts/slos-slis-error-budgets-practical-guide) argues for: page on symptoms users
feel, send causes to a channel someone reads in office hours. If you want to practise writing
such rules, the [Write the Alerts challenge](/challenges/write-the-alerts) tests four of them
with `promtool`.

## Where the stock pages came from

Most stock pages came from things that were planned or harmless. In the three held-out weeks
awesome-prometheus-alerts sent 40 pages: 18 on the patch night, 10 for scrape gaps, 3 for the
failed nightly CronJob, and 9 for the disk fill, the only incident it paged. 30 of the 40 pages
closed on their own within 15 minutes, and 34 came at night.

```chart
{
  "type": "stacked-bar",
  "title": "Pages in the three held-out weeks, by what they pointed at",
  "unit": " pages",
  "x": ["awesome stock", "awesome hygiene", "awesome SLO", "kps stock", "kps hygiene", "kps SLO"],
  "series": [
    { "name": "Real incident", "data": [9, 6, 7, 0, 0, 5], "color": "#10b981" },
    { "name": "Patch night reboots", "data": [18, 0, 0, 0, 0, 0] },
    { "name": "Scrape gaps", "data": [10, 4, 0, 0, 0, 0] },
    { "name": "Failed nightly CronJob", "data": [3, 3, 0, 0, 0, 0] }
  ],
  "caption": "kps = kube-prometheus-stack. A page is one pager incident per Alertmanager group, from first firing to all resolved. Seeds 2 to 4; seed 1 was the tuning week.",
  "method": "Simulated weeks, real Prometheus 3.17.0 evaluating the stock rules, Alertmanager routing ported to Python, each alert attributed to a ground-truth event by labels and time.",
  "source": { "label": "results/summary.md", "url": "https://github.com/The-DevOps-Daily/alert-fatigue/blob/main/results/summary.md" },
  "summary": "awesome stock sent 40 pages and 31 were not for an incident; every SLO configuration page was for an incident."
}
```

The patch night is the clearest case. Each worker is drained and rebooted for 3 to 5 minutes.
`PrometheusTargetMissing` is `critical` with `for: 1m`, so every reboot pages, and because the
node-exporter and kubelet targets carry different `namespace` labels, every reboot pages twice.
The patch night of every seed looked the same: six pages in about 40 minutes. Here is the
tuning week, on the simulated calendar:

```diagram
{
  "type": "timeline",
  "events": [
    { "date": "2026-12-08T02:09Z", "label": "PrometheusTargetFlapping", "note": "scrape gaps on the node running the batch job", "tone": "amber" },
    { "date": "2026-12-08T03:08Z", "label": "2 pages: first worker rebooted", "note": "PrometheusTargetMissing, closed after 5 min", "tone": "amber" },
    { "date": "2026-12-08T03:27Z", "label": "2 pages: second worker", "note": "closed after 5 min", "tone": "amber" },
    { "date": "2026-12-08T03:46Z", "label": "2 pages: third worker", "note": "closed after 5 min", "tone": "amber" }
  ]
}
```

A silence for the maintenance window would remove those six pages; we did not model silences,
because the point was to see what the stock rules do, and the scrape gaps and the CronJob page
anyway. The CronJob failure is real work, a failed Job someone should
delete, but it is ticket work, and `KubernetesCronjobFailing` pages it in the middle of the night.

kube-prometheus-stack looks quiet only on the pager. It posted 44 chat messages a week, and
on the alert level it is the noisiest of the two: 170 alerts a week, 100 of them resolved within
5 minutes. Four in five of its alerts were `NodeHighNumberConntrackEntriesUsed` flapping around
its 75% threshold during evening peaks. It paged once in four weeks, for the disk fill in the tuning
week.

### The two outages nobody heard

The outages users felt produced no page from either stock set in any of the four weeks.
kube-prometheus-stack sent nothing at all for them, not even a chat message: its
`KubePodCrashLooping` waits 15 minutes, and its rules have no alert for an OOM-killed container.
awesome-prometheus-alerts posted its first warning about the release to chat 7 to 10 minutes
after users were hit, followed by more `KubernetesPodCrashLooping` and
`KubernetesContainerOomKiller` warnings, so someone reading the channel had a chance.

The payment outage was invisible to both sets, as we predicted. The pods stay healthy when a
dependency starts returning errors, and checkout even uses less CPU, so none of the stock
rules had anything to fire on. A rule that reads request errors or latency can see it.

## What `for`, `keep_firing_for` and burn rate changed

Hygiene alone removed most of the flapping. With every rule waiting 5 minutes and holding for
10, no alert can resolve within 5 minutes any more. Re-fires within 30 minutes fell from 52 to 6
a week on the awesome set, and alerts per week fell from 147 to 76 there and from 170 to 37 on
kube-prometheus-stack.

Pages on the awesome set fell from 13.3 to 4.3 a week, mostly because a patch-night reboot of 3
to 5 minutes ends before `for: 5m` runs out. Some scrape-gap pages and every CronJob page
stayed, so fewer than half of the remaining pages were for an incident. Of the 33 held-out pages
the full slo configuration removed, hygiene alone removed 27.

Burn-rate paging did the rest, and its main gain is the outages, not the count. In the slo
configurations only the three burn-rate alerts and the two or three rules that say a disk is
about to be full can page. Other critical alerts go to chat. Both rule sets then paged 5 of the 6 outages in the held-out weeks, and every page they
sent was for an incident. Night pages in the held-out weeks went to zero.

```chart
{
  "type": "dots",
  "title": "Minutes from user impact to the page, SLO configurations",
  "unit": "min",
  "series": [
    { "name": "Bad release", "samples": [19, 21, 15] },
    { "name": "Payment dependency outage", "samples": [17, 22, 19, 22.5] }
  ],
  "showCount": true,
  "caption": "All four weeks, seed 1 included. Both rule sets page through the same burn-rate alerts, so the times are identical. The bad release in seed 3 was never paged and has no dot.",
  "method": "First pager notification for an alert attributed to the outage, minus user impact: the first step where more than 5% of checkout requests fail or take over 1 s. Includes Alertmanager's 30 s group_wait.",
  "source": { "label": "results/summary.md", "url": "https://github.com/The-DevOps-Daily/alert-fatigue/blob/main/results/summary.md" }
}
```

15 to 23 minutes is slow for an outage that failed most checkouts. The fast-burn rule needs
the 1-hour and 5-minute error ratios above 7.2% (14.4 times the 0.5% budget), or the 6-hour
and 30-minute ratios above 3%, and an hourly average takes a while to climb. That is the price of a rule that stays quiet for short
blips. The stock rules never paged these outages, so the comparison here is late against never.

Chat did not get much quieter on the awesome set: 51 messages a week against 59, because the
demoted critical alerts now land there. On kube-prometheus-stack it fell from 44 to 18, almost
all of it the conntrack flapping that `for: 5m` absorbs.

### The disk fill paged later, or not at all

`for: 5m` has a cost, and the disk fill shows it. On the awesome set the stock
`KubernetesNodeDiskPressure` (critical, `for: 2m`) paged the disk fill in all three held-out
weeks. The first DiskPressure on the node lasts about 5 minutes, until image garbage collection
frees space, and with a minimum `for: 5m` the alert never fires for it. The hygiene and slo
configurations both paged only the second time free space fell under 10%, about 3.7 hours
later in two weeks and never in the third, where the scripted fix the next morning came first.
In the two weeks it did page, that also moved the page from about 05:00 to after 08:00.
kube-prometheus-stack, stock or tuned, paged the disk fill only in the tuning week.

The kubelet started evicting pods a few minutes before the late page, so here the delay cost
little. On a busier node it would not. We would keep `KubernetesNodeDiskPressure` on the pager
with its own `for: 2m` instead of the blanket minimum. We did not rerun with that change,
because changing the tuned configurations after seeing the held-out weeks would turn them into
tuning weeks.

## The held-out week that broke the claim

Before the first run we wrote down what would prove us wrong, including "the tuned
configuration misses one of the two user-facing outages". Seed 3, a held-out week, did exactly
that. Neither slo configuration paged for the bad release:

```terminal
{
  "title": "alert-fatigue, held-out week 3 (two of six configurations)",
  "steps": [
    { "cmd": "WORK=/dev/shm/af/work scripts/run_seed.sh 3", "output": "kps-slo seed 3: 47 episodes (0 <5m, 10 refires), chat 22, pages 1 (actionable 1, night 0), unexplained 0\n  outage_a: first page None min None, first chat None min, 0 alert series\n  outage_b: first page 19.5 min ['CheckoutAvailabilityBudgetBurn'], first chat None min, 2 alert series\n  disk_fill: first page None min None, first chat 1061.5 min, 1 alert series\nawesome-slo seed 3: 77 episodes (0 <5m, 7 refires), chat 47, pages 1 (actionable 1, night 0), unexplained 1\n  outage_a: first page None min None, first chat None min, 0 alert series\n  outage_b: first page 19.5 min ['CheckoutAvailabilityBudgetBurn'], first chat None min, 2 alert series\n  disk_fill: first page None min None, first chat 166.0 min, 1 alert series" }
  ]
}
```

`outage_a` is the bad release: no page, no chat message, not a single alert. When we looked at
why, we found something we had not planned. The simulator schedules about three routine deploys
every weekday at random, and in seed 3 one of them was a checkout deploy 12 minutes after the bad
one. Its rollout replaced the bad pods. The 1-minute error ratio stayed above 1% for 14.5
minutes and peaked at 31%, while the answer key records 49 minutes (until shortly after the
scheduled rollback). The 1-hour error ratio peaked at 5.4%, under the 7.2% the fast-burn rule
needs, and the 6-hour ratio at 1.0%, under its 3%. No other week had a deploy inside the outage.

```chart
{
  "type": "bar",
  "title": "Peak 1-hour checkout error ratio during the bad release",
  "unit": "%",
  "precision": 1,
  "rows": [
    { "label": "Seed 1 (tuning)", "value": 26.18 },
    { "label": "Seed 2", "value": 26.04 },
    { "label": "Seed 3", "value": 5.43 },
    { "label": "Seed 4", "value": 26.25 }
  ],
  "refs": [{ "value": 7.2, "label": "fast-burn page threshold" }],
  "caption": "In seed 3 a routine checkout deploy started 12 minutes after the bad one and replaced its pods. The threshold is 14.4 times the 0.5% error budget of a 99.5% objective, from the Google SRE workbook. The slow-burn ticket rule (3 times the budget over a day) did not fire either.",
  "method": "max of slo:sli_error:ratio_rate1h{slo=\"checkout-availability\"} from 10 minutes before to 60 minutes after the outage, queried from the backfilled TSDB.",
  "source": { "label": "results/seed-N/sli-peaks.json", "url": "https://github.com/The-DevOps-Daily/alert-fatigue/tree/main/results" }
}
```

We count it as a miss, as the rule we wrote down says. We did not change the simulator and
rerun the week: we expect the fix to help our result, and editing a held-out week after seeing
it would make it a tuning week. It is also not an absurd week.
A bad release that a teammate's unrelated deploy happens to replace is something that can happen
on a real cluster.

By its own rules the burn-rate alert did its job. Assuming steady traffic, the outage cost
roughly 1.5% of a 30-day error budget, less than the 2% that one hour at 14.4 times the budget
burns, so the SLO policy says it was not worth a page. Our answer key disagrees: a release that fails up to 31%
of checkouts needs someone to look at it, even if it stops on its own.

The stock awesome set posted warnings about the release to chat 10 minutes in that week, the
only configuration that said anything about the bad release. Our hygiene change took that away:
with `for: 5m`, those alerts no longer lasted long enough to fire.

## The claim against the held-out weeks

We tuned the hygiene and slo configurations on seed 1 only and did not touch them after
seeing seeds 2 to 4. Here is every prediction from `CLAIM.md` against those three weeks:

| Written before the first run                                                                               | Held-out weeks (seeds 2 to 4)                                                                                                                                                     | Verdict                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Most stock pages point at nothing a human needs to fix                                                     | awesome: 28 of 40 pointed at nothing, 3 more at ticket work, 9 at an incident; kube-prometheus-stack: no pages                                                                    | Held for awesome; kube-prometheus-stack barely pages                                                                                |
| A few changes that need no new PromQL cut pages by more than half                                          | awesome: hygiene alone, with no new PromQL, 13.3 to 4.3 a week; with burn-rate paging, which is new PromQL, 2.3. kube-prometheus-stack 0 to 1.7, because it now pages the outages | Held for awesome only                                                                                                               |
| ...without missing a user-facing outage                                                                    | 5 of 6 paged; the bad release in seed 3 was missed                                                                                                                                | Failed                                                                                                                              |
| ...and without paging more than 10 minutes later than the stock rules                                      | the stock rules never paged an outage, so there is nothing to compare. If the line covers the disk fill too, it fails: 3.7 hours later, or not at all                             | Not testable for the outages; failed for the disk fill                                                                              |
| The cut holds outside the tuning week                                                                      | awesome: 16 to 3 pages in the tuning week, 13.3 to 2.3 in the held-out weeks                                                                                                      | Held for awesome                                                                                                                    |
| awesome pages much more than kube-prometheus-stack, because many of its critical rules wait 0 to 2 minutes | 13.3 against 0 pages a week; 34 of its 46 critical rules wait 2 minutes or less                                                                                                   | Held                                                                                                                                |
| kube-prometheus-stack pages rarely, because almost all of its rules are `warning`, and for neither outage  | 1 page in four weeks; no page or chat message for either outage                                                                                                                   | Held, but the reason was loose: 41 of its 159 rules are `critical`; only its two disk-full critical rules fired, in the tuning week |
| No cause-based rule fires for the dependency outage                                                        | no cause-based alert fired for it in any configuration or week; only the slo burn-rate alerts did                                                                                 | Held                                                                                                                                |
| Most stock pages come from the patch night, the batch job and scrape gaps                                  | 31 of awesome's 40 pages                                                                                                                                                          | Held                                                                                                                                |

Three weeks is a small sample. The page counts are steady from week to week (awesome stock sent
12 to 15 pages in every held-out week), so we trust the cut in pages. One miss in three weeks
tells you burn-rate paging can miss a short bad release; it cannot tell you how often.

## Checking the ports against a real Prometheus and Alertmanager

The ported state machine and Alertmanager logic matched the real ones in a 2-hour live run. We
rebuilt the tuning week so that the bad release fell 10 minutes into a 2-hour window starting at
the next even hour, backfilled everything before the window into three real Prometheus 3.17.0
servers (kube-prometheus-stack stock, awesome stock, kube-prometheus-stack slo), and served the
window from a small exporter in real time. Each Prometheus scraped it, evaluated its rules and
sent alerts to its own Alertmanager 0.35.1, which posted to a webhook receiver.

All 32 alerts the offline pipeline predicted for that window fired live, with no extra ones, and
all 6 predicted notifications arrived with the same alerts in them. Live alerts fired 30 to 90
seconds after the predicted time and notifications 21 to 45 seconds after, because the live
servers scrape and evaluate at their own offsets inside each 30-second step. We compared firing
times, not resolve times.

Live sent one notification the pipeline did not predict: a slow-burn `CheckoutAvailabilityBudgetBurn`
warning to chat. That comes from the setup, not the port. The live servers had no history of the
5-minute SLO ratio they record, so their 1-day and 3-day averages covered only the last few
minutes. The compare script leaves the slow-burn alerts out on both sides for that reason. The
window is small (kube-prometheus-stack stock fired nothing in it), so this check covers the paths
the bad release exercises, not every rule.

## What we would do

Page on burn rate for the user journeys you can measure, and move cause alerts to a channel.
On the awesome set that took the pager from 13 pages a week, mostly at night, to one to three,
all of them real, and it caught the payment outage that no stock rule saw. Add `for: 5m` and
`keep_firing_for: 10m` to the alerts that go to chat; they removed most of the alerts that
resolved within minutes. If that channel is email, our [Alertmanager email setup](/posts/alertmanager-email-smtp)
covers the SMTP settings and the errors you are likely to hit.

Then cover the two gaps this run found. Keep `KubernetesNodeDiskPressure` on the pager with its
own `for: 2m`, because a node that starts evicting pods will not wait for an error budget or a
blanket 5-minute delay. And give new releases their own check:
burn rate is built to ignore a short partial failure, and a bad release that a later deploy happens
to replace is exactly that. A rollout analysis that rolls back on the new ReplicaSet's error
ratio, or a short-window error alert that only applies in the first hour after a deploy, would
cover it. We did not test either one here.

Do not load awesome-prometheus-alerts as it is with `critical` routed to a pager. It is a
catalog to pick from, and three in four of its critical rules fire after 2 minutes or less. And
silence planned maintenance: the patch night alone was 18 of its 40 held-out pages.

If you plan to put an AI agent on the alert stream, the noise above is what it would read
first. We looked at what that changes in [AI SRE agents: what they fix and what they
break](/posts/ai-sre-agents-what-they-fix-and-break), in [the on-call agent we built in
Mastra](/posts/we-built-an-on-call-agent-in-mastra), and in a test of [cheap models triaging
alerts](/posts/cheap-model-alert-triage-digitalocean-inference).

## What we did not check

- Real clusters. Every week comes from one simulator, and the held-out weeks are new random
  draws from the same generator, not a different cluster. A cluster with other workloads, other
  failure modes or other traffic will page differently.
- People. Nobody acks, fixes or silences anything; every event ends when the script says.
- Silences, maintenance windows, escalation and acknowledgement timeouts.
- More than three held-out weeks, and rule sets other than these two (and only three files of
  awesome-prometheus-alerts).
- Other objectives and page lists. We chose the SLO targets and the page list on seed 1; other
  choices give other numbers.
- Overlap between routine deploys and the bad release. The simulator did not prevent it, and it
  happened in one week.
