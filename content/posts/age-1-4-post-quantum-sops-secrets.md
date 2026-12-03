---
title: 'age 1.4 Went Post-Quantum: Moving SOPS Secrets to ML-KEM Keys, and Why updatekeys Is Not Enough'
excerpt: 'age v1.4.0 makes post-quantum keys the default and warns on every X25519 and SSH key. SOPS never shows you that warning. We tested three SOPS versions against the new keys, measured the size and time cost, and ran the whole migration on a test repo, including the step most runbooks miss: sops updatekeys keeps the old data key.'
category:
  name: 'Security'
  slug: 'security'
date: '2026-12-07'
publishedAt: '2026-12-07T11:00:00Z'
updatedAt: '2026-12-07T11:00:00Z'
readingTime: '20 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
coverArt: security-blueprint
tags:
  - Security
  - Post-Quantum
  - SOPS
  - age
  - GitOps
  - Secrets Management
  - Cryptography
---

On December 1, 2026, [age v1.4.0](https://github.com/FiloSottile/age/releases/tag/v1.4.0) shipped with this sentence in bold in its release notes: "**Your files encrypted with legacy keys could become retroactively decryptable in the future, sooner than most of us anticipated.**" `age-keygen` now creates post-quantum keys by default, and `age` prints a warning every time it encrypts or decrypts with an X25519 or SSH key. If you keep secrets in git with SOPS and age, you will not see that warning. SOPS uses age as a Go library, and the warning lives only in the `age` command.

So we tested what the release means for a repository of SOPS files. Three results:

1. **SOPS 3.12.1 and later already work with post-quantum age keys.** SOPS 3.11.0 does not, and it also stops decrypting your _old_ files as soon as the key file that holds your X25519 key also contains a post-quantum identity. Upgrade SOPS everywhere before you hand anyone a new key.
2. **`sops updatekeys` does not change the data key.** After we removed the X25519 recipients from a file, the data key protecting its values was byte for byte the key that an X25519 stanza still wraps in git history. Only `sops rotate` replaced it.
3. **The cost is mostly bytes.** Each post-quantum recipient adds about 4.8 KB to every SOPS file, against about 0.57 KB for X25519. On our Raspberry Pi 4, encrypting to 1 recipient took 3 ms longer and decrypting took the same time; at 5 recipients, encrypting took 9 ms (14%) longer.

Everything below comes from scripts in a public repository: an inventory script that reads what each SOPS file is actually wrapped to, a 30-case compatibility matrix, a benchmark, and the migration runbook run end to end with a rollback.

## TLDR

- age 1.3.0 (December 2025) added hybrid post-quantum keys: `age1pq1...` recipients and `AGE-SECRET-KEY-PQ-1...` identities, built on ML-KEM-768 + X25519. age 1.4.0 makes them the default, warns on classic keys, and refuses to mix the two kinds in one file.
- A SOPS file keeps its data key wrapped once per recipient. Each X25519 stanza can be opened by anyone who can compute the private key from the recipient's public key, and that public key sits in `.sops.yaml` in the same repo. A copy of the repo is all a future attacker with a large quantum computer needs.
- SOPS 3.12.1 (February 2026) and later encrypt and decrypt to post-quantum recipients natively. SOPS 3.11.0 needs `age-plugin-pq` and a converted identity.
- Do the migration in this order: upgrade SOPS, add PQ recipients, switch CI, remove X25519, **`sops rotate`**, then rotate the secret values that live longer than your risk window. Re-encrypting does not reach the copies that already exist.
- Rollback is `git revert`, as long as you keep the old private keys until every consumer reads the new ones. We tested it.

## Prerequisites

- A repository with SOPS-encrypted files that use age recipients
- SOPS 3.12.1 or later (we tested 3.12.1 and 3.13.3) and age 1.3.0 or later (we used 1.4.0)
- Python 3 and git to run the inventory script; nothing else to install
- Access to the CI secret that holds your age identity (often `SOPS_AGE_KEY`)

## What changed in age 1.4, and what did not

The post-quantum key type is a year old. [age v1.3.0](https://github.com/FiloSottile/age/releases/tag/v1.3.0), released on December 27, 2025, added "native post-quantum recipients based on HPKE with a hybrid ML-KEM-768 KEM". The [age specification](https://c2sp.org/age) calls the stanza type `mlkem768x25519`: it is X-Wing, a hybrid of ML-KEM-768 (NIST FIPS 203) and X25519, so it stays secure as long as either half does. What 1.4.0 changes is the default and the tone:

- `age-keygen` generates a post-quantum key unless you pass `-pq=false`.
- `age` warns whenever a file is encrypted to, or was encrypted to, X25519, SSH, or a hardware plugin key that does not assert post-quantum security.
- `AGE_PQC_REQUIRED=YES` turns the warning into an error, for encryption and decryption. The [pq-warning page](https://age-encryption.org/pq-warning) says "Future versions of age and rage will block encrypting with legacy non-PQ keys."
- In the Go library, `GenerateX25519Identity`, `ParseX25519Recipient`, `ParseRecipients` and the `agessh` constructors are deprecated. Deprecation does not stop code from calling them; it only shows up in IDEs and linters.

Here is age 1.4.0 on our test machine, with the long keys shortened:

```terminal
{
  "title": "age 1.4.0 with a classic X25519 recipient",
  "prompt": "$",
  "steps": [
    { "cmd": "age -r $X25519_RECIPIENT -o m.x.age plain.yaml", "output": "age: warning: the encrypted file could be decrypted by a future quantum computer, see https://age-encryption.org/pq-warning" },
    { "cmd": "AGE_PQC_REQUIRED=YES age -r $X25519_RECIPIENT -o /dev/null plain.yaml", "output": "age: error: refusing to encrypt to recipients that are not post-quantum\nage: hint: the following recipient is not post-quantum, and relies only on Elliptic Curve Cryptography\nage: hint:     age1vqtwzj9p...\nage: hint: see https://age-encryption.org/pq-warning for further guidance\nage: hint: force anyway with AGE_PQC_REQUIRED=ALLOW_INSECURE" },
    { "cmd": "age -r $X25519_RECIPIENT -r $PQ_RECIPIENT -o /dev/null plain.yaml", "output": "age: error: incompatible recipients: can't mix post-quantum and classic recipients, or the file would be vulnerable to quantum computers" }
  ]
}
```

The new keys are bigger where it shows. We measured them with age 1.4.0:

|                         |        X25519 | ML-KEM-768 + X25519 |
| ----------------------- | ------------: | ------------------: |
| Public key (recipient)  | 62 characters |    1,959 characters |
| Private key (identity)  | 74 characters |       77 characters |
| age header, 1 recipient |     168 bytes |         1,627 bytes |

The private key barely grows because it is a 32-byte seed. The public key and the header grow because an ML-KEM-768 public key is 1,184 bytes and its ciphertext is 1,088 bytes. Two other details from the pq-warning page matter for SOPS users. Passphrase-encrypted files (`age -p`) "are already post-quantum and require no action". And for SSH recipients there is no upgrade path: "Encrypting to SSH keys is over."

### Why now

age's author explained the change in April 2026, in [A Cryptography Engineer's Perspective on Quantum Computing Timelines](https://words.filippo.io/crqc-timeline/). The post cites Heather Adkins and Sophie Schmieg of Google, who set 2029 as their deadline for the migration. That is a target for finishing the move, not a prediction of when X25519 breaks. The post also says: "File encryption is especially vulnerable to store-now-decrypt-later attacks."

The release also landed one day before two public statements. On December 2, 2026, the Office of the National Cyber Director, the NSA and CISA published a [joint statement on recent advances in cryptographic capabilities](https://www.cisa.gov/news-events/news/joint-statement-recent-advances-cryptographic-and-cybersecurity-capabilities). It says AI companies "have disclosed discoveries that impact the security of some cryptography currently in use", that these advances "do not present an immediate and widespread threat to that cryptography", and it calls on industry and government to "expeditiously upgrade" their infrastructure. The same day, eight companies including Amazon, Apple, Cloudflare, Google and Microsoft published a [joint statement](https://openai.com/index/joint-statement-post-quantum-cryptography/) that urges organizations to move to NIST's post-quantum algorithms and "accelerate the migration as soon as possible." Neither statement names an algorithm. We covered what they mean for TLS, SSH, DKIM and JWTs in [Where RSA Still Hides in Your Stack](/posts/where-rsa-still-hides-in-your-stack). This post is about the files you already committed.

## Why a SOPS file in git is a record-now, decrypt-later target

SOPS does not encrypt your file to an age key directly. It generates a random 256-bit **data key**, encrypts every value with AES-256-GCM under that key, and then wraps the data key once for each recipient. Each wrapped copy is a small, complete age file, stored in the `sops.age[].enc` field next to the recipient's public key. If you want the details of that envelope, the [encryption chapter of our cryptography guide](/guides/cryptography-essentials/01-encryption#h2-keeping-secrets-in-git-with-sops) walks through it with real output.

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Secret values", "sub": "the 20 values in a file", "icon": "lock", "tone": "slate" },
    { "label": "AES-256-GCM", "sub": "one data key per file", "icon": "shield", "tone": "blue" },
    { "label": "Data key wrapped", "sub": "once per recipient, in sops.age[].enc", "icon": "gear", "tone": "violet" }
  ],
  "branch": [
    { "label": "X25519 stanza: open to whoever can derive the private key", "variant": "bad" },
    { "label": "ML-KEM-768 + X25519 stanza: holds if either part holds", "variant": "good" }
  ]
}
```

The AES-256-GCM layer is not the problem. A quantum computer speeds up brute force of a symmetric key (Grover's algorithm) but leaves a 256-bit key far out of reach. The weak part is the X25519 stanza. To open it, an attacker needs the recipient's private key, and a large enough quantum computer could compute that private key from the public key with Shor's algorithm. The public key is not a secret. It is in `.sops.yaml` and in every SOPS file, in plain text.

So the attack needs no access to your systems. It needs a copy of the repository, kept until such a machine exists. Every clone, fork, CI cache, mirror and backup is such a copy, and you cannot recall them. The pq-warning page puts it this way: if a file was encrypted to a legacy key, "you should assume its contents could become compromised in the future regardless of whether it is re-encrypted now."

This does not mean every secret in git is in danger. Nobody has shown a quantum computer that can do this, and the estimates of when one could exist vary. What decides your exposure is how long each value stays valuable:

- **Low:** short-lived tokens, credentials you rotate every few months, anything already revoked.
- **High:** values that stay valid for years or protect data that does. Root and intermediate CA private keys, database passwords nobody has rotated since the project started, encryption keys for data at rest, signing keys, customer data in config files.

If a secret will be useless before such a machine exists, re-encrypting it is good hygiene. If it will still open something then, only changing the value helps.

## Step 1: Find out what each file is wrapped to

`.sops.yaml` tells you which recipients new files get. It does not tell you what the existing files are wrapped to: files that were never re-encrypted after a key change still carry the old recipients. The inventory script in the demo repo reads the stanza type inside every `enc` block, in YAML, JSON, dotenv, INI and binary SOPS files. It uses only the Python standard library and never decrypts anything:

```bash
git clone https://github.com/The-DevOps-Daily/sops-age-post-quantum
python3 sops-age-post-quantum/scripts/01-inventory.py /path/to/your/repo --history
```

This is its output for the test repo in the runbook below, after we had removed the X25519 recipients with `sops updatekeys`:

```text
SOPS files under repo: 3

file              verdict   lastmodified          wrapped to
secrets/app.env   PQ-ONLY   2026-12-03T12:56:16Z  2x mlkem768x25519
secrets/app.json  PQ-ONLY   2026-12-03T12:56:16Z  2x mlkem768x25519
secrets/app.yaml  PQ-ONLY   2026-12-03T12:56:16Z  2x mlkem768x25519

files by verdict: PQ-ONLY 3
.sops.yaml: recipients by kind: pq 2

git history (all refs):
file              now       versions  classic  classic sharing current ciphertext
secrets/app.env   PQ-ONLY          3        2        2
secrets/app.json  PQ-ONLY          3        2        2
secrets/app.yaml  PQ-ONLY          4        3        3

7 file versions in git history have a data key wrapped to a non-PQ key.
```

The verdicts are `CLASSIC` (only non-PQ wrapping, including PGP and Azure Key Vault), `MIXED` (both kinds), `PQ-ONLY`, `KMS` for cloud KMS and Vault transit keys, which the script does not assess, `GROUPS` for files with several key groups, and `UNKNOWN` for stanza types it does not know. A `MIXED` file is only as strong as its weakest stanza, because any one of them unwraps the same data key. That holds for the usual single key group. With several key groups and a Shamir threshold, one stanza unwraps only a share of the key, so the script reports such files as `GROUPS` and does not judge them.

The last column matters most. With `--history`, the script reads every version of every SOPS file on every ref, merges included, and checks whether an old version shares an encrypted value, byte for byte, with the current file. Identical ciphertext with the same IV and tag is strong evidence of the same data key: under a different key, a match is practically impossible. So a non-zero count means the current file's data key is still wrapped to a classic key somewhere in history. In the output above, every file is `PQ-ONLY` at HEAD and every one of them is still exposed. Step 4 shows why.

Add `--strict` and the script exits with 1 when any file is not `PQ-ONLY` or could not be read, which makes it a CI check. `KMS` files pass only with `--allow-kms`.

## Step 2: Check every SOPS that reads your files

Our compatibility script runs 30 cases with age 1.3.1 and 1.4.0 and SOPS 3.11.0, 3.12.1 and 3.13.3. Each case states the exit code it expects and a string its output must contain, and the script fails if any case surprises it. We checked that it does fail by flipping two expectations. All 30 passed on a Raspberry Pi 4 (arm64) and on an amd64 GitHub Actions runner.

|                                                                        | SOPS 3.13.3          | SOPS 3.12.1 | SOPS 3.11.0                                          | SOPS 3.11.0 + `age-plugin-pq`                         |
| ---------------------------------------------------------------------- | -------------------- | ----------- | ---------------------------------------------------- | ----------------------------------------------------- |
| Encrypt to `age1pq1...`                                                | yes                  | yes         | no                                                   | yes                                                   |
| Decrypt with `AGE-SECRET-KEY-PQ-1...`                                  | yes                  | yes         | no                                                   | only with the converted `AGE-PLUGIN-PQ-1...` identity |
| Decrypt an X25519-only file when the key file also holds a PQ identity | yes                  | not tested  | **no**, unless another source holds the X25519 key   | not tested                                            |
| X25519 and PQ recipients on one file                                   | accepted, no warning | not tested  | can decrypt it and `set` a value, cannot `rotate` it | not tested                                            |

SOPS gained native support in [PR #2033](https://github.com/getsops/sops/pull/2033), listed in the 3.12.0 changelog as "Age: support hybrid post-quantum identities". The 3.12.0 release failed partway, so 3.12.1, released on February 22, 2026, is the first version you can download with it. Before that, users hit the error in [issue #2057](https://github.com/getsops/sops/issues/2057) after generating keys with `age-keygen -pq`. Here is what SOPS 3.11.0 prints:

```terminal
{
  "title": "SOPS 3.11.0 meets a post-quantum key",
  "prompt": "$",
  "steps": [
    { "comment": "encrypting: 3.11.0 treats age1pq1... as a plugin recipient" },
    { "cmd": "sops encrypt --age \"$PQ_RECIPIENT\" plain.yaml", "output": "Could not generate data key: [failed to encrypt new data key with master key \"age1pq126vpwzzz...\": failed to create writer for encrypting sops data key with age: failed to wrap key for recipient #0: pq plugin: couldn't start plugin: exec: \"age-plugin-pq\": executable file not found in $PATH]" },
    { "comment": "decrypting an X25519-only file, with an X25519 and a PQ identity in the key file" },
    { "cmd": "SOPS_AGE_KEY_FILE=both.key sops decrypt x.sops.yaml", "output": "Failed to get the data key required to decrypt the SOPS file.\n\nGroup 0: FAILED\n  age1vqtwzj9p...: FAILED\n    - | failed to load age identities. Errors while loading age\n      | identities: failed to parse 'SOPS_AGE_KEY_FILE' age\n      | identities: unknown identity type." }
  ]
}
```

The second failure is the one to plan around. SOPS 3.11.0 parses the whole key file at once, and one line it does not understand fails the whole source. `SOPS_AGE_KEY` with both identities failed the same way. When another source, such as `SOPS_AGE_KEY`, still held the X25519 key on its own, SOPS 3.11.0 decrypted the file; but in most CI setups there is only one source. A file that only has X25519 stanzas stops decrypting the moment someone adds a post-quantum identity next to the old one. If your CI image pins an old SOPS, upgrade it **before** you add the new identity to the CI secret.

If you cannot upgrade a SOPS binary yet, `age-plugin-pq` is a bridge. It ships in the age release archives since 1.3.2. Put it on `PATH`, convert the identity with `age-plugin-pq -identity`, and SOPS 3.11.0 reads and writes files that SOPS 3.13.3 also reads. We tested both directions. The plugin alone is not enough: with the plugin on `PATH` but the native `AGE-SECRET-KEY-PQ-1...` identity, SOPS 3.11.0 still failed with "unknown identity type".

### Tools that embed SOPS

Many tools link SOPS as a Go library instead of calling the `sops` binary, so their version is what counts. We read the `go.mod` of each one's latest release on December 3, 2026. We did not run these tools:

| Tool                        | Version we checked                                                                                    | Embedded SOPS | PQ age keys                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Flux (kustomize-controller) | Flux 2.10.1, [controller v1.10.2](https://github.com/fluxcd/kustomize-controller/blob/v1.10.2/go.mod) | 3.13.3        | yes, since Flux 2.9.0, which [ships controller v1.9.1](https://github.com/fluxcd/flux2/blob/v2.9.0/manifests/bases/kustomize-controller/kustomization.yaml) ([SOPS 3.13.1](https://github.com/fluxcd/kustomize-controller/blob/v1.9.1/go.mod)). Flux 2.8.8 ships [controller v1.8.5 with SOPS 3.11.0](https://github.com/fluxcd/kustomize-controller/blob/v1.8.5/go.mod) |
| ksops                       | [v4.5.1](https://github.com/viaduct-ai/kustomize-sops/blob/v4.5.1/go.mod)                             | 3.12.2        | yes                                                                                                                                                                                                                                                                                                                                                                      |
| terraform-provider-sops     | [v1.4.1](https://github.com/carlpett/terraform-provider-sops/blob/v1.4.1/go.mod)                      | 3.12.2        | yes                                                                                                                                                                                                                                                                                                                                                                      |
| sops-secrets-operator       | [0.22.5](https://github.com/isindir/sops-secrets-operator/blob/0.22.5/go.mod)                         | 3.13.3        | yes                                                                                                                                                                                                                                                                                                                                                                      |
| sops-nix                    | [master at 3ff784e](https://github.com/Mic92/sops-nix/blob/3ff784e2712f/go.mod) (2026-12-03)          | 3.13.3        | yes                                                                                                                                                                                                                                                                                                                                                                      |

helm-secrets and most CI setups run whatever `sops` binary is installed, so check the image. If you use Argo CD with SOPS, the plugin or sidecar image is the thing to check; our [interview question on secrets in an Argo CD repo](/interview-questions/topic/gitops#argocd-secrets-in-gitops-repo) covers the common setups.

Two things you will not get from SOPS: a warning and a guard. SOPS 3.13.3 encrypted to an X25519 key with nothing on stderr, and it accepted a file wrapped to X25519 and post-quantum keys together. These are two different mechanisms in age. The warnings and `AGE_PQC_REQUIRED` live in the `age` command, so a library user such as SOPS never runs them. The refusal to mix is in the library's `Encrypt` function, but SOPS calls `Encrypt` once per recipient, so no single call ever sees both kinds. The SOPS main branch still pins age 1.3.1, and an [open Dependabot PR](https://github.com/getsops/sops/pull/2364) moves it to 1.3.2, not 1.4.0. Upgrading to 1.4.0 would not change either behavior. If you want a guard, the inventory script's `--strict` mode is one.

## Step 3: What post-quantum keys cost

We encrypted a YAML file with 20 values (1,114 bytes) to 1, 5, 20 and 50 recipients of each kind with SOPS 3.13.3, and timed whole `sops` runs, since that is what a developer or a CI job waits for. X25519 and PQ runs were interleaved, the order of the whole run list reversed every other round, with 30 timed runs per cell after 3 warm-up rounds, on a Raspberry Pi 4.

```chart
{
  "type": "line",
  "title": "SOPS file size by number of age recipients",
  "unit": " KB",
  "x": ["1", "5", "20", "50"],
  "series": [
    { "name": "X25519", "data": [4.6, 6.9, 15.5, 32.6] },
    { "name": "ML-KEM-768 + X25519", "data": [8.9, 28.1, 100.3, 244.8], "color": "#f59e0b" }
  ],
  "caption": "One YAML file with 20 secret values, encrypted with SOPS 3.13.3 to N recipients. Measured 2026-12-03, results/bench.md in the demo repo."
}
```

| Recipients | X25519 file |   PQ file | PQ / X25519 |
| ---------: | ----------: | --------: | ----------: |
|          1 |     4,638 B |   8,882 B |        1.9x |
|          5 |     6,918 B |  28,138 B |        4.1x |
|         20 |    15,468 B | 100,348 B |        6.5x |
|         50 |    32,568 B | 244,768 B |        7.5x |

Each extra post-quantum recipient adds about 4,814 bytes to every file: the 1,959-character public key plus an armored age file with a 1,627-byte header. An extra X25519 recipient adds about 570 bytes. For a repo with 200 secret files like ours and 5 recipients, the files grow by about 4.2 MB compared with X25519. That is fine for git. Review is where you notice it: every `sops rotate` rewrites all the values and wrapped keys of a file, and those diffs get longer.

Time, median wall clock in milliseconds, with the 25th to 75th percentile in brackets:

| Recipients | Operation                               |        X25519 |            PQ | Difference |
| ---------: | --------------------------------------- | ------------: | ------------: | ---------: |
|          1 | encrypt                                 |    59 (58-61) |    62 (60-62) |         +3 |
|          1 | decrypt                                 |    54 (53-57) |    54 (54-57) |         +0 |
|          5 | encrypt                                 |    66 (65-69) |    76 (74-79) |         +9 |
|          5 | decrypt, key matches the last recipient |    60 (60-64) |    66 (63-69) |         +6 |
|         20 | encrypt                                 |    97 (95-99) | 126 (124-131) |        +30 |
|         20 | decrypt, key matches the last recipient |    87 (86-91) | 102 (100-105) |        +14 |
|         50 | encrypt                                 | 153 (150-156) | 222 (220-228) |        +69 |
|         50 | decrypt, key matches the last recipient | 141 (139-146) | 170 (167-173) |        +29 |

`sops --version`, which does no cryptography, took a median of 40 ms. We use it as a rough proxy for start-up cost, not as a breakdown of where the time goes. It suggests that at the recipient counts most teams use, much of a `sops` run is start-up, and post-quantum keys add a few milliseconds. In relative terms the difference is real: 14% more time to encrypt at 5 recipients, 45% at 50, with no overlap between the middle halves of the two distributions. Encryption cost grew by about 3.3 ms per PQ recipient and 1.9 ms per X25519 recipient. Decryption also gets slower with more recipients when the key in use matches a later one; the code tries the recipients in order. With the key matching the _first_ recipient, PQ decryption still went from 54 ms at 1 recipient to 87 ms at 50. We did not profile that; the PQ file it parses is 7.5 times larger. All of this is one Raspberry Pi 4, and other machines will give other numbers.

## Step 4: The migration runbook, tested

We ran these steps with SOPS 3.13.3 on a throwaway git repo with three SOPS files (YAML, dotenv, JSON), each wrapped to two X25519 keys: one for a person and one for CI. `scripts/04-rotate-demo.sh` runs all of it and writes `results/rotate-demo.txt`. To play the attacker, it uses the old X25519 private key, which is what a future quantum computer would compute from the public key.

```github
https://github.com/The-DevOps-Daily/sops-age-post-quantum
```

### 0. Upgrade SOPS everywhere

Every laptop, CI image, GitOps controller and Terraform provider that reads these files needs SOPS 3.12.1 or later, or a tool that embeds it. Do this first, for the reason in Step 2.

### 1. Generate post-quantum keys

```bash
# age 1.4.0: post-quantum is the default. With age 1.3.x, add -pq.
age-keygen -o ~/.config/sops/age/pq.key
age-keygen -y ~/.config/sops/age/pq.key   # prints the age1pq1... recipient
```

Generate one for each person and one for each environment's CI, exactly as you did for the X25519 keys. If you use hardware keys, the pq-warning page says the YubiKey plugin can generate hybrid post-quantum keys from version 0.6.0. We did not test those with SOPS.

### 2. Add the PQ recipients next to the old ones

The keys are long, so use the YAML list form in `.sops.yaml` instead of one comma-separated line. Both forms worked in SOPS 3.13.3:

```yaml
creation_rules:
  - path_regex: ^secrets/
    age:
      - age1... # alice, X25519 (remove in step 4)
      - age1... # ci, X25519 (remove in step 4)
      - age1pq1... # alice, ML-KEM-768 + X25519
      - age1pq1... # ci, ML-KEM-768 + X25519
```

Then re-wrap the data key of every file to the new list:

```bash
set -euo pipefail
# every tracked file under secrets/; adjust the path to your layout.
# -z and read -d '' handle any file name; set -e stops at the first failure.
git ls-files -z -- secrets | while IFS= read -r -d '' f; do
  sops updatekeys -y "$f"
done
```

In the test repo this commit changed 4 files, with 108 lines added and 14 removed. Both CI keys now decrypt every file, so nothing breaks while you roll out the new identities.

### 3. Switch CI to the new identity

Put the PQ identity in the CI secret. During the switch, `SOPS_AGE_KEY` can hold both identities, one per line. SOPS 3.13.3 read both, and SOPS 3.13.0 and later also accept them space-separated. Once every pipeline has decrypted with the PQ identity alone, remove the X25519 identity from the secret. The demo repo has a [GitHub Actions example](https://github.com/The-DevOps-Daily/sops-age-post-quantum/blob/main/examples/github-actions-sops.yml) with a pinned SOPS, the `--strict` check and the identity in `SOPS_AGE_KEY`.

### 4. Remove the X25519 recipients, and see what that does not do

Delete the X25519 lines from `.sops.yaml` and run `sops updatekeys -y` on every file again. The inventory now says `PQ-ONLY` for all three files, and the old X25519 key can no longer decrypt them. It looks finished. It is not:

```terminal
{
  "title": "after updatekeys removed the X25519 recipients",
  "prompt": "$",
  "steps": [
    { "comment": "unwrap the data key of secrets/app.yaml from the X25519 stanza one commit back, and from the PQ stanza at HEAD" },
    { "cmd": "scripts/04-rotate-demo.sh", "output": "data key of secrets/app.yaml, short sha256:\n  unwrapped from the X25519 stanza at HEAD~1 with ci-x25519: 7796f23c62b9\n  unwrapped from the PQ stanza at HEAD with ci-pq:           7796f23c62b9\n  same data key: updatekeys re-wrapped it, it did not replace it\nold X25519 key decrypts HEAD directly: no" }
  ]
}
```

`updatekeys` re-wraps the existing data key for the new recipient list; it does not create a new one. The commit before still holds that same data key wrapped to X25519. Whoever can open that stanza gets the key that decrypts the file at HEAD, and every future edit of it, because `sops edit` and `sops set` keep the data key too.

### 5. Rotate the data key

```bash
set -euo pipefail
git ls-files -z -- secrets | while IFS= read -r -d '' f; do
  sops rotate -i "$f"
done
```

`sops rotate` generates a new data key, re-encrypts every value under it, and wraps it to the current recipients. In the test repo, the data key hash of `secrets/app.yaml` changed to `3f952a2cc0f4`, and the inventory's "classic sharing current ciphertext" column dropped from 2, 2 and 3 to 0, 0 and 0. The commit changed 107 lines in each direction across the three files.

You can also do steps 4 and 5 in one command per file: `sops rotate -i --rm-age "$OLD_RECIPIENTS" <file>`, where `$OLD_RECIPIENTS` is a comma-separated list of every X25519 recipient you are removing. In our test, with one old recipient, it left a `PQ-ONLY` file. You still need to edit `.sops.yaml`, or new files will keep getting the old keys.

### 6. Rotate the values that outlive your risk window

Rotating the data key protects the file from now on. It does nothing for the 7 file versions in history whose data keys are still wrapped to X25519, and those versions hold the values as they were then. In the test repo, the copy of `secrets/app.yaml` two commits back holds all 20 current values:

```text
=== 5. what the old X25519 key still opens in git history
values in HEAD~2 readable with the old X25519 key: 20
of the 20 values at HEAD, identical to that old copy: 20
```

For the high-value credentials from the list earlier, the fix is a new value: a new database password, a new signing key, a new API token. A new value ends what the old one opens. It does not help data that was itself in the file, such as customer data or a key that encrypted data someone may have copied: that stays exposed in the old copies. Rewriting git history does not help either, because the copies that matter are the ones outside your control. Finding every place a credential lives is usually the hard part of rotating it; [You Cannot Rotate a Secret You Cannot Find](/posts/you-cannot-rotate-a-secret-you-cannot-find) is about exactly that.

### 7. Keep it that way

- Run `01-inventory.py . --strict` in CI so that no new classic recipient slips in through a copied `.sops.yaml` rule.
- Set `AGE_PQC_REQUIRED=YES` wherever scripts call the `age` command directly.
- Keep the old X25519 private keys, offline, until every consumer has decrypted with the new keys. Deleting them protects against someone stealing those keys today. It does not protect against the future attacker, who computes them from the public keys.

### Rollback

Each SOPS file carries everything needed to decrypt it, so a rollback is a `git revert`. We reverted the "drop X25519" and "rotate" commits in the test repo, and the old CI key decrypted all three files again. Then we reverted the reverts, and the PQ key decrypted all three. Two conditions make this work: you still have the old private keys, and nothing changed a secret value in between. If a value changed after the commit you go back to, you get the old value back too.

## What we could not conclude

- **When the risk becomes real.** No one has shown a quantum computer that can derive an X25519 private key, and the official assessment from December 2 is that there is no immediate and widespread threat. We take no position on dates beyond the sources above. The migration is cheap enough that it does not depend on the date.
- **GitOps controllers.** We did not run Flux, ksops or the Terraform provider against PQ keys. The table above comes from their `go.mod` files.
- **Hardware keys and plugins.** The tagged post-quantum recipients that age 1.3.0 added for hardware plugins (`age1tagpq1...`) go through SOPS's plugin code path, which looks for a plugin binary on `PATH`. We did not test them.
- **PGP and KMS.** The inventory flags PGP recipients as classic: they are RSA or elliptic-curve keys with the same problem. So is Azure Key Vault, which SOPS uses with RSA-OAEP-256. AWS KMS and GCP KMS, as SOPS uses them, wrap the data key with a symmetric key inside the provider, so the file holds no public-key stanza to attack; Vault transit depends on the transit key type: the default is AES-256-GCM, but RSA keys are possible. With symmetric keys, the exposure moves to how you reach the KMS API, which is outside this post. The inventory reports all three as `KMS` and does not judge them. If you are choosing between a KMS-backed store and SOPS, our [Vault vs AWS Secrets Manager comparison](/comparisons/vault-vs-aws-secrets-manager) covers the managed options.
- **The history check.** Shared ciphertext is strong evidence that an old version has the same data key, though the script does not verify the MAC of each version. A zero is weaker evidence: a version in which every value changed shares no ciphertext even under the same key. `sops edit` and `sops set` keep the ciphertext of untouched values, so the common case, where some values stay the same, is caught.
- **Timings.** One Raspberry Pi 4. Your absolute numbers will differ.

## Summary

age 1.4 did not create a new problem. It made an old one loud, and SOPS users will not hear it because the warning is in the `age` command only. The work is small and mostly mechanical:

1. Run the inventory with `--history` to see which files, and which old versions, are wrapped to non-PQ keys.
2. Upgrade every SOPS that reads your files to 3.12.1 or later before you add a post-quantum identity anywhere.
3. Add `age1pq1...` recipients, `sops updatekeys`, switch CI, remove the X25519 recipients.
4. Run `sops rotate`. Without it, the data key in use is still wrapped to X25519 in history.
5. Change the secret values that must stay confidential longer than you are willing to bet on, because re-encryption does not reach the copies that already exist.
6. Keep the old private keys until everything decrypts with the new ones, so `git revert` stays a working rollback.

The price is about 4.8 KB per recipient per file and, at a handful of recipients, a few milliseconds per `sops` run. For practice with SOPS and Vault in a team setup, the [Vault and SOPS exercise](/exercises/infrastructure-security-vault-sops) is a good next step.
