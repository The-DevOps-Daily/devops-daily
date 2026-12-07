---
title: "DevOps Weekly Digest - Week 50, 2026"
date: "2026-12-07"
summary: "Enterprise Live Migrations is now generally available and Private vulnerability reporting is reshaping open, plus 23 more DevOps updates from week 50."
---

## 📌 This week in short

<!-- editor-intro: 2-4 plain lines from the editor go between these markers. Empty renders nothing. -->
re:Invent week was mostly agents: AWS DevOps Agent is now Ops Agent, and its code change risk analysis is out of preview.
GitHub now blocks `pull_request_target` by default on public repos, so check any workflow that should still run on fork PRs.
Also worth a look: Azure DevOps live migrations to GitHub went GA, and DigitalOcean shipped a Secrets Manager.
<!-- /editor-intro -->

**[Enterprise Live Migrations is now generally available](https://devblogs.microsoft.com/devops/elm/)**
Azure DevOps Blog · Dec 1
Move Azure DevOps repositories to GitHub Enterprise Cloud with data residency while minimizing disruption We’re excited to announce the general availability of Azure DevOps Enterprise Live...

**[Private vulnerability reporting is reshaping open source security on GitHub](https://blog.github.com/security/vulnerability-research/private-vulnerability-reporting-is-reshaping-open-source-security-on-github/)**
GitHub Blog · Nov 30
More repositories are opening a private channel for vulnerability reports - and researchers are using it at record scale.

**[AWS Ops Agent code change risk analysis is now generally available](https://aws.amazon.com/about-aws/whats-new/2026/12/ops-agent-code-change-analysis/)**
AWS What's New · Dec 2
AWS Ops Agent (formerly DevOps Agent) code change risk analysis is now generally available.

## 🚀 Releases

- **Kubernetes** [1.38.0-rc.0](https://github.com/kubernetes/kubernetes/releases/tag/v1.38.0-rc.0)
- **OpenTofu** [1.13.11](https://github.com/opentofu/opentofu/releases/tag/v1.13.11) (also 1.12.13)
- **Argo CD** [3.6.4](https://github.com/argoproj/argo-cd/releases/tag/v3.6.4) (also 3.5.10 and 3.4.16)
- **Prometheus** [3.13.6](https://github.com/prometheus/prometheus/releases/tag/v3.13.6)
- **Istio** [1.32.1](https://github.com/istio/istio/releases/tag/1.32.1) (also 1.31.5 and 1.30.9)
- **containerd** [2.4.3](https://github.com/containerd/containerd/releases/tag/v2.4.3) (also 2.3.8)

## ⚓ Kubernetes

**[How GKE customers use Managed Lustre to keep accelerators busy during AI training and inference](https://cloud.google.com/blog/products/containers-kubernetes/ai-training-and-kv-cache-inference-on-gke-with-managed-lustre/)**
Google Cloud Blog · Dec 4
As enterprise AI usage evolves from isolated model experiments to massive multi-node training runs and long-context agentic inference, the primary bottleneck shifts from raw compute to intensive data movement.

**[DigitalOcean Secrets Manager is now generally available: Manage credentials for your agents and applications in one place](https://www.digitalocean.com/blog/secrets-manager-now-generally-available)**
DigitalOcean Blog · Dec 4
An agent may need to call a tool thousands of times. Does it ever need to see the secret?

**[OpenTelemetry-powered distributed tracing and Kubernetes events in OpenChoreo](https://opentelemetry.io/blog/2026/openchoreo-tracing-and-k8s-events/)**
OpenTelemetry Blog · Dec 4
Getting code from a developer’s editor into production means building it, testing it, deploying it, and then understanding how it behaves once it’s running.

**[CRI-O ended support for container-level restore](https://www.cncf.io/blog/2026/12/04/cri-o-ended-support-for-container-level-restore/)**
CNCF Blog · Dec 4
TL;DR Background: Checkpoint and restore in CRI-O CRI-O is a container runtime that Kubernetes uses to run containers on each node. Normally, starting a container launches its application from the beginning.

**[Announcing GKE self-service scaling to 5,000 nodes, in five minutes or less](https://cloud.google.com/blog/products/containers-kubernetes/fast-self-service-gke-scaling-to-5000-nodes/)**
Google Cloud Blog · Dec 3
Do you have a workload that needs a lot of nodes, stat? Good news! You can now scale a Google Kubernetes Engine (GKE) cluster to 5,000 nodes without putting in a support ticket, and scale to that level in under five minutes.

## ☁️ Cloud Native

**[Introducing AWS Continuum for software supply chain (Preview)](https://aws.amazon.com/about-aws/whats-new/2026/12/continuum-software-supply-chain-preview/)**
AWS What's New · Dec 1
Today, AWS announces the preview of AWS Continuum for software supply chain, a capability of AWS Continuum that helps protect developers and AI agents from supply chain attacks, so teams can build on open source with confidence.

**[Announcing Docker VMM GA](https://www.docker.com/blog/announcing-docker-vmm-ga/)**
Docker Blog · Dec 1
Docker VMM is now generally available in Docker Desktop 4.101 for macOS, Windows (x86), and Linux, with faster file access and memory returned after jobs.

**[Docker and the move to post-quantum cryptography](https://www.docker.com/blog/docker-and-the-move-to-post-quantum-cryptography/)**
Docker Blog · Dec 4
On December 2, the NSA advised organizations to speed up their move to post-quantum cryptography. A joint statement from ONCD, NSA and CISA said recent advances do not present an immediate and widespread threat.

## 🔄 CI/CD

**[AWS Continuum for penetration testing: continuous penetration testing and threat modeling now generally available](https://aws.amazon.com/about-aws/whats-new/2026/12/continuum-continuous-pentest-ga/)**
AWS What's New · Dec 1
AWS Continuum for penetration testing, formerly AWS Security Agent, now offers continuous penetration testing and threat modeling as generally available. Both capabilities were previously in preview.

**[Gitea Wrapped: your year on Gitea, as a story you can share](https://blog.gitea.com/release-of-gitea-wrapped/)**
Gitea Blog · Dec 6
It's December, time to look back. Gitea Wrapped, inspired by Spotify Wrapped, turns your year on Gitea into a short story: how much you contributed, when you work, which repositories took most of your time, and what you reviewed, merged...

## 📊 Observability

**[agento11y: open source safety and observability for local coding agents, by Grafana Labs](https://grafana.com/blog/agento11y-open-source-safety-and-observability-for-local-coding-agents-by-grafana-labs/)**
Grafana Blog · Dec 2
If there was an incident at your company where an agent leaked credentials or took down production, could you immediately confirm the agent wasn’t yours?

**[Lessons from production: Scaling OpenTelemetry and measuring eBPF overhead](https://www.cncf.io/blog/2026/12/02/lessons-from-production-scaling-opentelemetry-and-measuring-ebpf-overhead/)**
CNCF Blog · Dec 2
Why the data had to get better In December 2025 we shared how we built an observability platform with OpenTelemetry (OTel) and a central LGTM backend (Loki, Grafana, Tempo, Mimir).

## 🔐 Security

**[How do you build securely when AI is writing more of the code?](https://blog.github.com/security/application-security/how-do-you-build-securely-when-ai-is-writing-more-of-the-code/)**
GitHub Blog · Dec 2
AI writes more code, faster, but security still needs your judgment. See how GitHub combines static and AI-powered security analysis, right where you work.

**[Varlock is joining Cloudflare](https://blog.cloudflare.com/varlock-joins-cloudflare/)**
Cloudflare Blog · Dec 2
to bring structured schema validation and security guardrails to environment variables. Together, we are building open standards to protect secrets across local development, production, and AI workflows.

## 💾 Databases

**[IvorySQL 6.0 Released - Based on PostgreSQL 19.0 with new Oracle Compatibility Features and Real-time Query Analytics](https://www.postgresql.org/about/news/ivorysql-60-released-based-on-postgresql-190-with-new-oracle-compatibility-features-and-real-time-query-analytics-3464/)**
PostgreSQL News · Dec 5
Dear Community, We are pleased to announce the release of IvorySQL 6.0, based on PostgreSQL 19.0.

**[pg\_dbms\_job v2.1 released](https://www.postgresql.org/about/news/pg_dbms_job-v21-released-3466/)**
PostgreSQL News · Dec 5
Jonkoping, Sweden - December 04, 2026 PostgreSQL DBMS\_JOB compatibility extension pg\_dbms\_job is a new PostgreSQL extension to create, manage and use Oracle-style DBMS\_JOB scheduled job.

## 🌐 Platforms

**[Flattening PostgreSQL vector index memory with AlloyDB ScaNN](https://cloud.google.com/blog/products/databases/alloydb-scann-index-automatic-vector-compression/)**
Google Cloud Blog · Dec 3
Scaling your retrieval-augmented generation (RAG) applications doesn’t have to mean compromising on search performance.

**[The migration pattern that turns rollback into a config change, not a fire drill](https://thenewstack.io/compute-pointer-migration-rollback/)**
The New Stack · Dec 6
Every data platform migration has the same hidden variable: the cost of a bad rollback.

**[Project Quantum Leap: Cloudflare will be fully post-quantum in 2027](https://blog.cloudflare.com/project-quantum-leap/)**
Cloudflare Blog · Dec 3
Cloudflare spent almost a decade helping push the industry to post-quantum cryptography.

**[Post-quantum cryptography is still safe](https://blog.cloudflare.com/pq-is-still-safe/)**
Cloudflare Blog · Dec 1
Anthropic published new math on the lattice problems behind post-quantum cryptography. The attacks need quantum computers that don't exist, and runtimes longer than the life of the galaxy.

## 📰 Misc

**[Visual Studio Code 1.149](https://code.visualstudio.com/updates/v1_149)**
VS Code Blog · Dec 2
Learn what's new in Visual Studio Code 1.149

**[Technical report on the unified GitHub Copilot inline suggestions model](https://code.visualstudio.com/blogs/2026/12/01/technical-report-building-unified-inline-code-editing-model)**
VS Code Blog · Dec 1
Explore the full technical report on training, evaluation, and editor design behind GitHub Copilot's new unified inline code editing model.

## ✍️ From DevOps Daily this week

- [Cloudflare Workers Free Plan Limits, Measured](/posts/cloudflare-workers-free-plan-limits-measured)
- [Six Ways a Cron Job Fails Quietly, and the Smallest Fix for Each](/posts/cron-failure-modes-smallest-fix)
- [Falco vs Tetragon: What Your Containers Do at Runtime, Measured](/posts/falco-vs-tetragon-runtime-security-measured)
- [Where RSA Still Hides in Your Stack: We Scanned SSH, TLS, DKIM and JWTs](/posts/where-rsa-still-hides-in-your-stack)
- [Best Supabase Alternatives in 2027: Free Plans Side by Side, and What Happens When a Project Goes Idle](/posts/supabase-alternatives-2027)
- [Email Verification Codes: What Works Today and What Is Still a Draft, Tested](/posts/email-verification-codes-what-works-today)
