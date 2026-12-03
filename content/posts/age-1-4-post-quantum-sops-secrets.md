---
title: 'age 1.4 Went Post-Quantum: Moving SOPS Secrets to ML-KEM Keys, and Why updatekeys Is Not Enough'
excerpt: 'age v1.4.0 makes post-quantum keys the default and warns on every X25519 and SSH key. SOPS never shows you that warning. We tested three SOPS versions against the new keys, measured the size and time cost, and ran the whole migration on a test repo, including the step most runbooks miss: sops updatekeys keeps the old data key.'
category:
  name: 'Security'
  slug: 'security'
date: '2026-12-07'
publishedAt: '2026-12-07T11:00:00Z'
updatedAt: '2026-12-07T11:00:00Z'
readingTime: '18 min read'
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

On December 1, 2026, [age v1.4.0](https://github.com/FiloSottile/age/releases/tag/v1.4.0) shipped with this sentence at the top of its release notes: "**Your files encrypted with legacy keys could become retroactively decryptable in the future, sooner than most of us anticipated.**" `age-keygen` now creates post-quantum keys by default, and `age` prints a warning every time it encrypts or decrypts with an X25519 or SSH key. If you keep secrets in git with SOPS and age, you will not see that warning. SOPS uses age as a Go library, and the warning lives only in the `age` command.

So we tested what the release means for a repository of SOPS files. Three results:

1. **SOPS 3.12.1 and later already work with post-quantum age keys.** SOPS 3.11.0 does not, and it also stops decrypting your _old_ files as soon as its key file contains a post-quantum identity. Upgrade SOPS everywhere before you hand anyone a new key.
2. **`sops updatekeys` does not change the data key.** After we removed the X25519 recipients from a file, the data key protecting its values was byte for byte the key that an X25519 stanza still wraps in git history. Only `sops rotate` replaced it.
3. **The cost is bytes, not time.** Each post-quantum recipient adds about 4.8 KB to every SOPS file, against about 0.57 KB for X25519. At 1 recipient, a `sops` run got 1 to 2 ms slower.

Everything below comes from scripts in a public repository: an inventory script that reads what each SOPS file is actually wrapped to, a 27-case compatibility matrix, a benchmark, and the migration runbook run end to end with a rollback.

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
    { "cmd": "AGE_PQC_REQUIRED=YES age -r $X25519_RECIPIENT -o /dev/null plain.yaml", "output": "age: error: refusing to encrypt to recipients that are not post-quantum\nage: hint: the following recipient is not post-quantum, and relies only on Elliptic Curve Cryptography\nage: hint:     age1kzsnwhtq...\nage: hint: see https://age-encryption.org/pq-warning for further guidance\nage: hint: force anyway with AGE_PQC_REQUIRED=ALLOW_INSECURE" },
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

age's author explained the change in April 2026, in [A Cryptography Engineer's Perspective on Quantum Computing Timelines](https://words.filippo.io/crqc-timeline/). The post cites Heather Adkins and Sophie Schmieg of Google, who set 2029 as their deadline, and it says: "File encryption is especially vulnerable to store-now-decrypt-later attacks."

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
secrets/app.env   PQ-ONLY   2026-12-03T12:33:02Z  2x mlkem768x25519
secrets/app.json  PQ-ONLY   2026-12-03T12:33:02Z  2x mlkem768x25519
secrets/app.yaml  PQ-ONLY   2026-12-03T12:33:02Z  2x mlkem768x25519

files by verdict: PQ-ONLY 3
.sops.yaml: recipients by kind: pq 2

git history (all refs):
file              HEAD      versions  classic  classic sharing HEAD ciphertext
secrets/app.env   PQ-ONLY          3        2        2
secrets/app.json  PQ-ONLY          3        2        2
secrets/app.yaml  PQ-ONLY          4        3        3

7 historical file versions have a data key wrapped to a non-PQ key.
```

The verdicts are `CLASSIC` (only non-PQ keys, including PGP), `MIXED` (both kinds), `PQ-ONLY` and `KMS-ONLY`. A `MIXED` file is only as strong as its weakest stanza, because any one of them unwraps the same data key.

The last column matters most. With `--history`, the script reads every version of every SOPS file in git history and checks whether an old version shares an encrypted value, byte for byte, with the current one. Identical ciphertext with the same IV can only come from the same data key. So a non-zero count means the current file's data key is still wrapped to a classic key somewhere in history. In the output above, every file is `PQ-ONLY` at HEAD and every one of them is still exposed. Step 4 shows why.

Add `--strict` and the script exits with 1 when any file is not post-quantum, which makes it a CI check.

## Step 2: Check every SOPS that reads your files

Our compatibility script runs 27 cases with age 1.3.1 and 1.4.0 and SOPS 3.11.0, 3.12.1 and 3.13.3. Each case states the exit code it expects, and the script fails if any case surprises it. All 25 passed on a Raspberry Pi 4 (arm64) and on an amd64 GitHub Actions runner.

|                                                                        | SOPS 3.13.3          | SOPS 3.12.1 | SOPS 3.11.0                                          | SOPS 3.11.0 + `age-plugin-pq`                         |
| ---------------------------------------------------------------------- | -------------------- | ----------- | ---------------------------------------------------- | ----------------------------------------------------- |
| Encrypt to `age1pq1...`                                                | yes                  | yes         | no                                                   | yes                                                   |
| Decrypt with `AGE-SECRET-KEY-PQ-1...`                                  | yes                  | yes         | no                                                   | only with the converted `AGE-PLUGIN-PQ-1...` identity |
| Decrypt an X25519-only file when the key file also holds a PQ identity | yes                  | not tested  | **no**                                               | not tested                                            |
| X25519 and PQ recipients on one file                                   | accepted, no warning | not tested  | can decrypt it and `set` a value, cannot `rotate` it | not tested                                            |

SOPS gained native support in [PR #2033](https://github.com/getsops/sops/pull/2033), listed in the 3.12.0 changelog as "Age: support hybrid post-quantum identities". The 3.12.0 release failed partway, so 3.12.1, released on February 22, 2026, is the first version you can download with it. Before that, users hit the error in [issue #2057](https://github.com/getsops/sops/issues/2057) after generating keys with `age-keygen -pq`. Here is what SOPS 3.11.0 prints:

```terminal
{
  "title": "SOPS 3.11.0 meets a post-quantum key",
  "prompt": "$",
  "steps": [
    { "comment": "encrypting: 3.11.0 treats age1pq1... as a plugin recipient" },
    { "cmd": "sops encrypt --age \"$PQ_RECIPIENT\" plain.yaml", "output": "Could not generate data key: [failed to encrypt new data key with master key \"age1pq1s44n09rn...\": failed to create writer for encrypting sops data key with age: failed to wrap key for recipient #0: pq plugin: couldn't start plugin: exec: \"age-plugin-pq\": executable file not found in $PATH]" },
    { "comment": "decrypting an X25519-only file, with an X25519 and a PQ identity in the key file" },
    { "cmd": "SOPS_AGE_KEY_FILE=both.key sops decrypt x.sops.yaml", "output": "Failed to get the data key required to decrypt the SOPS file.\n\nGroup 0: FAILED\n  age1kzsnwhtq...: FAILED\n    - | failed to load age identities. Errors while loading age\n      | identities: failed to parse 'SOPS_AGE_KEY_FILE' age\n      | identities: unknown identity type." }
  ]
}
```

The second failure is the one to plan around. SOPS 3.11.0 parses the whole key file at once, and one line it does not understand fails the whole source. `SOPS_AGE_KEY` with both identities failed the same way. A file that only has X25519 stanzas stops decrypting the moment someone adds a post-quantum identity next to the old one. If your CI image pins an old SOPS, upgrade it **before** you add the new identity to the CI secret.

If you cannot upgrade a SOPS binary yet, `age-plugin-pq` is a bridge. It ships in the age release archives since 1.3.2. Put it on `PATH`, convert the identity with `age-plugin-pq -identity`, and SOPS 3.11.0 reads and writes files that SOPS 3.13.3 also reads. We tested both directions. The plugin alone is not enough: with the plugin on `PATH` but the native `AGE-SECRET-KEY-PQ-1...` identity, SOPS 3.11.0 still failed with "unknown identity type".

### Tools that embed SOPS

Many tools link SOPS as a Go library instead of calling the `sops` binary, so their version is what counts. We read the `go.mod` of each one's latest release. We did not run these tools:

| Tool                        | Latest release we checked        | Embedded SOPS | PQ age keys                                                                                      |
| --------------------------- | -------------------------------- | ------------- | ------------------------------------------------------------------------------------------------ |
| Flux (kustomize-controller) | Flux 2.10.1 / controller v1.10.2 | 3.13.3        | yes, since Flux 2.9.0, which ships controller v1.9.1 (SOPS 3.13.1). Flux 2.8.8 ships SOPS 3.11.0 |
| ksops                       | v4.5.1                           | 3.12.2        | yes                                                                                              |
| terraform-provider-sops     | v1.4.1                           | 3.12.2        | yes                                                                                              |
| sops-secrets-operator       | 0.22.5                           | 3.13.3        | yes                                                                                              |
| sops-nix                    | master                           | 3.13.3        | yes                                                                                              |

helm-secrets and most CI setups run whatever `sops` binary is installed, so check the image. If you use Argo CD with SOPS, the plugin or sidecar image is the thing to check; our [interview question on secrets in an Argo CD repo](/interview-questions/topic/gitops#argocd-secrets-in-gitops-repo) covers the common setups.

Two things you will not get from SOPS: a warning and a guard. SOPS 3.13.3 encrypted to an X25519 key with nothing on stderr, and it accepted a file wrapped to X25519 and post-quantum keys together, which the `age` command refuses. The SOPS main branch still pins age 1.3.1, and an open Dependabot PR moves it to 1.3.2, not 1.4.0. Even with age 1.4.0 inside, nothing would change: the warnings are in the `age` command, not in the library. If you want a guard, the inventory script's `--strict` mode is one.

## Step 3: What post-quantum keys cost

We encrypted a YAML file with 20 values (1,114 bytes) to 1, 5, 20 and 50 recipients of each kind with SOPS 3.13.3, and timed whole `sops` runs, since that is what a developer or a CI job waits for. X25519 and PQ runs were interleaved, with 30 timed runs per cell after 3 warm-up rounds, on a Raspberry Pi 4.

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

Each extra post-quantum recipient adds about 4,814 bytes to every file: the 1,959-character public key plus an armored age file with a 1,627-byte header. An extra X25519 recipient adds about 570 bytes. For a repo with 200 secret files and 5 recipients, a full re-encryption grows the files by about 4.2 MB, and every later `updatekeys` or `rotate` commits a diff of that size again. That is fine for git, but it makes diffs of secret files hard to read in review.

Time, median wall clock in milliseconds, with the 25th to 75th percentile in brackets:

| Recipients | Operation                               |        X25519 |            PQ | Difference |
| ---------: | --------------------------------------- | ------------: | ------------: | ---------: |
|          1 | encrypt                                 |    60 (59-65) |    61 (60-64) |         +1 |
|          1 | decrypt                                 |    54 (53-57) |    56 (54-57) |         +2 |
|          5 | encrypt                                 |    66 (66-69) |    76 (75-85) |        +10 |
|          5 | decrypt, key matches the last recipient |    63 (61-67) |    65 (63-72) |         +2 |
|         20 | encrypt                                 |   98 (95-101) | 128 (126-134) |        +30 |
|         20 | decrypt, key matches the last recipient |    89 (87-91) | 102 (100-106) |        +13 |
|         50 | encrypt                                 | 153 (152-157) | 225 (222-229) |        +72 |
|         50 | decrypt, key matches the last recipient | 143 (140-150) | 172 (169-180) |        +30 |

`sops --version`, which does no cryptography at all, took a median of 41 ms. So at the recipient counts most teams use, most of a `sops` run is process start-up, and post-quantum keys add a few milliseconds. Encryption cost grows by about 3.3 ms per PQ recipient and 1.9 ms per X25519 recipient on this machine. Decryption also gets slower with more recipients when the key in use matches a later one, because SOPS tries the recipients in order. With the key matching the _first_ recipient, PQ decryption still went from 56 ms at 1 recipient to 89 ms at 50. We did not profile that; the PQ file it parses is 7.5 times larger. A laptop or CI runner will be faster than a Pi in absolute terms. The ratios are the part to take away.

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
# every file a creation rule matches; adjust the find to your layout
find secrets -type f | while read -r f; do sops updatekeys -y "$f"; done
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
    { "cmd": "scripts/04-rotate-demo.sh", "output": "data key of secrets/app.yaml, short sha256:\n  unwrapped from the X25519 stanza at HEAD~1 with ci-x25519: a808b0e1ab07\n  unwrapped from the PQ stanza at HEAD with ci-pq:           a808b0e1ab07\n  same data key: updatekeys re-wrapped it, it did not replace it\nold X25519 key decrypts HEAD directly: no" }
  ]
}
```

`updatekeys` re-wraps the existing data key for the new recipient list; it does not create a new one. The commit before still holds that same data key wrapped to X25519. Whoever can open that stanza gets the key that decrypts the file at HEAD, and every future edit of it, because `sops edit` and `sops set` keep the data key too.

### 5. Rotate the data key

```bash
find secrets -type f | while read -r f; do sops rotate -i "$f"; done
```

`sops rotate` generates a new data key, re-encrypts every value under it, and wraps it to the current recipients. In the test repo, the data key hash of `secrets/app.yaml` changed to `060262e55644`, and the inventory's "classic sharing HEAD ciphertext" column dropped from 2, 2 and 3 to 0, 0 and 0. The commit changed 107 lines in each direction across the three files.

You can also do steps 4 and 5 in one command per file, `sops rotate -i --rm-age <old X25519 recipient> <file>`. In our test it left a `PQ-ONLY` file. You still need to edit `.sops.yaml`, or new files will keep getting the old keys.

### 6. Rotate the values that outlive your risk window

Rotating the data key protects the file from now on. It does nothing for the 7 older versions in history whose data keys are still wrapped to X25519, and those versions hold the same plaintext:

```text
=== 5. what the old X25519 key still opens in git history
values in HEAD~2 readable with the old X25519 key: 20
of the 20 values at HEAD, identical to that old copy: 20
```

For the high-value secrets from the list earlier, the only fix is a new value: a new database password, a new signing key, a new API token. Rewriting git history does not help, because the copies that matter are the ones outside your control. Finding every place a credential lives is usually the hard part of rotating it; [You Cannot Rotate a Secret You Cannot Find](/posts/you-cannot-rotate-a-secret-you-cannot-find) is about exactly that.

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
- **PGP and KMS.** The inventory flags PGP recipients as classic: they are RSA or elliptic-curve keys with the same problem. Cloud KMS keys such as AWS KMS wrap the data key with a symmetric key inside the provider, so the file itself holds no public-key stanza to attack. The exposure there moves to how you reach the KMS API, which is outside this post. If you are choosing between a KMS-backed store and SOPS, our [Vault vs AWS Secrets Manager comparison](/comparisons/vault-vs-aws-secrets-manager) covers the managed options.
- **The history check.** Shared ciphertext proves an old version has the same data key. A zero is weaker evidence: a version in which every value changed shares no ciphertext even under the same key. `sops edit` and `sops set` keep the ciphertext of untouched values, so the check catches the common case.
- **Timings.** One Raspberry Pi 4. Your absolute numbers will differ.

## Summary

age 1.4 did not create a new problem. It made an old one loud, and SOPS users will not hear it because the warning is in the `age` command only. The work is small and mostly mechanical:

1. Run the inventory with `--history` to see which files, and which old versions, are wrapped to non-PQ keys.
2. Upgrade every SOPS that reads your files to 3.12.1 or later before you add a post-quantum identity anywhere.
3. Add `age1pq1...` recipients, `sops updatekeys`, switch CI, remove the X25519 recipients.
4. Run `sops rotate`. Without it, the data key in use is still wrapped to X25519 in history.
5. Change the secret values that will still matter in a few years, because re-encryption does not reach the copies that already exist.
6. Keep the old private keys until everything decrypts with the new ones, so `git revert` stays a working rollback.

The price is about 4.8 KB per recipient per file and a few milliseconds per `sops` run. For practice with SOPS and Vault in a team setup, the [Vault and SOPS exercise](/exercises/infrastructure-security-vault-sops) is a good next step.
