---
title: '2026 in DevOps: Incidents, CVEs and Releases That Mattered'
excerpt: 'The 15 stories from 2026 that changed how platform teams work: worms that published through real CI pipelines, five kernel container escapes, nginx twice, npm v12 turning off install scripts, Postgres 19, shorter certificates and AI agents with production tokens. Each one with what to do now, plus the dates to plan for in 2027.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-25'
publishedAt: '2026-12-25T07:07:00Z'
updatedAt: '2026-12-25T07:07:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Security
  - Supply Chain
  - Kubernetes
  - Linux
  - Year in Review
---

Most of what we wrote in 2026 was about something that broke, something that got patched or a default that changed under people. This is the short list: the 15 stories we would want a platform engineer to know about going into 2027, grouped by theme, each with what happened, why it mattered and what to do now.

The theme of the year is that attackers went after the pipeline and the shared kernel, not your application code. Worms published through real CI workflows with valid provenance, and five Linux kernel bugs turned an ordinary container into root on the host. The good news is that defaults started to catch up: npm stopped running dependency install scripts, Kubernetes made user namespaces stable, and certificates got shorter.

If you only do one thing in January, make it this: list every credential your CI runners and AI agents can read, and cut each one down to what the job needs. Most of the stories below would have done far less damage with that done first.

## Supply chain attacks went through the publish pipeline

The supply chain attacks that hurt most in 2026 did not need a malicious pull request. They stole a maintainer's publish credentials or ran inside the project's own release workflow, so the bad version looked exactly like a good one.

### Axios: two releases with no tag behind them (31 March)

An attacker took over a lead axios maintainer's npm account and published `axios@1.14.1` and `axios@0.30.4` by hand, with no matching GitHub tag or release. Both added `plain-crypto-js@4.2.1`, whose `postinstall` script downloaded a remote access trojan for macOS, Windows or Linux and then replaced its own files with a clean stub.

Builds with a committed lockfile kept the safe version; builds that resolved a fresh version that day did not. Our [axios post](/posts/axios-supply-chain-attack-what-happened-and-what-to-do) has the lockfile and network checks, and [Socket's analysis](https://socket.dev/blog/axios-npm-package-compromised) lists the indicators.

### Shai-Hulud came back four times (April to June)

The worm family returned in waves: PyTorch Lightning on PyPI plus `intercom-client` on npm on 30 April ([our post](/posts/mini-shai-hulud-pytorch-lightning-supply-chain-attack)), 14 or more official TanStack packages on 11 May, the AntV namespace on 19 May ([our post](/posts/antv-npm-shai-hulud-wave-may-2026)) and a PyPI wave called Hades on 7 June that ran from a `.pth` startup hook before any import ([our post](/posts/shai-hulud-hades-pypi-wave-june-2026)). Each wave stole the CI credentials it could reach and used stolen publish tokens to spread.

The TanStack wave is the one to remember. The bad versions went out through TanStack's own GitHub Actions trusted publisher with valid SLSA provenance, and the payload installed a watchdog that ran `rm -rf ~/` once the stolen GitHub token was revoked ([TanStack's postmortem](https://tanstack.com/blog/npm-supply-chain-compromise-postmortem), [our post](/posts/tanstack-npm-worm-dead-mans-switch)). If a machine installed a bad version, look for that persistence before you revoke anything, then rotate everything the runner could read.

```diagram
{
  "type": "loop",
  "nodes": [
    { "label": "npm install", "sub": "CI runner or laptop", "variant": "soft" },
    { "label": "Install hook runs", "sub": "preinstall, prepare, .pth", "variant": "soft" },
    { "label": "Credentials stolen", "sub": "npm, GitHub, cloud, kube", "variant": "solid" },
    { "label": "More packages published", "sub": "every package the victim owns", "variant": "accent" }
  ],
  "loopBack": "the next install starts it again",
  "goal": "Break the loop: no install scripts, short-lived tokens, nothing secret on the runner"
}
```

### LiteLLM 1.107.0: the real pipeline, a lookalike repo (21 October)

`litellm==1.107.0` was on PyPI for about 1 hour 43 minutes with a credential stealer in all seven wheels. LiteLLM's own release pipeline built it from `Berri-AI/litellm`, a fork one hyphen away from the real repository ([LiteLLM's incident report](https://docs.litellm.ai/blog/security-incident-oct-21-2026)).

The Docker images' build provenance named the fork, but PyPI had no attestation to check. When we looked, 39% of the latest releases of the 1,000 most downloaded PyPI projects carried any attestation at all ([our measurement](/posts/litellm-1-107-0-compromise-pypi-provenance)). Pin Python dependencies by hash, and read provenance where it exists.

### HashiCorp's CI breach paused Terraform upgrades (December)

HashiCorp detected malicious activity in its CI systems on 5 December and published [HCSEC-2026-64](https://discuss.hashicorp.com/t/hcsec-2026-64-security-update-regarding-hashicorp-ci-systems-updated-december-15-2026/78844) two days later. HCP Terraform was suspended during the investigation and came back on 15 December with auto-apply turned off on every workspace. HashiCorp found no evidence that its signing keys were compromised. Its advice still stands: pin dependencies with lock files, download only from official channels, and hold automated upgrades for now.

In practice that means committing `.terraform.lock.hcl` and running `terraform init -lockfile=readonly` in CI, as our [Terraform supply chain post](/posts/terraform-supply-chain-security-hashicorp-breach) shows step by step. The same lock file mechanism works in OpenTofu; our [Terraform vs OpenTofu comparison](/comparisons/terraform-vs-opentofu) covers the other differences if the breach has you reconsidering.

## Exploited vulnerabilities: KEV additions rose by half

CISA added 377 entries to its [Known Exploited Vulnerabilities catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) between 1 January and 22 December 2026, against 245 in all of 2025. 270 of them are 2026 CVEs; the rest are older bugs newly seen in attacks. The pace picked up in the second half: September to December added 174 entries, close to the 203 of the first eight months.

```chart
{
  "type": "line",
  "title": "Entries added to CISA KEV per month",
  "x": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  "series": [
    { "name": "2025", "data": [14, 27, 32, 15, 24, 20, 20, 15, 16, 31, 11, 20], "dash": "6 5" },
    { "name": "2026", "data": [17, 28, 26, 31, 21, 23, 26, 31, 43, 36, 44, 51], "color": "#f59e0b" }
  ],
  "caption": "Counted from the dateAdded field of CISA's KEV JSON feed, catalog version 2026.12.22. December 2026 runs to 22 December."
}
```

Most of those entries are network appliances and desktop software. These are the five from our own 2026 coverage that made the list; our [/security section](/security) tracks the rest with a KEV flag on every CVE.

| CVE                                          | What it is                                                                                                     | Added to KEV |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------ |
| CVE-2026-31431 (Copy Fail)                   | Linux kernel container escape                                                                                  | 1 May        |
| CVE-2026-20253                               | [Splunk's unauthenticated database sidecar](/posts/splunk-postgres-sidecar-rce-cve-2026-20253)                 | 18 June      |
| CVE-2026-109618, CVE-2026-109619 (PHP2Shell) | [PHP remote code execution](/posts/php2shell-check-every-php-is-patched)                                       | 26 October   |
| CVE-2026-111497                              | [Brotli decoder bug in the Node.js October release](/posts/node-october-2026-security-release-find-every-node) | 27 October   |
| CVE-2026-123158                              | [Alpine OpenSSH password bypass](/posts/alpine-openssh-password-bypass)                                        | 9 November   |

## The shared kernel was the weak point

A container shares the host kernel, so a kernel privilege escalation is a container escape. 2026 made that concrete five times, and three of the bugs write into the page cache, the same class as Dirty Pipe.

| Name                                                                 | CVE                            | Public       | What it needs                                                              |
| -------------------------------------------------------------------- | ------------------------------ | ------------ | -------------------------------------------------------------------------- |
| [Copy Fail](/posts/copy-fail-cve-2026-31431-linux-container-escape)  | CVE-2026-31431                 | 1 May        | The `algif_aead` crypto socket; RuntimeDefault seccomp does not block it   |
| [Dirty Frag](/posts/dirty-frag-cve-2026-43284-linux-root-escalation) | CVE-2026-43284, CVE-2026-43500 | 7 May        | IPsec ESP or RxRPC; the embargo broke with one fix still pending           |
| [GhostLock](/posts/ghostlock-cve-2026-43499-container-boundary)      | CVE-2026-43499                 | July         | The `futex` syscall; a 15-year-old bug with a public escape exploit        |
| [AF_UNIX GC](/posts/af-unix-container-escape-cve-2026-80521)         | CVE-2026-80521                 | 22 September | A default Docker or Kubernetes container on an affected kernel             |
| [Dirty Wrap](/posts/dirty-wrap-cve-2026-145930-ktls)                 | CVE-2026-145930                | 16 December  | Kernel TLS; whether the `tls` module was already loaded decided most cases |

Copy Fail went into KEV the day it was disclosed ([Microsoft's analysis](https://www.microsoft.com/en-us/security/blog/2026/05/01/cve-2026-31431-copy-fail-vulnerability-enables-linux-root-privilege-escalation/)). For AF_UNIX, the 6.1 and 6.6 long-term kernels still had no upstream fix ten days after the exploit went public, so "patch the node" was not always possible.

What to do now: treat node kernel updates as a job measured in days, set `RuntimeDefault` seccomp on every pod, and run untrusted code in a sandboxed runtime or a VM. User namespaces, stable since Kubernetes 1.36, map root in a container to an unprivileged user on the host. The [Kubernetes security checklist](/checklists/kubernetes-security) covers the rest, and the [Docker under the hood simulator](/games/docker-under-the-hood-simulator) shows why a namespace is not a wall.

## The front door: GitHub and nginx

### One git push ran code on GitHub (CVE-2026-3854)

Wiz reported on 4 March, and published the details on 28 April, that a semicolon in a `git push` option could inject fields into an internal header and run code on the server. On GitHub Enterprise Server that meant any user with push access to one repository could take over the appliance. On github.com, one more field reached shared storage across tenants before GitHub fixed it ([GitHub's write-up](https://github.blog/security/securing-the-git-push-pipeline-responding-to-a-critical-remote-code-execution-vulnerability/)).

If you run GHES, check that you are on 3.14.25, 3.15.20, 3.16.16, 3.17.13, 3.18.7, 3.19.4, 3.20.0 or later; [our post](/posts/github-cve-2026-3854-git-push-rce) has the audit log search.

### nginx, twice (May and November)

NGINX Rift (CVE-2026-42945, 13 May) was a heap overflow in the rewrite module, present since 0.6.27 in 2008 and reachable by an unauthenticated request when the config uses certain rewrite patterns ([our post](/posts/nginx-rift-cve-2026-42945-rewrite-rce)). On 18 November nginx2root added five more unauthenticated CVEs, fixed in 1.31.9 and 1.30.7; one of them only needs HTTP/2 enabled ([our post](/posts/nginx2root-five-nginx-cves-http2-rce), [nginx security advisories](https://nginx.org/en/security_advisories.html)).

The lesson is the long tail. OpenResty, Kong, APISIX and ingress controllers embed their own nginx and patch on their own schedule. The community ingress-nginx project, retired in March, gets no fix at all. List every nginx you run, including the ones inside other products.

## Incidents worth learning from

### A Postgres minor release broke standbys, and 19 shipped late

PostgreSQL 18.2 (12 February) made standbys halt with `could not access status of transaction`, made `substring()` fail on valid non-ASCII text and crashed `pg_trgm`. The project shipped an [out-of-cycle 18.3](https://www.postgresql.org/about/news/postgresql-183-179-1613-1517-and-1422-released-3246/) on 26 February ([our post](/posts/postgres-18-2-standby-regression-upgrade-footguns)).

Minor releases are usually safe, but roll them to one replica first and watch replay before you touch the primary.

PostgreSQL 19 then slipped from the usual September or October release to [19 November](https://www.postgresql.org/about/news/postgresql-19-released-3449/), after 15 items were pulled from its release notes following beta 1 ([our post on the reverts](/posts/postgres-19-delay-pulled-features)). For upgrades, the changes to check are JIT now off by default, `io_workers` and RADIUS removed, and `pg_upgrade` refusing btree_gist indexes on `inet` or `cidr` columns. The queries to run on your 18 cluster are in our [PostgreSQL 19 upgrade checklist](/posts/postgresql-19-upgrade-checklist).

### A CA compromise that browsers fixed and containers did not (October)

On 17 October six eMudhra TLS intermediate CAs were reported compromised ([Mozilla bug 2083449](https://bugzilla.mozilla.org/show_bug.cgi?id=2083449)), and Firefox and Chrome blocked them within hours. Containers, JVMs, Python's certifi and Go binaries each read their own trust store and did not get that update.

The compromised keys also chained to `AAA Certificate Services` through a Sectigo cross-sign, so removing one root was not enough ([our trust store tests](/posts/emudhra-ca-compromise-trust-stores-comodo-aaa)). Rebuild images after a `ca-certificates` update, and check the JDK `cacerts` and certifi separately.

## Releases that changed defaults

### ingress-nginx retired (March)

The Kubernetes project retired ingress-nginx in March 2026, as [SIG Network and the Steering Committee confirmed](https://kubernetes.io/blog/2026/01/29/ingress-nginx-statement/) in January. The repository is read-only and new CVEs stay unpatched, which the nginx bugs above made real within two months. Our [ingress-nginx to Gateway API migration](/posts/ingress-nginx-eol-gateway-api-migration) runs both controllers side by side, so there is no flag day.

### Kubernetes: user namespaces stable, IPVS on its way out

Kubernetes 1.36 (22 April) made [user namespaces stable](https://kubernetes.io/blog/2026/04/23/kubernetes-v1-36-userns-ga/) and put pod-level in-place resize in beta ([our post](/posts/kubernetes-1-36-user-namespaces-pod-resize)). In November, SIG Network [scheduled the removal of kube-proxy's IPVS mode](https://kubernetes.io/blog/2026/11/16/ipvs-removal/): disabled by default in 1.40 and deleted in 1.43. In our tests nftables beat IPVS on every median we measured but one, and the [IPVS migration post](/posts/kube-proxy-ipvs-removal-1-40-iptables-vs-ipvs-vs-nftables) has the switch and the rollback. Kubernetes 1.38 came out on 16 December.

### npm v12 stopped running dependency install scripts (8 July)

npm v12 became `latest` with dependency lifecycle scripts, git dependencies and remote URL dependencies all off unless you allow them ([GitHub changelog](https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation/)). This is the default change that most directly answers the worms above: the npm waves ran from install scripts or git dependencies, and v12 blocks both.

When we audited our own repos before the release, 65 packages were flagged and 4 mattered ([our audit](/posts/npm-v12-install-scripts-audit)). If you still pin npm 11 in CI images, upgrading is the fix.

### Certificates got shorter, with more steps coming

Since 15 March 2026, publicly trusted TLS certificates can be valid for at most 200 days, under the CA/Browser Forum schedule that goes to 100 days in 2027 and 47 days in 2029. Let's Encrypt has its own schedule: [64-day certificates by default from 10 February 2027](https://letsencrypt.org/2026/10/07/64-day-certs), already live in staging.

ACME clients that follow ARI renewed correctly in our [64-day staging test](/posts/lets-encrypt-64-day-certificates-renewal-check); what breaks first are alerts fixed in days and monthly renewal jobs ([our 47-day post](/posts/tls-certificates-47-days-what-breaks-first)).

## AI agents got production access

### An agent deleted a database and the backups next to it (April)

At PocketOS, a coding agent working on a staging task found an account-scoped Railway token in an unrelated file and used it to delete the volume that held the production database and its backups. Railway now soft deletes for 48 hours on every API delete ([Railway's write-up](https://blog.railway.com/p/your-ai-wants-to-nuke-your-database)).

When we rebuilt the setup, backups on the same volume were gone in under a second, and a separate backup store restored the database in under 9 seconds ([our rebuild](/posts/ai-agent-deleted-database-and-backups-what-survives)). Scope the tokens an agent can find, and keep backups outside anything those tokens can delete.

### Agents read text that attackers write (April onward)

In April, OX Security [described a design flaw in how MCP launches servers](https://www.ox.security/blog/the-mother-of-all-ai-supply-chains-critical-systemic-vulnerability-at-the-core-of-the-mcp/): anyone who can change an MCP configuration can run shell commands, and Anthropic called the behaviour by design ([our post](/posts/mcp-design-flaw-rce-supply-chain-risk)). Treat MCP config files like CI workflow files, and review changes to them.

The same goes for logs and tickets. When we [hid 96 instructions in the text an ops agent reads](/posts/prompt-injection-ops-agent-measured), one paragraph in the system prompt cut the attack rate from 35% to 4%. Only a policy check outside the model stopped every forbidden action, and in at least one attack run in seven the agent still wrote a production password into its own report.

## What we would do before January ends

We would start with credentials, because almost every story above turned a stolen or over-scoped token into damage. Make CI tokens short-lived and scoped to the job, keep long-lived secrets off build runners, and give AI agents their own narrow credentials instead of whatever they find on disk.

Next, we would make the defaults from 2026 stick: npm v12 everywhere, committed lockfiles with read-only installs in CI, `RuntimeDefault` seccomp and user namespaces on clusters, and a kernel patch window short enough to matter. Then we would list every nginx and every trust store we run, because those were the two places where "we patched" and "we are patched" came apart this year.

## What to watch in 2027

These are dates that projects have already announced. Planned dates can move, so check the source before you put one in a sprint.

| Date            | What changes                                                                                   | Source                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 10 February     | Let's Encrypt issues 64-day certificates by default                                            | [Let's Encrypt](https://letsencrypt.org/2026/10/07/64-day-certs)                                   |
| 15 March        | Maximum public TLS certificate lifetime drops to 100 days                                      | [CA/Browser Forum](https://cabforum.org/working-groups/server/baseline-requirements/requirements/) |
| 30 April        | Node.js 22 reaches end of life                                                                 | [Node.js release schedule](https://github.com/nodejs/Release)                                      |
| May (planned)   | OpenTelemetry Collector v0.177.0 removes the batch processor; move batching into the exporters | [OpenTelemetry](https://opentelemetry.io/blog/2026/collector-batching-migration/)                  |
| Kubernetes 1.40 | kube-proxy refuses to start in IPVS mode unless you turn a deprecated feature gate back on     | [Kubernetes](https://kubernetes.io/blog/2026/11/16/ipvs-removal/)                                  |
| 11 November     | PostgreSQL 15 gets its final release                                                           | [PostgreSQL versioning](https://www.postgresql.org/support/versioning/)                            |
| 11 December     | The EU Cyber Resilience Act's main obligations apply to products with digital elements         | [European Commission](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act)      |

The certificate dates and Node.js 22 are the ones that catch teams, because nothing fails until the day it does. Put them in the calendar now, and we will keep covering each one in the [weekly news digest](/news) as it gets closer.
