---
title: 'OpenTofu tofu init Advisory: Patch and Pin Your Modules'
excerpt: 'Two OpenTofu advisories in one week: a remote module could read local files during tofu init and send them out, and the first fix had a bypass. Here is who should act and how fast, how to find every tofu version in your CI, the upgrade paths, and a tested script that lists module sources not pinned to an exact version or commit.'
category:
  name: 'Terraform'
  slug: 'terraform'
date: '2026-12-30'
publishedAt: '2026-12-30T07:07:00Z'
updatedAt: '2026-12-30T07:07:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Terraform
  - OpenTofu
  - Security
  - Supply Chain
  - CI/CD
  - Modules
---

On 17 December 2026, OpenTofu published [GHSA-6v8p-grxf-g7q5](https://github.com/opentofu/opentofu/security/advisories/GHSA-6v8p-grxf-g7q5): during `tofu init`, a remote module your configuration depends on could read files on the machine running OpenTofu and send their contents to a server it controls. The fix shipped the same day in 1.13.12 and 1.12.14. Five days later, [GHSA-3mc8-9hxh-qf8w](https://github.com/opentofu/opentofu/security/advisories/GHSA-3mc8-9hxh-qf8w) reported a way around that fix, patched in 1.13.13 and 1.12.15.

Our advice is short. Upgrade every place that runs `tofu` to 1.13.13 or 1.12.15 this week, because the first patch alone is not enough. Then fix the two habits that make this class of bug matter: module sources that can change under you, and `tofu init` running on code nobody reviewed, with credentials on the same disk.

This post covers what the bug class is at a high level, who is exposed, how to find every OpenTofu version in your pipelines, the upgrade paths, and the hardening that helps no matter which advisory comes next. It ends with a small script that lists module sources that are not pinned to an exact version or commit. We do not show how to exploit the bug.

## The two advisories in numbers

| Advisory                     | Published (UTC)    | Severity                | Affected        | Fixed in         |
| ---------------------------- | ------------------ | ----------------------- | --------------- | ---------------- |
| GHSA-6v8p-grxf-g7q5          | 17 Dec 2026, 14:19 | Medium, CVSS 6.1        | 1.8.0 and later | 1.13.12, 1.12.14 |
| GHSA-3mc8-9hxh-qf8w (bypass) | 22 Dec 2026, 15:11 | Medium, no score listed | 1.8.0 and later | 1.13.13, 1.12.15 |

Neither advisory had a CVE ID when we checked on 23 December. The 1.13.12 and 1.12.14 releases also picked up fixes for three CVEs in the Go toolchain and a vendored library, so even teams that are not worried about modules get something from the upgrade. No 1.11 release has shipped since 1.11.14 in August, so anyone on 1.8 to 1.11 has to move to the 1.12 or 1.13 line.

```diagram
{
  "type": "timeline",
  "title": "From early evaluation to the second fix",
  "events": [
    { "date": "2024-07-29", "label": "OpenTofu 1.8.0 adds early evaluation of variables and locals", "note": "First version in the affected range" },
    { "date": "2025-06-24", "label": "OpenTofu 1.10.0 adds OCI module sources", "note": "Lets you pin a module by digest", "tone": "blue" },
    { "date": "2026-12-17T14:19Z", "label": "GHSA-6v8p-grxf-g7q5 published, 1.13.12 and 1.12.14 released", "tone": "amber" },
    { "date": "2026-12-22T15:11Z", "label": "Bypass GHSA-3mc8-9hxh-qf8w published, 1.13.13 and 1.12.15 released", "note": "1.12.15 at 14:56 UTC, 1.13.13 at 15:08 UTC", "tone": "green" }
  ]
}
```

## What a remote module could do during init

Since 1.8, OpenTofu can build a module's `source` from expressions such as variables and locals. It works this out during `tofu init`, in a limited mode the docs call **early evaluation**, because it needs the address before it can download anything. That feature is why you can write `source = "${local.modules_repo}//storage${local.modules_version}"` in OpenTofu.

Before the fix, early evaluation allowed every built-in function, including the ones that read local files, such as `file`, `fileset` and `templatefile`. A module fetched from a remote source could therefore build the address of its own child module from the contents of a file on disk. OpenTofu would then try to download that address, and the file contents would travel to whoever controls it. All of this happened inside `tofu init`, before you had a chance to look at the downloaded module.

```diagram
{
  "type": "flow",
  "title": "Where the fix sits in tofu init",
  "nodes": [
    { "label": "Your root module", "sub": "trusted, full file access", "icon": "box", "tone": "blue" },
    { "label": "Remote module", "sub": "registry, git, OCI, URL", "icon": "globe", "tone": "amber" },
    { "label": "Early evaluation", "sub": "builds the child source", "icon": "gear", "tone": "violet" },
    { "label": "File functions", "sub": "now limited to the package", "icon": "lock", "tone": "green" },
    { "label": "Fetch child module", "sub": "address leaves the machine", "icon": "net", "tone": "slate" }
  ]
}
```

The first fix limits file functions in early evaluation: a module that came from a remote package can only read files inside that same package, and `fileset` is turned off completely. Researchers then found ways around that check with symlinks and specific paths. The second fix resolves all symlinks while parsing module sources, so the package check sees the real path.

Two limits of the fix matter for planning. The root module and any module loaded by a local path (`./` or `../`) keep full file access, by design. And the file functions behave as before outside early evaluation, so a malicious module can still do harm in `tofu plan`. The advisory says it plainly: review what `tofu init` downloaded before you run any other command.

:::warning
OpenTofu "is designed on the assumption that operators will only run `tofu init` in a directory whose contents they trust". The patches protect you from code that `init` fetches from elsewhere. They do not make it safe to run `init` on a pull request whose own `.tf` files you have not read.
:::

## Who should act, and how fast

The exposure depends on two things: whether code you have not reviewed can reach `tofu init`, and what is on the disk when it runs. On a CI runner that is often a lot: cloud credential files, kubeconfigs, `.tfvars` with secrets, and the token that `actions/checkout` writes into `.git/config` by default.

| Your setup                                                                                              | Why it is exposed                                                                               | When to act                                           |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| CI runs `tofu init` on pull requests from forks or outside contributors, with credentials on the runner | The PR can change module sources to anything, and the patch does not cover untrusted local code | Today: remove credentials from that job, then upgrade |
| Remote modules with a version range, a branch ref or no version                                         | A new upstream release or a moved ref reaches you on the next `init`, unreviewed                | This week: upgrade, then pin                          |
| Remote modules pinned to exact versions or git tags                                                     | The name is fixed, but a registry version or tag can be re-pointed                              | This week: upgrade, consider SHA or digest pins       |
| Remote modules pinned to commit SHAs or OCI digests, reviewed when bumped                               | Only the code you reviewed is fetched, if its own child modules are pinned too                  | Your normal patch cycle                               |
| Only local modules (`./`, `../`)                                                                        | Local modules are outside the scope of both advisories                                          | Your normal patch cycle                               |

The table assumes OpenTofu 1.8 or later; older versions are outside the affected range. Both advisories cover OpenTofu only.

## Find every OpenTofu version you run

Start with the version on your laptop, then find the versions your pipelines install. These are often different. A team can upgrade every workstation and still run 1.12.9 in CI because a workflow pins it.

```terminal
{
  "title": "tofu version",
  "prompt": "$",
  "steps": [
    { "cmd": "tofu version", "output": "OpenTofu v1.13.13\non linux_arm64" },
    { "cmd": "tofu version -json | jq -r .terraform_version", "output": "1.13.13" }
  ]
}
```

The JSON field is still called `terraform_version` in OpenTofu. To find the versions your pipelines install, search your repositories for the places that choose one:

```bash
# GitHub Actions inputs, Dockerfiles, version files and CI images
grep -rnE --include='*.yml' --include='*.yaml' 'setup-opentofu|tofu_version' .
grep -rnE 'opentofu/opentofu:|get\.opentofu\.org|tofu_[0-9.]+_' \
  --include='Dockerfile*' --include='*.sh' --include='*.yml' --include='*.yaml' .
# .opentofu-version files used by version managers such as tenv
find . -name '.opentofu-version' -exec grep -H . {} +
```

Look for three patterns. An exact old version (`tofu_version: 1.12.9`) needs a bump. `latest` or no version means new runs already get 1.13.13, but you also take every future release without review. A custom CI image built weeks ago keeps the version it was built with until someone rebuilds it.

### A version gate for CI

This check fails a job that runs a vulnerable build. Put it right after the step that installs `tofu`, so a stale image or a missed workflow fails loudly instead of running quietly:

```bash
#!/usr/bin/env bash
# Fail when the tofu binary is older than the fix for
# GHSA-6v8p-grxf-g7q5 and GHSA-3mc8-9hxh-qf8w (1.13.13 / 1.12.15).
set -euo pipefail

TOFU="${TOFU:-tofu}"
v=$("$TOFU" version -json | jq -r '.terraform_version')
IFS=. read -r major minor patch <<<"${v%%-*}"

case "$major.$minor" in
  1.13) need=13 ;;
  1.12) need=15 ;;
  *)
    if (( major == 1 && minor > 13 )); then
      echo "OK: OpenTofu $v is newer than the patched release lines"; exit 0
    fi
    echo "FAIL: OpenTofu $v is not on a patched line, upgrade to 1.13.13 or 1.12.15+"; exit 1 ;;
esac

if (( patch >= need )); then
  echo "OK: OpenTofu $v includes both fixes"
else
  echo "FAIL: OpenTofu $v is vulnerable, upgrade to $major.$minor.$need or later"; exit 1
fi
```

We ran it against the official 1.13.13 and 1.12.13 arm64 builds, after checking both zips against their `SHA256SUMS` files:

```terminal
{
  "title": "check-tofu-version.sh",
  "prompt": "$",
  "steps": [
    { "cmd": "TOFU=./1.13.13/tofu ./check-tofu-version.sh", "output": "OK: OpenTofu 1.13.13 includes both fixes" },
    { "cmd": "TOFU=./1.12.13/tofu ./check-tofu-version.sh; echo \"exit=$?\"", "output": "FAIL: OpenTofu 1.12.13 is vulnerable, upgrade to 1.12.15 or later\nexit=1" }
  ]
}
```

We also fed it stub binaries reporting 1.11.14 (fails), 1.12.15 (passes) and 1.14.0 (passes).

## Upgrade paths

Every official channel had the patched builds when we checked on 23 December: the GitHub releases, the deb and rpm repositories at `packages.opentofu.org` (both 1.13.13 and 1.12.15), Homebrew (1.13.13) and the `ghcr.io/opentofu/opentofu` image tags. Pick the tab that matches how you install OpenTofu today.

```tabs
{
  "title": "Install a patched OpenTofu",
  "tabs": [
    { "label": "Debian / Ubuntu", "lang": "bash", "code": "# Repository set up as in the OpenTofu install docs\nsudo apt-get update\nsudo apt-get install -y tofu=1.13.13   # or tofu=1.12.15\ntofu version" },
    { "label": "RHEL / Fedora", "lang": "bash", "code": "# Repository set up as in the OpenTofu install docs\nsudo dnf install -y tofu-1.13.13      # or tofu-1.12.15\ntofu version" },
    { "label": "Homebrew", "lang": "bash", "code": "brew update\nbrew upgrade opentofu\ntofu version   # OpenTofu v1.13.13" },
    { "label": "Standalone zip", "lang": "bash", "code": "V=1.13.13; ARCH=linux_amd64\nBASE=https://github.com/opentofu/opentofu/releases/download/v$V\ncurl -sSLO \"$BASE/tofu_${V}_${ARCH}.zip\"\ncurl -sSLO \"$BASE/tofu_${V}_SHA256SUMS\"\n# prints tofu_1.13.13_linux_amd64.zip: OK, or fails\ngrep \"tofu_${V}_${ARCH}.zip\" \"tofu_${V}_SHA256SUMS\" | sha256sum -c -\nunzip -o \"tofu_${V}_${ARCH}.zip\" tofu -d /usr/local/bin/" },
    { "label": "Dockerfile", "lang": "dockerfile", "code": "# Official images are for multi-stage builds only since 1.10\nFROM ghcr.io/opentofu/opentofu:1.13.13-minimal AS tofu\n\nFROM alpine:3.22\nCOPY --from=tofu /usr/local/bin/tofu /usr/local/bin/tofu\nRUN apk add --no-cache git" },
    { "label": "GitHub Actions", "lang": "yaml", "code": "- uses: opentofu/setup-opentofu@a1320f892987e89d278cc92dc5adc984fb93aca4 # v2.0.2\n  with:\n    tofu_version: 1.13.13" }
  ]
}
```

| Release | Published (UTC)    | Fixes               |
| ------- | ------------------ | ------------------- |
| 1.12.14 | 17 Dec 2026, 14:18 | GHSA-6v8p-grxf-g7q5 |
| 1.13.12 | 17 Dec 2026, 14:19 | GHSA-6v8p-grxf-g7q5 |
| 1.12.15 | 22 Dec 2026, 14:56 | GHSA-3mc8-9hxh-qf8w |
| 1.13.13 | 22 Dec 2026, 15:08 | GHSA-3mc8-9hxh-qf8w |

Release times come from the [OpenTofu releases page](https://github.com/opentofu/opentofu/releases). A few notes on the paths:

- The [OpenTofu Docker docs](https://opentofu.org/docs/intro/install/docker/) say that running the official image directly is no longer supported since 1.10. Copy the binary from a `-minimal` tag into your own image, and pin the exact tag (`1.13.13-minimal`), not `minimal` or `1-minimal`.
- `setup-opentofu` v2.0.2 checks the downloaded binary against the release's `SHA256SUMS` by default. Its `tofu_version` input defaults to `latest`. Pin an exact version and bump it in a reviewed pull request, as you would for any other dependency.
- Rebuild custom CI images after the bump. An image tag that did not change does not get a new `tofu`.
- The 1.13.12 and 1.13.13 release notes list only security fixes, so going from 1.13.11 to 1.13.13 is a small step. A jump from 1.11 to 1.13 is a minor-version upgrade; read the [1.13 upgrade notes we tested](/posts/opentofu-1-13-upgrade-base64gzip-winrm) before you do it on real state.

## Pin modules to content, not names

The advisory's own workaround for teams that cannot upgrade yet is to install modules through source addresses that include a checksum: a git `ref` set to a commit SHA, or an OCI `digest`. That advice holds after the upgrade too. A pinned source means `tofu init` fetches only code that someone has read.

A registry version and a git tag are names. They usually point at the same code forever, but the owner can re-point a tag, and an exact registry version resolves through the registry to a download address you do not control. A commit SHA or an OCI digest is the content itself.

```hcl
# Unpinned: takes whatever 6.x is newest on the next init
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 6.0"
}

# Pinned by name: the same version every time, unless the tag moves
module "dns" {
  source = "git::https://github.com/acme/tofu-modules.git//dns?ref=v1.4.2"
}

# Pinned by content: a full 40-character commit SHA
module "storage" {
  # v1.4.2
  source = "git::https://github.com/acme/tofu-modules.git//storage?ref=51d462976d84fdea54b47d80dcabbf680badcdb8"
}

# Pinned by content: an OCI manifest digest (OpenTofu 1.10+)
module "bucket" {
  source = "oci://registry.example.com/modules/bucket?digest=sha256:<64-hex-digest>"
}
```

Keep the tag in a comment next to the SHA so a reader knows what it is, and let Renovate or Dependabot bump both. The advisory adds one caveat: most git repositories still use SHA-1, which has known weaknesses. A commit SHA is still much stronger than a tag.

A pin only covers the module you call. If that module calls another registry module with `version = "~> 5.0"`, `init` still resolves the newest 5.x for the nested one. Check what your direct dependencies call, or mirror them (next section) so the nested sources point at copies you control.

### What the lock file covers

The `.terraform.lock.hcl` file does not help here. The [OpenTofu dependency lock docs](https://opentofu.org/docs/language/files/dependency-lock/) say that "the dependency lock file tracks only _provider_ dependencies" and that OpenTofu "does not remember version selections for remote modules".

Keep using it for providers. Commit it, and run `tofu init -lockfile=readonly` in CI so a provider version or checksum cannot change without a reviewed lock file change. Our [post on Terraform supply chain security after the HashiCorp breach](/posts/terraform-supply-chain-security-hashicorp-breach) walks through what the lock file records and a CI check that fails on unexpected lock changes; the same flags work in OpenTofu. If you are deciding whether to commit the file at all, see [should .terraform.lock.hcl be in .gitignore](/posts/should-terraform-lock-be-in-your-gitignore).

### Mirror the modules you depend on

The advisory notes that teams using only in-house modules, or third-party modules mirrored into sources they control, can rely on their own publishing controls. A mirror turns "trust the upstream on every init" into "review once when we import a new version".

The setup is plain. Copy each third-party module version into a git repository or an OCI registry your team owns, read the diff when you import it, and point every `source` at the mirror. OCI module sources arrived in OpenTofu 1.10 and let you pin by digest. Rewrite the nested sources inside mirrored modules to point at the mirror too, or the transitive pulls still go to the public registry.

## Run init on untrusted pull requests in a sandbox

The patch does not protect a job that runs `tofu init` on a pull request you have not read, because the PR's own files are trusted input by OpenTofu's design. The fix is to make sure that job has nothing worth reading: no cloud credentials, no OIDC token, no write token on disk, and no state backend.

```yaml
name: tofu-pr-checks
on:
  pull_request: # not pull_request_target: fork PRs get no secrets here
    paths: ['**/*.tf', '**/*.tofu', '**/.terraform.lock.hcl']

permissions:
  contents: read # read-only GITHUB_TOKEN, no id-token: write

jobs:
  init-without-credentials:
    runs-on: ubuntu-latest # ephemeral runner, not a long-lived self-hosted one
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false # keep the token out of .git/config
      - uses: opentofu/setup-opentofu@a1320f892987e89d278cc92dc5adc984fb93aca4 # v2.0.2
        with:
          tofu_version: 1.13.13
          tofu_wrapper: false
      - name: Init without a backend
        working-directory: envs/prod
        run: tofu init -input=false -backend=false -lockfile=readonly
      - name: Validate
        working-directory: envs/prod
        run: tofu validate
```

A few rules keep this safe. Do not reference `secrets.*` or cloud credentials in this job, even for pull requests from your own branches. Run `plan` and `apply` with credentials only after a person has reviewed the change, in a separate job or workflow on a fresh runner. If you use self-hosted runners, give this job a runner that is wiped after each job, so it cannot read files left by earlier jobs. Our [GitHub Actions security chapter](/guides/introduction-to-cicd/09-security-best-practices-and-production-patterns) and the [pwn request post](/posts/pwn-request-github-actions-checkout-v7) cover the triggers and token scopes in more detail.

If you can, also restrict outbound network access for this job to the registries and git hosts you expect. That limits where any fetched code can send data, whatever the next bug is.

## A script to list unpinned module sources

To see where you stand, run this script over your infrastructure repositories. It reads `.tf`, `.tofu` and `.tf.json` files, finds every `module` block, and sorts each source into one of three groups:

| Status     | Sources in this group                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pinned`   | Local paths, git refs that are a full commit SHA, OCI digests                                                                         |
| `version`  | Exact registry versions, git refs that look like version tags, OCI tags                                                               |
| `unpinned` | No version, a version range, a branch ref, a git or OCI source without a ref, HTTP, S3 and GCS URLs, and sources built from variables |

It exits with code 1 if anything is `unpinned`, or, with `--strict`, if anything is not pinned by content. It needs only Python 3 and does not run `tofu`, so it is safe to run on a repository you have not reviewed. It skips `.terraform/` so it reports your code, not downloaded modules.

```python
#!/usr/bin/env python3
"""List OpenTofu/Terraform module sources that are not pinned.

Usage: find-unpinned-modules.py [--strict] [DIR ...]

Statuses:
  pinned    local path, git ref = full commit SHA, OCI digest
  version   exact registry version, git ref that looks like a version tag, OCI tag
  unpinned  anything else: no version, a version range, a branch, a URL,
            or a source built from variables

Exit code 1 if any source is unpinned (with --strict: unpinned or version).
"""
import json
import os
import re
import sys

SKIP_DIRS = {".git", ".terraform", "node_modules"}
EXACT_VERSION = re.compile(r"^=?\s*v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$")
VERSION_LIKE_REF = re.compile(r"^v?\d+(\.\d+){1,2}(-[0-9A-Za-z.-]+)?$")
COMMIT_SHA = re.compile(r"^([0-9a-f]{40}|[0-9a-f]{64})$")
REGISTRY = re.compile(
    r"^(?:[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?/)?[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+(//.*)?$"
)


def strip_comments(text):
    """Blank out comments, keep strings and line numbers intact."""
    out, i, n = [], 0, len(text)
    in_str = False
    while i < n:
        c = text[i]
        if in_str:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if c == '"':
                in_str = False
            i += 1
        elif c == '"':
            in_str = True
            out.append(c)
            i += 1
        elif c == "#" or text.startswith("//", i):
            while i < n and text[i] != "\n":
                i += 1
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            end = n if end == -1 else end + 2
            out.append("\n" * text.count("\n", i, end))
            i = end
        else:
            out.append(c)
            i += 1
    return "".join(out)


def module_blocks_hcl(text):
    """Yield (name, line, body) for each top-level module block."""
    text = strip_comments(text)
    for m in re.finditer(r'^\s*module\s+"([^"]+)"\s*\{', text, re.M):
        depth, i, in_str = 1, m.end(), False
        while i < len(text) and depth:
            c = text[i]
            if in_str:
                if c == "\\":
                    i += 1
                elif c == '"':
                    in_str = False
            elif c == '"':
                in_str = True
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
            i += 1
        body = text[m.end() : i - 1]
        # Keep only attributes at depth 0 of the block (skip nested blocks/maps).
        flat, d, s, prev = [], 0, False, ""
        for ch in body:
            if ch == '"' and prev != "\\":
                s = not s
            prev = ch
            if s or ch == '"':
                if d == 0:
                    flat.append(ch)
                continue
            if ch in "{[":
                d += 1
            elif ch in "}]":
                d -= 1
            elif d == 0:
                flat.append(ch)
        yield m.group(1), text.count("\n", 0, m.start(1)) + 1, "".join(flat)


def attr(body, name):
    """Return ('literal', value), ('expr', text) or (None, None)."""
    m = re.search(r"^\s*" + name + r"\s*=\s*(.+?)\s*$", body, re.M)
    if not m:
        return None, None
    raw = m.group(1)
    lit = re.fullmatch(r'"([^"$]*)"', raw)
    return ("literal", lit.group(1)) if lit else ("expr", raw)


def modules_json(text):
    """Yield (name, line, source, version) from a .tf.json file."""
    try:
        data = json.loads(text)
    except ValueError:
        return
    mods = data.get("module", {})
    items = mods if isinstance(mods, list) else [mods]
    for item in items:
        for name, cfg in (item or {}).items():
            cfgs = cfg if isinstance(cfg, list) else [cfg]
            for c in cfgs:
                yield name, 0, c.get("source"), c.get("version")


def classify(kind, source, vkind, version):
    if kind is None:
        return "unpinned", "no source attribute found"
    if kind == "expr":
        return "unpinned", "source is built from an expression, review it"
    s = source
    if s.startswith(("./", "../")):
        return "pinned", "local path"
    query = dict(
        p.split("=", 1) for p in s.split("?", 1)[1].split("&") if "=" in p
    ) if "?" in s else {}
    if s.startswith("oci://"):
        if "digest" in query:
            return "pinned", "OCI digest"
        if "tag" in query:
            return "version", "OCI tag can be moved"
        return "unpinned", 'OCI source without tag or digest uses "latest"'
    is_git = s.startswith(("git::", "git@", "github.com/", "bitbucket.org/")) or (
        s.split("?")[0].endswith(".git") and "::" not in s.split("?")[0]
    )
    if is_git:
        ref = query.get("ref")
        if ref is None:
            return "unpinned", "git source without ref follows the default branch"
        if COMMIT_SHA.match(ref):
            return "pinned", "full commit SHA"
        if VERSION_LIKE_REF.match(ref):
            return "version", "git tag can be moved"
        return "unpinned", f"git ref '{ref}' looks like a branch or short SHA"
    if s.startswith(("hg::", "s3::", "gcs::", "http://", "https://")) or "::" in s:
        return "unpinned", "URL source has no content pin, mirror it or use git/OCI"
    if REGISTRY.match(s):
        if vkind is None:
            return "unpinned", "registry module without version takes the newest"
        if vkind == "expr":
            return "unpinned", "version is an expression, review it"
        if EXACT_VERSION.match(version.strip()):
            return "version", "exact registry version"
        return "unpinned", f"version constraint '{version}' is a range"
    return "unpinned", "unrecognised source type"


def scan(root):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for fn in sorted(filenames):
            path = os.path.join(dirpath, fn)
            if fn.endswith((".tf.json", ".tofu.json")):
                with open(path, encoding="utf-8", errors="replace") as f:
                    for name, line, src, ver in modules_json(f.read()):
                        kind = "literal" if isinstance(src, str) and "${" not in src else "expr"
                        vkind = None if ver is None else (
                            "literal" if isinstance(ver, str) and "${" not in ver else "expr")
                        yield path, line, name, src, classify(
                            kind if src is not None else None, src, vkind, ver)
            elif fn.endswith((".tf", ".tofu")):
                with open(path, encoding="utf-8", errors="replace") as f:
                    for name, line, body in module_blocks_hcl(f.read()):
                        kind, src = attr(body, "source")
                        vkind, ver = attr(body, "version")
                        yield path, line, name, src, classify(kind, src, vkind, ver)


def main(argv):
    strict = "--strict" in argv
    roots = [a for a in argv if a != "--strict"] or ["."]
    failing = {"unpinned", "version"} if strict else {"unpinned"}
    counts, bad = {"pinned": 0, "version": 0, "unpinned": 0}, 0
    for root in roots:
        for path, line, name, src, (status, why) in scan(root):
            counts[status] += 1
            if status == "pinned":
                continue
            loc = f"{path}:{line}" if line else path
            print(f"{status:9} {loc}  module.{name}  {why}\n          source = {src}")
            bad += status in failing
    print(
        f"\n{counts['pinned']} pinned, {counts['version']} by version name, "
        f"{counts['unpinned']} unpinned"
    )
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
```

Here is the output on a small sample repository with one module of each kind:

```terminal
{
  "title": "find-unpinned-modules.py",
  "prompt": "$",
  "steps": [
    { "cmd": "python3 find-unpinned-modules.py .", "output": "unpinned  ./envs/prod/main.tf:1  module.vpc  version constraint '~> 6.0' is a range\n          source = terraform-aws-modules/vpc/aws\nversion   ./envs/prod/main.tf:6  module.eks  exact registry version\n          source = terraform-aws-modules/eks/aws\nversion   ./envs/prod/main.tf:15  module.dns  git tag can be moved\n          source = git::https://github.com/acme/tofu-modules.git//dns?ref=v1.4.2\nunpinned  ./envs/prod/main.tf:19  module.queue  git ref 'main' looks like a branch or short SHA\n          source = github.com/acme/tofu-modules//queue?ref=main\nversion   ./envs/prod/main.tf:27  module.registry_oci  OCI tag can be moved\n          source = oci://registry.example.com/modules/bucket?tag=v2.1.0\n\n2 pinned, 3 by version name, 2 unpinned" },
    { "cmd": "echo $?", "output": "1" }
  ]
}
```

We tested it on a larger sample with 18 module blocks that covered commented-out blocks, a `tags` map with a `source` key, nested `providers` maps, `for_each`, a `.tofu` file, a `.tf.json` file, a source built from locals, S3 and HTTPS archives, and a `.terraform/` directory that must be skipped. Every block got the expected status. We then ran it on two public module repositories with 131 `module` blocks between them. Its totals matched a `grep` count of `module` blocks. All 26 `unpinned` hits were registry modules with a `~>` range in example and test directories, and the one `version` hit was an exact registry version in a root module.

The script has limits. A git ref like `v1.4.2` could be a branch with a version-like name; the script trusts the name. A source built from locals or variables is flagged for review, not resolved. It does not look inside the modules you call, so nested ranges stay invisible until you mirror or read them.

If you already run TFLint, its Terraform ruleset has two related rules. `terraform_module_version` with `exact = true` requires exact registry versions, and `terraform_module_pinned_source` rejects git sources on default branches. Neither rule asks for a commit SHA or a digest, which is what `--strict` checks.

## Prerequisites for the steps above

- OpenTofu 1.12.15 or 1.13.13 on every machine and image that runs `tofu`.
- `jq` for the version gate, Python 3 for the module script.
- Write access to your CI workflows and CI images, and a place to mirror modules if you choose to.

## What we would do

We would upgrade every `tofu` install to 1.13.13 this week, and add the version gate to each pipeline so an old image cannot sneak back in. If any job runs `init` on outside pull requests with credentials in reach, we would fix that job first, today, because no patch covers it.

Then we would run the module script with `--strict` across every infrastructure repository. Ranges and branches go first: replace them with commit SHAs or OCI digests, keep the tag in a comment, and let a bot propose the bumps. For third-party modules we use in many places, a mirror is worth the setup, because it moves the review to one import step. If you are still deciding between OpenTofu and Terraform, the [Terraform vs OpenTofu comparison](/comparisons/terraform-vs-opentofu) covers the wider differences.

## What we did not check

- We did not reproduce either bug or build a malicious module, on purpose. Everything about the bug comes from the two advisories.
- We did not test the patched file-function limits ourselves.
- We ran `tofu` only on linux_arm64. The upgrade commands for deb, rpm, Homebrew and Docker were not run; the package versions were checked in the repository indexes on 23 December.
- The module script was not tested on Windows paths or on HCL with heredocs inside `module` blocks.
