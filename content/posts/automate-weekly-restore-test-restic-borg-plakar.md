---
title: "Backups You've Never Restored Aren't Backups: Automate a Weekly Restore Test"
excerpt: 'A small Bash script and a systemd timer that restore your newest backup every week, check the file count and checksums, load the Postgres dump into a throwaway database, count the rows, and alert when anything is wrong. The same test with restic, Borg and Plakar, run for real and then broken on purpose four ways.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2026-12-18'
publishedAt: '2026-12-18T15:00:00Z'
updatedAt: '2026-12-18T15:00:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Linux
  - Backups
  - restic
  - Borg
  - Plakar
  - PostgreSQL
  - systemd
  - Disaster Recovery
---

Most backup jobs report success every night for years. The first time anyone restores from them is during an incident, and that is when you find out the repository password lived on the server that died, the upload volume was not mounted, or the dump is from March. A backup job that exits 0 tells you that a program ran. It does not tell you that you can get your data back.

The fix is boring and cheap: restore the newest backup on a schedule, check what came back, and alert when the check fails. This post builds that as one Bash script and one systemd timer. Every week it restores the latest snapshot into a scratch directory, compares the file count and checksums with a manifest that the backup job wrote, loads the Postgres dump into a throwaway database, counts the rows, and calls a webhook if any step fails. The same script works with **restic**, **Borg** and **Plakar**; only the restore command changes.

We ran it with all three tools on a small Linux machine, then broke it on purpose: one corrupted file in each repository, and one backup of an empty, unmounted volume. The test caught all four. In one case the backup tool reported the bad file and still exited 0, which is the best argument we have for checking the data yourself.

## TLDR

- Make the backup testable: before each backup, write a **manifest** (sha256 of every file), the **row counts** of the important tables, and a **timestamp** into the directory you back up.
- Every week, restore the newest snapshot into a scratch directory and check five things: backup age, file count, checksums, `pg_restore` into a throwaway database, and row counts.
- Any failure exits non-zero and posts to a webhook. A success ping to a dead man's switch tells you when the test itself stops running.
- We ran it with restic 0.20.0, Borg 1.4.5 and Plakar 1.1.8. All three passed on good data and all three runs failed when we corrupted one file in the repository.
- restic and Borg exited non-zero on the corrupted file. Plakar 1.1.8 printed the error but exited 0 ([a known open issue](https://github.com/PlakarKorp/plakar/issues/2576)), and our file count check caught it.
- A backup of an empty, unmounted volume succeeded with exit 0. Only the minimum file count in the restore test caught it.

## Prerequisites

- A Linux host with Bash, `sha256sum`, `curl` and systemd (or cron)
- One of restic, Borg or Plakar, with a repository you can read from the test host
- A Postgres instance where the test may create and drop databases. Do not use your production primary; a small local instance on the test host is enough
- `pg_dump` and `pg_restore` at the same major version as the server (or newer)
- A webhook URL for alerts (Slack, Discord, Mattermost or your paging tool), and optionally a dead man's switch service for the success ping

## What a restore test proves that a backup job does not

Each backup tool has its own integrity check (`restic check`, `borg check`, `plakar check`). Run them. They confirm that the repository is readable and that the stored data matches its hashes. They do not confirm that the newest snapshot contains the files you think it does, that it is recent, or that the dump inside it loads into Postgres. Those are questions about your data, not about the repository format, and only a restore answers them.

The test runs these steps in order and stops at the first failure:

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Weekly timer", "sub": "Sunday 04:30", "icon": "gear", "tone": "slate" },
    { "label": "Restore newest", "sub": "into a scratch dir", "icon": "box", "tone": "blue" },
    { "label": "Check files", "sub": "age, count, sha256", "icon": "check", "tone": "violet" },
    { "label": "Check database", "sub": "pg_restore + row counts", "icon": "database", "tone": "amber" }
  ],
  "branch": [
    { "label": "All pass: success ping to the dead man's switch", "variant": "good" },
    { "label": "Any step fails: exit non-zero + webhook alert", "variant": "bad" }
  ]
}
```

Each check is there for a failure we have seen in real backups:

| Check                        | Catches                                                              |
| ---------------------------- | -------------------------------------------------------------------- |
| Restore command exits 0      | Wrong password, missing repository, data the tool cannot decrypt     |
| Backup age under 30 hours    | A backup job that stopped running weeks ago while old snapshots stay |
| File count matches manifest  | Files the tool skipped during restore                                |
| At least `MIN_FILES` files   | A backup of an empty or unmounted directory                          |
| sha256 of every file         | Files that came back with the wrong bytes                            |
| `pg_restore` into a new DB   | A truncated or unreadable dump, missing extensions                   |
| Row counts at least recorded | A dump of the wrong database, or tables that came back empty         |

If you want to think through recovery time and recovery point targets before you pick a schedule, the [BCDR simulator](/games/bcdr-simulator) walks through RTO and RPO with a few disaster scenarios.

## Step 1: Make the backup testable

A restore test needs to know what "correct" looks like. The simplest way is to have the backup job write it down, inside the backup itself, right before the backup runs. Our test data is a directory with uploaded files plus a Postgres dump:

```text
/srv/app-data
├── files/            # uploads: 300 files in 10 folders in our test
├── db/shop.dump      # pg_dump -Fc output
├── MANIFEST.sha256   # sha256 of every file under files/ and db/
├── ROWCOUNTS         # "customers 1000", "orders 20000"
└── BACKUP_TIME       # Unix time of this backup
```

The backup job creates the three metadata files and then calls the backup tool:

```bash
#!/usr/bin/env bash
# Nightly backup: dump Postgres, write a manifest, then back up the data directory.
set -euo pipefail
: "${TOOL:?restic, borg or plakar}" "${REPO:?}" "${DATA:?}"
NAME=${NAME:-$(hostname -s)}
cd "$DATA"
mkdir -p db

# Row counts first, then the dump. With insert-only tables the dump can only have more rows.
psql -d shop -tA -F' ' -c "SELECT 'customers', count(*) FROM customers
                           UNION ALL SELECT 'orders', count(*) FROM orders" > ROWCOUNTS
pg_dump -Fc -d shop -f db/shop.dump

# Checksums of everything we expect back, and when this backup was taken.
find files db -type f -print0 | sort -z | xargs -0 sha256sum > MANIFEST.sha256
date +%s > BACKUP_TIME

case $TOOL in
  restic) restic -r "$REPO" backup --quiet . ;;
  borg)   borg create "$REPO::$NAME-{now:%Y-%m-%dT%H:%M:%S}" . ;;
  plakar) plakar -quiet at "$REPO" backup . ;;
esac
```

Two notes on this script:

- **The row counts and the dump are not taken in the same database snapshot.** The counts come first, so on tables that only get inserts, the dump can only have more rows, and the restore test checks "at least" instead of "exactly". If your app deletes or updates rows, record the counts inside the dump's snapshot. Our [one-droplet setup post](/posts/one-server-done-right-2027) does that with a manifest of row counts and row checksums taken in the same transaction as `pg_dump`.
- **The manifest lives in the same snapshot as the data.** That is deliberate. It proves that the bytes you restore are the bytes you backed up, whatever happened in between: a damaged disk, a bug in the tool, a bad sync to object storage.

If you are new to `pg_dump` formats and `pg_restore` options, the [Postgres backup and recovery chapter](/guides/introduction-to-postgres/09-backup-and-recovery) of our free guide covers them.

## Step 2: The restore test script

This is the whole script. It needs `TOOL` and `REPO`, plus the tool's password variable and the usual `PG*` variables for the scratch Postgres:

```bash
#!/usr/bin/env bash
# Weekly restore test: restore the newest backup into a scratch directory,
# check the files and the database, and alert if anything is wrong.
set -Eeuo pipefail
: "${TOOL:?restic, borg or plakar}" "${REPO:?}"
NAME=${NAME:-$(hostname -s)}
MIN_FILES=${MIN_FILES:-100}          # an empty or half-empty backup must fail
MAX_AGE_HOURS=${MAX_AGE_HOURS:-30}   # a backup job that stopped running must fail
ALERT_WEBHOOK_URL=${ALERT_WEBHOOK_URL:-}
SUCCESS_PING_URL=${SUCCESS_PING_URL:-}  # dead man's switch: alerts when the test stops running

SCRATCH=$(mktemp -d "${SCRATCH_BASE:-/var/tmp}/restore-test.XXXXXX")
TESTDB="restore_test_$$"
STEP=start
START=$SECONDS

alert() {
  local msg="Restore test FAILED for $NAME ($TOOL) at step: $STEP"
  echo "$msg" >&2
  if [[ -n $ALERT_WEBHOOK_URL ]]; then
    curl -fsS -m 10 -H 'Content-Type: application/json' \
      -d "{\"text\": \"$msg\"}" "$ALERT_WEBHOOK_URL" > /dev/null || echo "webhook failed" >&2
  fi
  # Email instead or as well:
  # echo "$msg" | mail -s "Restore test failed: $NAME" ops@example.com
}

cleanup() {
  local rc=$?
  dropdb --if-exists "$TESTDB" 2> /dev/null || true
  rm -rf "$SCRATCH"
  if (( rc != 0 )); then alert; fi
  exit "$rc"
}
trap cleanup EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

STEP="restore newest snapshot"
case $TOOL in
  restic)
    restic -r "$REPO" restore latest --target "$SCRATCH" --quiet ;;
  borg)
    archive=$(borg list --last 1 --short "$REPO")
    [[ -n $archive ]] || fail "no archives in $REPO"
    (cd "$SCRATCH" && borg extract "$REPO::$archive") ;;
  plakar)
    snap=$(plakar at "$REPO" ls -latest | awk '{print $2}')
    [[ -n $snap ]] || fail "no snapshots in $REPO"
    plakar -quiet at "$REPO" restore -to "$SCRATCH" "$snap" ;;
  *) fail "unknown TOOL $TOOL" ;;
esac
cd "$SCRATCH"

STEP="backup age"
[[ -s BACKUP_TIME ]] || fail "BACKUP_TIME missing from the backup"
age_h=$(( ($(date +%s) - $(cat BACKUP_TIME)) / 3600 ))
(( age_h <= MAX_AGE_HOURS )) || fail "newest backup is ${age_h}h old (limit ${MAX_AGE_HOURS}h)"

STEP="file count"
expected=$(wc -l < MANIFEST.sha256)
found=$(find files db -type f | wc -l)
(( found == expected )) || fail "restored $found files, manifest lists $expected"
(( found >= MIN_FILES )) || fail "only $found files, expected at least $MIN_FILES"

STEP="checksums"
sha256sum --quiet --strict -c MANIFEST.sha256 || fail "checksum mismatch"

STEP="postgres restore"
createdb "$TESTDB"
pg_restore --no-owner --exit-on-error -d "$TESTDB" db/shop.dump

STEP="row counts"
while read -r table want; do
  got=$(psql -d "$TESTDB" -tAc "SELECT count(*) FROM $table")
  (( got >= want )) || fail "$table has $got rows, backup recorded $want"
  echo "  $table: $got rows (recorded $want)"
done < ROWCOUNTS

echo "Restore test OK for $NAME ($TOOL): $found files, backup ${age_h}h old, $(( SECONDS - START ))s"
if [[ -n $SUCCESS_PING_URL ]]; then
  curl -fsS -m 10 -o /dev/null "$SUCCESS_PING_URL" || echo "success ping failed" >&2
fi
```

How it holds together:

- **One exit path.** The `EXIT` trap runs on success, on `fail`, and on any command that fails under `set -e`. It always drops the test database and deletes the scratch directory, and it sends the alert only when the exit code is not 0. `STEP` tells you where it stopped.
- **The exit code is the contract.** systemd marks the unit as failed, cron mails the output if you have `MAILTO`, and your monitoring can watch either. The webhook is an extra, not the only signal.
- **The success ping matters as much as the alert.** An alert can only fire if the test runs. If the timer is disabled or the host is gone, nothing alerts. A dead man's switch (a URL that expects a ping every week and alerts when it does not get one) covers that. Our [post on quiet cron failures](/posts/cron-failure-modes-smallest-fix) shows the same pattern for any scheduled job.
- **`--no-owner` on `pg_restore`** avoids failures on roles that do not exist on the test instance. `pg_dump` does not include roles at all, so back them up separately with `pg_dumpall --globals-only`.
- **The scratch directory needs free space** for one full restore. Point `SCRATCH_BASE` at a disk that has it; `/tmp` is often a small tmpfs.

## Step 3: The same test with restic, Borg and Plakar

Only the restore step depends on the tool. Each one needs a way to find the newest snapshot, a restore command that writes into a directory you choose, and a password that does not need a terminal:

```tabs
{
  "title": "Restore the newest snapshot into $SCRATCH",
  "tabs": [
    {
      "label": "restic",
      "lang": "bash",
      "code": "# restic 0.20.0: \"latest\" is a built-in snapshot ID\nexport RESTIC_PASSWORD_FILE=/etc/restore-test/restic.pass\nrestic -r \"$REPO\" restore latest --target \"$SCRATCH\" --quiet\n\n# Shared repository? Pick the host: restore latest --host app01"
    },
    {
      "label": "Borg",
      "lang": "bash",
      "code": "# Borg 1.4.5: find the newest archive, then extract into the current directory\nexport BORG_PASSCOMMAND=\"cat /etc/restore-test/borg.pass\"\narchive=$(borg list --last 1 --short \"$REPO\")\n(cd \"$SCRATCH\" && borg extract \"$REPO::$archive\")\n\n# Shared repository? Filter: borg list --last 1 --short -a 'app01-*'"
    },
    {
      "label": "Plakar",
      "lang": "bash",
      "code": "# Plakar 1.1.8: -latest selects the newest snapshot, column 2 is its ID\nexport PLAKAR_PASSPHRASE=\"$(cat /etc/restore-test/plakar.pass)\"\nsnap=$(plakar at \"$REPO\" ls -latest | awk '{print $2}')\nplakar -quiet at \"$REPO\" restore -to \"$SCRATCH\" \"$snap\"\n\n# Or read the passphrase from a file: plakar -keyfile /etc/restore-test/plakar.pass ..."
    }
  ]
}
```

A few details that are easy to get wrong:

- **Paths inside the snapshot.** Our backup job runs `cd "$DATA"` and backs up `.`. restic 0.20.0 then stores paths relative to the snapshot root, and Borg 1.4.5 strips the `./`. Plakar stored the absolute path of the directory, and its restore put the contents straight into the `-to` directory. With all three, `MANIFEST.sha256` ended up at the top of `$SCRATCH`. If you back up absolute paths instead, restore the subfolder (`restic restore latest:/srv/app-data`, `borg extract --strip-components`) or `cd` deeper before the checks.
- **Passwords.** restic reads `RESTIC_PASSWORD_FILE`, Borg runs `BORG_PASSCOMMAND`, and Plakar reads `PLAKAR_PASSPHRASE` or a file passed with `-keyfile`. Make the files readable only by the user that runs the test, and keep a copy somewhere other than the backed-up server. A password that only exists on the dead host makes every snapshot useless.
- **Noise in logs.** restic prints a one-line summary even with `--quiet`. Plakar 1.1.8 printed a notice about its daily update check on every run in our lab; `plakar -disable-security-check` turns that check off.

Here is how the three compare on the parts this test uses. The exit codes are what we saw in the failure runs below, not what the docs promise:

|                                       | restic 0.20.0          | Borg 1.4.5                   | Plakar 1.1.8                    |
| ------------------------------------- | ---------------------- | ---------------------------- | ------------------------------- |
| Newest snapshot                       | `latest`               | `borg list --last 1 --short` | `ls -latest`                    |
| Restore into a directory              | `restore --target DIR` | `cd DIR && borg extract`     | `restore -to DIR`               |
| Non-interactive password              | `RESTIC_PASSWORD_FILE` | `BORG_PASSCOMMAND`           | `PLAKAR_PASSPHRASE`, `-keyfile` |
| Restore exit code, one corrupted file | 1                      | 2                            | 0 (error printed)               |
| Own data check                        | `check --read-data`    | `check --verify-data`        | `check`                         |
| Check exit code, same corruption      | 1                      | 1                            | 65                              |

For a feature-by-feature look at two of these tools (encryption, deduplication, backends, retention), see our [Plakar vs restic comparison](/comparisons/plakar-vs-restic).

## Step 4: Run it every week

A oneshot service and a timer. The service runs as the backup user, reads one environment file, and gets low CPU and disk priority so a restore on a busy host does not hurt the app:

```ini
# /etc/systemd/system/restore-test.service
[Unit]
Description=Weekly restore test of the newest backup
Wants=network-online.target
After=network-online.target postgresql.service

[Service]
Type=oneshot
User=backup
EnvironmentFile=/etc/restore-test/restic.env
ExecStart=/usr/local/bin/restore-test.sh
Nice=10
IOSchedulingClass=idle
PrivateTmp=true
TimeoutStartSec=6h
```

```ini
# /etc/systemd/system/restore-test.timer
[Unit]
Description=Run the restore test every Sunday morning

[Timer]
OnCalendar=Sun *-*-* 04:30:00
RandomizedDelaySec=30min
Persistent=true

[Install]
WantedBy=timers.target
```

The environment file holds everything the script reads, including the alert URLs. Make it `0600` and owned by root: systemd reads it before it switches to the `backup` user. (The cron version below sources it as `backup`, so there the file belongs to `backup`.)

```bash
# /etc/restore-test/restic.env
TOOL=restic
REPO=/srv/backups/restic
RESTIC_PASSWORD_FILE=/etc/restore-test/restic.pass
NAME=app01
PGHOST=/var/run/postgresql
PGUSER=restore_test
SCRATCH_BASE=/var/tmp
ALERT_WEBHOOK_URL=https://hooks.example.com/services/XXX
SUCCESS_PING_URL=https://ping.example.com/your-check-id
```

`PGUSER` needs the `CREATEDB` privilege on the scratch Postgres and nothing else. Enable and test it:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now restore-test.timer
sudo systemctl start restore-test.service   # run once now, don't wait for Sunday
journalctl -u restore-test.service -n 20
```

`Persistent=true` runs a missed test at the next boot if the host was off on Sunday morning. `TimeoutStartSec=6h` replaces the default start timeout, which a oneshot restore of real data would hit; set it to a few times your measured restore time.

We checked both units with `systemd-analyze verify` and ran the service once under systemd with a restic environment file. The journal showed the same output as the manual runs, and the unit finished as `Finished restore-test.service`.

If you prefer cron, one line does the same job. `set -a` exports every variable in the environment file:

```bash
# /etc/cron.d/restore-test
30 4 * * 0  backup  bash -c 'set -a; . /etc/restore-test/restic.env; exec /usr/local/bin/restore-test.sh' 2>&1 | logger -t restore-test
```

Not sure what a cron expression actually fires on? Paste it into the [cron expression simulator](/games/cron-expression-simulator) to see the next runs as dates.

## Step 5: Run it, then break it on purpose

Our lab was deliberately small: 300 random files of 1 to 20 KiB in 10 folders, plus a Postgres 15 database with 1,000 customers and 20,000 orders, 3.4 MiB in total. We backed it up with each tool into a local repository and ran the restore test. The outputs below are copied from those runs. We shortened the commands and long IDs, and removed lines that only showed local paths.

### All three pass on good data

```terminal
{
  "title": "restore-test.sh, good data",
  "prompt": "$",
  "steps": [
    { "cmd": "TOOL=restic REPO=repos/restic ./restore-test.sh", "output": "Summary: Restored 316 files/dirs (3.376 MiB) in 0:00\n  customers: 1000 rows (recorded 1000)\n  orders: 20000 rows (recorded 20000)\nRestore test OK for app01 (restic): 301 files, backup 0h old, 2s" },
    { "cmd": "TOOL=borg REPO=repos/borg ./restore-test.sh", "output": "  customers: 1000 rows (recorded 1000)\n  orders: 20000 rows (recorded 20000)\nRestore test OK for app01 (borg): 301 files, backup 0h old, 6s" },
    { "cmd": "TOOL=plakar REPO=repos/plakar ./restore-test.sh", "output": "  customers: 1000 rows (recorded 1000)\n  orders: 20000 rows (recorded 20000)\nRestore test OK for app01 (plakar): 301 files, backup 0h old, 11s" }
  ]
}
```

301 files is the 300 uploads plus the dump. Each passing run also sent the success ping. These times are for 3.4 MiB on a small machine; they are not a speed comparison between the tools. On real data the restore time is the number to record, because it is the floor of your recovery time.

### Failure 1: one corrupted file in the restic repository

We wrote 16 bytes of garbage into the middle of the largest pack file in the repository, the kind of damage a bad disk or a broken sync leaves:

```bash
printf 'garbage!garbage!' | dd of="$PACK" bs=1 seek=100000 conv=notrunc status=none
```

restic noticed during the restore, skipped the damaged file and exited 1. The test stopped at the restore step and posted to the webhook:

```text
ignoring error for /files/dir01/file18.bin: decrypting blob <data/9f9b6e1e> from pack e91e61cd... failed: ciphertext verification failed
Summary: Restored 315 / 316 files/dirs (3.369 MiB / 3.376 MiB) in 0:00
Fatal: There were 2 errors
Restore test FAILED for app01 (restic) at step: restore newest snapshot
```

The webhook received:

```json
{ "text": "Restore test FAILED for app01 (restic) at step: restore newest snapshot" }
```

`restic check --read-data` on the same repository also exited 1, with `pack e91e61cd... contains 2 errors` and `Fatal: repository contains errors`.

### Failure 2: one corrupted segment in the Borg repository

Same damage, written into the largest segment file under `data/0/`. Borg stopped the extract with an integrity error and a Python traceback, and exited 2:

```text
Data integrity error: Segment entry checksum mismatch [segment 2, offset 94804]
Traceback (most recent call last):
  ...
borg.helpers.errors.IntegrityError: Data integrity error: Segment entry checksum mismatch [segment 2, offset 94804]
Restore test FAILED for app01 (borg) at step: restore newest snapshot
```

`borg check --verify-data` reported the same checksum mismatch and exited 1.

### Failure 3: one corrupted packfile in the Plakar store

Same damage again, in the middle of one packfile that the newest snapshot uses. Plakar found the bad chunk, printed `KO` for that file and went on. The restore command exited 0. Our test did not stop at the restore step. It stopped one step later, because a file was missing:

```text
ced8246c: KO ✘ /files/dir06/file13.bin: aes_gcm_siv: message authentication failure
FAIL: restored 300 files, manifest lists 301
Restore test FAILED for app01 (plakar) at step: file count
```

We ran `plakar restore` on its own against the same store to confirm the exit code: it printed the same `KO` line and returned 0. This is a [known open issue](https://github.com/PlakarKorp/plakar/issues/2576) in Plakar ("restore exits 0 when files fail to restore"). `plakar check` on the same store did report the damage and exited 65.

:::warning
Do not let the restore command's exit code be the only check. Here a tool found the damage, said so on stderr, and still returned success. In a cron job nobody reads stderr. The file count and checksum checks in the script do not depend on how any tool reports errors, and they would also catch a file restored with the wrong bytes.
:::

### Failure 4: a backup of an empty volume

This one involves no corruption at all. The upload volume is not mounted, so the backup job backs up an empty mount point. We pointed the backup job at an empty `files/` directory with the same database:

```text
$ DATA=$PWD/data-unmounted ./backup.sh; echo "backup exit=$?"
backup exit=0
$ ./restore-test.sh
Summary: Restored 6 files/dirs (189.275 KiB) in 0:00
FAIL: only 1 files, expected at least 100
Restore test FAILED for app01 (restic) at step: file count
```

restic did exactly what it was told and exited 0. The manifest was also "correct": it listed the one file that existed. Only the minimum file count knows that a healthy backup of this app has hundreds of files. Set `MIN_FILES` (and the row count floor) from your real data, a bit below the current numbers, and raise it now and then.

The backup age check works the same way: if the backup job stops, the newest snapshot gets older every day, and the test fails once it passes `MAX_AGE_HOURS`. We did not wait 30 hours to show it.

## What this test does not cover

A green weekly restore test is a big step up from no test, but be clear about what it skips:

- **Restore time at full size.** Our lab took seconds. Your real restore time, and whether it fits your RTO, only shows up with real data. Log the duration line and watch it grow.
- **Restoring on a new host.** This test runs where the backups are reachable and the tools are installed. Once or twice a year, restore onto a fresh machine with only what is in your runbook and your off-site password copy.
- **Off-site copies.** Point the test at the copy you would actually use after losing the primary site, not only the local repository. Restoring from object storage also costs money per GB; our [post on egress fees](/posts/object-storage-free-egress-fine-print) has numbers for S3, R2, B2 and Wasabi.
- **The newest writes.** A nightly backup loses up to a day of data. If that is too much, you need WAL archiving or point-in-time restore, not a better test.
- **Application-level checks.** Row counts prove the tables are there. A query that your app runs on every page, or a login with a test account against the restored database, proves much more. Add one or two to the row count step.

## Summary

A backup is only as good as your last successful restore. The script in this post turns "we have backups" into a weekly fact: the newest snapshot restored, every file matched its checksum, the dump loaded into Postgres, and the row counts were where they should be. When any of that is not true, you get an alert on a quiet Sunday morning instead of during an outage.

The pattern does not depend on the tool. restic, Borg and Plakar each needed three or four lines of tool-specific code, and the rest of the script was the same. The failure runs showed why the checks belong in your script and not only in the tool: two tools failed loudly, one reported the error but returned success, and an empty volume produced a perfectly valid, perfectly useless backup with exit code 0 from every step.

Start with the backup job writing a manifest and row counts, copy the restore test, set `MIN_FILES` from your real data, and run it once by hand before you trust the timer.
