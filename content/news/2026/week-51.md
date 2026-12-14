---
title: "DevOps Weekly Digest - Week 51, 2026"
date: "2026-12-14"
summary: "Security Release, Patching Kubernetes Without a Release and AWS Advanced Rust Driver Wrapper is generally available, plus 22 more from week 51."
---

## 📌 This week in short

<!-- editor-intro: 2-4 plain lines from the editor go between these markers. Empty renders nothing. -->
<!-- /editor-intro -->

**[Security Release: Helm v4.3.3 and v3.22.2](https://helm.sh/blog/security-release-v4.3.3-v3.22.2)**
Helm Blog · Dec 7
On 2026-12-06 the Helm project published seven security advisories affecting the Helm CLI and SDK ().

**[Patching Kubernetes Without a Release: How DigitalOcean Closed CVE-2026-124275 Before Disclosure](https://www.digitalocean.com/blog/patching-kubernetes-without-release)**
DigitalOcean Blog · Dec 11
Setting the stakes Every Kubernetes cluster has one front door: kube-apiserver.

**[AWS Advanced Rust Driver Wrapper is generally available](https://aws.amazon.com/about-aws/whats-new/2026/12/aws-rust-driver-wrapper-ga/)**
AWS What's New · Dec 10
The Amazon Web Services (AWS) Advanced Rust Driver Wrapper is now generally available for use with Amazon RDS and Amazon Aurora PostgreSQL and MySQL-compatible databases.

## 🚀 Releases

- **Kubernetes** [1.38.0-rc.1](https://github.com/kubernetes/kubernetes/releases/tag/v1.38.0-rc.1) (also 1.37.4, 1.36.8 and 1.35.12)
- **Terraform** [1.17.3](https://github.com/hashicorp/terraform/releases/tag/v1.17.3)
- **Moby (Docker Engine)** [29.10.2](https://github.com/moby/moby/releases/tag/docker-v29.10.2)
- **Helm** [4.3.3](https://github.com/helm/helm/releases/tag/v4.3.3) (also 3.22.2)
- **Argo CD** [3.6.6](https://github.com/argoproj/argo-cd/releases/tag/v3.6.6) (also 3.5.12 and 3.4.18)
- **Prometheus** [3.17.0](https://github.com/prometheus/prometheus/releases/tag/v3.17.0) (also 3.13.7)
- **Grafana** [13.4.0](https://github.com/grafana/grafana/releases/tag/v13.4.0) (also 13.3.3, 13.2.8, 13.1.12, 13.0.15 and 12.4.17)

## ⚓ Kubernetes

**[How to choose the right architecture for your AI agents](https://cloud.google.com/blog/topics/ai-infrastructure/choose-the-right-topology-for-ai-agents/)**
Google Cloud Blog · Dec 10
For almost every team, moving AI agents from prototypes to production workloads exposes the same operational headaches: You need repeatable environments with the right repos and tools ready to go.

**[CloudNativePG 1.31.0 and 1.30.3 Released!](https://www.postgresql.org/about/news/cloudnativepg-1310-and-1303-released-3480/)**
PostgreSQL News · Dec 10
The CloudNativePG Community announces the release of CloudNativePG 1.31.0 and the maintenance release 1.30.3.

**[Istio PQC Update](https://istio.io/latest/blog/2026/pqc-update/)**
Istio Blog · Dec 9
The Istio Product Security Working Group (PSWG), Steering Committee and Technical Oversight Committee would like to acknowledge and discuss the recent NSA advisory recommending the immediate adoption of post-quantum cryptography.

## ☁️ Cloud Native

**[Why curated and hardened container images must be part of the software supply chain](https://thenewstack.io/curated-hardened-container-images/)**
The New Stack · Dec 11
Modern software security has a scale problem, in addition to a visibility problem.

**[How to trace multi-stage AI agent workflows with OpenTelemetry](https://www.cncf.io/blog/2026/12/11/how-to-trace-multi-stage-ai-agent-workflows-with-opentelemetry/)**
CNCF Blog · Dec 11
A coding workflow can finish successfully after doing the same work twice. The first implementation reaches review, the reviewer asks for changes, and the agent edits the code and runs the tests again.

**[Zero-Trust Telemetry: Stopping AI-powered poisoning attacks on observability pipelines](https://www.cncf.io/blog/2026/12/09/zero-trust-telemetry-stopping-ai-powered-poisoning-attacks-on-observability-pipelines/)**
CNCF Blog · Dec 10
At KubeCon + CloudNativeCon North America 2026 in Salt Lake City, we explored an often-overlooked aspect of cloud native security: the integrity of our observability pipelines.

**[Ito.ai is Joining Docker](https://www.docker.com/blog/ito-ai-is-joining-docker/)**
Docker Blog · Dec 9
Among the many reasons I was personally so excited to join Docker was it was clear to me that the company is determined to find and hire the best.

**[How to Use Docker Sandboxes with Aider](https://www.docker.com/blog/docker-sandboxes-aider/)**
Docker Blog · Dec 8
Run Aider in Docker Sandboxes with a credentials kit that keeps your API key on the host, and use clone mode so agent-written Git hooks never reach your repo.

## 🔄 CI/CD

**[GitHub availability report: November 2026](https://blog.github.com/news-insights/company-news/github-availability-report-november-2026/)**
GitHub Blog · Dec 10
In November, we experienced five incidents that resulted in degraded performance across GitHub services.

**[sorona.xyz is not an authorized channel for Gitea vulnerabilities](https://blog.gitea.com/sorona-xyz-is-not-an-authorized-channel/)**
Gitea Blog · Dec 9
We have learned that sorona.xyz lists Gitea as one of the open source projects it runs a paid bug bounty for. The site is not affiliated with, endorsed by or authorized by the Gitea project.

## 🏗️ IaC

**[What the HashiCorp CI incident means for Pulumi users](https://www.pulumi.com/blog/hashicorp-ci-security-incident-pulumi/)**
Pulumi Blog · Dec 7
On December 7, HashiCorp published security bulletin HCSEC-2026-64 about malicious activity it detected in its CI systems on December 5.

## 📊 Observability

**[Build production-grade voice and video agents with Gemini with this reference architecture](https://cloud.google.com/blog/topics/consulting/a-reference-architecture-for-live-multimodal-agents/)**
Google Cloud Blog · Dec 11
Live audio and video agents are quickly becoming the front door to enterprise AI. Industry leaders are already prototyping live agents for customer service, financial advice, ecommerce, and troubleshooting.

**[Grafana 13.4 release: easier dashboard editing, new ways to work with Grafana Assistant, and more](https://grafana.com/blog/grafana-13-4-release-all-the-latest-features/)**
Grafana Blog · Dec 9
Grafana 13.4 is here, delivering updates that make it easier to create, edit, and manage dashboards, whether you're building visualizations yourself or working with Grafana Assistant. Below are just some of the highlights from this release.

**[Signed OpenTelemetry packages for Linux, now at packages.opentelemetry.io](https://opentelemetry.io/blog/2026/packages-opentelemetry-io/)**
OpenTelemetry Blog · Dec 8
In July, we announced the first OpenTelemetry system packages for Linux hosts: install one package, restart your Java, .NET, Node.js, or Python applications, and they are automatically instrumented. That post came with two caveats.

## 🔐 Security

**[Update on the May 2026 GitHub security incident](https://blog.github.com/security/update-on-the-may-2026-github-security-incident/)**
GitHub Blog · Dec 10
We have completed our review of this incident. In this post, we’re sharing the root cause, impact, and what we’re changing.

**[Securing the agentic supply chain with VirusTotal and Wiz](https://cloud.google.com/blog/products/identity-security/securing-the-ai-supply-chain-with-virustotal-and-wiz/)**
Google Cloud Blog · Dec 10
As agents perform more autonomous tasks, their instructions and skills can create an unmonitored blind spot in software supply chains.

**[Changes to the PostgreSQL Minor Release Schedule](https://www.postgresql.org/about/news/changes-to-the-postgresql-minor-release-schedule-3482/)**
PostgreSQL News · Dec 11
The PostgreSQL Global Development Group is announcing a change to a more frequent release schedule of its minor update releases. These releases contain fixes for bugs and security vulnerabilities.

## 💾 Databases

**[Amazon Aurora DSQL previews always-online upgrade to MVR 2026.1](https://aws.amazon.com/about-aws/whats-new/2026/12/aurora-dsql-major-version-upgrades-preview/)**
AWS What's New · Dec 8
Amazon Aurora DSQL now offers a preview of Major Version Release 2026.1 (MVR.2026.1), a new Aurora DSQL major version that features PostgreSQL 18.

## 🌐 Platforms

**[OpenAI GPT-6.3 Astra is generally available on Amazon Bedrock](https://aws.amazon.com/about-aws/whats-new/2026/12/openai-gpt-6-3-astra-on-amazon-bedrock/)**
AWS What's New · Dec 11
Today, AWS announces the general availability of OpenAI GPT-6.3 Astra, the new flagship model for complex coding, visual design, and professional work, on Amazon Bedrock.

**[Cloudflare’s forced withdrawal of 1.1.1.1 from Belgium](https://blog.cloudflare.com/1111-withdrawal-from-belgium/)**
Cloudflare Blog · Dec 10
On January 2, 2027, as a result of a recent court order, Cloudflare will stop offering its public DNS resolver 1.1.1.1 to users in Belgium.

**[What we learned from scaling Git to 40 million repos in 3 months](https://blog.cloudflare.com/scaling-artifacts-to-40-million-repos/)**
Cloudflare Blog · Dec 10
Cloudflare Artifacts is now Generally Available (GA) and on the free tier. Here's what we learned from scaling it to more than 40 million repos.

## 📰 Misc

**[Visual Studio Code 1.150](https://code.visualstudio.com/updates/v1_150)**
VS Code Blog · Dec 9
Learn what's new in Visual Studio Code 1.150

## ✍️ From DevOps Daily this week

- [Ubuntu's Auto-Updates Restarted Redis at 9 AM: How to Control When Security Updates Restart Your Services](/posts/unattended-upgrades-restarted-redis-control-service-restarts)
- [Kubernetes 1.40 Disables IPVS by Default: iptables vs IPVS vs nftables at up to 10,000 Services, Measured](/posts/kube-proxy-ipvs-removal-1-40-iptables-vs-ipvs-vs-nftables)
- [Self-Hosted GitHub Actions Runners on a Droplet: When They Beat Paid Minutes, Measured](/posts/self-hosted-github-actions-runner-droplet-vs-paid-minutes)
- [Linux Quietly Throttles TCP in a Memory Cgroup That Can't Reclaim: Reproduced on 6.8 and 7.0](/posts/memory-cgroup-tcp-throttle-measured)
- [Node.js December 2026 Security Release: Which Apps the 4 High CVEs Actually Hit](/posts/node-december-2026-security-release-who-is-exposed)
- [Your App on One $6 Droplet, Done Properly (2027 Edition)](/posts/one-server-done-right-2027)
