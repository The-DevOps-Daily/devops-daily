---
title: 'Error Acquiring the State Lock: Unlock Terraform State Safely'
excerpt: 'We reproduced "Error acquiring the state lock" on the local backend, on S3 with use_lockfile and on a DynamoDB lock table, then ran force-unlock against a live apply to show what it costs. Here is how to read the Lock Info block, which locks really go stale, and the checks to run before you unlock.'
category:
  name: 'Terraform'
  slug: 'terraform'
date: '2027-01-06'
publishedAt: '2027-01-06T15:00:00Z'
updatedAt: '2027-01-06T15:00:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Terraform
  - OpenTofu
  - State
  - S3
  - DynamoDB
  - Troubleshooting
---

`Error acquiring the state lock` means another run holds the lock on the state you want to change. Most of the time that run is still alive: a colleague's apply, a CI job, or your own command in another terminal. Less often the run died without releasing the lock, and every later plan and apply fails until someone removes it with `force-unlock`.

We reproduced both cases on the local backend, on an S3 backend with `use_lockfile`, and on the older DynamoDB lock table. Then we ran `force-unlock` while the first apply was still running, to show what happens when you guess wrong. Every output below is from those runs. We used OpenTofu 1.13.13, where locking and `force-unlock` work as in Terraform: swap `tofu` for `terraform` and the commands, flags and lock files are the same.

Our advice: read the Lock Info block, find the run named in `Who` and `Created`, and wait for it if it is alive (`-lock-timeout` does the waiting for you). Run `force-unlock` only when you have proved that run is gone, and only with the ID from the error. A wrong unlock does not fail loudly. It lets two runs write the same state, and the last one wins.

## What we saw in each case

| Case                                       | What happened                                                   | What to do                           |
| ------------------------------------------ | --------------------------------------------------------------- | ------------------------------------ |
| Local backend, second run while one runs   | `resource temporarily unavailable`                              | Wait, or pass `-lock-timeout=5m`     |
| Local backend, apply killed with `kill -9` | Lock info file left behind, next apply worked                   | Nothing to unlock                    |
| S3 `use_lockfile`, second run              | `StatusCode: 412` ... `PreconditionFailed`                      | Wait, or pass `-lock-timeout`        |
| S3, runner killed (SIGKILL)                | `.tflock` object stayed, every run failed                       | Check, then `force-unlock <ID>`      |
| S3, job cancelled (SIGTERM)                | Lock released, half-created resource marked tainted             | Run again, no unlock needed          |
| DynamoDB table, runner killed              | `ConditionalCheckFailedException`, lock item stayed             | Check, then `force-unlock <ID>`      |
| `force-unlock` while the holder still ran  | Both runs wrote state serial 2, the first write's resource lost | Do not; recover from bucket versions |

## Prerequisites

- OpenTofu or Terraform with a configured backend. `use_lockfile` needs OpenTofu 1.10 or later, or Terraform 1.11 or later (it was experimental in 1.10).
- Read access to the backend: the bucket, and the DynamoDB table if you use one.
- A way to see the run that holds the lock: your CI system's job list, or a shell on the machine named in `Who`.

## How we reproduced it

The lab was a throwaway Ubuntu 24.04 droplet with OpenTofu 1.13.13. We used only the built-in `terraform_data` resource, so `tofu init` downloaded no providers. A `local-exec` provisioner with `sleep` stood in for a slow cloud resource and held the lock long enough to collide with it:

```hcl
resource "terraform_data" "dns" {
  input = "dns-v1"

  provisioner "local-exec" {
    command = "sleep 90" # a slow create that holds the lock
  }
}
```

For S3 we ran SeaweedFS 4.59 in a container on localhost. We planned to use MinIO, but the `minio/minio` image is no longer on Docker Hub and `dl.min.io` answered `410 Gone` when we tried. Before using SeaweedFS we checked that it honours conditional writes: a second `PUT` with `If-None-Match: *` on the same key returned `412 PreconditionFailed`, which is what the lock relies on. For the DynamoDB lock we ran DynamoDB Local 3.3.2. Two Linux users, `alice` and `ci`, had their own working directories pointing at the same state key, so the `Who` field tells the two writers apart.

```hcl
terraform {
  backend "s3" {
    bucket       = "tfstate"
    key          = "prod/network.tfstate"
    region       = "us-east-1"
    use_lockfile = true # lock object: prod/network.tfstate.tflock

    # S3-compatible store (SeaweedFS) on localhost instead of AWS
    endpoints                   = { s3 = "http://127.0.0.1:8333" }
    use_path_style              = true
    skip_credentials_validation = true
    skip_requesting_account_id  = true
    skip_region_validation      = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
  }
}
```

On AWS you would drop the `endpoints` line and the `skip_*` settings. The locking code path is the same.

## Read the Lock Info block first

The error tells you who holds the lock, since when and for what. This is the first collision on the local backend: `alice` started an apply, and six seconds later ran a second one in the same directory.

```text
alice@lab:~/local$ tofu apply -auto-approve -no-color; echo "exit code: $?"

Error: Error acquiring the state lock

Error message: resource temporarily unavailable
Lock Info:
  ID:        778ad81e-267d-733c-a971-f96d318e3a64
  Path:      terraform.tfstate
  Operation: OperationTypeApply
  Who:       alice@lab
  Version:   1.13.13
  Created:   2026-12-24 22:29:05.136638707 +0000 UTC
  Info:


OpenTofu acquires a state lock to protect the state from being written
by multiple users at the same time. Please resolve the issue above and try
again. For most commands, you can disable locking with the "-lock=false"
flag, but this is not recommended.
exit code: 1
```

Each field answers one question:

- `ID` is the value `force-unlock` needs. It changes with every run.
- `Path` is the state the lock protects: a file for the local backend, `bucket/key` for S3.
- `Operation` is the command that took it. `OperationTypeApply` is an apply, `OperationTypePlan` a plan.
- `Who` is `user@hostname` of the process that took the lock. On a CI runner that is the runner's user and host name.
- `Created` is when it was taken, in UTC. Compare it with how long your applies usually take.

Terraform shares this code from before the fork, so expect the same block with "Terraform" in place of "OpenTofu". We did not run Terraform for this post. If you want to practise the commands first, the [Terraform terminal simulator](/games/terraform-terminal-simulator) runs in the browser.

## A live run: wait for it with -lock-timeout

If `Who` and `Created` point at a run that is still going, wait. `-lock-timeout` retries for you instead of failing straight away. We started a third apply while the first still held the lock:

```text
alice@lab:~/local$ date -u +%T; tofu apply -auto-approve -no-color -lock-timeout=120s | grep -E "Acquiring|Apply complete|Creation complete"; date -u +%T
22:29:16
Acquiring state lock. This may take a few moments...
terraform_data.app: Creation complete after 1m0s [id=f36a0da4-351e-3706-358c-be654b5e2ba5]
Apply complete! Resources: 1 added, 0 changed, 1 destroyed.
22:31:19
```

It waited about 50 seconds for the first apply to finish, then read the state that apply had written and planned against it. That last part matters: a run that waits for the lock sees the other run's changes. A run started with `-lock=false` does not. Put `-lock-timeout=5m` (or whatever matches your longest apply) in CI, so two pipelines queue instead of failing.

## The local backend does not leave stale locks

The local backend writes the lock details to `.terraform.tfstate.lock.info`, but the lock itself is an operating system lock on `terraform.tfstate`. The OS drops that lock when the process exits, however it exits. We killed an apply with `kill -9` in the middle of a create:

```text
alice@lab:~/local$ nohup tofu apply -auto-approve -no-color > apply-k.log 2>&1 & sleep 6; pkill -9 -x tofu; sleep 1; pgrep -a tofu; ls -la; cat .terraform.tfstate.lock.info; echo
-bash: line 2:  4466 Killed                  nohup tofu apply -auto-approve -no-color > apply-k.log 2>&1
total 32
drwxr-xr-x 2 alice alice 4096 Dec 24 22:31 .
drwxr-x--- 5 alice alice 4096 Dec 24 22:29 ..
-rw------- 1 alice alice  196 Dec 24 22:31 .terraform.tfstate.lock.info
...
{"ID":"6ae834ef-f01a-4787-58e1-981e926d9973","Operation":"OperationTypeApply","Info":"","Who":"alice@lab","Version":"1.13.13","Created":"2026-12-24T22:31:28.284412632Z","Path":"terraform.tfstate"}

alice@lab:~/local$ timeout 100 tofu apply -auto-approve -no-color | grep -E "Error|Apply complete|lock"; echo "exit code: ${PIPESTATUS[0]}"; ls -a
Apply complete! Resources: 1 added, 0 changed, 1 destroyed.
exit code: 0
```

The info file stayed, and the next apply ran anyway and removed it. So if you see this error on the local backend, a process is holding the lock right now. Find it with `pgrep -a tofu` (or `terraform`) on that machine. `force-unlock` cannot help here: the help text says "Local state files cannot be unlocked by another process", and when we tried it during a live apply it failed with `Error: Failed to unlock state: LocalState not locked`.

Note the second apply above: it destroyed one resource, so the killed run's destroy had never reached the state file. With a real cloud resource, a killed apply can leave objects the state does not know about. The lock is the smaller problem after a `kill -9`.

## S3 with use_lockfile: the lock is an object

With `use_lockfile = true`, the S3 backend writes a lock object next to the state, named after the state key plus `.tflock`. The write uses `If-None-Match: *`, so it succeeds only if the object does not exist yet. While `alice` ran a slow apply, we listed the bucket and read the lock object:

```text
$ curl -s --aws-sigv4 aws:amz:us-east-1:s3 --user labkey:labsecret123 "http://127.0.0.1:8333/tfstate?list-type=2" | grep -o "<Key>[^<]*</Key>"
<Key>prod/network.tfstate</Key>
<Key>prod/network.tfstate.tflock</Key>

$ curl -s --aws-sigv4 aws:amz:us-east-1:s3 --user labkey:labsecret123 http://127.0.0.1:8333/tfstate/prod/network.tfstate.tflock
{"ID":"acb3d185-b497-c18b-952a-149e5d085435","Operation":"OperationTypeApply","Info":"","Who":"alice@lab","Version":"1.13.13","Created":"2026-12-24T22:34:26.603878293Z","Path":"tfstate/prod/network.tfstate"}
```

On AWS, `aws s3 cp s3://<bucket>/<key>.tflock -` prints the same JSON. A plan from the `ci` user failed with the store's 412 in the error message:

```text
ci@lab:~/network$ tofu plan -no-color; echo "exit code: $?"

Error: Error acquiring the state lock

Error message: operation error S3: PutObject, https response error
StatusCode: 412, RequestID: 18F4516BBD66FB9F992C53BC, HostID: , api error
PreconditionFailed: At least one of the pre-conditions you specified did not
hold
Lock Info:
  ID:        acb3d185-b497-c18b-952a-149e5d085435
  Path:      tfstate/prod/network.tfstate
  Operation: OperationTypeApply
  Who:       alice@lab
  Version:   1.13.13
  Created:   2026-12-24 22:34:26.603878293 +0000 UTC
  Info:
...
exit code: 1
```

`plan` takes the lock too, so a slow apply also blocks every pull request plan on the same state. If an S3-compatible store ignores `If-None-Match`, the second `PutObject` succeeds and there is no lock at all, so check that before you trust one. Our [remote backends chapter](/guides/introduction-to-terraform/09-remote-backends-and-collaboration) covers the bucket settings and IAM permissions for the lock object.

## A killed runner leaves a stale lock in S3

A remote lock is removed only by the process that took it, or by `force-unlock`. When the runner dies (an OOM-killed container, a preempted spot instance, `kill -9`), the `.tflock` object stays. We killed `alice`'s apply with SIGKILL, and from then on every run failed with the same Lock Info:

```text
alice@lab:~/network$ pkill -9 -x tofu; sleep 1; pgrep -a tofu || echo "no tofu process"; tail -3 apply.log
no tofu process
terraform_data.dns: Provisioning with 'local-exec'...
terraform_data.dns (local-exec): Executing: ["/bin/sh" "-c" "sleep 90"]
terraform_data.dns: Still creating... [10s elapsed]

ci@lab:~/network$ tofu plan -no-color 2>&1 | grep -A9 "Lock Info"; echo "exit code: ${PIPESTATUS[0]}"
Lock Info:
  ID:        acb3d185-b497-c18b-952a-149e5d085435
  Path:      tfstate/prod/network.tfstate
  Operation: OperationTypeApply
  Who:       alice@lab
  Version:   1.13.13
  Created:   2026-12-24 22:34:26.603878293 +0000 UTC
  Info:
...
exit code: 1
```

This is the case `force-unlock` exists for. It takes the lock ID and refuses any other one, which protects you from removing a lock that changed since you looked:

```text
ci@lab:~/network$ tofu force-unlock -no-color -force 11111111-2222-3333-4444-555555555555; echo "exit code: $?"

Error: Failed to unlock state: lock id "11111111-2222-3333-4444-555555555555" from s3 does not match existing lock
Lock Info:
  ID:        0089cdb1-bd53-03a2-735a-8fc74ed8bb97
  Path:      tfstate/prod/network.tfstate
  Operation: OperationTypeApply
  Who:       alice@lab
  Version:   1.13.13
  Created:   2026-12-24 22:35:46.34090209 +0000 UTC
  Info:
...
exit code: 1

ci@lab:~/network$ echo yes | tofu force-unlock -no-color 0089cdb1-bd53-03a2-735a-8fc74ed8bb97; echo "exit code: $?"
Do you really want to force-unlock?
  OpenTofu will remove the lock on the remote state.
  This will allow local OpenTofu commands to modify this state, even though it
  may still be in use. Only 'yes' will be accepted to confirm.

  Enter a value:
OpenTofu state has been successfully unlocked!

The state has been unlocked, and OpenTofu commands should now be able to
obtain a new lock on the remote state.
exit code: 0
```

This was our second stale lock in the same lab, which is why the ID differs from the one above. `-force` skips the confirmation prompt. Leave it out when a human runs the command, so the prompt makes you look at the ID once more.

## A cancelled job releases the lock

CI systems usually signal a job (SIGINT or SIGTERM) when you cancel it, and send SIGKILL only if it does not stop in time. OpenTofu treats both signals as a request to stop. We sent SIGTERM to an apply eight seconds in:

```text
alice@lab:~/network$ nohup tofu apply -auto-approve -no-color > apply-term.log 2>&1 & sleep 8; pkill -TERM -x tofu; sleep 15; pgrep -a tofu || echo "no tofu process"; cat apply-term.log | tail -15
no tofu process
Stopping operation...

Error: execution halted
...
Error: local-exec provisioner error

  with terraform_data.dns,
  on dns.tf line 4, in resource "terraform_data" "dns":
   4:   provisioner "local-exec" {

Error running command 'sleep 90': signal: killed. Output:
```

Afterwards the bucket held only `prod/network.tfstate`, no `.tflock`. The half-created resource was in the state and marked `# terraform_data.dns: (tainted)`, so the next apply replaces it. A cancelled job needs no unlock. A stale lock after a cancel usually means the runner's stop timeout was shorter than the time OpenTofu needed to stop, and the job got SIGKILL.

## The DynamoDB lock table behaves the same way

Before `use_lockfile`, the S3 backend locked through a DynamoDB table with a `LockID` string key. The failure looks the same, with DynamoDB's conditional check in the message:

```text
ci@lab:~/legacy$ tofu init -no-color >/dev/null 2>&1; tofu plan -no-color; echo "exit code: $?"

Error: Error acquiring the state lock

Error message: operation error DynamoDB: PutItem, https response error
StatusCode: 400, RequestID: ed367c3c-997b-4ea0-9bd0-240064f59228,
ConditionalCheckFailedException: The conditional request failed
Lock Info:
  ID:        8ac5c6d3-b93f-dedf-eced-4c35b43dc47f
  Path:      tfstate/prod/legacy.tfstate
  Operation: OperationTypeApply
  Who:       alice@lab
...
exit code: 1
```

After we killed `alice`'s apply, a scan of the table showed the stale lock as an item whose `LockID` is the state path and whose `Info` is the same JSON as the `.tflock` object:

```text
# DynamoDB Scan of the tofu-locks table
{"Info":{"S":"{\"ID\":\"8ac5c6d3-b93f-dedf-eced-4c35b43dc47f\",\"Operation\":\"OperationTypeApply\",\"Info\":\"\",\"Who\":\"alice@lab\",\"Version\":\"1.13.13\",\"Created\":\"2026-12-24T22:36:36.519800445Z\",\"Path\":\"tfstate/prod/legacy.tfstate\"}"},"LockID":{"S":"tfstate/prod/legacy.tfstate"}}
```

`tofu force-unlock -force 8ac5c6d3-...` removed the item, and the next scan returned `"Count":0`. Deleting the item in the AWS console does the same thing, but `force-unlock` checks the ID first, so prefer it.

The two tools differ on the future of this table. Terraform deprecated `dynamodb_table` in 1.11, as covered in our post on [moving and migrating Terraform state](/posts/terraform-state-remove-move-migrate-backend). The [OpenTofu S3 backend docs](https://opentofu.org/docs/language/settings/backends/s3/) say "the OpenTofu team has no plans to deprecate either option", and with both set, OpenTofu counts the lock as acquired only when it gets both. That makes setting both a safe way to migrate: every writer respects the old lock while you move them to the new one.

## What a wrong force-unlock does to your state

Here is the case the warnings are about. `alice` started an apply that adds a slow `dns` resource. `ci`, working from another branch, hit the lock, decided it was stale, unlocked it and applied a change that adds `cache`:

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "alice: apply", "sub": "adds dns, holds lock", "icon": "lock", "tone": "blue" },
    { "label": "ci: force-unlock", "sub": "lock was not stale", "icon": "gear", "tone": "red" },
    { "label": "ci: apply", "sub": "writes serial 2: app, cache", "icon": "database", "tone": "amber" },
    { "label": "alice finishes", "sub": "writes serial 2: app, dns", "icon": "database", "tone": "red", "status": "down" }
  ]
}
```

Both runs had read the state at serial 1. `ci` finished first:

```text
ci@lab:~/payments$ tofu force-unlock -no-color -force 8875f687-568a-f1c1-12a4-01364adc49e6 | head -1; tofu apply -auto-approve -no-color | tail -1; tofu state pull | jq -c '{serial, lineage, resources: [.resources[].name]}'
OpenTofu state has been successfully unlocked!
Apply complete! Resources: 1 added, 0 changed, 0 destroyed.
{"serial":2,"lineage":"784ce47c-1d3b-8822-2fd8-1cd6eed151c1","resources":["app","cache"]}
```

A minute later `alice`'s apply created `dns`, wrote its own copy of the state over the top, and only then noticed the lock was gone:

```text
alice@lab:~/payments$ sleep 5; cat apply.log | sed -n "/Plan:/,\$p"; echo; tofu state pull | jq -c "{serial, lineage, resources: [.resources[].name]}"
Plan: 1 to add, 0 to change, 0 to destroy.
terraform_data.dns: Creating...
...
terraform_data.dns: Creation complete after 1m0s [id=0d093d65-91df-d3e3-1300-0f4209cdbf24]

Error: Error releasing the state lock

Error message: failed to retrieve s3 lock info: operation error S3:
GetObject, https response error StatusCode: 404, RequestID:
18F451B2809B53A71EC70B77, HostID: , NoSuchKey: The specified key does not
exist.
...
In this scenario, please call the "force-unlock" command to unlock the
state manually. This is a very dangerous operation since if it is done
erroneously it could result in two people modifying state at the same time.
Only call this command if you're certain that the unlock above failed and
that no one else is holding a lock.

{"serial":2,"lineage":"784ce47c-1d3b-8822-2fd8-1cd6eed151c1","resources":["app","dns"]}
```

Same lineage, same serial 2, different contents. The `cache` resource still existed, but the state no longer knew about it. Nothing failed except the unlock at the very end, and that error does not say the state was overwritten. The damage showed up in the next plans:

```text
ci@lab:~/payments$ tofu plan -no-color | grep -E "^  # |^Plan:"
  # terraform_data.cache will be created
  # terraform_data.dns will be destroyed
  # (because terraform_data.dns is not in configuration)
Plan: 1 to add, 0 to change, 1 to destroy.

alice@lab:~/payments$ tofu plan -no-color | grep -E "^  # |^Plan:|No changes"
No changes. Your infrastructure matches the configuration.
```

Applied as is, `ci`'s next run would create a second `cache` next to the orphaned one and destroy `alice`'s DNS record. With real resources that is a duplicate database or a name collision on one side, and an outage on the other. `alice` sees no changes, so nobody notices until then.

The normal write path has no check against this. `tofu state push` does: when we tried to push `ci`'s lost copy back, it refused because the serial matched with different contents:

```text
ci@lab:~/billing$ jq -c "{serial, resources: [.resources[].name]}" ci-version.tfstate; tofu state push -no-color ci-version.tfstate; echo "exit code: $?"
{"serial":2,"resources":["app","cache"]}

Error: Failed to write the imported state

cannot overwrite existing state with serial 2 with a different state that has
the same serial

exit code: 1
```

## Recover with bucket versioning, not -force

We ran the same race a second time on a key in a bucket with versioning turned on. All three writes were still there, newest first:

```text
# GET prod/billing.tfstate?versionId=670bae3719de3cac319d879643e2c317
{"serial":2,"lineage":"128fb0bb-2d7b-5606-8658-9d3aa3271941","resources":["app","dns"]}
# GET prod/billing.tfstate?versionId=670bae433e556ea8466b189e1ed2a070
{"serial":2,"lineage":"128fb0bb-2d7b-5606-8658-9d3aa3271941","resources":["app","cache"]}
# GET prod/billing.tfstate?versionId=670bae4737f1aa32c936499cd3928758
{"serial":1,"lineage":"128fb0bb-2d7b-5606-8658-9d3aa3271941","resources":["app"]}
```

Two versions with the same serial is the signature of this race, and comparing their resource lists tells you what was lost. Do not restore the older copy with `state push -force`: that throws away the newer write instead (`dns` here). Keep the latest state and bring the missing resources back with `import` blocks, then check that `plan` shows no creates or destroys. We did not test the import step, because `terraform_data` cannot be imported; with real cloud resources it is the standard path.

Without versioning, the lost copy exists only in the memory of a process that has exited. Turn versioning on for every state bucket, and keep a backup outside it too: our [Plakar state backup drill](/posts/terraform-state-backup-plakar) restored every deleted and edited state file in its tests.

## Check these before you run force-unlock

Run this list every time, even when you are sure:

1. Read `Who`, `Operation` and `Created` from the error. A `Created` time minutes old with `OperationTypeApply` is almost always a live run.
2. Find that run. For CI, open the pipeline that ran at that time and check it is finished, cancelled or failed, not running or queued for retry. For a person, ask them. For a machine you can reach, `pgrep -a tofu` or `pgrep -a terraform`.
3. If the run is alive, wait or use `-lock-timeout`. Do not unlock to "unstick" a slow apply.
4. If the run is dead, run `force-unlock` with the exact ID from the error, without `-force` so you confirm it.
5. Run `plan` next and read it before you apply. A run killed mid-apply may have created resources the state does not know about.

Never use `-lock=false` as a shortcut for steps 1 to 4. It skips the lock for that one command, which gives you the same two-writer race as a wrong unlock. For the bigger question of who should be writing a state at all, see [who owns the state file](/posts/who-owns-the-terraform-state-file).

## What we would do

On S3, use `use_lockfile = true` with versioning on the bucket, and give CI a `-lock-timeout` long enough for your slowest apply, so pipelines queue instead of failing. Set a stop timeout on CI jobs that leaves OpenTofu or Terraform time to stop after SIGTERM, so a cancel releases the lock itself.

When the error appears, assume a live run until you have proved otherwise. Most of these errors go away if you wait a few minutes. `force-unlock` is the right tool after a runner died, and only with the ID from the error. If you are on OpenTofu and still use a DynamoDB table, setting both locks during the switch costs nothing. The [Terraform vs OpenTofu comparison](/comparisons/terraform-vs-opentofu) covers the other differences between the two.

## What we did not check

- Terraform itself. We ran OpenTofu 1.13.13 only; the Terraform notes come from its docs and our earlier posts.
- AWS S3 and AWS DynamoDB. We used SeaweedFS 4.59 and DynamoDB Local 3.3.2 on localhost. Real AWS adds IAM, so a missing `s3:DeleteObject` on the `.tflock` key also leaves locks behind.
- Other backends with their own locking: GCS, Azure Blob leases, Postgres, Consul, Kubernetes and HCP Terraform.
- Recovery with `import` blocks for real cloud resources.
- How long OpenTofu needs to stop after SIGTERM in the middle of a slow real resource; our `local-exec` stopped at once.
