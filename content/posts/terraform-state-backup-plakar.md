---
title: 'Terraform State Backups With Plakar: Restore, Catch Tampering'
excerpt: 'We backed up two Terraform states and 120 CI variables with Plakar, then deleted, edited, rolled back and wiped them 32 times. Every restore came back byte for byte, and a SHA-256 logged by the apply job plus plakar diff caught every edit and rollback.'
category:
  name: 'Terraform'
  slug: 'terraform'
date: '2026-12-24'
publishedAt: '2026-12-24T09:00:00Z'
updatedAt: '2026-12-24T09:00:00Z'
readingTime: '15 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Terraform
  - Backups
  - Disaster Recovery
  - Security
  - CI/CD
  - Plakar
sponsorCampaign: 'plakar'
---

We put two Terraform states and a store of 120 CI variables under [Plakar](https://go.devops-daily.com/plakar?p=terraform-state-backup), backed them up after every apply, and then broke them 32 times: 8 deletes, 8 silent edits, 8 rollbacks to an older state and 8 wipes. Every restore put the exact bytes back. After the 24 state restores, the state file and the S3 object had the snapshot's SHA-256, both states matched what our apply job had logged, and `terraform plan` showed no changes; after the 8 wipes, the variables had the snapshot's SHA-256.

The restore was the quick part: about 15.6 seconds for both states on a Raspberry Pi 4. The harder question was which snapshot to trust after someone edited a state file or put an old one back. A hash written by the apply job, checked against `plakar digest` on each new snapshot, answered it in all 16 of those runs, and `plakar diff` showed the changed lines.

Our take: back up state and the CI variable inventory outside the system that holds them, encrypted, and log a hash at every apply. Without a record like that, you can restore a state but it is hard to say whether it is the right one.

Plakar sponsored this post. Every number below comes from a file in the [demo repository](https://github.com/The-DevOps-Daily/terraform-state-backup-drill), and the limits are listed near the end.

## Key numbers

|                                                     | Result                                   |
| --------------------------------------------------- | ---------------------------------------- |
| Breaks (delete, edit, rollback, wipe)               | 32, 8 of each; all restored and verified |
| Restore both states (median)                        | 15.6 s                                   |
| Restore 120 CI variables (median)                   | 14.0 s                                   |
| Edits and rollbacks caught by the next backup       | 16 of 16, median 26 s                    |
| Restore of the bad snapshot refused                 | 16 of 16                                 |
| Live data and primary store lost, from second store | 41.7 s, 5 of 5 verified                  |
| Backup of both states and the variables (no detect) | 7.7 s                                    |

All runs on one Raspberry Pi 4 (4 GB model, 3.7 GiB usable) with Terraform 1.15.8, Plakar 1.1.8 and SeaweedFS 4.59 as the S3 server. Plakar's local cache was cleared before every scenario run. Medians, with the full ranges in the repo.

## Why this came up in December

On 5 December 2026, HashiCorp found potentially malicious activity in its CI systems. On 9 December it reported unauthorized access inside HCP Terraform and suspended the service. It came back at 05:33 UTC on 15 December with auto-apply turned off on all runs and workspaces, and on 17 December HashiCorp said it found no evidence that customer data in HCP Terraform was accessed through a compromise of the platform or its cryptographic systems. A small number of organizations saw possible malicious use of their API tokens, within those tokens' permissions. All of this is in bulletin [HCSEC-2026-64](https://discuss.hashicorp.com/t/hcsec-2026-64-security-update-regarding-hashicorp-ci-systems-updated-december-15-2026/78844); we covered the release-signing side and lock files in [Terraform supply chain security after the HashiCorp CI breach](/posts/terraform-supply-chain-security-hashicorp-breach).

From 9 to 15 December HCP Terraform was suspended, so teams that keep their state there could not use it. That raises two questions this post answers with a measured setup: do you have a copy of your state and your CI secrets outside the platform, and can you show that what you restore is what your pipeline wrote?

## What we built

The network stack keeps its state in a local file: 600 DNS records and an egress policy, 601 resources, 0.74 MB of state. The app stack keeps its state in an S3 bucket: 904 resources including 3 generated database passwords, 1.28 MB. The app reads the network stack's outputs through `terraform_remote_state`, a common pattern when one stack builds on another.

All resources are `terraform_data` and `random_password`, so the demo runs on one machine with no cloud account. The state files have the real format, real backends and real secrets in plain text.

```diagram
{
  "type": "infra",
  "groups": [
    {
      "label": "what we protect",
      "icon": "server",
      "tone": "blue",
      "nodes": [
        { "label": "network stack", "sub": "local state file, 601 resources", "icon": "net", "tone": "blue" },
        { "label": "app stack", "sub": "S3 state (SeaweedFS), 904 resources", "icon": "database", "tone": "violet" },
        { "label": "CI variables", "sub": "120 dummy values, 3 projects", "icon": "lock", "tone": "amber" }
      ]
    },
    {
      "label": "backups",
      "sub": "Plakar 1.1.8, encrypted",
      "icon": "shield",
      "tone": "green",
      "nodes": [
        { "label": "primary store", "sub": "one snapshot per backup run", "icon": "lock", "tone": "green" },
        { "label": "second store", "sub": "plakar sync", "icon": "server", "tone": "green" },
        { "label": "one .ptar file", "sub": "cold copy", "icon": "box", "tone": "green" }
      ]
    }
  ]
}
```

### The CI variable store is a stand-in

We did not use a real CI provider. A small script keeps 120 variables (3 projects, 2 environments, 20 keys) in the shape of the [GitLab project variables API](https://docs.gitlab.com/api/project_level_variables/), with dummy values and one canary value we can search for.

The shape matters. GitLab's API returns variable values to a maintainer, so you can export them. GitHub's [Actions secrets endpoints](https://docs.github.com/en/rest/actions/secrets) return names and dates but not values, so back up a GitHub Actions secret from wherever it was written before it went into GitHub. Either way, the inventory you back up is the list of names, scopes and values your team owns, not the CI system's copy.

For more on why that inventory is hard to keep, see [you cannot rotate a secret you cannot find](/posts/you-cannot-rotate-a-secret-you-cannot-find).

## The backup job

The job pulls both states with `terraform state pull`, exports the variables, copies the stack configs and lock files, and takes one Plakar snapshot of the set. The plain-text copies are staged in tmpfs and removed when the backup ends; tmpfs is memory, but it can be swapped out, so treat the host as sensitive. This is a condensed `scripts/backup.sh`:

```bash
exec 9> "$WORK/backup.lock"; flock -w 300 9     # one backup at a time
STAGE=/dev/shm/tfstate-backup-stage              # tmpfs, removed on exit
mkdir -m 700 "$STAGE"; trap 'rm -rf "$STAGE"' EXIT
terraform -chdir=stacks/network state pull > "$STAGE/state/network.tfstate"
terraform -chdir=stacks/app     state pull > "$STAGE/state/app.tfstate"
python3 tools/ci_vars.py export            > "$STAGE/ci/variables.json"
cp stacks/*/main.tf stacks/*/.terraform.lock.hcl ...   # config and lock files too

# refuse to snapshot an empty state or an empty variable store (exit 3 = alert)
for s in network app; do
  [ "$(jq '.resources | length' "$STAGE/state/$s.tfstate")" -gt 0 ] || exit 3
done
[ "$(jq length "$STAGE/ci/variables.json")" -gt 0 ] || exit 3

plakar -keyfile "$PASSFILE" at "$STORE" backup -tag scheduled -name tfstate-and-ci "$STAGE"
```

We used `state pull` instead of copying the bucket because it works with any backend Terraform can read, so the job does not care where the state lives. We tested a local file and S3.

One snapshot per backup run holds all of it, so a restore brings back the two states and the variables from the same run. The pulls happen one after the other, so run the job when no apply is running, for example as the last step of the apply job. The config and the lock file are in the snapshot too: a state without the code and provider versions that wrote it is only half a restore.

Over 12 cycles of "apply a small change to both stacks, then back up", the backup took a median 7.7 seconds. What you schedule is `scripts/scheduled.sh`, which runs the backup and then the detector described below, and exits non-zero when something needs a person:

```bash
*/15 * * * * cd /srv/tfstate-backup && bash scripts/scheduled.sh || alert-oncall
```

### Every apply logs a hash

The second half of the setup is one line at the end of the apply job. After `terraform apply`, it pulls the state and appends its serial and SHA-256 to the CI log:

```bash
sum=$(terraform -chdir="stacks/$stack" state pull | sha256sum | cut -d' ' -f1)
serial=$(terraform -chdir="stacks/$stack" state pull | jq .serial)
printf '%s\t%s\t%s\t%s\n' "$(date -u +%FT%TZ)" "$stack" "$serial" "$sum" >> applies.log
```

Plakar computes the same hash for any file in a snapshot with `plakar digest`, without restoring it. The detector requires each state in the newest snapshot to equal the newest log entry for its stack at the time the snapshot was taken. A mismatch means something other than the apply job wrote the state since: in our drill, either an edit (a hash that was never logged) or a rollback (an older logged hash). That check is what lets you show that a restored state is the one the pipeline wrote.

## Break 1: the states are deleted

We deleted the network state file and the `.backup` copy Terraform keeps next to it, and every version of the app state object in the bucket. Then we let Terraform look.

```text
== network plan, both states deleted
Plan: 601 to add, 0 to change, 0 to destroy.
== app plan, both states deleted
Error: Unable to find remote state
Plan: 3 to add, 0 to change, 0 to destroy.
== app plan, only the app state (S3) deleted
Plan: 904 to add, 0 to change, 0 to destroy.
```

Terraform treats a missing state as an empty one. The network plan wants to create all 601 resources again, which on real infrastructure could mean duplicates or "already exists" errors. The app plan errors out, because the network outputs it reads are gone too. With only the S3 object missing, it plans all 904 resources again, three new database passwords included.

The next scheduled run refused to back up, because the states were empty, and exited non-zero. That refusal is the alert: without it, the job would snapshot nothing and push the good snapshots further down the list.

The detector picks the snapshot to restore: the newest one that matches the apply log. The restore script checks it again before it writes anything: by default each state in it must equal the newest log entry for its stack, and it adds nothing to the log. Restoring an older state on purpose needs a `--rollback` flag, which is logged. Then one `plakar restore` of the state folder into tmpfs, and each file goes back: a copy for the local state, `aws s3 cp` for the object.

```terminal
{
  "title": "app state deleted: the scheduled job alerts, then restore and verify",
  "prompt": "$",
  "steps": [
    {
      "cmd": "bash scripts/scheduled.sh",
      "output": "REFUSED: app state is empty or missing\n{\"backup_refused\":true,\"last_good\":\"10abefe6\"}"
    },
    {
      "comment": "the job exited 3: alert"
    },
    {
      "cmd": "bash scripts/restore.sh 10abefe6 states",
      "output": ""
    },
    {
      "cmd": "bash scripts/verify.sh 10abefe6 states | jq .",
      "output": "{\n  \"network_raw_sha256_match\": true,\n  \"network_pull_sha256_match\": true,\n  \"network_matches_apply_log\": true,\n  \"network_plan_exit\": 0,\n  \"app_raw_sha256_match\": true,\n  \"app_pull_sha256_match\": true,\n  \"app_matches_apply_log\": true,\n  \"app_plan_exit\": 0,\n  \"plakar_check\": \"OK\"\n}"
    }
  ]
}
```

Across 8 runs the restore took a median 15.8 seconds and verification 22.2 seconds. Verification hashes the raw local file and S3 object and the `terraform state pull` output of both stacks, compares them with the snapshot and the apply log, runs two `terraform plan` that must return exit code 0, and runs `plakar check` on the snapshot.

## Break 2: the states are edited in place

We made two quiet edits, the way someone with the bucket key and access to the runner's disk could, without going through Terraform and without changing the serial.

In the network state, we swapped `192.0.2.0/24` in the `egress_cidrs` output for an attacker range, `203.0.113.0/24`. In the app state, we deleted the `orders` database password.

### What Terraform showed

Neither stack failed. The network plan only listed a change to an output, which reads like noise:

```text
Changes to Outputs:
  ~ egress_cidrs = [
      ~ "203.0.113.0/24" -> "192.0.2.0/24",
```

The app plan is where the edit lands. It reads the tampered output through `terraform_remote_state` and plans to put the attacker range into its egress rule, as if the network team had changed it. It also plans a new `orders` password; if that password feeds a real database user, the next apply could change a credential nobody meant to rotate:

```text
  # random_password.db["orders"] will be created
  # terraform_data.egress_rule will be updated in-place
          ~ allowed_cidrs = [
              ~ "192.0.2.0/24" -> "203.0.113.0/24",
Plan: 1 to add, 1 to change, 0 to destroy.
```

A pipeline with auto-apply would have applied that. HashiCorp turned auto-apply off on all HCP Terraform runs and workspaces when it brought the service back; in our reading, this is the kind of change that guards against.

### How the backup caught it

The next scheduled run took a snapshot of the edited states as usual. Then the detector compared that snapshot's digests with the apply log, found neither hash, walked back to the newest snapshot that matched the log, printed the difference and exited non-zero:

```text
== not what the apply job last wrote: network app (plakar diff f858c8d2 6864f248)
--- f858c8d2:/dev/shm/tfstate-backup-stage/state/app.tfstate
+++ 6864f248:/dev/shm/tfstate-backup-stage/state/app.tfstate
@@ -131,42 +131,6 @@
  [36 removed lines: the whole random_password.db["orders"] instance, values redacted]
--- f858c8d2:/dev/shm/tfstate-backup-stage/state/network.tfstate
+++ 6864f248:/dev/shm/tfstate-backup-stage/state/network.tfstate
@@ -11,7 +11,7 @@
     "egress_cidrs": {
       "value": [
         "10.20.0.0/16",
-        "192.0.2.0/24"
+        "203.0.113.0/24"
       ],
{"latest":"6864f248","latest_ok":false,"changed":["network","app"],"last_good":"f858c8d2"}
```

That is `plakar diff -recursive` between the two snapshots, from the first edit run, with secret values redacted by the detector and trimmed where it lists the deleted password; the full output is in the repo.

The scheduled job alerted and flagged both changed states in 8 of 8 runs, and picked the right last-good snapshot in 8 of 8. Detection took a median 25.3 seconds, including the backup; restoring the last good snapshot took 15.6 seconds.

The hash check tells you that a state no longer matches what the pipeline wrote. The diff tells you what changed, which is what you need to decide whether to restore or to investigate first. The last good snapshot had not changed either: `plakar check` verified its data in every verify step, and the restored bytes matched its digests.

## Break 3: an old state is put back

An attacker does not need to write a new state to do damage. Putting back a genuine older one, from an old object version or a copy they kept, rewinds the state's record of every change since, and every line in it was written by your own pipeline.

We put the app state from the first scheduled backup back into the bucket, 11 applies old. Terraform did not complain. The app plan said `0 to add, 20 to change`: replica counts on 20 services moving back to what the current code says, which reads like routine drift. The diff the detector printed shows more: the serial went from 13 back to 2.

A detector that only asks "was this hash ever logged?" passes this state, because it was. Our first version of the detector did exactly that; a review of the scripts caught it before the final run. The check that works compares each state with the newest log entry for its stack. It flagged the app state, and only the app state, in 8 of 8 runs, in a median 25.8 seconds.

The same rule guards the restore. A restore script that trusts whatever snapshot it is handed would write an edited or rolled-back state straight back. In all 16 tamper and rollback runs, asking our `restore.sh` for the snapshot that held the bad state was refused before it wrote anything.

## Break 4: the CI variables are wiped

We deleted all 120 variables. The next scheduled run refused to back up an empty store and alerted, and `plakar restore` of the variables file plus an import put them back in a median 14.0 seconds. The export's SHA-256 matched the snapshot's copy in all 8 runs.

This covers losing the variables, not someone editing them: nothing like the apply log exists for the variables here.

## Where the time went

Detection is the slow step for edits and rollbacks, because it includes the next backup and a walk back through the snapshots.

```chart
{
  "type": "bar",
  "title": "Median seconds per step, 8 runs per break",
  "unit": "s",
  "caption": "Raspberry Pi 4, Plakar 1.1.8, Plakar cache cleared before each scenario run. Detect = the scheduled job (backup, then detector). Source: results/drills.jsonl and results/summary.md in the demo repo.",
  "rows": [
    { "label": "Delete: detect", "value": 10.5, "series": "detect" },
    { "label": "Delete: restore", "value": 15.8, "series": "restore" },
    { "label": "Delete: verify", "value": 22.2, "series": "verify" },
    { "label": "Edit: detect", "value": 25.3, "series": "detect" },
    { "label": "Edit: restore", "value": 15.6, "series": "restore" },
    { "label": "Edit: verify", "value": 22.4, "series": "verify" },
    { "label": "Rollback: detect", "value": 25.8, "series": "detect" },
    { "label": "Rollback: restore", "value": 15.6, "series": "restore" },
    { "label": "Rollback: verify", "value": 24.2, "series": "verify" },
    { "label": "Wipe: detect", "value": 11.3, "series": "detect" },
    { "label": "Wipe: restore", "value": 14.0, "series": "restore" },
    { "label": "Wipe: verify", "value": 9.3, "series": "verify" }
  ],
  "series": [
    { "name": "detect", "color": "#f59e0b" },
    { "name": "restore", "color": "#10b981" },
    { "name": "verify", "color": "#0080ff" }
  ]
}
```

Each restore runs three Plakar commands (list the snapshots, check the digests, restore the folder), and each one opens the encrypted store. A separate test put one open at 4.4 seconds on this Pi, so we estimate that opening the store is most of the restore time. We did not measure a faster server.

## When the backup store goes too

A backup in the same place as the thing it protects can go in the same incident. We kept two more copies: `plakar sync` to a second store, and `plakar ptar`, which packs the store into one encrypted file you can put on a disk in a drawer.

```bash
plakar store add offsite /mnt/offsite/plakar passphrase_cmd="cat /etc/plakar/pass"
plakar -keyfile /etc/plakar/pass at /srv/plakar sync to @offsite
plakar ptar -k /srv/plakar -o tfstate-backup.ptar   # asks for the store passphrase
```

A second `sync`, with no new snapshots in between, copied 0 snapshots. The ptar is a single file, so it suits a weekly copy to offline media.

Then we lost the live data and the primary store at once: both states, the CI store and the primary Plakar store. We restored from each copy 5 times. Both copies sat on the same host here, next to the passphrase, the apply log and the stack configs; in a real setup those need their own copies somewhere else, or the restore cannot start.

| Restored from      | Runs | All checks passed | Restore (median) | Verify (median) |
| ------------------ | ---- | ----------------- | ---------------- | --------------- |
| Second store, sync | 5    | 5                 | 41.7 s           | 22.4 s          |
| ptar file          | 5    | 5                 | 39.5 s           | 23.8 s          |

The restore here runs from "which snapshot is good?" to "both states and all variables are back": eight Plakar commands in all, each of which opens the encrypted store.

All 10 of these runs passed every check. For this step we used a fresh store with 10 snapshots, 26 MB, to keep the demo inside a small disk; `sync` took 15.6 seconds and the ptar of all 10 snapshots was 1.3 MB.

## Who can read your backups

State files hold secrets in plain text. Our app state holds three generated database passwords, and with the bucket key one `aws s3 cp` reads them. A plain copy of that object in a backup bucket has the same problem.

We searched every place the backups live for the `orders` password and the canary CI variable.

| Where                                     | `orders` password | Canary variable |
| ----------------------------------------- | ----------------- | --------------- |
| S3 state object, read with the bucket key | readable          | not found       |
| Primary Plakar store                      | not found         | not found       |
| Second Plakar store                       | not found         | not found       |
| ptar file                                 | not found         | not found       |
| Plaintext Plakar store (control)          | found             | found           |

The plaintext store is the control. It holds the same snapshot without encryption, and both values show up there, so compression alone does not hide them. In the encrypted stores and the ptar, neither value appears. Plakar encrypts a store unless you create it with `-plaintext`, and opening a plaintext store needs an explicit opt-in.

Encryption has a price on a small machine. `plakar ls` on an encrypted one-snapshot store took a median 4.4 seconds on the Pi 4, against 0.1 seconds on a plaintext one. The store derives its key from the passphrase with Argon2id at 256 MiB and 4 passes, as `plakar info` reports, which is built to be slow for anyone guessing passphrases.

## Put the object back, do not push it

We also tried restoring the deleted S3 state with `terraform state push`. Terraform accepted it, but the result was not the state we backed up:

```json
{
  "terraform_version": "1.15.8",
  "snapshot_lineage": "3a788283-a63a-0524-199a-8c131494e03c",
  "pushed_lineage": "aa126f9b-fe15-7a1c-5ab0-805d608f7a8f",
  "snapshot_serial": 23,
  "pushed_serial": 1,
  "resources_and_outputs_identical": true,
  "sha256_identical": false
}
```

Terraform 1.15.8 gave the pushed state a new lineage and reset the serial to 1. Resources and outputs were identical, but the SHA-256 no longer matched the apply log, and [Terraform refuses to push](https://developer.hashicorp.com/terraform/cli/commands/state/push) a state with a different lineage without `-force`, which now applies to every older snapshot. Putting the exact object back with `aws s3 cp` kept the bytes, the lineage and the hash. For a local backend, copying the file back does the same. This is what we saw with Terraform 1.15.8 on SeaweedFS; check it on your backend before you rely on it.

Writing the object directly also skips Terraform's own safety checks and its state lock. Stop the pipeline first, keep a copy of whatever is in the bucket now, and run the verify step before the next apply. For the details of moving state around, see [terraform state rm, mv and backend migration](/posts/terraform-state-remove-move-migrate-backend).

## What we would do

Back up state with `terraform state pull`, together with the CI variable inventory, the stack configs and the lock files, in one encrypted snapshot after every apply and on a schedule. Keep at least one copy in a store the CI system's credentials cannot reach, and one cold copy.

Log the SHA-256 of the state at the end of every apply, and keep that log somewhere other than the state bucket. Then check each new snapshot against the newest entry, not just any entry. That turns "we have backups" into "we can tell which backup is right", which is what you need when the question is whether someone changed your state.

Make the backup job refuse empty inputs and alert, let the restore script accept only the current baseline unless someone asks for a rollback, put the exact bytes back, and check the restore with a hash and a plan before anyone applies.

The [state management chapter of our Terraform guide](/guides/introduction-to-terraform/05-state-management) covers the basics this builds on, and [who owns the state file](/posts/who-owns-the-terraform-state-file) covers the decisions around it. For how Plakar compares with restic on features, see [Plakar vs restic](/comparisons/plakar-vs-restic).

```github
https://github.com/The-DevOps-Daily/terraform-state-backup-drill
```

## What we did not check

- HCP Terraform itself. We ran no workspace there, so we did not test `state pull` or a restore against it.
- A real CI provider. The variable store is a stand-in with the GitLab API's shape; we did not time a real import.
- How well the apply log itself is protected. An attacker who can rewrite both the state and the CI log defeats the hash check, so the log has to live somewhere they cannot reach.
- Edits to the CI variables. We restored them after a wipe; nothing checks a changed value against an independent record.
- Backups running while an apply is in progress. Our job takes a lock against other backups, not against applies.
- Larger states. Ours were 2 MB together; we did not test large ones.
- Faster machines. Every time here is from a Raspberry Pi 4.
- Bucket-level protections such as S3 Object Lock, which solve a different part of the problem and can sit next to this setup.
