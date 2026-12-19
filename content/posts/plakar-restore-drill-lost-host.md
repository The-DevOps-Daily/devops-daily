---
title: 'Restore Drill: We Deleted the App Server and Timed the Way Back With Plakar'
excerpt: 'We destroyed the server of a self-hosted Forgejo while users were writing to it and restored it from Plakar in a median 6 minutes. On the same data, Plakar 1.2.0-beta.1 restored the files over SFTP 2.5 times faster than 1.1.8.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-14'
publishedAt: '2026-12-14T09:00:00Z'
updatedAt: '2026-12-14T09:00:00Z'
readingTime: '16 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Backups
  - Disaster Recovery
  - PostgreSQL
  - Plakar
  - Forgejo
sponsorCampaign: 'plakar'
---

We deleted the droplet running a self-hosted [Forgejo](https://forgejo.org) while a script was writing to it, built a new one from a stock image, and restored it from [Plakar](https://go.devops-daily.com/plakar?p=restore-drill) 1.2.0-beta.1. We ran this drill three times and timed every step.

The app was serving again a median 5 minutes 20 seconds after the delete call returned, and passed every data check at 6 minutes 1 second. On the same 3.71 GiB of files, Plakar 1.2.0-beta.1 restored over SFTP 2.55 times faster than 1.1.8.

Our take: Plakar did its part well, with two restore commands and nothing running on the app host. The rest of the clock was a new host getting ready, and the backup schedule set how many writes we lost.

Plakar sponsored this post. Every number below comes from a file in the [demo repository](https://github.com/The-DevOps-Daily/plakar-restore-drill), and the limits are listed near the end.

## Key numbers

|                                              | Result                           |
| -------------------------------------------- | -------------------------------- |
| Delete call to serving app (median)          | 5 min 20 s (4:51 to 6:00)        |
| Delete call to verified app (median)         | 6 min 1 s (5:36 to 6:59)         |
| Writes lost                                  | 4 to 16 min, all after the dump  |
| Files over SFTP, 1.1.8 to 1.2.0-beta.1       | 265 s to 104 s (2.55x faster)    |
| Files to a local disk, 1.1.8 to 1.2.0-beta.1 | 49 s to 31 s (1.6x faster)       |
| Database restore                             | 10 s, no change between versions |

Three drills; the version numbers are medians of seven interleaved runs each.

## The setup: a backup host that pulls

Forgejo and Postgres run on the app host, and Plakar runs on a backup host that pulls from it.

### Why Forgejo is a good test

[Forgejo](https://forgejo.org), the self-hosted Git forge, runs here with Postgres 18 in Docker Compose. Its state lives in two places that have to agree.

The database holds users, issues, comments and the list of uploads. The data directory holds the Git repositories, the uploaded files and `app.ini` with the app's secret keys. Restore one without the other, or from different moments, and the app starts but breaks in places.

```diagram
{
  "type": "infra",
  "groups": [
    {
      "label": "app host (destroyed in the drill)",
      "sub": "Docker Compose, private ports only",
      "icon": "server",
      "tone": "red",
      "nodes": [
        { "label": "Forgejo 17.0.2", "sub": "/srv/forgejo/data: repos, uploads, app.ini", "icon": "branch", "tone": "blue" },
        { "label": "Postgres 18.7", "sub": "/srv/forgejo/pg", "icon": "database", "tone": "violet" }
      ]
    },
    {
      "label": "backup host (survives)",
      "sub": "Plakar 1.2.0-beta.1",
      "icon": "shield",
      "tone": "green",
      "nodes": [
        { "label": "postgresql integration", "sub": "pg_dump in, pg_restore out", "icon": "database", "tone": "green" },
        { "label": "sftp integration", "sub": "files in and out over SSH", "icon": "net", "tone": "green" },
        { "label": "encrypted store", "sub": "local disk of the backup host", "icon": "lock", "tone": "green" }
      ]
    }
  ]
}
```

### Nothing that backs up runs on the app host

Plakar runs `pg_dump` over the private network through its PostgreSQL integration, then reads `/srv/forgejo/data` over SFTP. Restores go back the same way, straight into Postgres and over SFTP with file owners.

The app host holds no credential for the store, so losing it, or someone getting root on it, does not touch the backups. We tested that boundary against an AI agent with a stolen token in [an earlier post](/posts/ai-agent-deleted-database-and-backups-what-survives).

The price is that the backup host has root SSH on the app host, because restoring files with their owners needs it. Keep the backup host's own access tight.

### Database first, then files

Users only add uploads in this test, so an upload that lands between the two snapshots is in the files backup but not the database, which is harmless. In the other order, the database can list an upload whose file is not in the backup.

If your app deletes or rewrites files in place, this order is not enough. Stop writes during the backup, or take one snapshot of the database and file volumes at the same moment.

```diagram
{
  "type": "flow",
  "title": "One backup run, pulled by the backup host",
  "nodes": [
    { "label": "pg_dump over the private network", "sub": "PostgreSQL integration", "icon": "database", "tone": "violet" },
    { "label": "read /srv/forgejo/data", "sub": "SFTP integration", "icon": "net", "tone": "blue" },
    { "label": "two snapshots, one run label", "sub": "encrypted store on the backup host", "icon": "lock", "tone": "green" }
  ]
}
```

### The test data

A seeded generator filled the app; the repo documents the exact steps. Forgejo's API was slow at creating comments on this droplet, so we stopped at 8,159 instead of the planned 60,000.

| Seeded data                        | Amount                 |
| ---------------------------------- | ---------------------- |
| Users                              | 20                     |
| Repositories with real Git history | 60                     |
| Issues                             | 2,400                  |
| Comments                           | 8,159                  |
| Uploads, 64 KiB to 8 MiB           | 1,800                  |
| Data directory                     | 17,499 files, 3.71 GiB |
| Database dump                      | 30 MiB                 |

The repositories were pushed in small batches, so most objects stay loose, like on a busy server. 88% of the files are 64 KiB or smaller. A rerun gives the same shape but not the same bytes, since commit times and IDs differ.

## How we checked the restore

A restore counts only when the data says so, never on an exit code, ours or Plakar's.

| Layer    | Check                                                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files    | sha256, type and path of every entry against the source; one difference fails the run                                                                                              |
| Database | per table, the row count and an md5 over every column of every row                                                                                                                 |
| App      | health check, all 1,800 seeded uploads downloaded with the right size and sha256, every upload row matched to its file, `git fsck --strict` on every repository, the seeded counts |
| Writes   | one comment per second and an upload every tenth, with each acknowledgement logged                                                                                                 |

The writer's log tells us exactly which acknowledged writes came back. The drills ran the app checks; the byte-for-byte file and table comparison is in the benchmark below.

## The drill, step by step

Each drill deletes the app host some minutes after a backup and rebuilds it from a stock image. All three ran Plakar 1.2.0-beta.1, and a script timed every step.

1. The writer starts, and 20 seconds later the backup runs: database, then files.
2. We wait a seeded random 1 to 15 minutes (179, 872 and 185 seconds), to stand in for "somewhere between two scheduled backups".
3. The incident: `doctl compute droplet delete` on the app host. The clock starts when the call returns.
4. A new droplet from the stock Ubuntu image gets the backup host's SSH key, as cloud-init would do in production.
5. Bootstrap: Docker, the compose file, the pinned images, an empty Postgres. Forgejo stays stopped, because started now it would write a fresh schema and new secret keys.
6. Plakar restores the database straight into the new Postgres, then the files over SFTP with their owners.
7. Forgejo starts and passes its health check. The app is serving.
8. The data checks run. Only then is the drill a success.

Here is the restore half of drill 1, from `results/drill/drill-1/`. The restores ran during the drill (our `plakar` calls also pass `-cachedir`); the `ls` ran afterwards, and the last two commands read the saved logs and check results.

```terminal
{
  "title": "drill-1: restore on the backup host",
  "prompt": "$",
  "autoplay": false,
  "steps": [
    { "comment": "the two snapshots of the last backup: files, then the database" },
    { "cmd": "plakar at /srv/pk/new/store ls -tag drill-1", "output": "2026-12-01T00:03:56Z   1f9c5af3   3.7 GiB       54s /srv/forgejo/data\n2026-12-01T00:03:51Z   3b990bc9    31 MiB        2s /" },
    { "comment": "database straight into the new Postgres: globals, then pg_restore" },
    { "cmd": "plakar at /srv/pk/new/store restore -to @appdb 3b990bc9", "output": "3b990bc9: OK ✓ /\n3b990bc9: OK ✓ /00000-globals.sql\n3b990bc9: OK ✓ /00001-forgejo.dump\n3b990bc9: OK ✓ /manifest.json" },
    { "comment": "files over SFTP, with owners; one line per entry, so count them" },
    { "cmd": "plakar at /srv/pk/new/store restore -to @appfiles 1f9c5af3 > restore-files.log" },
    { "cmd": "wc -l < restore-files.log; grep -c KO restore-files.log", "output": "26139\n0" },
    { "comment": "after Forgejo started: the data checks" },
    { "cmd": "jq -c '{ok, healthz, seed_attachments_ok, db_attachment_rows_without_file, repos_fsck_ok, lost_acked_writes: .rpo.lost_acked_writes}' app-check.json", "output": "{\"ok\":true,\"healthz\":\"pass\",\"seed_attachments_ok\":1800,\"db_attachment_rows_without_file\":0,\"repos_fsck_ok\":61,\"lost_acked_writes\":243}" }
  ]
}
```

## About 6 minutes from delete to verified

The median drill was serving at 320 seconds and verified at 361. Every drill passed every data check, including `git fsck --strict` on all 61 repositories.

| Phase                                         | Drill 1 | Drill 2 | Drill 3 |
| --------------------------------------------- | ------- | ------- | ------- |
| New droplet, SSH up                           | 59 s    | 46 s    | 47 s    |
| Bootstrap: Docker, images, empty Postgres     | 103 s   | 93 s    | 82 s    |
| Point Plakar at the new host                  | 5 s     | 5 s     | 5 s     |
| Restore the database (PostgreSQL integration) | 10 s    | 10 s    | 10 s    |
| Restore the files (SFTP integration)          | 109 s   | 200 s   | 171 s   |
| Start Forgejo until healthy                   | 5 s     | 5 s     | 4 s     |
| Serving                                       | 291 s   | 360 s   | 320 s   |
| Data checks                                   | 45 s    | 60 s    | 41 s    |
| Verified                                      | 336 s   | 419 s   | 361 s   |
| Acknowledged comments lost                    | 243     | 975     | 324     |
| Acknowledged uploads lost                     | 24      | 98      | 33      |
| Time from the backup to the incident          | 182 s   | 874 s   | 187 s   |
| Files backup after the dump                   | 57 s    | 97 s    | 134 s   |

Times run from the moment `doctl compute droplet delete` returned. Rows are rounded, so they may not add up to the totals by a second. Source: `results/drill/*/events.jsonl` and `results/summary.json`.

```chart
{
  "type": "bar",
  "title": "Where the 361 seconds went in the median drill (drill 3)",
  "unit": "s",
  "caption": "Drill 3, from the delete call to the passed data checks. Plakar 1.2.0-beta.1, two s-4vcpu-8gb droplets. Source: results/drill/drill-3/events.jsonl.",
  "rows": [
    { "label": "New droplet", "value": 47, "series": "Infrastructure" },
    { "label": "Docker, images, Postgres", "value": 82, "series": "Infrastructure" },
    { "label": "Point Plakar at it", "value": 5, "series": "Plakar" },
    { "label": "Restore database", "value": 10, "series": "Plakar" },
    { "label": "Restore files", "value": 171, "series": "Plakar" },
    { "label": "Start Forgejo", "value": 4, "series": "App" },
    { "label": "Data checks", "value": 41, "series": "App" }
  ],
  "series": [
    { "name": "Infrastructure", "color": "#94a3b8" },
    { "name": "Plakar", "color": "#f59e0b" },
    { "name": "App", "color": "#10b981" }
  ]
}
```

### The restore was the biggest phase, not the only one

The database and files took 2 to 3.5 minutes of the 5 to 6. Getting a new host ready with Docker and the images took another 2 to 2.7 minutes.

An image with Docker and the app's images already in it may shorten that second part. We used a stock image on purpose and did not test one.

### Postgres came back in 10 seconds every time

The PostgreSQL integration ran the globals and `pg_restore` straight into the new Postgres. There was no dump file to copy around and no `pg_restore` command to get right at 3 a.m. Our 30 MiB dump is small, and a large one moves this line.

### The file restore depended on the droplet

The drills restored the files in 109, 200 and 171 seconds. Restoring the benchmark backup later onto idle droplets showed that the machine mattered more than the drill:

| Host, files over SFTP, Plakar 1.2.0-beta.1   | Restore time  |
| -------------------------------------------- | ------------- |
| Original app host (benchmark)                | 89 to 135 s   |
| Drill 3's replacement host, during its drill | 171 s         |
| Drill 3's replacement host, later and idle   | 169 and 176 s |
| A third, just-created droplet                | 80 to 90 s    |

Same size, same region, different machines underneath. Drill 2's host had lost 13% of its CPU time to the hypervisor (steal) since boot, a likely cause of its 200 seconds that we did not prove, since we did not measure steal during the restore.

The interleaved benchmark is the better guide to the version difference; the drills show what a whole recovery costs.

### Each drill lost everything after the database dump

Each drill lost a contiguous run of acknowledged comments, from just after the dump to the end. At one comment per second, the count is also the seconds lost, to about a second.

The files backup ran after the dump, so its time is part of the loss. The few lost uploads that landed before it finished (5, 5 and 10) came back as files on disk, but the database has no record of them, so users cannot see them.

### The old app kept answering for 2 seconds

In all three drills, the old app acknowledged writes for about 2 seconds after the delete call returned, and those writes are lost too. Your incident timestamp is not your last write; the writer's log is what told us.

## What changed in Plakar 1.2

Plakar 1.2 sends files to its plugins in parallel, and its engine has a new restore read path.

Plakar runs most integrations (SFTP, S3, PostgreSQL and others) as separate plugin processes and talks to them over gRPC. A few (`fs`, `http`, `tar`, `ptar`, `stdio`) are built into the binary, and that split is where the 1.2 restore change sits.

### 1.1.8 sent one file at a time

In 1.1.8, a restore through a plugin sent every file down one stream: the header, the bytes in 1 MiB chunks, then the next file. The plugin can write several files at once, but it only ever had one arriving. From the old client (`integration-grpc` v1.1.2):

```go
for record := range records {
    stream.Send(&hdr)                  // the next file's header
    for {
        n, err := record.Reader.Read(buf)
        sendData(buf[:n])              // its bytes, on the same stream
        if errors.Is(err, io.EOF) { break }
    }
}
```

### 1.2.0-beta.1 sends larger files in parallel

1.2.0-beta.1 is the first release on the new integration SDK (`integration-sdk` v1.1.5). Files under 64 KiB travel inline with their header. Larger files each get their own `PutData` stream, sent in parallel by a pool of workers the size of Plakar's concurrency setting.

```diagram
{
  "type": "flow",
  "title": "Plakar 1.1.8: a restore through a plugin",
  "nodes": [
    { "label": "store", "icon": "lock", "tone": "green" },
    { "label": "one gRPC stream", "sub": "header, then 1 MiB chunks, file by file", "icon": "queue", "tone": "slate" },
    { "label": "SFTP plugin", "sub": "one file arriving at a time", "icon": "net", "tone": "blue" },
    { "label": "app host", "icon": "server", "tone": "blue" }
  ]
}
```

```diagram
{
  "type": "flow",
  "title": "Plakar 1.2.0-beta.1: a restore through a plugin",
  "nodes": [
    { "label": "store", "sub": "new kloset read path", "icon": "lock", "tone": "green" },
    { "label": "worker pool", "sub": "size of the concurrency setting", "icon": "gear", "tone": "amber" },
    { "label": "one PutData stream per file", "sub": "files under 64 KiB go inline", "icon": "queue", "tone": "amber" },
    { "label": "SFTP plugin", "sub": "errgroup writes in parallel", "icon": "net", "tone": "blue" },
    { "label": "app host", "icon": "server", "tone": "blue" }
  ]
}
```

The plugin side was already ready for it. The SFTP exporter's code is the same in both builds we used (`sftp/v1.1.10` and `sftp/v1.1.11`), an `errgroup` that writes up to the concurrency limit at once, apart from a new check that refuses to write below a symlink.

### The engine got a new read path

Plakar 1.2.0-beta.1 pins kloset v1.2.0-beta.2, which includes the restore read path merged in October 2026: batched blob reads, a restore walk over directory packs with a prefetcher, and background readahead. 1.1.8 pins kloset v1.1.8, which already prefetched and merged some reads, but has none of these three.

The benchmark has a path for each change. `files-local` restores to a local directory through the built-in `fs` exporter, which already wrote in parallel in 1.1.8, so it shows what changed without the plugin transport. `files-sftp` restores to the app host through the SFTP plugin, where both changed.

## Plakar 1.2.0-beta.1 restored files over SFTP 2.55x faster

On the same data, 1.2.0-beta.1 restored the files over SFTP in a median 103.9 seconds, against 265.0 seconds on 1.1.8. The database restore did not change.

### How we ran the benchmark

Before the drills, we stopped Forgejo and backed the same data up once with each version, each into its own store. The data directory's manifest was identical before and after both backups. Each version restored its own backup, so neither read the other's store format, and the store layouts differ.

We restored each backup seven times, interleaved: 1.1.8 first in odd rounds, 1.2.0-beta.1 first in even ones. Before every restore we dropped the page cache on both hosts. Plakar's own cache stayed, as it would on a backup server that survives the incident.

Both versions were built from their tags with the same Go 1.26.11 toolchain, and ran with default settings. The integrations came from pinned tags of `PlakarKorp/integrations`: the last on the old protocol for 1.1.8 (`sftp/v1.1.10`, `postgresql/v1.1.3`) and the first on the SDK for 1.2.0-beta.1 (`sftp/v1.1.11`, `postgresql/v1.1.4`).

| Restore path                                | Plakar 1.1.8             | Plakar 1.2.0-beta.1     | Change        |
| ------------------------------------------- | ------------------------ | ----------------------- | ------------- |
| Files over SFTP to the app host (plugin)    | 265.0 s (226.5 to 284.6) | 103.9 s (89.2 to 134.7) | 2.55x faster  |
| Files to a local directory (built-in `fs`)  | 48.9 s (46.2 to 56.2)    | 30.6 s (29.5 to 45.8)   | 1.60x faster  |
| Database through the PostgreSQL integration | 7.8 s (6.6 to 9.6)       | 7.6 s (7.2 to 10.4)     | no difference |

Medians of 7 runs, min to max in brackets, for the `plakar restore` process from start to exit. Verification and cleanup are not in them; in the drill, everything is on the clock. All 42 restores matched the source, by file checksums or table fingerprints.

```chart
{
  "type": "dots",
  "title": "Restoring 3.71 GiB of Forgejo files over SFTP, 7 runs each",
  "unit": "s",
  "caption": "Same backup data, same droplets, page cache dropped on both hosts before each run, versions interleaved. Source: results/bench/runs.jsonl in the demo repo.",
  "series": [
    { "name": "Plakar 1.1.8", "samples": [281.91, 282.34, 265.0, 284.65, 226.51, 251.01, 231.99], "median": 265.0, "color": "#94a3b8" },
    { "name": "Plakar 1.2.0-beta.1", "samples": [121.03, 134.68, 113.63, 93.54, 103.87, 96.53, 89.23], "median": 103.87, "color": "#f59e0b" }
  ]
}
```

The slowest 1.2.0-beta.1 run (134.7 s) was faster than the fastest 1.1.8 run (226.5 s). In throughput, the SFTP restore went from 14 MiB/s to 37 MiB/s.

### Why each path moved as it did

SFTP gained the most because both changes apply there. It is the path the drill uses, and what most "restore to another machine" setups look like.

The local path has no plugin transport, so its 1.60x gain comes from elsewhere, which fits the new read path in kloset. The `fs` exporter also changed a little, and we did not profile to split the gain between them.

The database backup is one 30 MiB dump file, and `pg_restore` does the work, so parallel writes across files cannot help. A server with many databases gets one dump file per database and could gain; we did not test that.

### Backup time and memory

The files backup went from 156 s on 1.1.8 to 120 s on 1.2.0-beta.1. We ran it once per version, so treat that as a hint.

Peak memory did not grow with the parallel path, as far as we measured it. We read the peak RSS of the restore process with GNU `time` and did not add up the plugin and helper processes.

| Peak RSS of the restore process | Plakar 1.1.8 | Plakar 1.2.0-beta.1 |
| ------------------------------- | ------------ | ------------------- |
| Files over SFTP                 | 345 MiB      | 341 MiB             |
| Files to a local directory      | 423 MiB      | 340 MiB             |

### More workers did not help on 4 vCPU

Plakar's default concurrency is the number of CPUs minus one: 3 on these droplets. So 1.2.0-beta.1 used at most 3 parallel streams for files over 64 KiB. We tried more afterwards, on a fresh droplet of the same size:

| Fresh droplet, files over SFTP    | Restore time                             |
| --------------------------------- | ---------------------------------------- |
| 1.2.0-beta.1, default concurrency | 80.5 to 90.5 s                           |
| 1.2.0-beta.1, `-concurrency 12`   | median 84.6 s over 4 runs (67.3 to 89.2) |
| 1.1.8                             | median 234.1 s (216.1 to 260.7)          |

This small comparison ran after the benchmark and was not interleaved with the default. It showed no repeatable gain from more workers on 4 vCPU.

### Drift, discarded attempts and a recheck

Both versions got faster over the session: 1.1.8 from about 282 s to 232 s, and 1.2.0-beta.1 from 121 s to 89 s. Interleaving spreads that drift over both, and we do not know its cause.

Each result line carries a hash of the scripts, and the summary refuses mixed hashes or anything other than 7 rounds per version and path. No run was dropped. Three harness attempts that failed before any backup or restore ran are in `results/discarded/`.

Codex's review of our scripts found that a missing manifest could have counted as a match, and that the database target was not emptied before each restore. We fixed both, dropped the database before every restore, and ran two more rounds of all three paths with both versions.

All 12 restores passed. The SFTP and database restores went to drill 3's replacement host, which was slower than the original app host for SFTP in both versions, and the local ones ran on the backup host.

| Recheck, 2 rounds          | Plakar 1.1.8  | Plakar 1.2.0-beta.1 |
| -------------------------- | ------------- | ------------------- |
| Files over SFTP            | 354 and 387 s | 169 and 176 s       |
| Files to a local directory | 56 and 58 s   | 34 s                |
| Database                   | 8 to 11 s     | 8 to 11 s           |

## Known issues in the tested versions

Three issues are open in both 1.1.8 and 1.2.0-beta.1. None of them affected a run above, and they are not in any number:

- `plakar restore` exits 0 when a file fails its integrity check; it prints a `KO` line and skips the file ([#2576](https://github.com/PlakarKorp/plakar/issues/2576)). Grep the output for `KO`, as the runbook does.
- `plakar check` exits 0 when it cannot read a directory listing or a snapshot header, so it can miss damage ([#2577](https://github.com/PlakarKorp/plakar/issues/2577)). Grepping for `KO` is an extra signal, not proof that everything was read; check the restored data itself.
- Each backup through a `plakar server` that refuses deletes leaves its lock behind ([#2578](https://github.com/PlakarKorp/plakar/issues/2578)). This drill does not use `plakar server`; the store is on the backup host's disk.

## The runbook

The procedure, as a checklist, is in [RUNBOOK.md](https://github.com/The-DevOps-Daily/plakar-restore-drill/blob/main/RUNBOOK.md), and `drill/lost-host.sh` runs it with a clock.

### What you need

- Two Linux hosts on a private network, one for the app and one for backups. We used two DigitalOcean `s-4vcpu-8gb` droplets in Frankfurt.
- Docker with Compose on the app host.
- Go 1.26 on the backup host to build Plakar 1.2.0-beta.1 (`go install github.com/PlakarKorp/plakar@v1.2.0-beta.1`). After the 1.2.0 release, use the release package instead.
- The Postgres 18 client tools (`pg_dump`, `pg_restore`, `psql`) on the backup host, for Plakar's PostgreSQL integration.
- About an hour for a first run, most of it seeding the app.

### The restore commands

These run on the backup host, once the new host runs an empty Postgres and the app is stopped:

```bash
NEW_IP=10.135.0.10   # private IP of the replacement host

# point the two destinations at the new host
plakar destination rm appdb; plakar destination rm appfiles
plakar destination add appdb "postgres://forgejo@$NEW_IP:5432/" password="$PG_PASSWORD" recreate=true
plakar destination add appfiles "sftp://root@$NEW_IP/srv/forgejo/data" \
    identity=$HOME/.ssh/id_ed25519 set_owner=true

# both snapshots of the newest backup run that completed; each run tags its two
# snapshots with one label (the backup script uses -tag "$LABEL,db" and "$LABEL,files")
plakar at /srv/pk/store ls -tag "$LABEL"   # must list two: the files and the database

# restore, keep the output, and read it: exit code 0 is not proof (#2576)
plakar at /srv/pk/store restore -to @appdb <db-snapshot> 2>&1 | tee restore-db.log
plakar at /srv/pk/store restore -to @appfiles <files-snapshot> 2>&1 | tee restore-files.log
grep -c KO restore-db.log restore-files.log   # both must print 0
```

Then start the app, run the data checks, and only then call it recovered.

### Before you need any of this

- Keep the store passphrase somewhere that survives both hosts. Without it, the store cannot be read.
- Put the backup host's SSH key in your app host image or cloud-init, so a new host accepts it from the first boot.
- Back up the database first and the files second, and tag both with the same run label. If a run's files backup failed, restore the previous run as a pair.
- Keep the compose file and image digests in Git, not only on the app host.
- Run the drill on a schedule and write the times down. The first run is where you find the steps nobody wrote down.

The [BCDR simulator](/games/bcdr-simulator) rehearses the decisions around an outage. The [Postgres backup and recovery chapter](/guides/introduction-to-postgres/09-backup-and-recovery) covers `pg_dump`, WAL and point-in-time recovery from the database side.

## What we would do

We would keep the shape of this drill: a backup host that pulls, and a two-command restore with nothing installed on the app host. Plakar 1.2.0-beta.1 took the biggest phase, the file restore over SFTP, from 265 to 104 seconds in the benchmark.

The rest of the clock is yours. An image with Docker and the app's images already in it may take a good part of the 82 to 103 seconds of bootstrap off.

The data you lose is a schedule question, and the files backup after the dump counts too. If every scheduled backup succeeds, plan for up to your backup interval plus the time one backup takes; a failed or late backup makes it larger.

Then run the drill, check the data rather than the exit code, and write the times down.

According to the Plakar team, their next engine feature, planned for early 2027, is point-in-time recovery: a new snapshot built from the previous one plus the changes, without a full scan of the source.

If it ships as planned, it aims at the data loss half of this drill. We will measure it when it exists.

## What we did not check

- Other sizes: 3.7 GiB and 17,499 files on 4 vCPU droplets in one region. A store ten times larger, a store in object storage, or a link between regions will give other times, and the version ratio may change too.
- More drills: three show what one recovery looks like, with its spread, but they are not a distribution. The benchmark has seven runs per version and path.
- More workers on larger droplets, or over a slower link, where they may matter.
- Detection and DNS: our clock stops when the app serves and when the data checks pass. Your real RTO also includes noticing the outage and moving traffic.
- The data loss window as a distribution: it is what three incidents at three random moments lost.
- Modification times: the SFTP restore set every file's modification time to the time of the restore, in both versions. Contents, modes and owners matched. Forgejo and Git do not depend on file times; check whether your app does.
- The stable release: 1.2.0-beta.1 is a beta. We will run the drill again on 1.2.0 when it ships and update this post if the numbers move.

The scripts, the raw results and the runbook are in the [demo repository](https://github.com/The-DevOps-Daily/plakar-restore-drill).

```github
https://github.com/The-DevOps-Daily/plakar-restore-drill
```
