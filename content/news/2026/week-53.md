---
title: "DevOps Weekly Digest - Week 53, 2026"
date: "2026-12-28"
summary: "Kubernetes v1.38, Amazon Aurora now supports PostgreSQL 18.7, 17.12 and Highlights from Git 2.98, plus 22 more DevOps updates from week 53."
---

## 📌 This week in short

<!-- editor-intro: 2-4 plain lines from the editor go between these markers. Empty renders nothing. -->
<!-- /editor-intro -->

**[Kubernetes v1.38: Per-Pod PID Limits in Alpha](https://kubernetes.io/blog/2026/12/23/kubernetes-v1-38-per-pod-pid-limits/)**
Kubernetes Blog · Dec 23
Kubernetes v1.38 introduces an Alpha feature that lets individual Pods set their own process ID (PID) limits.

**[Amazon Aurora now supports PostgreSQL 18.7, 17.12, 16.16, 15.20, and 14.25](https://aws.amazon.com/about-aws/whats-new/2026/12/amazon-aurora-postgresql-18-7-17-12-16-16-15-20-14-25/)**
AWS What's New · Dec 23
Amazon Aurora PostgreSQL-Compatible Edition now supports PostgreSQL versions 18.7, 17.12, 16.16, 15.20, and 14.25, which include bug fixes from the PostgreSQL community and Aurora-specific...

**[Highlights from Git 2.98](https://blog.github.com/open-source/git/highlights-from-git-2-98/)**
GitHub Blog · Dec 21
Git 2.98 speeds up pushes into large repositories and improves performance for repositories sharing objects through alternates, while the project prepares for Git 3.0.

## 🚀 Releases

- **OpenTofu** [1.13.13](https://github.com/opentofu/opentofu/releases/tag/v1.13.13) (also 1.12.15)
- **Grafana** [13.4.1](https://github.com/grafana/grafana/releases/tag/v13.4.1) (also 13.3.4, 13.2.9, 13.1.13, 13.0.16 and 12.4.18)
- **containerd** [2.4.4](https://github.com/containerd/containerd/releases/tag/v2.4.4) (also 2.3.9 and 2.0.15)

## ⚓ Kubernetes

**[Kubernetes v1.38: Seccomp profiles from OCI registries (alpha)](https://kubernetes.io/blog/2026/12/22/kubernetes-v1-38-seccomp-profiles-from-oci-registries-alpha/)**
Kubernetes Blog · Dec 22
A seccomp profile restricts which system calls a container can make. Kubernetes v1.38 lets a Pod pull its seccomp profile from an OCI registry, the same way it pulls its container images.

**[Kubernetes v1.38: kubectl user preferences (kuberc) are now stable](https://kubernetes.io/blog/2026/12/21/kubernetes-v1-38-kubectl-kuberc-stable/)**
Kubernetes Blog · Dec 21
Kubernetes has always been rather strict when it comes to backwards compatibility. You can read about it in the version skew policy or in the deprecation policy.

**[Remediating CVEs across the stack](https://www.cncf.io/blog/2026/12/23/remediating-cves-across-the-stack/)**
CNCF Blog · Dec 23
Back-to-back CVE announcements bring a stack of work: identify affected components, test the fixes, track upstream releases, and get patches into production.

## ☁️ Cloud Native

**[When OpenTelemetry context survives a message broker, and when it doesn’t](https://www.cncf.io/blog/2026/12/25/when-opentelemetry-context-survives-a-message-broker-and-when-it-doesnt/)**
CNCF Blog · Dec 25
A request comes in over HTTP, a service publishes a message to Kafka, and another service picks it up. Both services create spans and nothing logs an error.

**[Amazon ECS Service Connect now supports FIPS mode for service-to-service communication](https://aws.amazon.com/about-aws/whats-new/2026/12/ecs-service-connect-fipsmode/)**
AWS What's New · Dec 23
Amazon Elastic Container Service (Amazon ECS) Service Connect now supports Federal Information Processing Standard (FIPS) mode on AWS Fargate, Amazon EC2, and Amazon ECS Managed Instances.

**[Docker Sandboxes, Local vs. Cloud: Where Each Agent Task Should Run](https://www.docker.com/blog/docker-sandboxes-local-vs-cloud/)**
Docker Blog · Dec 21
Docker Sandboxes runs the same microVM on your laptop and in the cloud. Learn which agent tasks belong where, and how to move a sandbox in one command.

**[My 2026 in Agents](https://www.docker.com/blog/my-2026-in-agents/)**
Docker Blog · Dec 22
In March, I told a colleague: "We won't give AI write access to our GitHub repos. Full stop." Now, in December, my team of agents pushes signed commits to my repos every day, and my part is mostly decisions. I changed my mind.

**[How to Sandbox Claude Code: Run It Unattended, Safely](https://www.docker.com/blog/how-to-sandbox-claude-code/)**
Docker Blog · Dec 21
A Claude Code sandbox lets you turn off permission prompts and step away. Learn what it has to contain and how to set one up in four commands.

## 🔄 CI/CD

**[What's new in Git 2.98.0?](https://about.gitlab.com/blog/whats-new-in-git-2-98-0/)**
GitLab Blog · Dec 21
The Git project released Git 2.98.0 on December 21, 2026. Let's look at some of the highlights of the release, including contributions from the Git team at GitLab.

**[What if your data analytics agent can learn in between requests?](https://blog.github.com/ai-and-ml/github-copilot/qubot-season-two-how-githubs-in-house-analytics-agent-learned-to-dream/)**
GitHub Blog · Dec 22
This is a first step toward a self-improving analytics agent.

**[These are the Copilot skills GitHub employees use every day](https://blog.github.com/ai-and-ml/github-copilot/these-are-the-copilot-skills-github-employees-use-every-day/)**
GitHub Blog · Dec 21
Five GitHub employees share how they work, what they automate, and how you can build a skill of your own.

## 📊 Observability

**[KubeCon + CloudNativeCon North America 2026: Observability notes from a 13,000-Kilometer journey to Salt Lake City](https://www.cncf.io/blog/2026/12/22/kubecon-cloudnativecon-north-america-2026-observability-notes-from-a-13000-kilometer-journey-to-salt-lake-city/)**
CNCF Blog · Dec 22
Team tracks to Salt Lake City KubeCon + CloudNativeCon North America 2026 brought the community back to Salt Lake City.

**[What’s new in AI infrastructure and orchestration in December](https://cloud.google.com/blog/topics/ai-infrastructure/whats-new-in-ai-infrastructure-this-month/)**
Google Cloud Blog · Dec 21
In the final weeks of the year, the pace of Google Cloud’s AI infrastructure and orchestration news didn’t slow down one bit.

## 🔐 Security

**[Amazon RDS for PostgreSQL announces Extended Support minor versions 13.23-rds.20261112 ,12.22-rds.20261113, and 11.22-rds.20261202](https://aws.amazon.com/about-aws/whats-new/2026/12/amazon-rds-postgresql-extended-support/)**
AWS What's New · Dec 22
Amazon Relational Database Service (RDS) for PostgreSQL announces Amazon RDS Extended Support minor versions 13.23-rds.20261112 ,12.22-rds.20261113, and 11.22-rds.20261202.

**[Cloud CISO Perspectives: 3 cloud security lessons from 2026](https://cloud.google.com/blog/products/identity-security/cloud-ciso-perspectives-3-cloud-security-lessons-from-2026/)**
Google Cloud Blog · Dec 21
Welcome to the second Cloud CISO Perspectives for December 2026. Today, Chris Betz looks back at how 2026 changed cybersecurity, and what that means for the year ahead.

**[PHP Security Release: CVE-2026-151070 and CVE-2026-128988](https://www.harness.io/blog/php-security-release-cve-2026-151070-cve-2026-128988)**
Harness Blog · Dec 21
PHP 8.2.37, 8.3.38, 8.4.29, 8.5.14 and 8.6.1 fix 15 CVEs, including SQL and command injection bugs. See who is affected, how to detect attacks and patch.

## 💾 Databases

**[Pgpool-II 4.8.0 released.](https://www.postgresql.org/about/news/pgpool-ii-480-released-3503/)**
PostgreSQL News · Dec 23
Pgpool Global Development Group is pleased to announce the availability of Pgpool-II 4.8.0. This is the first stable release of Pgpool-II 4.8.x.

**[pg\_parallel\_bulkload: parallel bulk loader for PostgreSQL 18](https://www.postgresql.org/about/news/pg_parallel_bulkload-parallel-bulk-loader-for-postgresql-18-3500/)**
PostgreSQL News · Dec 23
pg\_parallel\_bulkload is a bulk loader for PostgreSQL 18, designed to be compatible with pg\_bulkload. It uses parallel workers that share the work of reading the input, converting tuples, writing heap pages, and building B-tree indexes.

## 🌐 Platforms

**[Beyond prefill-decode: scaling open-weight multimodal LLMs with TEPD disaggregation](https://blog.cloudflare.com/tepd-disaggregation/)**
Cloudflare Blog · Dec 23
Standard prefill-decode disaggregation falls short for serving multimodal LLMs at scale. Here’s how we disaggregated the tokenizer and vision encoder to enable more efficient routing and greater throughput.

**[Introducing Autonomous WAF: The attack is in the pattern](https://blog.cloudflare.com/autonomous-waf/)**
Cloudflare Blog · Dec 22
AI agents probe applications with requests that look harmless one at a time. Autonomous WAF watches how a zone's traffic behaves over minutes, spots attack campaigns and anomalies, and recommends a rule to stop them.

**[Lessons from the front lines: Defending against AI-powered cyber attacks](https://blog.cloudflare.com/defending-against-ai-powered-cyber-attacks/)**
Cloudflare Blog · Dec 22
Incident response calls have jumped 3,000% since December 1 as attackers deploy agentic frameworks against non-production sites, APIs, and stolen tokens. Here is how those attacks unfold and how to block them.

## 📰 Misc

**[Agentic AI resilience requires more than automating SRE firefighting](https://thenewstack.io/agentic-ai-sre-resilience/)**
The New Stack · Dec 23
Using artificial intelligence for site reliability engineering - AI SRE - is an obvious and increasingly popular use of the...

## ✍️ From DevOps Daily this week

- [2026 in DevOps: Incidents, CVEs and Releases That Mattered](/posts/2026-in-devops-year-in-review)
- [Terraform State Backups With Plakar: Restore, Catch Tampering](/posts/terraform-state-backup-plakar)
- [CISA KEV in Numbers: 1,861 Exploited CVEs, Who and How Fast](/posts/cisa-kev-exploited-cves-in-numbers)
- [Tailscale vs Cloudflare Tunnel vs WireGuard on a Droplet](/posts/tailscale-cloudflare-tunnel-wireguard-droplet)
- [Neon Branch per AI Agent Task: 20 Parallel Agents, Measured](/posts/neon-branch-per-agent-task)
- [OpenObserve vs Loki vs Elasticsearch: 30M Logs, Measured](/posts/openobserve-vs-loki-vs-elasticsearch)
