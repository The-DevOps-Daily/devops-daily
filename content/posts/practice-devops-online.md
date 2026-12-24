---
title: 'Practice DevOps Online: Free Browser Terminals and Labs'
excerpt: 'Where to practice Linux, Docker, Kubernetes, Git, Terraform, SQL and incident response in a browser for free, with one task to try in each lab, an honest look at Killercoda, Codespaces, kind and the rest, and a two-week plan.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-12'
publishedAt: '2027-01-12T07:07:00Z'
updatedAt: '2027-01-12T07:07:00Z'
readingTime: '15 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Learning
  - Linux
  - Docker
  - Kubernetes
  - Git
  - Terraform
---

Reading about `kubectl rollout` and typing it are different skills. The second one is what you need at 2 a.m., and it only comes from repetition. The usual blocker is setup: a VM, a cluster, a cloud account with a card on file, all before you type the first command.

This guide lists the free places to practice DevOps online, starting with the browser labs we build on DevOps Daily. For each important one you get one concrete task that works in that lab today. We checked the commands below against each simulator's source code, so they are ones the lab accepts. After that comes a short, honest look at outside options and a two-week plan.

Our opinion: use browser simulators for the first few days of a new tool, to learn the commands and the mental model without setup. Then move to something real as soon as you can, such as a kind cluster, a Codespace, or a challenge that CI grades. A simulator accepts a fixed set of commands. A real system answers anything you type, including the mistakes.

## Pick the kind of practice that fits the goal

Not every page called a "lab" does the same job. Some teach syntax, some teach how a system behaves, and some check your work against a real tool. This table sorts what we have by what it is good for.

| Format                                                            | Runs where                             | Good for                                        | Limit                               |
| ----------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------- | ----------------------------------- |
| [Terminal simulators](/simulators)                                | Your browser, no sign-up               | Command syntax and what each command changes    | Only the commands each lab models   |
| Visual labs (DNS, scheduler, cron, YAML)                          | Your browser                           | How a system decides, step by step              | No shell at all                     |
| [Quizzes](/quizzes) and [flashcards](/flashcards)                 | Browser, or `ssh ssh.devops-daily.com` | Recall, interview prep                          | They test memory, not hands         |
| [Challenges](/challenges)                                         | Your fork, graded by GitHub Actions    | Fixing a real Dockerfile, manifest or module    | Needs a GitHub account              |
| [Exercises](/exercises) and [Advent of DevOps](/advent-of-devops) | Your laptop or a cloud server          | Full setups: Nginx, Ansible, Prometheus, ArgoCD | You bring the machine, and the cost |
| [Advent of Postgres](/advent-of-postgres)                         | A real Postgres database on Neon       | SQL against messy, realistic data               | Unclaimed databases last 72 hours   |

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Simulator", "sub": "learn the commands", "icon": "gear", "tone": "blue" },
    { "label": "Quiz", "sub": "check recall", "icon": "check", "tone": "violet" },
    { "label": "Challenge", "sub": "CI grades a real fix", "icon": "branch", "tone": "amber" },
    { "label": "Real cluster", "sub": "kind or a Codespace", "icon": "k8s", "tone": "green" }
  ]
}
```

## Prerequisites

- A desktop browser. Most simulators also work on a phone, but typing commands is easier on a keyboard.
- For the challenges: a GitHub account. A free Codespace is enough to do them without installing anything.
- For the exercises: a laptop with Docker, or a cloud account. Some exercises create billable cloud resources, so read the steps before you start.

## How the terminal simulators work

Each terminal simulator runs a small model of the tool in your browser. It keeps state, so a container you start shows up in `docker ps`, and a Deployment you scale gets new Pods. The lessons on the left suggest the next command, but you can type commands from the supported set in any order.

The models have edges. The Docker lab's `help` command lists what it supports, and commands outside that list return an error. That is why we give tasks inside those edges below. It also explains our opinion above: the simulator teaches you which command to reach for, and a real system teaches you what happens when you reach for the wrong one.

## Linux shell

Start with [Learn Linux, the interactive tutorial](/games/linux-terminal). It has six lessons: navigation, files, viewing and searching, permissions, system information, and pipes and redirection. Its pipes pass output through `grep`, `wc`, `head` and `tail`.

Try this once the lessons are done. Count the accounts in `/etc/passwd` that log in with bash, then do the same count in one pipeline:

```terminal
{
  "title": "linux-terminal",
  "prompt": "user@linux-tutorial:~$",
  "steps": [
    { "cmd": "head -n 5 /etc/passwd", "output": "root:x:0:0:root:/root:/bin/bash\nuser:x:1000:1000:User:/home/user:/bin/bash" },
    { "cmd": "cat /etc/passwd | grep bash | wc -l", "output": "2" }
  ]
}
```

Then make `projects/config.json` world-writable with `chmod 666`, check it with `ls -l`, and take write access away from others again with `chmod o-w`. When the commands feel easy, the [Script It challenge](/challenges/script-it) asks you to finish a real Bash script that turns an nginx access log into a report, and CI checks it with ShellCheck.

For recall, use the [Linux command line quiz](/quizzes/linux-quiz) and the [Linux fundamentals flashcards](/flashcards/linux-fundamentals). If processes are new to you, the [fork bomb simulator](/games/fork-bomb-simulator) shows why `ulimit` and cgroups exist.

## Docker

The [Docker terminal simulator](/games/docker-terminal-simulator) is the lab most people start with. It covers images, the container lifecycle, `exec` and `inspect`, a `docker build` from a sample Dockerfile, volumes, networks, and a small Compose stack. A panel next to the terminal shows the daemon's images, containers, networks and volumes as you change them.

Here is a task that goes past the lessons. Start Postgres on a network that does not exist yet, fix it, then prove that the data volume outlives the container:

```terminal
{
  "title": "docker-terminal-simulator",
  "prompt": "$",
  "steps": [
    { "comment": "appnet does not exist yet, so this fails" },
    { "cmd": "docker run -d --name db --network appnet -v pgdata:/var/lib/postgresql/data -e POSTGRES_PASSWORD=secret postgres:16-alpine", "output": "docker: Error response from daemon: network appnet not found." },
    { "cmd": "docker network create appnet", "output": "appnet" },
    { "cmd": "docker volume create pgdata", "output": "pgdata" },
    { "comment": "run the same docker run command again, then:" },
    { "cmd": "docker exec db printenv" },
    { "comment": "POSTGRES_PASSWORD=secret is visible to anyone who can exec into the container" },
    { "cmd": "docker rm db" },
    { "comment": "refused: the container is still running" },
    { "cmd": "docker rm -f db", "output": "db" },
    { "cmd": "docker volume ls", "output": "DRIVER    VOLUME NAME\nlocal     pgdata" }
  ]
}
```

That last line is the point: removing a container does not remove its named volume. To see what `docker run` does underneath, step through [How Docker Works Under the Hood](/games/docker-under-the-hood-simulator), which walks from the CLI down to runc and the kernel. Our post [How Docker really works](/posts/how-docker-works-under-the-hood) covers the same path in prose.

For security, open the [Container Security Challenge](/games/docker-escape). It shows six `docker run` commands, and most of them hand an attacker the host. One of them has nothing wrong with it. Find that one before you click anything else.

Then do something real: the [Shrink the Image challenge](/challenges/shrink-the-image) gives you a Flask app in an image over 1 GB that runs as root. Get it under 200 MB, running as a normal user, and GitHub Actions grades your pull request.

## Kubernetes

The [Kubernetes terminal simulator](/games/kubernetes-terminal-simulator) models a small cluster with `kubectl`: contexts and nodes, Deployments and Pods, Services, scaling, rollouts, logs, `exec`, events and ConfigMaps. Its `exec` command answers `printenv` and `hostname`, which is enough to see which image a Pod runs.

Task: roll out a new image and confirm the Pods changed.

```terminal
{
  "title": "kubernetes-terminal-simulator",
  "prompt": "$",
  "steps": [
    { "cmd": "kubectl create deployment web --image=nginx:1.27" },
    { "cmd": "kubectl scale deployment web --replicas=3" },
    { "cmd": "kubectl set image deployment/web nginx=nginx:1.28", "output": "deployment.apps/web image updated" },
    { "cmd": "kubectl rollout history deployment/web", "output": "deployment.apps/web\nREVISION  CHANGE-CAUSE\n1         <none>\n2         <none>" },
    { "cmd": "kubectl exec deployment/web -- printenv" },
    { "comment": "look for NGINX_VERSION=1.28, then read the RollingUpdate entry in kubectl get events" }
  ]
}
```

Scaling did not add a revision; changing the image did. That difference matters when you plan a rollback. The lab has no `rollout undo`, so practice that one on a real cluster.

Three visual labs fill the gaps a terminal cannot show. In the [Kubernetes Scheduler Challenge](/games/k8s-scheduler), you drag Pods onto Nodes. Level 2 adds taints, tolerations and anti-affinity, so try to place every Pod without breaking one rule. In the [Kubernetes RBAC simulator](/games/k8s-rbac-simulator), open the scenario "One secret, not the list" and switch the verb from `get` to `list`; the answer changes, and the lab explains why `resourceNames` never grants `list`. The [Kubernetes Networking / CNI simulator](/games/kubernetes-networking-cni-simulator) traces a packet from Pod to Pod across nodes and through a Service.

When you want a real cluster, the [Fix the Deployment challenge](/challenges/fix-the-deployment) gives you a broken Deployment, Service and ConfigMap, and CI grades your fix on a kind cluster. The [Kubernetes quiz](/quizzes/kubernetes-quiz) and [Kubernetes flashcards](/flashcards/kubernetes-basics) cover the vocabulary.

## Git

Two labs cover Git from different angles. The [Git Concepts Simulator](/games/git-concepts-simulator) draws the working directory, staging area, local branches and the remote as you type. In its "Fetch & Rebase" lesson, run `git fetch` and then `git rebase origin/main`, and watch your branch's commits move on top of the new `main` in the diagram.

The [Git Merge Conflict Simulator](/games/git-merge-conflict-simulator) is the better one for the moment that scares people. It has an editor next to the terminal and six lessons. In the first one, run `git show :1:config.yaml` and `git show :3:config.yaml` to read the common ancestor and the other branch's version before you touch the markers. Then do the lesson "Rebase flips ours and theirs": during a rebase, `git checkout --theirs limits.py` keeps your own commit, which is the opposite of what most people expect.

The last lesson, "Clean merge, broken code", is worth doing twice. Git merges without a conflict, and the tests fail anyway. Our post on [undoing a Git merge](/posts/undo-git-merge-not-pushed) covers the real commands, and the [Git command quiz](/quizzes/git-quiz) is a quick check afterwards.

## Terraform and infrastructure as code

The [Terraform Basics Simulator](/games/terraform-terminal-simulator) has editable `main.tf` and `variables.tf` files next to a terminal. It runs `init`, `validate`, `plan`, `apply`, `state list`, `output` and `destroy`, and the plan reacts to what you change in the files. No AWS account is involved.

Task: after the first `terraform apply`, change the `ami` of `aws_instance.web` in `main.tf` and run `terraform plan`. The plan marks the instance `-/+ must be replaced` and prints `Plan: 1 to add, 0 to change, 1 to destroy`. Change the `instance_type` default in `variables.tf` instead, and the plan becomes an update in place. Knowing which arguments force a replacement is how you avoid deleting a production server with a one-line change.

The [Terraform State Puzzle](/games/terraform-puzzle) is the next level. It has eight puzzles built on real Terraform output. In "The tidy-up rename", a resource rename would replace a database; pick the `moved` block instead of letting the plan run. Our guide to [moving, removing and migrating Terraform state](/posts/terraform-state-remove-move-migrate-backend) explains the same commands. After that, the [Fix the Network Module challenge](/challenges/fix-the-network-module) asks you to repair a broken VPC module, and CI plans it without an AWS account.

## CI/CD and deployments

CI/CD is hard to fake in a browser, because the interesting part is a real runner doing real work. The browser labs we have explain the decisions around it. The [Deployment Strategies Simulator](/games/deployment-strategies) compares blue-green, canary, rolling and recreate deploys, and shows what each does to traffic and rollback. The [GitOps Workflow Simulator](/games/gitops-workflow) covers Git as the source of truth, automated sync and drift detection, and the [Preview Environment Simulator](/games/preview-environment-simulator) follows a pull request to a temporary copy of the app and its cleanup.

For the real thing, a GitHub account is enough. Fork any of our challenges, open the fork in a Codespace, and push a fix: the grading workflow is a working GitHub Actions pipeline you can read line by line. Advent of DevOps [Day 3](/advent-of-devops/day-3) and [Day 4](/advent-of-devops/day-4) ask you to add CI to a project and then speed it up with caching. The [GitHub Actions quiz](/quizzes/github-actions-quiz) and the [CI/CD flashcards](/flashcards/cicd-concepts) cover the terms.

## Incident response

Incident practice is about deciding under pressure, and three of our games are built for it. [On-Call: The Daily Incident](/games/on-call) gives everyone the same production incident each day. You get six moves to read logs, metrics and `kubectl` output, then you name the root cause. Keep a streak for a week, and you will start reading evidence in a fixed order.

The [Incident Commander Simulator](/games/incident-commander-simulator) is turn-based. You direct two responders, read what they bring back, pick a mitigation and keep customers updated. Play "Three changes, one incident" and read the review at the end, which grades every decision you made. [Uptime Defender](/games/uptime-defender) is the arcade version, if you want something faster.

The [incident response quiz](/quizzes/incident-response-quiz) and the [on-call rotation flashcards](/flashcards/on-call-rotation-escalation-policy) cover process. If you prefer a terminal, `ssh ssh.devops-daily.com` opens our SSH app, which also has the incident of the day.

## SQL and Postgres

Databases are where the simulators come closest to real tools. The [SQL Terminal Simulator](/games/sql-terminal-simulator) works through a small e-commerce schema, from `SELECT` to joins, subqueries and window functions. The [PostgreSQL Terminal Simulator](/games/postgres-terminal-simulator) teaches `psql` meta-commands and real `EXPLAIN` plans.

In the Postgres lab, run `EXPLAIN SELECT * FROM big_events WHERE user_id = 42;`, then create the index with `CREATE INDEX idx_big_events_user ON big_events(user_id);` and run the `EXPLAIN` again. The plan goes from a Seq Scan to a Bitmap Index Scan, and the estimated cost drops from 3971 to about 145. Then wrap a `DELETE` in `BEGIN;` and `ROLLBACK;` and count the rows before and after.

[Advent of Postgres](/advent-of-postgres) uses a real database. The page creates a free Postgres database for you on Neon, with no account needed, and each of the 24 puzzles loads its data into its own schema. [Day 1, The Failed Deploys](/advent-of-postgres/day-1), asks for the riskiest service in a deploy log written by four tools that disagree on how to spell a status. An unclaimed database lasts 72 hours, and every day also has a plain SQL file you can load into your own Postgres.

When you want CI to check your indexing, the [Speed Up the Slow Queries challenge](/challenges/speed-up-the-queries) counts the rows and pages each query reads. There is also a [MongoDB Terminal Simulator](/games/mongodb-terminal-simulator) for `find`, operators and aggregation pipelines.

## Security

The security labs focus on mistakes that are easy to make and expensive to find later. We already covered the [Container Security Challenge](/games/docker-escape) and the RBAC lab. The [OAuth/OIDC Flow Simulator](/games/oauth-oidc-flow-simulator) walks through authorization code with PKCE, `state`, `nonce` and redirect URI checks, including what fails when one is missing. The [SSL/TLS Handshake Simulator](/games/ssl-tls-handshake) compares TLS 1.2 and 1.3.

The [YAML Parsing Simulator](/games/yaml-parsing-simulator) belongs here too, because config bugs become security bugs. Open "The Norway problem" and watch `code: NO` turn into `false` under YAML 1.1 but stay a string under 1.2. Then quote the value as `"NO"` and check that both specs agree. For hands-on hardening, the [Linux server security exercise](/exercises/linux-server-security) runs on a real server, and the [network security quiz](/quizzes/network-security-quiz) covers the basics.

## Observability, networking and the rest

A few more labs deserve a session each. In the [PromQL Playground](/games/promql-playground), start from the error-rate example and break it down by method with `sum by(method) (rate(http_requests_total{status=~"5.."}[5m]))`. The [Cron Expression Simulator](/games/cron-expression-simulator) shows the next runs as real dates. Type `0 9 1 * MON` and you will see it fires on the 1st of the month and on every Monday, because day-of-month and day-of-week combine with OR. Our post on [cron jobs that fail quietly](/posts/cron-failure-modes-smallest-fix) has the fixes. The [Write the Alerts challenge](/challenges/write-the-alerts) grades Prometheus rules with `promtool`.

For networking, start with the [DNS Resolution Simulator](/games/dns-simulator), [TCP vs UDP](/games/tcp-vs-udp) and [Network Packet Journey](/games/packet-journey). The full list, including the caching, load balancer, message queue and HTTP version labs, is on the [simulators page](/simulators). The arcade and party games are on the [games page](/games), and [Opsville](/posts/opsville-free-devops-town-game) ties many of the simulators into one pixel-art town.

## Free options outside DevOps Daily

Our labs stop where a real shell begins, so these are the free places we would go next. We checked each official page in December 2026, and none of the links below are affiliate links. Free tiers change, so check the linked page before you plan around a limit.

| Option                                                                                             | Good for                                      | Free tier limits                                                                         |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [Killercoda](https://killercoda.com/faq)                                                           | Real Linux and Kubernetes scenarios           | One hour per scenario; new accounts add a card once for verification, nothing is charged |
| [iximiuz Labs](https://labs.iximiuz.com/pricing)                                                   | Linux, container and Kubernetes playgrounds   | One playground at a time, 1 hour of playtime per day, 2 CPU / 4 GB VMs                   |
| [KodeKloud 100 Days of DevOps](https://kodekloud.com/100-days-of-devops)                           | Daily tasks with automatic checking           | One task per day on the free plan; tasks unlock in order                                 |
| [GitHub Codespaces](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces) | A full Linux dev box with Docker              | 120 core hours and 15 GB-month storage per month; a 2-core machine uses 2 per hour       |
| [Google Cloud Shell](https://cloud.google.com/shell/docs/quotas-limits)                            | A Debian shell with `gcloud`, Docker and Helm | 50 hours per week, 12-hour sessions, 5 GB home directory; needs a Google Cloud account   |
| [kind](https://kind.sigs.k8s.io/) and [minikube](https://minikube.sigs.k8s.io/docs/start/)         | A real Kubernetes cluster on your laptop      | Free; minikube asks for 2 CPUs, 2 GB of free memory and 20 GB of disk                    |

Killercoda is the closest to "a real cluster in a tab". The one-hour limit is enough for one focused exercise, and the exam desktop for its CKA, CKAD and CKS playgrounds needs the paid plan. iximiuz Labs gives a single-click signup and real VMs, with a daily cap. KodeKloud's free daily task is a good habit tracker, but the one-task-per-day rule means you cannot binge it.

Codespaces pairs best with our challenges, because the fork, the editor and the pull request live in one place. 120 core hours sounds like a lot, but on a 2-core machine it is about 60 hours a month, and a Codespace you forget to stop keeps counting until it times out. kind runs a cluster as Docker containers, so on a laptop with Docker it is the fastest way to a real `kubectl rollout undo`.

:::note
Docker's Play with Docker and Play with Kubernetes sites still load, but both show a deprecation notice saying they are unavailable from 1 March 2026. Docker points to its [labs in Docker Docs](https://docs.docker.com/guides/?tags=labs) instead.
:::

## A two-week practice plan

The plan below uses only free tools and about an hour a day. The first week stays in the browser. The second week moves each skill onto something real, so every simulator session has a real follow-up.

| Day | Practice                                                                                                             | Done when                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1   | [Linux tutorial](/games/linux-terminal), all six lessons                                                             | You can count bash accounts with one pipeline                 |
| 2   | [Docker simulator](/games/docker-terminal-simulator) lessons, then the volume task above                             | You can explain why `pgdata` survived `docker rm -f`          |
| 3   | [Git Concepts](/games/git-concepts-simulator), then [merge conflicts](/games/git-merge-conflict-simulator)           | You finish the rebase lesson with `--theirs`                  |
| 4   | [Kubernetes simulator](/games/kubernetes-terminal-simulator) and the [scheduler](/games/k8s-scheduler)               | Revision 2 shows up and Level 2 is placed                     |
| 5   | [Terraform simulator](/games/terraform-terminal-simulator), the `ami` task                                           | You can predict replace versus update before you run the plan |
| 6   | [Postgres simulator](/games/postgres-terminal-simulator) and [Advent of Postgres Day 1](/advent-of-postgres/day-1)   | Your Day 1 answer is accepted                                 |
| 7   | [On-Call](/games/on-call) and the [Incident Commander](/games/incident-commander-simulator)                          | You can say why each of your decisions helped or hurt         |
| 8   | Open a Codespace on your fork of the challenges repo, do [Script It](/challenges/script-it)                          | CI passes on your pull request                                |
| 9   | [Shrink the Image](/challenges/shrink-the-image)                                                                     | The image is under 200 MB and runs as a normal user           |
| 10  | Install kind in the Codespace, create a cluster, repeat the day 4 rollout, then `kubectl rollout undo`               | Pods run `nginx:1.27` again                                   |
| 11  | [Fix the Deployment](/challenges/fix-the-deployment)                                                                 | CI passes on the kind cluster                                 |
| 12  | [Terraform State Puzzle](/games/terraform-puzzle), then [Fix the Network Module](/challenges/fix-the-network-module) | All eight puzzles solved, CI plans the module                 |
| 13  | [Write the Alerts](/challenges/write-the-alerts) after the [PromQL Playground](/games/promql-playground)             | `promtool` tests pass                                         |
| 14  | One Killercoda or iximiuz scenario on a topic you found hard                                                         | You finish it inside the free time limit                      |

On any day you finish early, take the matching quiz. If a day takes much longer than an hour, split it, and keep the order. Each second-week day repeats a first-week skill on a real tool, and that repetition is the point of the plan.

## What we would do

If you are starting from zero, spend two or three evenings in the browser simulators. They remove the setup cost and show you the state change behind each command, which is hard to see in a real terminal. Then stop collecting simulator completions and move to a real environment. For most people that means a Codespace with kind installed, because it costs nothing within the free hours and it runs on a real Linux machine.

Use the challenges as your checkpoints. Each one is a ticket with a grader, and passing CI on a real Dockerfile, manifest or Terraform module is a better signal of progress than any quiz score. If you want a map of what to learn after this, our [DevOps knowledge map](/posts/devops-knowledge-map) puts the 12 areas in order, and [Linux, Git, Docker: why that order matters](/posts/linux-git-docker-learning-order) explains the first three.
