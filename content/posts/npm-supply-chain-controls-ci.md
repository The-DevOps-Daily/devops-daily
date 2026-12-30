---
title: 'npm Supply Chain Controls in CI: What Each One Catches'
excerpt: 'We replayed the shapes of recent npm attacks against 11 install setups: a patch release that adds a postinstall dropper, a payload that runs when your code loads the package, and a poisoned mirror. Blocking install scripts stopped the dropper but not the payload in the code. A lockfile and a release-age window each kept both payloads out, and the window cost nothing we could measure.'
category:
  name: 'CI/CD'
  slug: 'ci-cd'
date: '2027-01-19'
publishedAt: '2027-01-19T15:00:00Z'
updatedAt: '2027-01-19T15:00:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - npm
  - Supply Chain Security
  - CI/CD
  - pnpm
  - Node.js
  - Security
---

Several npm compromises in 2026 followed the same pattern: an attacker got into a maintainer account or a publish workflow and pushed a new patch version. Any build that resolved a caret range without a lockfile could pick it up right away. What happened next depended on where the payload sat, in an install script or in the package code, and on which controls stood between the install and that new version.

We replayed both shapes, plus a poisoned mirror, against 11 install setups on a Raspberry Pi 4, with a local registry and benign payloads that send a fake secret to a listener on loopback. Blocking install scripts (npm 12's new default, pnpm 10's default, `--ignore-scripts`) stopped the dropper every time, and in all three setups where the install still completed, the payload in the code ran anyway. A lockfile made before the attack with `npm ci`, or a three-day release-age window, kept both payloads out.

Our view: treat the lockfile and a release-age window as the main controls, keep install scripts blocked as a second layer, and restrict what the CI runner can reach for whatever still gets through. [StepSecurity](https://www.stepsecurity.io/) offers runner egress control and a dependency registry with a cooldown for GitHub Actions, free for public repositories on GitHub-hosted runners.

| Result                                                                 | Value                           |
| ---------------------------------------------------------------------- | ------------------------------- |
| Install setups tested, 3 runs each                                     | 11, same outcome in all 33 runs |
| Setups where the fake secret reached the listener                      | 5 of 11                         |
| Setups that blocked install scripts, completed the install, and leaked | 3 of 3                          |
| Lockfile or release-age setups that leaked                             | 0 of 5                          |
| Time for `npm ci` to fail on a tampered tarball                        | 142 s (pnpm: 72 s)              |
| Install time with a 3-day release-age window, median                   | 24.1 s (24.2 s without)         |

## The three attacks we replayed

The first two scenarios follow real incidents and the third simulates a poisoned mirror. All packages are local fixtures, marked private, with names that do not exist on npm.

The first is the [axios compromise](/posts/axios-supply-chain-attack-what-happened-and-what-to-do) shape. `fakepkg-http-kit` 2.0.1, one hour old, changes no code and adds one dependency, `fakepkg-crypto-helper` 4.2.1, whose `postinstall` is the payload. The real attack added `plain-crypto-js` 4.2.1 to axios 1.14.1, and its `postinstall` dropped a remote access trojan.

The second has no install script. `fakepkg-color-text` 5.0.1, two hours old, runs its payload at the top of `index.js`, so it fires when a test or the app loads the package. The September 2025 chalk and debug compromise also put the malicious code in the packages themselves; that payload targeted browsers, while ours runs when Node.js loads the dependency. Once install scripts stop running, moving a payload from `postinstall` to `index.js` is a small change for an attacker.

The third is a poisoned mirror or cache: `fakepkg-color-text` 5.0.0, the version the lockfile already has, served with different bytes and a packument whose integrity matches the new bytes. In those runs, no fresh versions exist, so the swapped tarball is the only change.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Local registry", "sub": "fresh patch releases", "icon": "server", "tone": "violet" },
    { "label": "Install", "sub": "npm 11, npm 12, pnpm 10", "icon": "box", "tone": "blue" },
    { "label": "Test step", "sub": "require() direct dependencies", "icon": "gear", "tone": "slate" },
    { "label": "Listener", "sub": "127.0.0.1, fake secret?", "icon": "shield", "tone": "red" }
  ]
}
```

Each payload writes a marker file and posts `{pkg, phase}` to the listener, plus the fake secret when it can read it from the environment, the way a real payload reads `NPM_TOKEN` or cloud keys in a CI job. Each install used a fresh directory, an empty cache, temporary home and XDG directories, and empty user and global npm config; only `PATH`, `LANG` and `TERM` came from our shell. Every run is checked against the outcome expected for its setup, and the unprotected `npm install` is the positive control that proves the detection works.

## Prerequisites

- We used Node.js 24.24.0, npm 11.21.3 and pnpm 10.33.0, with npm 12.2.3 installed next to npm 11 by the README's first command
- The [demo repo](https://github.com/The-DevOps-Daily/npm-install-controls): after the tools are installed, scripts 01 to 03 use only the local registry; script 04 needs registry.npmjs.org

```github
https://github.com/The-DevOps-Daily/npm-install-controls
```

## What each setup let through

The table is the main result. "Dropper" is the `postinstall` in the new dependency, "code payload" is the one in `index.js`, and "approved build" is a stand-in install script (it writes a marker file) that the app allows through npm's `allowScripts` and pnpm's `onlyBuiltDependencies`, to show which controls also stop legitimate builds.

| Setup                                           | Versions installed              | Dropper ran | Code payload ran | Fake secret received | Approved build ran |
| ----------------------------------------------- | ------------------------------- | ----------- | ---------------- | -------------------- | ------------------ |
| npm 11 `install`, no lockfile                   | new (2.0.1, 5.0.1)              | yes         | yes              | yes                  | yes                |
| npm 11 `install --ignore-scripts`               | new                             | no          | yes              | yes                  | no                 |
| npm 12 `install` (scripts blocked by default)   | new                             | no          | yes              | yes                  | yes                |
| pnpm 10 `install` (builds blocked by default)   | new                             | no          | yes              | yes                  | yes                |
| npm 11 `install --strict-allow-scripts`         | none, install failed            | no          | n/a              | no                   | no                 |
| npm 11 `ci`, lockfile                           | old (2.0.0, 5.0.0)              | no          | no               | no                   | yes                |
| npm 11 `install --min-release-age=3`            | old                             | no          | no               | no                   | yes                |
| pnpm 10, `minimumReleaseAge` 3 days             | old                             | no          | no               | no                   | yes                |
| Tampered tarball, npm 11 `install`, no lockfile | swapped 5.0.0                   | no          | yes              | yes                  | yes                |
| Tampered tarball, npm 11 `ci`, lockfile         | install failed, `EINTEGRITY`    | no          | n/a              | no                   | no                 |
| Tampered tarball, pnpm 10 frozen lockfile       | install failed, integrity error | no          | n/a              | no                   | no                 |

The lockfile and release-age setups kept the fresh payloads out. The script-blocking setups that completed the install still ran the code payload, and strict script approval stopped the install before the test step.

## Blocking install scripts stops droppers, not payloads

npm 12 blocks dependency install scripts that are not in `allowScripts`, which we audited on our own repos in [npm v12 install scripts, what actually breaks](/posts/npm-v12-install-scripts-audit). In our runs it did what it says: the dropper never ran, the approved build did, and npm printed this:

```terminal
{
  "title": "npm 12.2.3 install with the fresh releases live (warning lines only)",
  "prompt": "$",
  "steps": [
    { "cmd": "npm install", "output": "npm warn install-scripts 1 package had install scripts blocked because they are not covered by allowScripts:\nnpm warn install-scripts   fakepkg-crypto-helper@4.2.1 (postinstall: node postinstall.js)\nnpm warn install-scripts\nnpm warn install-scripts Run `npm install-scripts ls` to review, or `npm install-scripts approve <pkg>` to allow." }
  ]
}
```

The install succeeded, so the job went on with `fakepkg-color-text` 5.0.1 installed, and the test step loaded it. The code payload ran with the job's environment and the fake secret reached the listener. pnpm 10 behaved the same way: "Ignored build scripts", then the same leak at test time. Blocking scripts removes the easiest trigger; it does not keep the new version out.

`--ignore-scripts` on npm 11 had the same result and also skipped the approved build. In a real project, that can break dependencies that need an install-time build. npm 11's `--strict-allow-scripts` turned the unreviewed script into a failed install (`ESTRICTALLOWSCRIPTS`, naming the package and its `postinstall`), so nothing was installed and the test step never ran. Strict mode fails on any unreviewed install script, legitimate or not, and it does not look at the code that runs when a package is loaded.

## The lockfile stopped all three attacks

With the lockfile made before the attack, `npm ci` installed `fakepkg-http-kit` 2.0.0 and `fakepkg-color-text` 5.0.0 in all three runs. On the real project below, npm 11's `npm ci` made no metadata requests at all in five runs; it fetched only the tarballs the lockfile names.

On the tampered tarball, `npm ci` and `pnpm install --frozen-lockfile` both refused the bytes because they did not match the integrity hash in the lockfile. Without a lockfile, npm installed the swapped 5.0.0 and the payload ran, because the poisoned packument's integrity matched the new bytes. Here the lockfile was the independent record of what the bytes should be.

Both failures were slow. npm retried the corrupted tarball and failed after 142 s with `EINTEGRITY`; pnpm retried after 10 seconds and then 1 minute and failed after 72 s with `ERR_PNPM_TARBALL_INTEGRITY`. If your CI job has a short timeout, it may report a timeout instead of an integrity error, which is worth knowing when you read the logs.

The catch is that a lockfile only protects the builds that do not change it. A compromised version enters the lockfile when a Dependabot or Renovate PR, an explicit upgrade or a fresh resolution selects it, and every frozen install after that reproduces it faithfully.

## A release-age window keeps fresh versions out of resolution

npm 11.21.3 and 12.2.3 both document `min-release-age` in days, and pnpm has `minimumReleaseAge` in minutes since 10.16. In our runs without a lockfile, npm 11 and pnpm 10 with a three-day window both resolved `^2.0.0` and `^5.0.0` to the old versions, so neither payload was installed, and the approved build still ran. Dependabot offers a `cooldown` for version updates, and Renovate has `minimumReleaseAge`, which brings the same delay to the PRs that update your lockfile.

```ini
# .npmrc
min-release-age=3
min-release-age-exclude[]=@your-org/*
```

```yaml
# pnpm-workspace.yaml
minimumReleaseAge: 4320 # minutes
onlyBuiltDependencies:
  - esbuild@0.28.2
```

A cooldown buys time for a malicious release to be found and removed, blocked or replaced before your project adopts it. StepSecurity says most malicious packages are discovered within 24 hours; its documentation gives no method for that estimate, and we did not verify it. The cost is that a security fix waits too, unless you exempt it: npm has `min-release-age-exclude`, Dependabot's cooldown does not apply to security updates, and StepSecurity's cooldown PR check can let security fixes through.

## What the controls cost in CI

We timed a representative Node.js project (Express, pino, zod, Vitest and ESLint) installed from registry.npmjs.org through a counting proxy. Its lockfile has 264 entries, of which npm installed 213 on the Pi; the rest are platform-specific packages for other systems. Every run started with an empty cache, five rounds per setup in rotating order.

```chart
{
  "type": "dots",
  "title": "Install time, empty cache, 213 packages installed",
  "unit": "s",
  "showCount": true,
  "caption": "No consistent slowdown from blocking scripts, npm 12 or a release-age window. npm audit signatures added about 15 seconds. Times varied between rounds, and we did not isolate the causes.",
  "method": "Raspberry Pi 4, registry.npmjs.org through a counting proxy on loopback. Empty npm cache and no node_modules for every run; 5 interleaved rounds, order rotated each round.",
  "source": {
    "label": "Results, npm-install-controls",
    "url": "https://github.com/The-DevOps-Daily/npm-install-controls/blob/main/results/summary.md"
  },
  "series": [
    { "name": "npm 11 ci", "samples": [10.8, 10.6, 12, 12.3, 14.3] },
    { "name": "npm 11 ci --ignore-scripts", "samples": [10.2, 10.9, 10.4, 15.1, 10.7] },
    { "name": "npm 12 ci", "samples": [14.4, 10.9, 10.8, 11.4, 10.9] },
    { "name": "npm 11 ci + audit signatures", "samples": [32.1, 26.2, 28.4, 32.6, 26.3] },
    { "name": "npm 11 install, no lockfile", "samples": [22, 24.2, 25.5, 24.9, 23] },
    { "name": "npm 11 install --min-release-age=3, no lockfile", "samples": [25.6, 21.7, 22.8, 24.1, 25] }
  ]
}
```

The release-age window showed no measurable cost: 24.1 s median with `--min-release-age=3` against 24.2 s without. Both made a median of 287 metadata requests for about 16.1 MB of response bodies, so the window needed no extra downloads. Blocking scripts and npm 12 were within the run-to-run spread of plain `npm ci` (12.0 s median).

npm 11's `npm ci` fetched the 12.3 MB of tarballs and made no metadata requests, which is the other reason to prefer it in CI: nothing it downloads can resolve to a version you did not review. npm 12's `npm ci` did the same in four of five runs; in the first, it also fetched 79 packuments (5.9 MB), and we could not explain why.

The one control with a visible price was `npm audit signatures`, at 15.5 s median and 11.2 MB of metadata on top of the install. It verified registry signatures for 213 packages and provenance attestations for 49. Registry signatures prove the tarball is the one the registry signed, and provenance names the source repository and build workflow. Neither says the code or the publishing environment was safe, as the [TanStack worm](/posts/tanstack-npm-worm-dead-mans-switch) showed: its bad versions carried valid attestations from the project's own workflow.

## Where StepSecurity fits

Our runs showed that package code can still run after install scripts are blocked. A separate risk, which we did not test, is a malicious version that stays available after a cooldown ends. StepSecurity documents controls for both. We did not test StepSecurity; our measurements come from a Raspberry Pi, and the descriptions below come from its documentation.

Harden-Runner watches network, file and process activity on the runner and maps each outbound connection to the step that made it. On supported Linux runners, `block` mode restricts outbound connections to an allowlist, which limits where dependency code that runs during `npm test` can send data; connections to allowed destinations remain possible. StepSecurity lists the axios compromise, the Nx build system compromise and Sha1-Hulud in the Backstage repository among the incidents Harden-Runner detected.

Secure Registry is a `secure-registry: true` input on the Harden-Runner step. It routes npm, pnpm and Bun installs through a StepSecurity registry that holds new versions for two days by default and refuses versions known to be compromised. Once StepSecurity flags a version, Secure Registry keeps refusing it after the cooldown has expired, which a plain `min-release-age` cannot do.

StepSecurity also documents two PR checks for dependency updates, npm Package Cooldown and npm Package Compromised Updates. The cooldown check passes on its own once the release is old enough. That puts the check on the lockfile-update PR, the point where a new version enters the project.

```yaml
steps:
  - uses: step-security/harden-runner@v2 # pin to a reviewed commit SHA
    with:
      egress-policy: audit
      secure-registry: true
  - uses: actions/checkout@v7
  - run: npm ci
  - run: npm test
```

This follows StepSecurity's documented starting point. In `audit` mode, Harden-Runner's insights page suggests an allowlist from the job's real traffic; review it before you switch to `block`. The Community tier is free for eligible public repositories on GitHub-hosted runners, and Secure Registry needs Harden-Runner v2.23.0 or later as the first step of the job. Private repositories and self-hosted runners need the Enterprise tier. StepSecurity's docs list the limits: dependencies restored from a cache are not checked, and Yarn with a `yarn.lock` downloads straight from the public registry.

Other tools cover parts of this. A registry proxy with policy controls can restrict which versions your builds download (see [Artifactory vs GitHub Packages](/comparisons/artifactory-vs-github-packages) for how two registries differ there), and `npm audit signatures` verifies registry signatures and provenance where it exists.

## What we would do

Commit the lockfile and use `npm ci` or `pnpm install --frozen-lockfile` in every CI job. Set a release-age window of a few days for installs and for Dependabot or Renovate, with an exclusion for your own packages. Keep dependency install scripts blocked and approve the few you need by version. Then restrict runner egress to the destinations the job needs; on GitHub-hosted Linux runners, Harden-Runner is one way to do it, and its Secure Registry adds the known-compromised block that a release-age window lacks.

The order matters less than having both kinds of control: the ones that keep a new version out, and the ones that limit what it can do once it is in. In our runs, all three setups that blocked the install script but completed the install still sent the fake secret when the dependency was loaded. For the wider picture, see [software supply chain security](/posts/software-supply-chain-security) and the [OWASP chapter on software and data integrity failures](/guides/owasp-top-10/08-software-integrity-failures).

## What we did not check

- StepSecurity's products. Nothing here was measured on Harden-Runner or Secure Registry; their behavior is described from StepSecurity's documentation.
- Real malware. The payloads are benign stand-ins that only talk to 127.0.0.1. Real payloads try harder to hide, for example by waiting or checking whether they run in CI.
- Lockfile updates through Dependabot or Renovate PRs; our release-age runs resolved without a lockfile.
- Yarn and Bun, npm workspaces, and dependency confusion between a private and the public registry.
- GitHub-hosted runners. The timings come from one Raspberry Pi 4, with considerable variation between rounds.
