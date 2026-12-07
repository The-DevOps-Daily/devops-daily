---
title: 'Self-Hosted GitHub Actions Runners on a Droplet: When They Beat Paid Minutes, Measured'
excerpt: 'We ran the same Node.js CI job with a Docker build on GitHub-hosted runners and on four DigitalOcean droplet sizes, cold and warm, then priced every run. The hosted runner was faster than every 2 vCPU droplet. Here is when a droplet still pays off, how to set one up safely, and what it cannot protect against.'
category:
  name: 'CI/CD'
  slug: 'ci-cd'
date: '2026-12-10'
publishedAt: '2026-12-10T13:00:00Z'
updatedAt: '2026-12-10T13:00:00Z'
readingTime: '18 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - CI/CD
  - GitHub Actions
  - Self-Hosted Runners
  - DigitalOcean
  - Docker
  - FinOps
---

On GitHub's standard 2 vCPU runner, our CI job (npm ci, ESLint, a type check, a Vitest suite, a Docker image build and a smoke test of the image) took a median of 51.5 seconds and billed one minute: $0.006. The same job on a $24-a-month DigitalOcean droplet with 2 vCPUs took 73.5 seconds with a warm cache and 99 seconds cold. Only the $48 droplet with 4 vCPUs was as fast as the hosted runner. So a droplet does not win on speed. It wins on money once you run enough jobs: the $24 droplet costs the same as about 4,000 hosted runs a month, and more if your plan includes free minutes.

This post shows the numbers from 102 timed runs (10 cold and 10 warm runs per target, minus one failure, plus 3 runs on a fresh droplet per job), the break-even for each droplet size, the setup we used (one single-use runner per job, a token that never reaches the droplet, and a firewall we tested from outside), and the security problem that no setup fixes: a self-hosted runner runs whatever code the workflow gives it.

## TLDR

- **GitHub's hosted runner was faster than every 2 vCPU droplet.** A plain single-thread Python loop finished 2.8 to 5.9 times faster on the hosted runners than on the droplets we measured. The test stage showed the same kind of gap: 8 seconds hosted, 23.5 seconds on the 2 vCPU droplet.
- **Billing granularity decides the hosted cost.** GitHub rounds each job up to a whole minute. In our 10 cold hosted runs, the job took 39 to 58 seconds and billed 1 minute each time. Turning on the Actions cache for npm and Docker layers made it slower (72.5 seconds) and doubled the bill to 2 minutes.
- **Break-even, list prices:** a $24 droplet equals 4,000 hosted runs of this job a month, or 6,000 on a free organization that uses its $12 of included compute first. A $12 droplet breaks even at 2,000 runs but took 96 seconds warm and 140 cold.
- **A droplet runs one job at a time.** Five jobs started together were all done 79 seconds after the first one was created on hosted runners. On one droplet the last one finished after 406 seconds, almost 7 minutes.
- **A fresh droplet per job** removes the state that jobs share on a reused droplet, but each job waited over 3 minutes for the droplet to boot, and DigitalOcean's $0.01 minimum charge makes it $0.01 a run, more than the hosted $0.006.
- **Do not attach a long-lived self-hosted runner to a public repository.** Any workflow that runs a pull request's code would run it on the droplet, and Docker access there is root. Single-use (JIT) runners do not change this when the disk is reused.

## Prerequisites

- A GitHub organization or repository where you are an admin, and the `gh` CLI. If labels, `runs-on` and runner groups are new to you, the [GitHub Actions quiz](/quizzes/github-actions-quiz) is a quick check.
- A DigitalOcean account and `doctl` ([referral link](https://m.do.co/c/2a9bba940f39): you get a sign-up credit, and we get credit if you later spend on the platform)
- An always-on machine you trust to act as the controller (a small VM or a home server). It holds the GitHub token, not the runner.
- The companion repository, which has every script and the recorded runs:

```github
The-DevOps-Daily/actions-runner-droplet-bench
```

## What we ran

The workload is a small TypeScript API on Fastify with Zod validation, 206 npm packages in the lockfile, and a three-stage Dockerfile on `node:24-slim`. The job is what most Node services run on every push:

1. `npm ci`
2. `eslint` with type-aware rules, then `tsc --noEmit`
3. `vitest run`: 67 tests, including property tests with a fixed 120,000 cases each, so every run does the same CPU work. This stage takes about 22 seconds on 2 vCPUs. Your suite will be shorter or longer, so the tables below give each stage on its own.
4. Before the image build, a step appends the run ID to one source file, as a real commit would change the source. Without it, a warm Docker build is a 100% cache hit, which no real push gets.
5. `docker build`, then start the container and wait for `/health`.

Every run was started with `workflow_dispatch`, one at a time per target, alternating cold and warm, 10 of each:

| Target                     | Machine                                                   | Price (7 Dec 2026)                                     |
| -------------------------- | --------------------------------------------------------- | ------------------------------------------------------ |
| `ubuntu-latest`            | GitHub-hosted, 2 vCPU, 8 GB (the private-repository size) | $0.006 a minute, each job rounded up to a whole minute |
| `ddbench-1c2g`             | Droplet                                                   | Per month                                              | Break-even, runs of this job | On GitHub Free ($12 included) | On Team ($18 included) | Most runs a month, warm job plus turnaround, one at a time |
| ---                        | ---                                                       | ---                                                    | ---                          | ---                           | ---                    |
| 1 vCPU ($12)               | $12                                                       | 2,000                                                  | 4,000                        | 5,000                         | 25,041                 |
| 2 vCPU ($24)               | $24                                                       | 4,000                                                  | 6,000                        | 7,000                         | 31,695                 |
| 2 vCPU Premium Intel ($28) | $28                                                       | 4,667                                                  | 6,667                        | 7,667                         | 23,111                 |
| 4 vCPU ($48)               | $48                                                       | 8,000                                                  | 10,000                       | 11,000                        | 45,167                 |

GitHub prices are from the [Actions runner pricing reference](https://docs.github.com/en/billing/reference/actions-runner-pricing) and DigitalOcean prices from [Droplet pricing](https://www.digitalocean.com/pricing/droplets), both checked on 7 December 2026. Since 1 January 2026, DigitalOcean bills Droplets per second, with a minimum of 60 seconds or $0.01, and caps each month at the monthly price. Self-hosted runners are free on GitHub and do not use your included compute ([billing docs](https://docs.github.com/en/billing/concepts/product-billing/github-actions)). GitHub had announced a $0.002 per minute platform charge for self-hosted runners from March 2026 and then [postponed it](https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/); the current pricing page lists no such charge. If that charge returns, add $0.002 per self-hosted minute to the droplet side.

The droplets were in `nyc3`. Premium AMD was not offered there, so we used Premium Intel to keep the region the same.

**Cold and warm mean different things on each side, so read them as two working setups, not identical cache states.** A hosted runner starts from GitHub's image, which already has Node.js and other tools installed but none of our project's caches, so cold is simply a run with no cache steps. Warm restores `~/.npm` with `actions/cache` and builds the image with Buildx and the GitHub Actions cache backend (`type=gha,mode=max`), which is what you would add to get a warm build there. A droplet keeps its disk between jobs, so warm needs no cache steps at all: `~/.npm`, the Docker layer cache and the Node.js tool cache are still there from the last job. A cold droplet run first deletes all three, including Node.js itself, which the hosted image never has to download. We subtract that delete step from the job time; with it, the droplet cold medians are 1.5 to 3 seconds higher.

```diagram
{
  "type": "graph",
  "columns": [
    [
      { "id": "ctl", "label": "Controller", "sub": "holds the GitHub token", "icon": "server", "tone": "slate", "detail": "Mints a single-use JIT runner config per job with the GitHub API, then starts the runner over SSH." }
    ],
    [
      { "id": "gh", "label": "GitHub Actions", "sub": "queues the job", "icon": "branch", "tone": "violet", "detail": "Sends the job to the runner whose label matches runs-on." },
      { "id": "fw", "label": "Cloud firewall", "sub": "SSH from controller only", "icon": "shield", "tone": "red", "detail": "Attached by droplet ID. Inbound: TCP 22 from one address. Outbound: open." }
    ],
    [
      { "id": "drop", "label": "Droplet", "sub": "runner user + Docker", "icon": "cpu", "tone": "blue", "detail": "Runs one job, the runner exits, the controller wipes the workspace. Caches stay on disk." }
    ]
  ],
  "edges": [
    ["ctl", "gh", "generate-jitconfig"],
    ["ctl", "fw", "SSH :22"],
    ["fw", "drop", "run.sh --jitconfig"],
    ["gh", "drop", "job over HTTPS (outbound)"]
  ]
}
```

## The results

Medians of 10 runs per target and mode, with the cache-delete step taken out of the droplet cold runs:

```chart
{
  "type": "bar",
  "title": "Median job time, seconds (lower is faster)",
  "unit": "s",
  "caption": "10 runs per bar (9 for Premium Intel warm: one failed). Droplet cold runs exclude the step that deletes the caches. Hosted = ubuntu-latest in a private repository. Measured 7 Dec 2026, droplets in nyc3.",
  "rows": [
    {
      "label": "GitHub-hosted 2 vCPU",
      "value": 51.5,
      "series": "cold"
    },
    {
      "label": "GitHub-hosted 2 vCPU",
      "value": 72.5,
      "series": "warm"
    },
    {
      "label": "Droplet 1 vCPU ($12)",
      "value": 140,
      "series": "cold"
    },
    {
      "label": "Droplet 1 vCPU ($12)",
      "value": 96,
      "series": "warm"
    },
    {
      "label": "Droplet 2 vCPU ($24)",
      "value": 99,
      "series": "cold"
    },
    {
      "label": "Droplet 2 vCPU ($24)",
      "value": 73.5,
      "series": "warm"
    },
    {
      "label": "Droplet 2 vCPU Premium Intel ($28)",
      "value": 151.5,
      "series": "cold"
    },
    {
      "label": "Droplet 2 vCPU Premium Intel ($28)",
      "value": 103,
      "series": "warm"
    },
    {
      "label": "Droplet 4 vCPU ($48)",
      "value": 71.5,
      "series": "cold"
    },
    {
      "label": "Droplet 4 vCPU ($48)",
      "value": 49.5,
      "series": "warm"
    }
  ],
  "series": [
    {
      "name": "cold",
      "color": "#38bdf8"
    },
    {
      "name": "warm",
      "color": "#f59e0b"
    }
  ],
  "refs": [
    {
      "value": 60,
      "label": "1 billed minute"
    }
  ]
}
```

Where the time goes, median seconds per stage:

| Target                             | Mode | n   | Job (min-max)   | Setup | npm ci | Lint + types | Tests | Image + smoke | Hosted billed minutes |
| ---------------------------------- | ---- | --- | --------------- | ----- | ------ | ------------ | ----- | ------------- | --------------------- |
| GitHub-hosted 2 vCPU               | cold | 10  | 51.5 (39-58)    | 4     | 3.5    | 12           | 8     | 18.5          | 1                     |
| GitHub-hosted 2 vCPU               | warm | 10  | 72.5 (65-82)    | 14    | 4.5    | 13.5         | 8.5   | 25            | 2                     |
| Droplet 1 vCPU ($12)               | cold | 10  | 140 (123-182)   | 13.5  | 10     | 40           | 23    | 40.5          | -                     |
| Droplet 1 vCPU ($12)               | warm | 10  | 96 (86-148)     | 5.5   | 6      | 41.5         | 23    | 13            | -                     |
| Droplet 2 vCPU ($24)               | cold | 10  | 99 (96-103)     | 11    | 7      | 25           | 23.5  | 28            | -                     |
| Droplet 2 vCPU ($24)               | warm | 10  | 73.5 (70-147)   | 5     | 5      | 25           | 23.5  | 9.5           | -                     |
| Droplet 2 vCPU Premium Intel ($28) | cold | 10  | 151.5 (130-178) | 20.5  | 13.5   | 40.5         | 27    | 43            | -                     |
| Droplet 2 vCPU Premium Intel ($28) | warm | 9   | 103 (92-120)    | 6     | 8      | 37           | 31    | 15            | -                     |
| Droplet 4 vCPU ($48)               | cold | 10  | 71.5 (69-78)    | 12    | 6      | 18           | 10    | 21.5          | -                     |
| Droplet 4 vCPU ($48)               | warm | 10  | 49.5 (47-56)    | 5     | 4      | 18.5         | 11    | 7             | -                     |

Setup covers starting the job, checkout and Node.js (plus Buildx on hosted warm). On a cold droplet it includes downloading Node.js again, because the cold run deletes the tool cache. Stage medians do not add up exactly to the job median, and the post steps and job teardown are not shown.

Four things stand out.

**The hosted runner's CPU is several times faster per thread.** The test stage, which is pure CPU work in parallel workers, took 8 seconds on the hosted 2 vCPU runner and 23.5 seconds on the 2 vCPU droplet. To see whether the CPU explains it, we ran a fixed pure-Python loop on idle machines, using the OS image's Python on both sides (best of 3, lower is faster; we did not record the exact Python build):

| Machine                                                             | CPU model reported               | Loop time              |
| ------------------------------------------------------------------- | -------------------------------- | ---------------------- |
| GitHub-hosted `ubuntu-latest`, 3 runs                               | AMD EPYC 9V74, EPYC 7763 (twice) | 0.94 s, 1.22 s, 1.40 s |
| Droplet `s-1vcpu-2gb` (Regular)                                     | `DO-Regular`                     | 4.63 s                 |
| Droplet `s-2vcpu-4gb` (Regular), 2 runs                             | `DO-Regular`                     | 5.50 s, 5.26 s         |
| Droplet `s-4vcpu-8gb` (Regular)                                     | `DO-Regular`                     | 4.09 s                 |
| Droplet `s-2vcpu-4gb-intel` (Premium Intel), the one we benchmarked | `DO-Premium-Intel`               | 5.08 s                 |
| A second `s-2vcpu-4gb-intel` droplet, 2 runs                        | `DO-Premium-Intel`               | 3.96 s, 3.85 s         |

In the CPU check, the hosted runners reported AMD EPYC CPUs and exposed SHA extensions; the droplets reported only `DO-Regular` or `DO-Premium-Intel` and did not. Basic droplets share their physical cores with other customers, and DigitalOcean does not name the CPU. On this loop, the second Premium Intel droplet needed 22 to 24% less time than the first. More vCPUs help only with parallel work: the 4 vCPU droplet ran the tests in 10 seconds, but the mostly single-threaded lint and type check still took 18.

**On hosted runners, our cache setup made the job slower and twice as expensive.** Warm hosted runs, with the npm cache and Buildx plus the GitHub Actions cache backend, took 72.5 seconds against 51.5 cold. Setting up Buildx took a median of 10 seconds, the image stage took 25 seconds against 18.5 with a plain `docker build`, and the cleanup steps at the end took 5 seconds against 0.5. We did not time cache import and export apart from the rest of the Buildx build. Every warm run went over 60 seconds and billed 2 minutes. For a small image and a fast npm registry, this cache setup cost more than it saved. We saw the same export cost in [our Docker build cache comparison on ephemeral runners](/posts/docker-build-cache-backends-on-ephemeral-ci-runners).

**On a droplet, the warm cache is free and it is the whole advantage.** The 2 vCPU droplet went from 99 seconds cold to 73.5 warm, and most of the gain was the image build (28 to 9.5 seconds), because the Docker layer cache was still on the disk. A droplet does not have to upload or download a cache. It just keeps it.

**The Premium Intel droplet was slower than the Regular one, for $4 more.** Our job took 103 seconds warm on it against 73.5, and the lint and type check took 37 seconds against 25. On the plain loop the two were close (5.08 against 5.26 and 5.50 seconds), so the loop does not explain it. A second Premium Intel droplet ran the loop in 3.85 to 3.96 seconds, so the one we benchmarked may have been on a busy or slower host. With one droplet per plan, we cannot say whether Premium Intel is slower for this job or whether we drew a bad host. What the data does say: the plan name does not tell you the speed, so time your own job on the droplet you get. One of its 10 warm runs also failed: the Docker build stopped with `failed to prepare extraction snapshot ... parent snapshot ... does not exist`. It was the run right after a cold run had pruned the cache, but every warm run in our protocol follows a cold one, so we cannot say pruning caused it. We did not re-run it. The failure is left out of the timings and its log is in the results.

One warm run on the $24 droplet took 147 seconds. Its steps ended 69 seconds after the job started; the other 78 seconds passed between the last step and the runner reporting the job complete. The droplet was busy for all of it, so the run stays in the data. The median is barely affected by it.

## Queue time, bursts and a fresh droplet per job

With a runner already listening, the median wait before a droplet job started was 1 to 2 seconds (6 at most). Hosted jobs waited a median of 2 to 3 seconds. Neither number matters until jobs arrive together. Queue time is the part of CI wait that most dashboards leave out; we look at it more closely in [what one merge actually costs in CI](/posts/what-does-one-merge-cost-in-ci).

A droplet runs one job at a time. We dispatched 5 jobs in quick succession to each side, 5 parallel hosted machines against one droplet runner:

```chart
{
  "type": "bar",
  "title": "5 jobs dispatched at once: seconds each job waited to start",
  "unit": "s",
  "caption": "Queue time = job created to job started, from the GitHub API, sorted. From the first job created to the last job done: 79 s on hosted runners, 406 s on the droplet. One burst each, 7 Dec 2026; hosted jobs ran cold, droplet jobs warm.",
  "rows": [
    {
      "label": "job 1",
      "value": 2,
      "series": "GitHub-hosted (cold)"
    },
    {
      "label": "job 2",
      "value": 2,
      "series": "GitHub-hosted (cold)"
    },
    {
      "label": "job 3",
      "value": 3,
      "series": "GitHub-hosted (cold)"
    },
    {
      "label": "job 4",
      "value": 3,
      "series": "GitHub-hosted (cold)"
    },
    {
      "label": "job 5",
      "value": 3,
      "series": "GitHub-hosted (cold)"
    },
    {
      "label": "job 1",
      "value": 1,
      "series": "one $24 droplet (warm)"
    },
    {
      "label": "job 2",
      "value": 79,
      "series": "one $24 droplet (warm)"
    },
    {
      "label": "job 3",
      "value": 160,
      "series": "one $24 droplet (warm)"
    },
    {
      "label": "job 4",
      "value": 239,
      "series": "one $24 droplet (warm)"
    },
    {
      "label": "job 5",
      "value": 323,
      "series": "one $24 droplet (warm)"
    }
  ],
  "series": [
    {
      "name": "GitHub-hosted (cold)",
      "color": "#38bdf8"
    },
    {
      "name": "one $24 droplet (warm)",
      "color": "#f59e0b"
    }
  ]
}
```

The 5 hosted jobs each got their own machine and were all done 79 seconds after the first one was created. On the droplet they ran in a line: the fifth job waited 323 seconds before it started, and the last one finished 406 seconds after the first was created, almost 7 minutes. If your team pushes in bursts, one droplet turns a 1-minute CI run into a 6-minute wait for whoever pushed last. You can run several runners on a bigger droplet, but then the jobs share its CPUs.

The other extreme is one new droplet per job, the only setup here where no job runs on a machine an earlier job has used. Our [`fresh-vm.sh`](https://github.com/The-DevOps-Daily/actions-runner-droplet-bench/blob/main/scripts/fresh-vm.sh) dispatches the job, creates a `s-2vcpu-4gb` droplet whose user data starts a JIT runner, waits for the job and deletes the droplet:

| Run | Create to active | Create to job start | Job  | Droplet lifetime | Billed (60 s or $0.01 minimum) |
| --- | ---------------- | ------------------- | ---- | ---------------- | ------------------------------ |
| 1   | 26.7 s           | 192.9 s             | 96 s | 301.1 s          | $0.01                          |
| 2   | 25.2 s           | 188.9 s             | 98 s | 298.9 s          | $0.01                          |
| 3   | 25.7 s           | 207.9 s             | 95 s | 311.5 s          | $0.01                          |

The droplet was active after about 26 seconds. The rest of the wait was cloud-init installing Docker, downloading the runner and its dependencies. Each droplet lived about 5 minutes, which is $0.003 at the per-second rate, but DigitalOcean charges at least $0.01 per droplet, so each run cost $0.01: more than the hosted $0.006 for this job. It also costs time: every job waits over 3 minutes before it starts, and every job is a cold run. A job long enough to cost more than $0.01 at the hourly rate (over 16 minutes on this size) would get past the minimum.

## The money

GitHub bills this job 1 minute, $0.006, on a 2 vCPU hosted runner in a private repository. A droplet costs the same every month whether it runs one job or thirty thousand. So the question is how many runs a month you need before the droplet is cheaper. The last column is a ceiling, not a plan: it assumes jobs arrive one after another with no gaps, failures or maintenance, and it leaves out the controller machine:

| Droplet                    | Per month | Break-even, runs of this job | On GitHub Free ($12 included) | On Team ($18 included) | Most runs it can do, warm, one at a time |
| -------------------------- | --------- | ---------------------------- | ----------------------------- | ---------------------- | ---------------------------------------- |
| 1 vCPU ($12)               | $12       | 2,000                        | 4,000                         | 5,000                  | 27,000                                   |
| 2 vCPU ($24)               | $24       | 4,000                        | 6,000                         | 7,000                  | 35,265                                   |
| 2 vCPU Premium Intel ($28) | $28       | 4,667                        | 6,667                         | 7,667                  | 25,165                                   |
| 4 vCPU ($48)               | $48       | 8,000                        | 10,000                        | 11,000                 | 52,363                                   |

Put in minutes, the rule is simpler: a droplet that costs D dollars a month pays off when you would otherwise pay for more than D / 0.006 hosted Linux minutes. That is 2,000 billed minutes for a $12 droplet, 4,000 for $24 and 8,000 for $48, after any included compute. Billed minutes, not job minutes: every hosted job rounds up to a whole minute.

```chart
{
  "type": "line",
  "title": "Monthly cost for this job vs runs per month",
  "unit": "$",
  "caption": "Hosted: 1 billed minute per run at $0.006 (list price, 7 Dec 2026); GitHub Free includes $12 of compute a month. Droplets: monthly list price, one runner, no operator time. Break-even is where a droplet line crosses a hosted line.",
  "x": [
    "1,000",
    "2,000",
    "4,000",
    "6,000",
    "8,000",
    "10,000",
    "12,000"
  ],
  "series": [
    {
      "name": "Hosted, no included compute",
      "data": [
        6.0,
        12.0,
        24.0,
        36.0,
        48.0,
        60.0,
        72.0
      ],
      "color": "#38bdf8"
    },
    {
      "name": "Hosted, after $12 included (Free)",
      "data": [
        0,
        0,
        12.0,
        24.0,
        36.0,
        48.0,
        60.0
      ],
      "color": "#0ea5e9",
      "dash": "6 5"
    },
    {
      "name": "$12 droplet (1 vCPU)",
      "data": [
        12,
        12,
        12,
        12,
        12,
        12,
        12
      ],
      "color": "#a3a3a3"
    },
    {
      "name": "$24 droplet (2 vCPU)",
      "data": [
        24,
        24,
        24,
        24,
        24,
        24,
        24
      ],
      "color": "#f59e0b"
    },
    {
      "name": "$48 droplet (4 vCPU)",
      "data": [
        48,
        48,
        48,
        48,
        48,
        48,
        48
      ],
      "color": "#ef4444"
    }
  ]
}
```

At 4,000 runs a month, the $24 droplet spends about 82 hours running jobs, 11% of a 30-day month, or about 91 hours (13%) with the 8-second turnaround between jobs. It has room for far more jobs than that, but only if they arrive spread out. That is the real limit on a single droplet: not its monthly capacity, but how many jobs your team starts in the same five minutes.

Some numbers that change the answer:

- **Public repositories** get standard hosted runners free, with 4 vCPUs. There is no break-even.
- **Longer jobs** move the break-even in minutes, not runs. A 10-minute job billed at $0.06 a run makes the $24 droplet pay off at 400 runs a month. But the same job takes longer on the droplet: 1.4 times as long for our whole warm job, and 3 times for our test stage.
- **macOS minutes** cost $0.062 each on GitHub, ten times the Linux rate. A droplet cannot run macOS jobs at all.

## The setup we used, and why

A self-hosted runner is a program that opens an outbound HTTPS connection to GitHub and waits for a job. Nothing has to listen on the droplet except SSH for you. Here is the setup, step by step.

**1. Bootstrap without secrets.** The droplet's user data ([`cloud-init.sh`](https://github.com/The-DevOps-Daily/actions-runner-droplet-bench/blob/main/scripts/cloud-init.sh)) turns on ufw, installs Docker, creates a `runner` user, and downloads the runner tarball, checked against the SHA-256 that GitHub publishes in the release notes. It contains no token. User data stays readable from inside the droplet through the metadata service, so any job could read it.

**2. Attach the cloud firewall by droplet ID.** The firewall allows TCP 22 from one address and nothing else inbound. Attach it with the droplet ID right after the create call. Do not rely only on a tag rule to cover a droplet that was just created:

```bash
id=$(doctl compute droplet create ddbench-2c4g --size s-2vcpu-4gb --image ubuntu-24-04-x64 \
  --region nyc3 --ssh-keys "$SSH_KEY_ID" --tag-name ddbench \
  --user-data-file scripts/cloud-init.sh --format ID --no-header)
doctl compute firewall add-droplets "$FIREWALL_ID" --droplet-ids "$id"
```

**3. Prove it from outside.** We started a test listener on port 9999 on each droplet and probed it from the admin address and from another droplet that is not in the allow list. The commands below are the steps of [`prove-closed.sh`](https://github.com/The-DevOps-Daily/actions-runner-droplet-bench/blob/main/scripts/prove-closed.sh), shortened; the output is what it printed for one droplet, with IP addresses replaced by droplet names:

```terminal
{
  "title": "prove-closed.sh, ddbench-2c4g",
  "prompt": "$",
  "autoplay": false,
  "steps": [
    {
      "comment": "a test listener on 9999 next to sshd, on the droplet"
    },
    {
      "cmd": "ssh root@ddbench-2c4g 'python3 -m http.server 9999 & ss -ltn'",
      "output": "LISTEN 0      4096            [::]:22            [::]:*\nLISTEN 0      4096         0.0.0.0:22         0.0.0.0:*\nLISTEN 0      5            0.0.0.0:9999       0.0.0.0:*"
    },
    {
      "comment": "probe from the admin address (the only source allowed on 22)"
    },
    {
      "cmd": "probe ddbench-2c4g 22; probe ddbench-2c4g 9999",
      "output": "ddbench-2c4g:22 OPEN\nddbench-2c4g:9999 closed (no connection in 5 s)"
    },
    {
      "comment": "probe from another droplet, not in the allow list"
    },
    {
      "cmd": "ssh root@ddbench-1c2g 'probe ddbench-2c4g 22; probe ddbench-2c4g 9999'",
      "output": "ddbench-2c4g:22 closed (no connection in 5 s)\nddbench-2c4g:9999 closed (no connection in 5 s)"
    }
  ]
}
```

**4. Do not trust ufw for Docker ports.** ufw was active with "deny incoming" on every droplet. A container started with `docker run -p 9998:8080` still published port 9998 on all interfaces. Docker rewrites the traffic for a published port in the NAT table and forwards it to the container, so it never meets the INPUT rules that ufw manages. To show it without exposing anything, we opened 9998 in the cloud firewall for the admin address only. Again the commands are the script's steps, shortened, and the output is recorded (image pull lines removed):

```terminal
{
  "title": "docker-bypasses-ufw.sh, ddbench-1c2g",
  "prompt": "$",
  "autoplay": false,
  "steps": [
    {
      "cmd": "ssh root@ddbench-1c2g 'ufw status'",
      "output": "Status: active\n\nTo                         Action      From\n--                         ------      ----\n22/tcp                     ALLOW       Anywhere\n22/tcp (v6)                ALLOW       Anywhere (v6)"
    },
    {
      "cmd": "ssh root@ddbench-1c2g 'docker run -d -p 9998:8080 busybox httpd -f -p 8080; ss -ltn'",
      "output": "LISTEN 0      4096         0.0.0.0:9998       0.0.0.0:*\nLISTEN 0      4096            [::]:9998          [::]:*"
    },
    {
      "comment": "1. cloud firewall allows only SSH"
    },
    {
      "cmd": "probe ddbench-1c2g 9998",
      "output": "ddbench-1c2g:9998 closed (no connection in 5 s)"
    },
    {
      "comment": "2. cloud firewall opens 9998 for the admin address only; ufw on the host still denies it"
    },
    {
      "cmd": "doctl compute firewall add-rules \"$FW\" --inbound-rules \"protocol:tcp,ports:9998,address:$ADMIN_CIDR\"; probe ddbench-1c2g 9998",
      "output": "ddbench-1c2g:9998 OPEN"
    },
    {
      "comment": "3. rule removed again"
    },
    {
      "cmd": "doctl compute firewall remove-rules \"$FW\" --inbound-rules \"protocol:tcp,ports:9998,address:$ADMIN_CIDR\"; probe ddbench-1c2g 9998",
      "output": "ddbench-1c2g:9998 closed (no connection in 5 s)"
    }
  ]
}
```

CI jobs start containers with published ports all the time: databases for integration tests, the app for a smoke test. On a droplet, the cloud firewall is the control that holds. In your workflows, publish on loopback (`-p 127.0.0.1:3000:3000`), as our smoke test does.

**5. One single-use runner per job, minted by a controller.** The [`generate-jitconfig`](https://docs.github.com/en/rest/actions/self-hosted-runners#create-configuration-for-a-just-in-time-runner-for-a-repository) API returns a just-in-time (JIT) config: the runner registers with it, takes exactly one job, and is removed. The controller loop runs on a machine you trust. It mints a config, starts the runner over SSH, and wipes the workspace when the job ends:

```bash
#!/usr/bin/env bash
# scripts/jit-loop.sh <owner/repo> <droplet-ip> <label>, runs on the controller, not on the runner
set -uo pipefail
REPO=$1 HOST=$2 LABEL=$3
while true; do
  jit=$(gh api -X POST "repos/$REPO/actions/runners/generate-jitconfig" \
    -f name="$LABEL-$(date +%s)" -F runner_group_id=1 -f "labels[]=$LABEL" -f work_folder=_work \
    --jq .encoded_jit_config) || { sleep 10; continue; }
  # The config goes over stdin, so it never shows up in the controller's process list.
  printf '%s\n' "$jit" | ssh "runner@$HOST" \
    'read -r J; cd ~/actions-runner && exec ./run.sh --jitconfig "$J"'
  # The workspace goes; ~/.npm, the Docker layer cache and the tool cache stay.
  ssh "runner@$HOST" 'rm -rf ~/actions-runner/_work/actions-runner-droplet-bench ~/actions-runner/_work/_temp'
done
```

The GitHub token that can register runners stays on the controller. A job on the droplet can read the JIT config it was started with, but that config is single-use and already spent.

From one runner exiting to the next one listening took a median of 8.3 seconds on the $24 droplet (7.5 to 9.2 across the four droplets). With a steady stream of jobs, that is a few seconds of queue per job.

**6. Use a unique label.** `runs-on: ddbench-2c4g`, not `runs-on: self-hosted`. If an organization has other self-hosted runners in its default runner group, a generic label can send a job to the wrong machine. Restrict runner groups to the repositories that need them.

## What the setup does not fix

GitHub's own [hardening guide](https://docs.github.com/en/actions/reference/security/secure-use) says self-hosted runners "should almost never be used for public repositories", because anyone can open a pull request. It also warns that anyone who can fork a private repository and open a pull request can compromise a self-hosted runner, and that "Re-using hardware to host JIT runners can risk exposing information from the environment."

That last sentence describes our setup. A JIT runner is single-use, but the droplet is not. A job runs as the `runner` user, which is in the `docker` group, and Docker access on a host is root on that host. So a job can:

- Write into `~/.npm` or the Docker layer cache, and the next job builds from the poisoned cache. Our warm runs are fast because of exactly that shared state.
- Leave a process running after the job, which the next job's runner shares a machine with.
- Read anything the next job writes to disk, including secrets that land in files.

What follows from that:

| Situation                                                     | What to do                                                                                                                                                        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public repository                                             | GitHub-hosted runners. If you must self-host, one fresh VM per job and destroy it afterwards (our `fresh-vm.sh`).                                                 |
| Private repository, everyone who can push is trusted          | A long-lived droplet with JIT runners, as measured here. Keep fork pull request workflows off: in a private repository that is the default.                       |
| Private repository with outside contributors or forks enabled | Run fork workflows on hosted runners or a fresh VM per job. Approval only decides whether code runs, so approve only after reading the exact change.              |
| Jobs that handle deploy credentials                           | Separate machines in a separate runner group, or hosted runners. A runner group limits which repositories can use a runner; it does not give you a separate host. |

For private repositories, the fork settings are visible with `gh api repos/OWNER/REPO/actions/permissions/fork-pr-workflows-private-repos`. On our private demo repository it returned `"run_workflows_from_fork_pull_requests":false`. For public repositories, set approval for every outside contributor:

```bash
gh api -X PUT repos/OWNER/REPO/actions/permissions/fork-pr-contributor-approval \
  -f approval_policy=all_external_contributors
```

On a private repository, this call failed with "Fork PR approval is not allowed for private repositories", so set it when the repository becomes public. Both workflows in our demo repository run only on `workflow_dispatch`, and its runners and droplets were deleted before we made it public. The responses above are saved in the repository's `results/lab/fork-settings.txt`.

## If you do not want to run machines

A droplet saves money only if someone owns it: patches, disk space, runner versions, the firewall, and the security model above. Managed runners are the other option. You pay per minute again, but someone else runs the machines.

Several companies sell managed runners for GitHub Actions. [Bitrise](https://bitrise.io) is one, and it is strongest on mobile builds. We did not measure it for this post; the numbers below are from its [pricing page](https://bitrise.io/pricing), checked on 7 December 2026. Its Build Hub product runs GitHub Actions jobs on Bitrise machines: you keep your workflows and change `runs-on`. Its Linux 2Small machine (2 vCPU, 8 GB) is $0.00625 a minute, close to GitHub's $0.006, so for a Linux job like ours it is not a way to save money. Where it stands out is macOS: an Apple Silicon machine that the page lists as M6 Large, with 6 vCPU and 14 GB, is $0.03 a minute, against $0.062 for GitHub's standard 3 or 4-core macOS runner. Build Hub's Basic Tier 1 is $15 a month billed monthly, and the fee is a usage budget of 2,400 Linux minutes or 500 macOS minutes. Bitrise's own CI product also has a free Hobby plan with 500 build minutes a month.

So if your expensive minutes are iOS builds, a managed Mac runner is likely to save more than any Linux droplet can, without the security work. We measured Build Hub against GitHub-hosted runners on a mobile pipeline in [why your GitHub Actions bill keeps growing](/posts/github-actions-bill-keeps-growing), and the [Bitrise Build Hub vs GitHub-hosted runners comparison](/comparisons/bitrise-build-hub-vs-github-hosted-runners) lists the plan details.

## Gotchas we hit, or nearly hit

- **The runner version window.** GitHub now refuses runners that are too old. Our bootstrap pins runner 2.338.2 and its checksum, so it needs a bump on every runner release. See [what happens when a self-hosted runner falls out of the version window](/posts/github-self-hosted-runner-version-window).
- **`libicu` on a fresh Ubuntu.** The runner's `installdependencies.sh` tried `libicu80` down to `libicu75` and failed on each before it found `libicu74` on Ubuntu 24.04. It worked, but the log looks like a failure.
- **A warm droplet fills its disk.** Nothing evicts the Docker layer cache or `~/.npm`. Add a scheduled `docker builder prune --filter until=168h` and a disk alert. GitHub's cache evicts entries that nobody has used for 7 days; your droplet does not.
- **Setting up Buildx removes its own cache by default.** With its default settings, `docker/setup-buildx-action` creates a new builder per job and removes it at the end, cache included. On a long-lived runner, use the default Docker builder, which keeps its layer cache, as our workflow does.
- **You patch the machine.** GitHub's docs are clear that the OS and everything on it is your job on a self-hosted runner. Count an hour or two a month of someone's time when you compare against $24.
- **One runner, one job.** If your team pushes in bursts, size for the burst, run several runners, or keep latency-sensitive workflows on hosted runners.
- **A long-lived Docker cache can fail a build.** One warm build in ten on the Premium Intel droplet failed with `parent snapshot ... does not exist`. We do not know the cause; we only know a fresh VM would not have kept the state that broke.

## What we could not conclude

- **One droplet of each plan.** Two droplets of the same plan can land on different hosts. A second Premium Intel droplet ran our CPU loop in 3.85 to 3.96 seconds against 5.08 on the one we benchmarked, so each droplet result may say more about one host than about the plan. The hosted results, by contrast, came from 20 different machines.
- **One region, one afternoon.** All droplet runs were in `nyc3` on 7 December 2026, between 16:35 and 17:45 UTC. Hosted runner hardware varies too: our 26 hosted bench and burst jobs landed on seven different CPU models, three AMD EPYC and four Intel Xeon (listed in `results/lab/hosted-machines.txt`).
- **We did not try GitHub's larger runners** (4 vCPU at $0.012 a minute on Team and Enterprise plans), arm64 runners ($0.005 for 2 cores), or DigitalOcean's CPU-Optimized droplets ($42 a month for 2 dedicated vCPUs on the pricing page).
- **We did not pre-bake an image.** A custom snapshot with Docker and the runner installed would cut the fresh droplet's 3-minute wait. We did not measure by how much.
- **We did not count the operator's time.** It is real and it is the most likely reason a team stays on hosted runners.
- **Our job is short.** At about 1 hosted minute, the per-job rounding matters a lot. For a job that takes 20 minutes, rounding is noise, and the droplet's slower CPU would cost more wall time. Rescale with the stage table above.

## Run it yourself

The comparison only makes sense in a private repository: in a public one, hosted runners have 4 vCPUs and cost nothing. So create a private copy first, then run both sides:

```bash
gh repo create my-org/runner-bench --private --clone
cd runner-bench
git pull https://github.com/The-DevOps-Daily/actions-runner-droplet-bench main
git push -u origin main

# droplets, firewall by ID, and the proof (the second droplet is the outside probe)
ADMIN_CIDR=203.0.113.7/32 SSH_KEY_ID=<id> scripts/lab-up.sh ddbench-2c4g:s-2vcpu-4gb ddbench-1c2g:s-1vcpu-2gb
scripts/prove-closed.sh <ddbench-2c4g-ip> <ddbench-1c2g-ip>

# controller loop in the background, then both sides of the benchmark
scripts/jit-loop.sh my-org/runner-bench <ddbench-2c4g-ip> ddbench-2c4g & LOOP=$!
scripts/bench.sh my-org/runner-bench hosted 10 prime
scripts/bench.sh my-org/runner-bench ddbench-2c4g 10
node scripts/collect.mjs my-org/runner-bench && node scripts/analyze.mjs

# stop the controller before deleting anything, then tear down
kill $LOOP
scripts/lab-down.sh
```

All of our lab droplets together ran for 4.7 droplet-hours and cost $0.21 at list prices, counting the $0.01 minimum on each short-lived droplet. The 48 hosted minutes (bench, burst, test and CPU-check jobs) fit in the free organization's included compute.

## Summary

- On a 2 vCPU droplet, our job was slower than on GitHub's 2 vCPU hosted runner: 73.5 seconds warm and 99 cold, against 51.5. Hosted runners finished our single-thread Python loop 2.8 to 5.9 times faster. Only the $48, 4 vCPU droplet matched the hosted runner, and only with a warm cache.
- A droplet is cheaper once you would pay for more hosted minutes than its monthly price divided by $0.006: 4,000 billed minutes for a $24 droplet, after your plan's included compute. Count billed minutes; GitHub rounds every job up.
- Check whether caching pays on hosted runners. Ours made each job 21 seconds slower and doubled its billed minutes.
- One droplet runs one job at a time. Five jobs started together were done in 79 seconds on hosted runners and in almost 7 minutes on one droplet.
- Use JIT runners from a controller that holds the token, a unique label, a cloud firewall attached by droplet ID and tested from outside, and loopback-only ports in your jobs. ufw does not stop `docker run -p`.
- None of that makes a reused droplet safe for untrusted code. Keep self-hosted runners on private repositories with trusted contributors, or use a fresh droplet per job and accept a 3-minute start and the $0.01 minimum charge per droplet.
