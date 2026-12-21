---
title: "DevOps Weekly Digest - Week 52, 2026"
date: "2026-12-21"
summary: "Kubernetes v1.38, etcd Patch Releases and PgBouncer 1.26.2 released, plus 22 more DevOps updates from week 52."
---

## 📌 This week in short

<!-- editor-intro: 2-4 plain lines from the editor go between these markers. Empty renders nothing. -->
<!-- /editor-intro -->

**[Kubernetes v1.38: A Better Way to Configure File Owner of Volume Files](https://kubernetes.io/blog/2026/12/18/kubernetes-v1-38-atomic-write-volume-user-fields-beta/)**
Kubernetes Blog · Dec 18
With the recent release Kubernetes v1.38, file user ownership (UID) fields for configMap, secret, downwardAPI and projected volumes were promoted to beta.

**[etcd Patch Releases: v3.7.5, v3.6.18, v3.5.37](https://etcd.io/blog/2026/dec-15-patch-release/)**
etcd Blog · Dec 15
SIG-etcd has published patch releases for all three supported versions of etcd v3.7.5, v3.6.18 and v3.5.37.

**[PgBouncer 1.26.2 released - Security release](https://www.postgresql.org/about/news/pgbouncer-1262-released-security-release-3491/)**
PostgreSQL News · Dec 15
PgBouncer 1.26.2 has been released. This release fixes a number of security issues.

## 🚀 Releases

- **Kubernetes** [1.38.0](https://github.com/kubernetes/kubernetes/releases/tag/v1.38.0)
- **OpenTofu** [1.13.12](https://github.com/opentofu/opentofu/releases/tag/v1.13.12) (also 1.12.14)
- **Argo CD** [3.6.7](https://github.com/argoproj/argo-cd/releases/tag/v3.6.7) (also 3.5.13 and 3.4.19)
- **Istio** [1.32.2](https://github.com/istio/istio/releases/tag/1.32.2) (also 1.31.6 and 1.30.10)
- **Cilium** [1.20.6](https://github.com/cilium/cilium/releases/tag/1.20.6) (also 1.19.12 and 1.18.18)

## ⚓ Kubernetes

**[Kubernetes v1.38: Workload-Aware Scheduling Core Is Now Beta](https://kubernetes.io/blog/2026/12/17/kubernetes-v1-38-workload-aware-scheduling/)**
Kubernetes Blog · Dec 17
AI/ML training, batch processing and other distributed workloads need the scheduler to treat a group of Pods as one unit: place all of it or none of it, keep it close together on the network, and preempt it as a whole rather than Pod by...

**[Kubernetes v1.38: The Lotus of the Heart](https://kubernetes.io/blog/2026/12/16/kubernetes-v1-38-release/)**
Kubernetes Blog · Dec 16
Editors: Aaron Braundmeier, Arsh Sharma, Kirti Goyal, Omar Nasser, Sayan Chowdhury, Urvashi Choubey Similar to previous releases, the release of Kubernetes v1.38 introduces new Stable, Beta, and Alpha features.

**[Co-designing fully open frontier AI on Cloud TPUs with Ai2 (Allen Institute for AI)](https://cloud.google.com/blog/products/ai-machine-learning/co-designing-the-next-olmo-model-on-google-cloud-tpus/)**
Google Cloud Blog · Dec 18
Google Cloud and the Seattle-based Ai2 (Allen Institute for AI) co-designed and trained the next version of Olmo from scratch on Cloud TPUs. Ai2 owned the architecture, Dolma data, training recipe, and evaluations.

**[1M sandboxes in under 28 seconds: Scaling Agent Substrate on GKE for RL](https://cloud.google.com/blog/topics/ai-infrastructure/scaling-agent-substrate-on-gke-1m-rl-sandboxes-in-28s/)**
Google Cloud Blog · Dec 17
In agentic reinforcement learning (RL), a model doesn’t just predict the next token, it learns by doing.

## ☁️ Cloud Native

**[Upcoming changes to NATS Server release process](https://nats.io/blog/nats-server-release-process-changes/)**
NATS Blog · Dec 15
Beginning January 15th, 2027, patch releases will only be published for the current minor version of the NATS Server. Today, NATS publishes patches for the 2.15 (N) and 2.14 lines (N-1).

**[What we shipped on Docker Hub in 2026](https://www.docker.com/blog/what-we-shipped-on-docker-hub-in-2026/)**
Docker Blog · Dec 18
Docker Hub is the world's largest container registry, serving more than 20 billion pulls a month.

**[Istio PQC Update](https://www.cncf.io/blog/2026/12/18/istio-pqc-update/)**
CNCF Blog · Dec 18
Discussion regarding the recent NSA advisory on post-quantum cryptography and its implications for Istio.

**[How to Use Docker Sandboxes with Cline](https://www.docker.com/blog/docker-sandboxes-cline/)**
Docker Blog · Dec 17
Run Cline in a sandbox with auto-approve on. Docker Sandboxes keeps its edits in a private Git clone so you can review each commit before it reaches your files.

## 🔄 CI/CD

**[Go beyond the diff to catch breaking changes before they merge](https://about.gitlab.com/blog/code-review-lite-and-standard/)**
GitLab Blog · Dec 17
As teams write more code with AI agents, more merge requests reach review every day, and AI code review gives each one a first pass. Most AI code reviews focus on the diff.

## 📊 Observability

**[88+ top gen AI how-to guides for enterprise](https://cloud.google.com/blog/products/ai-machine-learning/top-gen-ai-how-to-guides-for-enterprise/)**
Google Cloud Blog · Dec 18
The best way to learn AI is by building. From finding quick ways to deploy open models to building complex, multi-agentic systems, it’s easy to feel overwhelmed by the sheer volume of resources out there.

**[Instrumenting Spring Boot 4 with the OpenTelemetry starter and Micrometer](https://www.cncf.io/blog/2026/12/17/instrumenting-spring-boot-4-with-the-opentelemetry-starter-and-micrometer/)**
CNCF Blog · Dec 17
Key takeaways Spring Boot’s spring-boot-starter-opentelemetry and the OpenTelemetry community’s opentelemetry-spring-boot-starter configure different instrumentation paths, so choose one before copying dependencies or properties.

**[Transform processor reaches v1](https://opentelemetry.io/blog/2026/transform-processor-v1/)**
OpenTelemetry Blog · Dec 15
The Transform Processor is now v1. Starting with opentelemetry-collector-contrib v1.6.0, the Transform Processor is stable for traces, metrics, and logs.

## 🔐 Security

**[Gitea 28.5.0 is released](https://blog.gitea.com/release-of-28.5.0/)**
Gitea Blog · Dec 17
We are excited to announce the release of Gitea 28.5.0, the fifth maintenance release for the 28 series. It contains 22 security fixes, so we strongly recommend that all users upgrade.

**[pg\_yaap v0.0.5 - independent vectorized OLAP engine as a PostgreSQL 18 extension](https://www.postgresql.org/about/news/pg_yaap-v005-independent-vectorized-olap-engine-as-a-postgresql-18-extension-3495/)**
PostgreSQL News · Dec 18
Hi, I would like to announce pg\_yaap v0.0.5, an Apache-2.0 licensed PostgreSQL extension that adds an independent query optimizer and a multi-process vectorized execution engine for analytical SELECT workloads, running directly on...

**[Reliability and Security Share More Signals Than We Think](https://opentelemetry.io/blog/2026/reliability-and-security-share-more-signals/)**
OpenTelemetry Blog · Dec 17
This is the second post in a series on observing the same system with OpenTelemetry. The first post, When Missing Telemetry Is the Signal, covers how to tell when you’ve lost visibility.

## 💾 Databases

**[Amazon RDS for Db2 now supports major version upgrades to Db2 12.1](https://aws.amazon.com/about-aws/whats-new/2026/12/amazon-rds-db2-major-version-upgrade)**
AWS What's New · Dec 18
Amazon Relational Database Service (Amazon RDS) for Db2 now supports in-place major version upgrades from Db2 11.5 to Db2 12.1.5 and later.​ ​​​You can upgrade by modifying the DB instance using the AWS Management Console, the AWS...

**[Amazon ElastiCache now supports Valkey 9.2](https://aws.amazon.com/about-aws/whats-new/2026/12/amazon-elasticache-valkey-9-2/)**
AWS What's New · Dec 16
bringing the latest community-driven innovations from the Valkey open source project.

**[Amazon RDS for MariaDB supports MariaDB minor version 10.11.20, 11.4.14, 11.8.10, and 12.3.4](https://aws.amazon.com/about-aws/whats-new/2026/12/amazon-rds-mariadb-community-versions/)**
AWS What's New · Dec 16
Starting today, Amazon Relational Database Service (Amazon RDS) for MariaDB supports MariaDB minor version 10.11.20, 11.4.14, 11.8.10, and 12.3.4, the latest minor released by community MariaDB.

**[Sprites 2.0](https://fly.io/blog/sprites-2/)**
Fly.io Blog · Dec 15
In just a few days, it will be a year since we revealed our computers-for-agents ambitions with the launch of Sprites. We were already firm in our belief that agents were going to need more than sandboxes.

## 🌐 Platforms

**[Observing BGP during an RPKI outage](https://blog.cloudflare.com/bgp-during-rpki-outage/)**
Cloudflare Blog · Dec 18
On November 18, 2026, the RIPE NCC published a renewed RPKI Trust Anchor certificate that caused an RPKI outage for some networks. Here we take a look at how this RPKI outage impacted BGP, and suggest mitigations for the future.

**[Programmable Flow Protection is now generally available](https://blog.cloudflare.com/programmable-flow-protection-ga/)**
Cloudflare Blog · Dec 14
Programmable Flow Protection is now GA for Magic Transit, letting you filter custom UDP traffic with C programs verified via pfp-verifier. Test logic locally, replay PCAPs, and roll out rules safely for gaming, media, QUIC, and VPNs.

## 📰 Misc

**[Visual Studio Code 1.151](https://code.visualstudio.com/updates/v1_151)**
VS Code Blog · Dec 15
Learn what's new in Visual Studio Code 1.151

## ✍️ From DevOps Daily this week

- [Unleash Self-Hosted: How Fast a Flag Flip Reaches 100 Clients](/posts/unleash-flag-propagation)
- [Continuous Profiling, Measured: Find the CPU You Pay For](/posts/continuous-profiling-parca-measured)
- [Dirty Wrap CVE-2026-145930: Can Your Containers Reach kTLS?](/posts/dirty-wrap-cve-2026-145930-ktls)
- [Runbook Q&A Bot on DigitalOcean: What It Costs per Month](/posts/digitalocean-runbook-bot-monthly-cost)
- [Terraform Supply Chain Security After the HashiCorp CI Breach](/posts/terraform-supply-chain-security-hashicorp-breach)
- [The Neon Autoscaler, Measured: Seconds to Scale Up, p99 During the Ramp, and What a Spike Costs](/posts/neon-autoscaler-measured)
