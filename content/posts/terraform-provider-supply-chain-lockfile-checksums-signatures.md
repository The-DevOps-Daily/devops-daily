---
title: 'Is Your Terraform Supply Chain Safe? Checking Provider Lock Files, Checksums and Signatures After the HashiCorp CI Breach'
excerpt: 'HashiCorp told users to pin Terraform dependencies with lock files and pause automatic upgrades after the December 2026 CI breach. Here is what .terraform.lock.hcl really protects, how Terraform checks provider signatures, how to verify a release by hand with gpg and shasum, and a CI step that fails when the lock file or provider hashes change without review. Every command was run on Terraform 1.15.8.'
category:
  name: 'Terraform'
  slug: 'terraform'
date: '2026-12-17'
publishedAt: '2026-12-17T15:00:00Z'
updatedAt: '2026-12-17T15:00:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Terraform
  - Security
  - Supply Chain
  - OpenTofu
  - CI/CD
  - Providers
coverArt: blueprint
---

On 5 December 2026, HashiCorp detected potentially malicious activity in its CI systems. It published security bulletin [HCSEC-2026-64](https://discuss.hashicorp.com/t/hcsec-2026-64-security-update-regarding-hashicorp-ci-systems-updated-december-15-2026/78844) on 7 December and has updated it several times since. [Aikido Security reported](https://aikido.dev/blog/stolen-hashicorp-release-keys-users-at-risk) that two HashiCorp bot accounts pushed branches with credential-stealing GitHub Actions workflows to 12 `hashicorp` repositories, including Vault, Packer and the AWS, Google and Azure Terraform providers. [CSO Online's summary](https://www.csoonline.com/article/4257890/why-the-hashicorp-breach-is-more-dangerous-than-a-source-code-compromise.html) lists what researchers saw leave CI: cloud credentials, GitHub tokens, a Terraform Registry sync token and credentials for Signore, HashiCorp's internal signing service.

HashiCorp restricted new releases while it investigated. On 9 December it found unauthorized access inside HCP Terraform and suspended the service. HCP Terraform came back on 15 December with auto-apply turned off on all workspaces. The 15 December update says HashiCorp rotated cloud, source control and service credentials and internal cryptography keys, and removed all bots from its GitHub organization. It found no evidence that its signing keys were compromised or exfiltrated, and no unauthorized successful signing between 4 and 12 December. It also says HashiCorp-published Terraform, providers and other products were verified as authentic, with no evidence of tampering in its distribution channels, including releases.hashicorp.com, GitHub and the Terraform Registry. Third-party and community providers were out of scope.

The advice in the bulletin is short: pin Terraform dependencies with lock files, download only from official channels, and avoid automated upgrades for now. This post shows what that means in practice. You will see what the lock file records and where it stops helping, how Terraform checks a provider signature, how to repeat that check by hand, and how to make CI fail when provider code changes without a reviewed pull request.

## TLDR

- `.terraform.lock.hcl` pins the exact provider version and the hashes of the packages you accepted. A package that does not match is refused. Commit it.
- The lock file is trust on first use. It protects versions you already have. Any new version, or any new provider, is a new trust decision.
- A valid HashiCorp signature proves the release was signed with HashiCorp's key. If a signing key leaks, a bad release can still have a valid signature. That is why the advice was to stop upgrading, not only to check signatures.
- Run `terraform providers lock` for every platform your team and CI use, so the lock file holds `h1:` hashes for all of them.
- In CI, use `terraform init -lockfile=readonly` and fail the job if the lock file would change.
- The lock file does not cover modules or the Terraform binary. Pin modules to exact versions or git commit SHAs, and verify the binary yourself.

## Prerequisites

- Terraform 1.x. The output in this post comes from Terraform v1.15.8 on linux_arm64. OpenTofu commands are shown at the end but were not run.
- `gpg`, `shasum` (or `sha256sum`), `curl`, `jq` and `unzip`.
- A Terraform repository in git, and a CI system. The CI example uses GitHub Actions.

If you want the basics of the lock file first (why to commit it, what `~>` means, how to fix "does not match checksums"), read [Should .terraform.lock.hcl be in .gitignore?](/posts/should-terraform-lock-be-in-your-gitignore). This post builds on it and focuses on the supply chain side.

## What the lock file records

The test project is two providers and two resources:

```hcl
terraform {
  required_version = ">= 1.6.0"

  required_providers {
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
    null = {
      source  = "hashicorp/null"
      version = "~> 3.2"
    }
  }
}

resource "random_pet" "name" {}

resource "null_resource" "hello" {
  triggers = {
    name = random_pet.name.id
  }
}
```

The first `terraform init` picks the newest versions that match the constraints and writes the lock file:

```text
Initializing provider plugins...
- Finding hashicorp/random versions matching "~> 3.6"...
- Finding hashicorp/null versions matching "~> 3.2"...
- Installing hashicorp/random v3.9.1...
- Installed hashicorp/random v3.9.1 (signed by HashiCorp)
- Installing hashicorp/null v3.3.2...
- Installed hashicorp/null v3.3.2 (signed by HashiCorp)

Terraform has created a lock file .terraform.lock.hcl to record the provider
selections it made above.
```

Here is the entry for the `null` provider:

```hcl
provider "registry.terraform.io/hashicorp/null" {
  version     = "3.3.2"
  constraints = "~> 3.2"
  hashes = [
    "h1:vpRtoWIdmRPuUP+2DgvgeWNkhA9HB7h6w4xVnaS2J/U=",
    "zh:10ec43b8b7b18d5639238c7fb9e111f6a4b038523dd66c7a426bf27b25fa4c08",
    "zh:60beb9cc2ad5b871c710860cee75b42850cc6acd43db0d77cb5e00fda7288b55",
    "zh:62538582d0a4a2f10ad8a8d9a6c3cd3f05af6c6d91c6641ffc78d4f0e8e69b27",
    # ... 10 more zh: lines
  ]
}
```

There are two kinds of hash in that list:

- **`zh:` (zip hash)** is the SHA-256 of an official release `.zip`, one per platform. Terraform copies these from the provider's signed `SHA256SUMS` file. In this project the 13 `zh:` lines for `null` are exactly the 13 lines of `terraform-provider-null_3.3.2_SHA256SUMS`: 12 platform zips plus `manifest.json`. You will see that file in the manual check below.
- **`h1:` (hash scheme 1)** is a SHA-256 computed over the contents of the unpacked package. It still matches if the provider comes from a filesystem mirror, a network mirror or the plugin cache instead of the original zip. `init` records it only for the platform it ran on, which is why there is a single `h1:` line here.

On every later `init`, Terraform checks that the package it installs matches at least one recorded hash. The [Terraform docs](https://developer.hashicorp.com/terraform/language/files/dependency-lock) call this a trust on first use approach.

### What it protects, and what it does not

The lock file stops these:

- A different package served for a version you already locked, from a compromised mirror, a proxy, or a registry that serves a new file under an old version number.
- A silent version bump. `init` keeps the locked version even if a newer one matches your constraints, until someone runs `init -upgrade`.
- Drift between laptops and CI, as long as every platform has a hash (see the next section).

It does not stop these:

- **A bad new version.** The first `init -upgrade` after a malicious release records the malicious hashes as trusted. The lock file just makes that change visible in a diff.
- **A bad version you already locked.** If the package was bad on the day you locked it, the lock file faithfully pins the bad package.
- **Modules.** The docs say it plainly: the lock file tracks only provider dependencies, and Terraform does not remember version selections for remote modules.
- **The Terraform binary.** `required_version` is a constraint, not a hash.

That is why HashiCorp's advice was "pin and pause". With a committed lock file and no upgrades, you keep running packages you accepted before 5 December.

You can see the protection work. This test changed the `linux_arm64` hashes for `null` in the lock file, deleted the installed package and ran `init` again:

```text
- Reusing previous version of hashicorp/null from the dependency lock file
- Installing hashicorp/null v3.3.2...
╷
│ Error: Failed to install provider
│
│ Error while installing hashicorp/null v3.3.2: the current package for
│ registry.terraform.io/hashicorp/null 3.3.2 doesn't match any of the
│ checksums previously recorded in the dependency lock file
╵
```

From Terraform's point of view, an edited lock file and a swapped package look the same: the package and the recorded hashes disagree, and `init` exits with status 1.

## Record hashes for every platform

A lock file made on one machine has `h1:` hashes for one platform only. When someone on another platform installs from a mirror or the plugin cache, only `h1:` hashes can be checked, and `init` fails or quietly adds new hashes. You want those hashes added once, on purpose, in a reviewed pull request. `terraform providers lock` does that:

```bash
terraform providers lock \
  -platform=linux_amd64 \
  -platform=linux_arm64 \
  -platform=darwin_arm64 \
  -platform=windows_amd64
```

```text
- Fetching hashicorp/random 3.9.1 for linux_amd64...
- Retrieved hashicorp/random 3.9.1 for linux_amd64 (signed by HashiCorp)
...
- Obtained hashicorp/null checksums for linux_amd64; Additional checksums for this platform are now tracked in the lock file
- Obtained hashicorp/null checksums for linux_arm64; All checksums for this platform were already tracked in the lock file
- Obtained hashicorp/null checksums for darwin_arm64; Additional checksums for this platform are now tracked in the lock file
- Obtained hashicorp/null checksums for windows_amd64; Additional checksums for this platform are now tracked in the lock file

Success! Terraform has updated the lock file.
```

It took 15.6 seconds for two providers and four platforms. The diff adds three `h1:` lines per provider, one for each new platform:

```text
>     "h1:/Wbz7DHFO92KAqyDBMxGA8nwOJYECM8iLGhR7+wVWhQ=",
>     "h1:7rn0+p+fbrHfJxNVgTnlKp6C3yu0jENMXffz9Xb9XjQ=",
>     "h1:IQ1qrkht1sC1nibUR+AJ3ulryyhVDHfCHZhoJi0sg2Y=",
```

The command downloads each platform's package and checks it against the signed checksums before it records anything. It keeps the versions already in the lock file. If you use a private mirror, `-fs-mirror=DIR` or `-net-mirror=URL` makes it read from there instead of the origin registry.

Running the same command a second time changed nothing. That is the property the CI check later in this post relies on.

## How Terraform checks a provider signature

When `init` installs a provider from a registry, it does more than compare one hash. The flow looks like this:

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Registry API", "sub": "zip URL, shasum, key", "icon": "globe", "tone": "slate" },
    { "label": "SHA256SUMS + .sig", "sub": "from releases site", "icon": "box", "tone": "blue" },
    { "label": "Check signature", "sub": "with the signing key", "icon": "shield", "tone": "violet" },
    { "label": "Check zip hash", "sub": "vs SHA256SUMS", "icon": "check", "tone": "green" },
    { "label": "Check lock file", "sub": "h1: or zh: match", "icon": "lock", "tone": "amber" }
  ]
}
```

You can call the first step yourself. The registry's download endpoint returns the zip name, its SHA-256, where the checksum file and signature live, and which key signed them:

```bash
curl -s https://registry.terraform.io/v1/providers/hashicorp/null/3.3.2/download/linux/arm64 \
  | jq '{filename, shasum, shasums_url, shasums_signature_url, key_ids: [.signing_keys.gpg_public_keys[].key_id]}'
```

```json
{
  "filename": "terraform-provider-null_3.3.2_linux_arm64.zip",
  "shasum": "98da9c42785d27a50f0604758bcb61a30f6278b9f2acd92bb3b2046e0e71916c",
  "shasums_url": "https://releases.hashicorp.com/terraform-provider-null/3.3.2/terraform-provider-null_3.3.2_SHA256SUMS",
  "shasums_signature_url": "https://releases.hashicorp.com/terraform-provider-null/3.3.2/terraform-provider-null_3.3.2_SHA256SUMS.72D7468F.sig",
  "key_ids": ["34365D9472D7468F"]
}
```

Terraform downloads the checksum file and its detached signature, checks the signature with the key, and checks that the zip's hash is listed in the signed file. Only then does it compare against your lock file. The `(signed by HashiCorp)` text in the `init` output means the key was HashiCorp's own key. Providers from other publishers are signed with a key the publisher registered, and the output says so.

:::warning
A signature tells you who signed a file, not whether the file is safe. If an attacker gets a release signing key, or the credentials of a signing service, they can produce a release that passes this check. HashiCorp says it found no evidence that happened. Still, this is why the advice after the breach was to pin and pause, and to treat any release that appears outside the normal tag, changelog and announcement flow as suspect.
:::

## Verify a provider release by hand

You can repeat Terraform's checks with standard tools. This is useful when you mirror providers internally, when you want to confirm a version before you allow an upgrade, or when you do not want to trust a single tool. These are the commands that were run for `null` 3.3.2, in a new empty directory:

```bash
V=3.3.2
B=https://releases.hashicorp.com/terraform-provider-null/$V
curl -sSfO $B/terraform-provider-null_${V}_SHA256SUMS
curl -sSfO $B/terraform-provider-null_${V}_SHA256SUMS.72D7468F.sig
curl -sSfO $B/terraform-provider-null_${V}_linux_arm64.zip

# HashiCorp's public key, imported into a throwaway keyring
curl -sSf https://www.hashicorp.com/.well-known/pgp-key.txt -o hashicorp.asc
export GNUPGHOME=$(mktemp -d)
gpg --import hashicorp.asc
```

```text
gpg: key 34365D9472D7468F: public key "HashiCorp Security (hashicorp.com/security) <security@hashicorp.com>" imported
gpg: Total number processed: 1
gpg:               imported: 1
```

Before you trust the key, compare its fingerprint with the one on [HashiCorp's security page](https://www.hashicorp.com/security), which lists `C874 011F 0AB4 0511 0D02 1055 3436 5D94 72D7 468F`. Get the fingerprint from a second source, not from the same server that gave you the key file.

Then check the signature on the checksum file:

```bash
gpg --verify terraform-provider-null_${V}_SHA256SUMS.72D7468F.sig \
             terraform-provider-null_${V}_SHA256SUMS
```

```text
gpg: Signature made Thu 10 Sep 2026 15:50:59 UTC
gpg:                using RSA key 374EC75B485913604A831CC7C820C6D5CD27AB87
gpg: Good signature from "HashiCorp Security (hashicorp.com/security) <security@hashicorp.com>" [unknown]
gpg: WARNING: This key is not certified with a trusted signature!
gpg:          There is no indication that the signature belongs to the owner.
Primary key fingerprint: C874 011F 0AB4 0511 0D02  1055 3436 5D94 72D7 468F
     Subkey fingerprint: 374E C75B 4859 1360 4A83  1CC7 C820 C6D5 CD27 AB87
```

"Good signature" plus a primary fingerprint that matches the published one is what you need. The `WARNING` lines only mean you have not marked the key as trusted in your own keyring. The signature date is worth a look too: this release was signed in September, well before the 5 December activity.

Finally, check the zip against the signed list:

```bash
shasum -a 256 --ignore-missing -c terraform-provider-null_${V}_SHA256SUMS
```

```text
terraform-provider-null_3.3.2_linux_arm64.zip: OK
```

The line for that zip in `SHA256SUMS` is `98da9c42785d...e71916c`, the same value as the registry's `shasum` field and the same value as one of the `zh:` lines in the lock file. Three sources agree.

The same steps work for the Terraform binary itself, which the lock file does not cover. Those files live under `https://releases.hashicorp.com/terraform/<version>/` with the same `SHA256SUMS` and `.72D7468F.sig` naming. That check was not run here, because this machine keeps the Terraform version it has.

### Check your history since 4 December

HashiCorp reviewed release signing from 4 December onward. To see every provider change your repository accepted since then, read the lock file history:

```bash
git log -p --since=2026-12-04 -- '*.terraform.lock.hcl'
```

Any new `version = ` line in that output is a provider version someone installed during the window. Compare its release date and changelog with the provider's GitHub releases page. HashiCorp says its own providers were verified, but community providers were out of its scope, so those deserve the closer look.

## Pin providers and modules

### Providers

The lock file pins the exact version. Version constraints decide what `init -upgrade` may move to. Use them for different jobs:

```hcl
# Shared module: a range, so callers can resolve one version
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 6.0, < 7.0"
    }
  }
}
```

```hcl
# Root module: narrow. Patch updates only, and only through a reviewed PR
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.20.0"
    }
  }
}
```

If you need to freeze completely during an incident, use an exact version (`version = "= 6.20.1"`) in root modules. If the lock file and the constraint disagree, `init` refuses to run until someone upgrades on purpose. Changing the test project's constraint to `~> 3.7.0` while `random` 3.9.1 was locked gave:

```text
│ Error: Failed to query available provider packages
│
│ Could not retrieve the list of available versions for provider
│ hashicorp/random: locked provider registry.terraform.io/hashicorp/random
│ 3.9.1 does not match configured version constraint ~> 3.7.0; must use
│ terraform init -upgrade to allow selection of new versions
```

Automated update tools should slow down too. Dependabot supports a `cooldown` setting and Renovate supports `minimumReleaseAge`, both of which hold back versions that were published only days ago. Both are cheap to turn on for Terraform providers, and they give the community time to notice a bad release before you install it.

### Modules

Modules have no lock file, so the pin has to be in the `source` or `version` argument:

```hcl
# Wrong: no version, takes the newest release on every init -upgrade
module "network" {
  source = "acme/network/aws"
}

# Wrong: a branch moves under you
module "network" {
  source = "git::https://github.com/acme/terraform-modules.git//network?ref=main"
}

# Better: an exact registry version
module "network" {
  source  = "acme/network/aws"
  version = "2.4.1"
}

# Strongest: a full 40-character commit SHA
module "network" {
  source = "git::https://github.com/acme/terraform-modules.git//network?ref=<40-char-commit-sha>"
}
```

A registry module version and a git tag are both names that point at code. A full commit SHA is the code, so it cannot be moved to point somewhere else. The trade-off is readability and update tooling: put the tag name in a comment next to the SHA, and let Renovate or Dependabot update both. For modules your team owns, an exact registry version from your own private registry is a reasonable middle ground.

The [Terraform best practices chapter](/guides/introduction-to-terraform/10-best-practices-and-production-patterns) covers the rest of a production layout: where version files live, linting and drift checks.

## Make CI fail on unexpected lock file changes

Two things should break the build:

1. `init` would install something the lock file does not already allow.
2. The lock file is missing hashes for a platform you use, so a later `init` would add them without review.

`-lockfile=readonly` covers the first one. Adding the `hashicorp/time` provider to the test project without updating the lock file gave this:

```terminal
{
  "title": "init with a read-only lock file",
  "prompt": "$",
  "autoplay": false,
  "steps": [
    { "comment": "hashicorp/time was added to required_providers, the lock file was not updated" },
    {
      "cmd": "terraform init -input=false -lockfile=readonly",
      "output": "Initializing provider plugins...\n- Reusing previous version of hashicorp/random from the dependency lock file\n- Finding hashicorp/time versions matching \"~> 0.12\"...\n- Reusing previous version of hashicorp/null from the dependency lock file\n- Using previously-installed hashicorp/null v3.3.2\n- Using previously-installed hashicorp/random v3.9.1\n- Installing hashicorp/time v0.14.2...\n- Installed hashicorp/time v0.14.2 (signed by HashiCorp)\n\nError: Provider dependency changes detected\n\nChanges to the required provider dependencies were detected, but the lock\nfile is read-only. To use and record these requirements, run \"terraform\ninit\" without the \"-lockfile=readonly\" flag."
    }
  ]
}
```

Notice that Terraform still downloaded and installed `time` v0.14.2 into `.terraform/` before it failed. The job stops before any plan runs, so the provider never executes, but the files are on the runner. That is fine on a throwaway CI runner. It is one more reason not to run this check on a long-lived machine that holds credentials.

The second check is `terraform providers lock` followed by `git diff`. When all hashes are already there, the lock file does not change:

```bash
terraform providers lock -platform=linux_amd64 -platform=linux_arm64 \
  -platform=darwin_arm64 -platform=windows_amd64
git diff --exit-code .terraform.lock.hcl && echo "lock file unchanged"
```

```text
lock file unchanged
```

Here is both checks as a GitHub Actions job. It runs on every pull request, needs no cloud credentials (`-backend=false`), and checks each root module:

```yaml
name: terraform-lock

on:
  pull_request:
    paths:
      - '**/*.tf'
      - '**/.terraform.lock.hcl'

permissions:
  contents: read

jobs:
  lock-check:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        root: [envs/staging, envs/production]
    defaults:
      run:
        working-directory: ${{ matrix.root }}
    steps:
      # Pin actions to a full commit SHA, not a tag
      - uses: actions/checkout@<full-commit-sha>
      - uses: hashicorp/setup-terraform@<full-commit-sha>
        with:
          terraform_version: 1.15.8 # an exact version, not "latest"
          terraform_wrapper: false

      - name: Init with a read-only lock file
        run: terraform init -input=false -backend=false -lockfile=readonly

      - name: Lock file has hashes for every platform
        run: |
          terraform providers lock \
            -platform=linux_amd64 -platform=linux_arm64 \
            -platform=darwin_arm64 -platform=windows_amd64
          if ! git diff --exit-code .terraform.lock.hcl; then
            echo "::error::.terraform.lock.hcl is missing hashes. Run terraform providers lock locally and commit the result."
            exit 1
          fi
```

This makes CI fail on drift, but a person still has to approve real changes. Two more steps help with that:

- Add `**/.terraform.lock.hcl` to `CODEOWNERS` so a lock file change needs a review from the platform or security owners.
- Print the version changes in the job summary, so reviewers see `aws 6.20.1 -> 6.21.0` instead of a wall of hashes:

```bash
git diff origin/main...HEAD -- '*.terraform.lock.hcl' \
  | grep -E '^[+-]\s*(provider|version)' || echo "no provider version changes"
```

The same `-lockfile=readonly` flag belongs in the `init` of your plan and apply jobs, not only in this check. Then an apply can never use a provider that a pull request did not add to the lock file. For the wider pipeline (pinned actions, short-lived credentials, signed artifacts), see the [software supply chain security guide](/posts/software-supply-chain-security).

## OpenTofu equivalents

OpenTofu uses the same lock file name, the same `h1:` and `zh:` schemes and the same flags. These commands were not run for this post:

```bash
tofu providers lock -platform=linux_amd64 -platform=darwin_arm64
tofu init -input=false -lockfile=readonly
```

The [OpenTofu init docs](https://opentofu.org/docs/cli/commands/init/) describe `readonly` as "suppress the lockfile changes, but verify checksums against the information already recorded". Two differences matter:

- Providers come from `registry.opentofu.org` by default, so lock file entries start with that host instead of `registry.terraform.io`. Expect the lock file diff to change when you switch, and review it like any other provider change.
- Setting `OPENTOFU_ENFORCE_GPG_VALIDATION=true` makes OpenTofu accept only providers with a valid signature, as described in the [OpenTofu dependency lock docs](https://opentofu.org/docs/language/files/dependency-lock/).

The [Terraform vs OpenTofu comparison](/comparisons/terraform-vs-opentofu) covers the rest of the differences.

## Checklist

- [ ] `.terraform.lock.hcl` is committed in every root module, and `.terraform/` is ignored.
- [ ] The lock file has `h1:` hashes for every platform your team and CI use (`terraform providers lock -platform=...`).
- [ ] Every CI `init` uses `-lockfile=readonly`.
- [ ] A CI job fails if `terraform providers lock` changes the lock file.
- [ ] Lock file changes need a CODEOWNERS review, and the PR shows the version changes.
- [ ] Root modules use narrow provider constraints. Shared modules use ranges.
- [ ] Modules are pinned to exact registry versions or full git commit SHAs, never branches.
- [ ] Dependabot `cooldown` or Renovate `minimumReleaseAge` holds back versions published in the last few days.
- [ ] The Terraform binary version is exact in CI, and you verify new binaries with `gpg` and `shasum` before you roll them out.
- [ ] You read `git log -p --since=2026-12-04 -- '*.terraform.lock.hcl'` and checked every provider version that changed.
- [ ] Automated upgrades of HashiCorp software stay paused until you are satisfied with HashiCorp's updates in [HCSEC-2026-64](https://discuss.hashicorp.com/t/hcsec-2026-64-security-update-regarding-hashicorp-ci-systems-updated-december-15-2026/78844).

If you want to practice `init`, `plan` and `apply` before you touch a real repository, the [Terraform basics simulator](/games/terraform-terminal-simulator) runs in the browser with no cloud account.
