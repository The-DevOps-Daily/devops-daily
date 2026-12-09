---
title: "Ubuntu's Auto-Updates Restarted Redis at 9 AM: How to Control When Security Updates Restart Your Services"
excerpt: 'At about 07:00 UTC, unattended-upgrades installed a redis-server security update on a production Ubuntu 24.04 server, and the package restarted Redis. We rebuilt it on a throwaway droplet, measured what a Redis client sees during the restart, and tested each control: the timer, needrestart, policy-rc.d, Package-Blacklist and Automatic-Reboot-Time.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2026-12-11'
publishedAt: '2026-12-11T15:00:00Z'
updatedAt: '2026-12-11T15:00:00Z'
readingTime: '18 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Linux
  - Ubuntu
  - unattended-upgrades
  - systemd
  - Redis
  - needrestart
  - Security
---

At about 07:00 UTC on Tuesday morning, a production Ubuntu 24.04 server installed a security update for `redis-server`. Nobody ran `apt`. The daily `apt-daily-upgrade` job did, and the package's install script restarted Redis. For a few seconds our background workers logged `ECONNREFUSED` and `LOADING`, then they recovered. 07:00 UTC is 09:00 in Eastern Europe, the start of our working day.

Nothing was broken. Ubuntu installs security updates every morning by default, and a package that ships a service restarts it so the fix takes effect. But the default time is chosen for nobody in particular, and on most cloud servers it is between 06:00 and 07:00 UTC. We moved it with one systemd drop-in. Then we rebuilt the whole thing on a throwaway droplet to measure what actually happens, and to test every control we had read about.

## TLDR

- **The install job is scheduled between 06:00 and 07:00 server time.** `apt-daily-upgrade.timer` uses `OnCalendar=*-*-* 6:00` with `RandomizedDelaySec=60m`, and cloud images run in UTC. 500 sampled schedule times all fell between 06:00:03 and 06:59:57 UTC.
- **Two things restart services.** The package's own `postinst` restarts Redis when Redis is updated. `needrestart`, which on Ubuntu 24.04 restarts services automatically after unattended upgrades, restarts Redis when a library it uses (OpenSSL) is updated. In our test an OpenSSL update restarted Redis and 7 other services, SSH among them.
- **With 400,000 keys (72 MiB), a client without retries lost Redis for 2.95 seconds** (median of 5) with Ubuntu's default snapshot config. Most of that was Redis saving its final snapshot on shutdown (1.83 s in its log). AOF with snapshots turned off cut it to 0.99 s. With 10,000 keys every setup we tested was under 0.35 s.
- **ioredis with default options failed 0 commands in 50 runs.** It only saw latency. But in 2 of 5 runs with a large AOF file, one command waited 12.3 seconds. That matches how ioredis waits on Redis's loading time estimate, which in a separate test read 17 seconds at 5% loaded.
- **Moving the timer is the control that keeps the security fixes.** The drop-in needs an empty `OnCalendar=` line, or systemd keeps the 06:00 run as well. needrestart's `override_rc` stops library-update restarts of Redis. `policy-rc.d` plus `override_rc` leaves Redis running the deleted old binary. `Package-Blacklist` skipped an update that fixes 8 CVEs.
- **`Automatic-Reboot-Time` only schedules reboots.** It does not move installs or service restarts.

## Prerequisites

- An Ubuntu server with the default `unattended-upgrades` setup (22.04 and 24.04 both enable it), and root access.
- `systemctl` and systemd timers. If `OnCalendar` and `Persistent=true` are new to you, the systemd timer section of [six ways a cron job fails quietly](/posts/cron-failure-modes-smallest-fix) covers them.
- For the lab: a DigitalOcean account and `doctl`. Everything ran on one `s-1vcpu-512mb-10gb` droplet that we destroyed afterwards.

## What happened

The server runs Ubuntu 24.04 with the stock `unattended-upgrades` configuration, and Redis from Ubuntu's own `redis-server` package. Our background workers keep their queues in that Redis.

1. At about 07:00 UTC, `apt-daily-upgrade.service` started `unattended-upgrade`, as it does every morning.
2. `unattended-upgrade` found `redis-server 5:7.0.15-1ubuntu0.24.04.6` in `noble-security` and installed it.
3. The package's `postinst` script ran `deb-systemd-invoke restart redis-server.service`. Redis stopped, started again and loaded its data.
4. For a few seconds the workers logged `ECONNREFUSED` (nothing listening on the port) and `LOADING` (Redis up but still reading the dataset). Then they recovered on their own.

A restart of the queue store at the start of the working day is something we want to choose, not find in the logs afterwards. The fix was one file:

```ini
# /etc/systemd/system/apt-daily-upgrade.timer.d/override.conf
[Timer]
OnCalendar=
OnCalendar=*-*-* 00:30
RandomizedDelaySec=15m
```

The rest of this post explains why the restart happens, how long it lasts, and what each control does. Every number comes from the lab repo:

```github
https://github.com/The-DevOps-Daily/unattended-upgrades-restart-lab
```

## How a security update reaches your service

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "apt-daily-upgrade.timer", "sub": "06:00 + up to 60 min", "icon": "activity", "tone": "amber" },
    { "label": "apt.systemd.daily install", "sub": "apt-daily-upgrade.service", "icon": "gear", "tone": "slate" },
    { "label": "unattended-upgrade", "sub": "security pocket", "icon": "shield", "tone": "blue" },
    { "label": "dpkg + postinst", "sub": "restarts the package's own service", "icon": "box", "tone": "red" },
    { "label": "needrestart", "sub": "restarts users of updated libraries", "icon": "server", "tone": "red" }
  ]
}
```

1. **`apt-daily.timer`** refreshes package lists and downloads updates. It never installs anything, so its time does not matter here.
2. **`apt-daily-upgrade.timer`** starts `apt-daily-upgrade.service`, which runs `/usr/lib/apt/apt.systemd.daily install`. That runs `unattended-upgrade` because `/etc/apt/apt.conf.d/20auto-upgrades` sets `APT::Periodic::Unattended-Upgrade "1"`.
3. **`unattended-upgrade`** installs updates from the allowed origins. Its log on a fresh 24.04 droplet lists them: `o=Ubuntu,a=noble, o=Ubuntu,a=noble-security, o=UbuntuESMApps,a=noble-apps-security, o=UbuntuESM,a=noble-infra-security`. Redis is in `universe`, and its security fixes still arrive through `noble-security`, so it is included.
4. **dpkg runs the package's maintainer scripts. This is the first restart.** The `postinst` of `redis-server`, generated by `dh_installsystemd`, ends with this block:

```bash
# /var/lib/dpkg/info/redis-server.postinst (excerpt)
if [ -d /run/systemd/system ]; then
    systemctl --system daemon-reload >/dev/null || true
    if [ -n "$2" ]; then        # $2 is the old version: this is an upgrade
        _dh_action=restart
    else
        _dh_action=start
    fi
    deb-systemd-invoke $_dh_action 'redis-server.service' >/dev/null || true
fi
```

The `prerm` script stops Redis only when the package is removed. So during an upgrade the old Redis keeps running while dpkg unpacks the new files, and it is restarted once, at the end. 34 installed packages on the droplet had the same block in their `postinst`, from `cron` and `rsyslog` to `udisks2` and `snapd`. You can list yours with `grep -l 'deb-systemd-invoke $_dh_action' /var/lib/dpkg/info/*.postinst`.

5. **needrestart runs after dpkg. This is the second restart.** `/etc/apt/apt.conf.d/99needrestart` adds a `DPkg::Post-Invoke` hook that runs `needrestart -m u` after every dpkg run that apt starts, unattended ones included (running `dpkg -i` by hand skips it). It finds processes that still use deleted files, such as an old `libssl.so.3`, and restarts their services. We cover it in its own section below.

## Why it lands at 9 AM in Eastern Europe

Here are the two timers on a fresh `ubuntu-24-04-x64` droplet:

```terminal
{
  "title": "stock apt timers (results/10-timers.txt)",
  "autoplay": false,
  "steps": [
    { "cmd": "systemctl cat apt-daily-upgrade.timer | grep -v '^#' | grep -v '^$'", "output": "[Unit]\nDescription=Daily apt upgrade and clean activities\nAfter=apt-daily.timer\n[Timer]\nOnCalendar=*-*-* 6:00\nRandomizedDelaySec=60m\nPersistent=true\n[Install]\nWantedBy=timers.target" },
    { "cmd": "systemctl show apt-daily-upgrade.timer -p TimersCalendar -p RandomizedDelayUSec -p FixedRandomDelay -p Persistent -p AccuracyUSec", "output": "TimersCalendar={ OnCalendar=*-*-* 06:00:00 ; next_elapse=Wed 2026-12-09 06:00:00 UTC }\nAccuracyUSec=1min\nRandomizedDelayUSec=1h\nFixedRandomDelay=no\nPersistent=yes" },
    { "cmd": "timedatectl show -p Timezone", "output": "Timezone=Etc/UTC" }
  ]
}
```

`OnCalendar` uses the server's time zone, and cloud images ship with UTC. `RandomizedDelaySec=60m` adds a random delay of up to an hour, picked again each time the timer is scheduled (`FixedRandomDelay=no`). We started an identical copy of the timer 500 times and recorded when it was scheduled to fire next. Every sample fell between 06:00:03 and 06:59:57 UTC, spread evenly over the hour. These are scheduled times; `AccuracySec=1min` and the service's own start-up can add a little:

```chart
{
  "type": "bar",
  "title": "When apt-daily-upgrade.timer is scheduled: 500 samples, 10-minute buckets",
  "caption": "An identical copy of the stock timer, restarted 500 times on Ubuntu 24.04 (UTC). results/timers/timer-samples-apt-daily-upgrade.txt",
  "rows": [
    { "label": "06:00-06:09", "value": 84 },
    { "label": "06:10-06:19", "value": 88 },
    { "label": "06:20-06:29", "value": 84 },
    { "label": "06:30-06:39", "value": 93 },
    { "label": "06:40-06:49", "value": 74 },
    { "label": "06:50-06:59", "value": 77 }
  ]
}
```

Redis restarts a little after the job starts, once `unattended-upgrade` has worked out what to install and dpkg has unpacked it. In our 50 measured runs, where only `redis-server` and `redis-tools` were upgraded, Redis got its `SIGTERM` 10 to 19 seconds after the job started. With more updates in the queue it takes longer: in our trial run the job first removed an old kernel, and Redis restarted after 68 seconds. Here is the window in a few time zones in December:

| Time zone (winter)          | 06:00 to 07:00 UTC is |
| --------------------------- | --------------------- |
| London (GMT)                | 06:00 to 07:00        |
| Berlin, Paris (CET)         | 07:00 to 08:00        |
| Sofia, Kyiv, Helsinki (EET) | 08:00 to 09:00        |
| New Delhi (IST)             | 11:30 to 12:30        |
| Singapore (SGT)             | 14:00 to 15:00        |
| Sydney (AEDT)               | 17:00 to 18:00        |
| New York (EST)              | 01:00 to 02:00        |

In summer, Europe's clocks move forward an hour and the window becomes 09:00 to 10:00 in Sofia. For a team in the Americas the default is the middle of the night. For Europe it is the morning, and for Asia and Australia it is the working day.

`Persistent=true` adds one more case: according to `systemd.timer(5)`, if the server was off when the timer should have fired, the job is triggered when the timer starts again at boot, still subject to `RandomizedDelaySec`. A server that was stopped over the morning can install and restart within an hour of coming back, whatever the time.

## What a Redis client sees during the restart

We used the smallest DigitalOcean droplet (`s-1vcpu-512mb-10gb`: 1 vCPU, 512 MB of RAM, no swap) with Ubuntu 24.04 and kernel 6.8.0-155. First we closed it: a DigitalOcean firewall attached by droplet ID and `ufw`, both allowing SSH from one address, checked from outside before we installed anything. Then we installed every pending update and put `redis-server` and `redis-tools` back to the version from the `noble` release pocket, `5:7.0.15-1build2`, so that `noble-security` had exactly one update to install: the same `5:7.0.15-1ubuntu0.24.04.6` that restarted our production Redis.

Each run started `apt-daily-upgrade.service` with `systemctl start`, the unit the timer starts, and recorded what two clients on the same host saw:

- **A raw client** with no retry logic: one connection, a `GET` every 5 ms, each state change written down with a timestamp. This shows the outage itself, before a library hides any of it.
- **ioredis 5.4.1 with default options**, a `GET` every 10 ms, recording each command's latency and every connection event. BullMQ is built on ioredis.

We tested four persistence setups at 10,000 and 400,000 keys (plus the probe key; 100 random characters per value; 400,000 keys used 72 MiB of memory and made a 45.6 MB RDB file), 5 runs each: 40 runs. After we saw where the time went, we added 5 runs of a fifth setup at 400,000 keys, and 5 runs with a second ioredis client that we describe below, for 50 in total:

| Setup                     | Config                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Snapshots                 | Ubuntu's default: `save 3600 1 300 100 60 10000`, no AOF                                                           |
| AOF, just rewritten       | `appendonly yes` with snapshots still on. After a rewrite the AOF base file is an RDB (`aof-use-rdb-preamble yes`) |
| AOF, big incremental file | as above, then 60% of the keys written again: a 33 MB incremental file, under the auto-rewrite threshold           |
| AOF only (added later)    | `appendonly yes` and `save ""`                                                                                     |
| No persistence            | `save ""`, `appendonly no`: a pure cache                                                                           |

The upgrade restarted Redis in all 50 runs. Here is one 400,000-key snapshot run, printed by `scripts/52-timeline.py`, with the Redis log above what the raw client saw:

```terminal
{
  "title": "rdb-400000-r1",
  "autoplay": false,
  "steps": [
    { "cmd": "scripts/52-timeline.py results/runs/rdb-400000-r1", "output": "# redis-server.log\n02:32:20.411 User requested shutdown...\n02:32:20.417 Saving the final RDB snapshot before exiting.\n02:32:22.239 DB saved on disk\n02:32:22.241 Redis is now ready to exit, bye bye...\n02:32:22.524 oO0OoO0OoO0Oo Redis is starting oO0OoO0OoO0Oo\n02:32:22.531 Loading RDB produced by version 7.0.15\n02:32:23.523 DB loaded from disk: 0.993 seconds\n02:32:23.524 Ready to accept connections\n# raw client (probe.json)\n02:31:58.414 ok                8.2 ms\n02:32:20.413 closed         1850.9 ms\n02:32:22.269 ECONNREFUSED      0.9 ms\n02:32:22.534 LOADING          54.2 ms\n02:32:23.497 ok               30.2 ms\ncounts: ok 6717, closed 1, ECONNREFUSED 42, LOADING 21 | unavailable 3.084 s" }
  ]
}
```

The outage has three parts, as the client sees them:

1. **Blocked.** On `SIGTERM`, a Redis with snapshot points configured saves a final RDB snapshot before it exits, in the foreground. A command sent in that time gets no answer until the connection closes: the `GET` at 02:32:20.413 waited 1.85 seconds.
2. **Refused.** The old process is gone and the new one is not listening yet, so connections get `ECONNREFUSED` (42 attempts here).
3. **Loading.** The new process accepts connections but answers `-LOADING Redis is loading the dataset in memory` until the data is in.

```chart
{
  "type": "bar",
  "title": "Redis unavailable to a client with no retries, 400,000 keys",
  "unit": "s",
  "caption": "Median of 5 upgrade runs per setup; the tick marks the slowest run. 1 vCPU / 512 MB droplet, Ubuntu 24.04, Redis 7.0.15. results/summary.md",
  "rows": [
    { "label": "Snapshots (Ubuntu default)", "value": 2.949, "tick": 3.152 },
    { "label": "AOF, just rewritten", "value": 2.671, "tick": 2.9 },
    { "label": "AOF, big incremental file", "value": 3.716, "tick": 4.033 },
    { "label": "AOF only, no snapshots", "value": 0.987, "tick": 1.026 },
    { "label": "No persistence (data lost)", "value": 0.184, "tick": 0.302 }
  ]
}
```

| Setup, 400,000 keys (client view, medians) | Unavailable | Blocked in shutdown | ECONNREFUSED | LOADING |
| ------------------------------------------ | ----------- | ------------------- | ------------ | ------- |
| Snapshots (Ubuntu default)                 | 2.95 s      | 1.86 s              | 0.24 s       | 0.73 s  |
| AOF, just rewritten                        | 2.67 s      | 1.73 s              | 0.15 s       | 0.83 s  |
| AOF, big incremental file                  | 3.72 s      | 1.76 s              | 0.17 s       | 1.79 s  |
| AOF only, no snapshots                     | 0.99 s      | 0.03 s              | 0.15 s       | 0.81 s  |
| No persistence                             | 0.18 s      | 0.04 s              | 0.16 s       | 0       |

What the numbers say:

- **The final snapshot was the biggest part of the outage.** With the default config, Redis's own log shows 1.83 s from the shutdown request to exit (median), almost all of it the final save, and 0.75 s from start to ready. The phase columns are medians of each phase, so they do not add up exactly to the total.
- **An AOF that was just rewritten restarted about as fast as snapshots, 2.67 s.** Its base file is an RDB, so loading took about as long (0.83 s). And because the snapshot points were still on, Redis saved a final snapshot at shutdown as well.
- **A big incremental AOF file made loading 2.4 times longer**, 1.79 s instead of 0.73 s. Replaying commands is slower than reading an RDB.
- **AOF with snapshots turned off cut the outage to 0.99 s**, because at shutdown Redis only flushes the AOF. The blocked time fell from 1.73 s to 0.03 s. This was the only change that made the restart shorter and kept the data.
- **No persistence restarted in 0.18 s and lost every key**, in 10 of 10 runs. That is fine for a cache (see [Redis vs Memcached](/comparisons/redis-vs-memcached) if a cache is all you need), and not for a queue.
- **With 10,000 keys, all four setups we tested at that size were under 0.35 s.** At that size the restart is a blip.

These are numbers for one small droplet with a local SSD. A bigger dataset, a slower disk or a busy host makes the save and the load longer, so measure yours: when it loads an existing persistence file at startup, Redis logs `DB loaded from disk: N seconds` (RDB) or `DB loaded from append only file: N seconds` (AOF).

### What ioredis did

ioredis never failed a command, in any of the 50 runs. Its offline queue held commands while the connection was down, and its ready check waited until Redis had finished loading, so the code using it never saw `ECONNREFUSED` or `LOADING`. It only saw latency: in the snapshot runs at 400,000 keys the slowest command took 3.0 to 3.5 seconds. ioredis did report the connection errors as `error` events (`read ECONNRESET`, `connect ECONNREFUSED 127.0.0.1:6379`), which is the kind of line our workers logged.

One result we did not expect: in 2 of the 5 runs with the big AOF file, one command took 12.3 seconds, three times the real outage. ioredis had reconnected while Redis was still loading, and its ready check then waited before checking again. This is how it picks the wait:

```js
// ioredis 5.4.1, built/Redis.js (excerpt)
const loadingEtaMs = (info.loading_eta_seconds || 1) * 1000;
const retryTime =
  _this.options.maxLoadingRetryTime && _this.options.maxLoadingRetryTime < loadingEtaMs
    ? _this.options.maxLoadingRetryTime
    : loadingEtaMs;
// maxLoadingRetryTime defaults to 10000 (built/redis/RedisOptions.js)
```

Redis computes `loading_eta_seconds` from the load rate so far, and right at the start of a load that estimate can be far off. We restarted Redis three times and polled `INFO persistence` every 10 ms. Twice the estimate stayed at 1 or 0. Once it read 17 seconds at 5% loaded, for a load that finished 2 seconds later. ioredis caps the wait at 10 seconds. In the two slow upgrade runs, ioredis became ready 8.5 and 8.7 seconds after Redis was, which fits a capped 10-second wait that started early in the load.

Setting `maxLoadingRetryTime: 1000` caps the wait at a second. We ran 5 more upgrade runs with a second client configured that way, but the long wait did not happen to either client in those runs, so we have no measurement of the fix. The cap follows from the code above.

## needrestart: the second way an update restarts Redis

The `postinst` restart only happens when Redis itself is updated. needrestart restarts Redis when something Redis uses is updated. Ubuntu's `redis-server` is built with TLS support, so it links OpenSSL:

```bash
$ ldd /usr/bin/redis-server | grep ssl
	libssl.so.3 => /lib/x86_64-linux-gnu/libssl.so.3 (0x00007f10a9556000)
```

When `unattended-upgrade` installs a new `libssl3t64`, the running Redis still uses the old, deleted library until it restarts. needrestart finds processes like that after every package operation that apt runs. What it does next depends on its mode, and Ubuntu sets a different default for the apt hook. The comment in `/etc/needrestart/needrestart.conf` on 24.04 (`needrestart 3.6-7ubuntu4.6`) says so:

```perl
# UBUNTU: the default restart mode when running as part of the APT hook is 'a',
# unless a specific UI is configured (see below).
#$nrconf{restart} = 'i';
```

`a` means restart automatically. In the code, the Ubuntu mode sets `restart = 'a'` unless the config sets `restart` or `ui` itself, and the `NEEDRESTART_MODE` environment variable, read afterwards, overrides both.

We tested it like the Redis update. OpenSSL went back to the `noble` release version (`3.0.13-0ubuntu3`), the droplet rebooted so every service loaded the old library, and `apt-daily-upgrade.service` installed `3.0.13-0ubuntu3.18` from `noble-security`. Redis stayed on its current version, so only needrestart could restart it. We compared the PID of every running service before and after:

| needrestart setting                                                        | Services restarted by the OpenSSL update                                                                                                                                         |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ubuntu default                                                             | **redis-server**, ssh, systemd-journald, systemd-networkd, systemd-resolved, systemd-timesyncd, systemd-udevd, udisks2, and a re-exec of systemd itself. systemd-logind deferred |
| `$nrconf{restart} = 'l';` in `/etc/needrestart/conf.d/`                    | none. All of them listed in the log                                                                                                                                              |
| `$nrconf{override_rc}{qr(^redis-server\.service$)} = 0;`                   | the same as the default, except Redis. Redis listed as deferred                                                                                                                  |
| `Environment=NEEDRESTART_MODE=l` in an `apt-daily-upgrade.service` drop-in | none. All of them listed                                                                                                                                                         |

This is the needrestart part of the unattended upgrade log for the default run:

```text
Restarting services...
 /etc/needrestart/restart.d/systemd-manager
 systemctl restart redis-server.service ssh.service systemd-journald.service systemd-networkd.service systemd-resolved.service systemd-timesyncd.service systemd-udevd.service udisks2.service

Service restarts being deferred:
 systemctl restart apt-daily-upgrade.service
 systemctl restart systemd-logind.service
```

So on Ubuntu 24.04, a security update to a shared library makes needrestart restart the affected services it selects (some, like logind, are deferred) right after the install, in the same upgrade job that the default timer schedules for 06:00 to 07:00. needrestart also has a check for [processes still running replaced files](/posts/php2shell-check-every-php-is-patched), the same check we used for PHP workers: `needrestart -b -r l` lists them without restarting anything.

We hit a side effect while building the test. The systemd re-exec closes the D-Bus connection that `systemctl start apt-daily-upgrade.service` waits on, so that command failed with `Failed to wait for response: Connection reset by peer` while the job kept running. Our first script stopped there under `set -e`. If you run the upgrade job by hand from a script, wait for the unit to become inactive instead of trusting `systemctl start`'s exit code.

## The controls, measured

### 1. Move the timer (what we did)

This keeps every security update and only changes when it lands. Pick a time when a few seconds of restarts hurt nobody, in UTC unless you changed the server's time zone. The drop-in needs an empty `OnCalendar=` line before the new one. Without it, systemd adds your time to the list instead of replacing it:

```terminal
{
  "title": "results/60-timer-override.txt",
  "autoplay": false,
  "steps": [
    { "comment": "wrong: no empty OnCalendar= line" },
    { "cmd": "mkdir -p /etc/systemd/system/apt-daily-upgrade.timer.d", "output": "" },
    { "cmd": "printf '[Timer]\\nOnCalendar=*-*-* 00:30\\nRandomizedDelaySec=15m\\n' > /etc/systemd/system/apt-daily-upgrade.timer.d/override.conf && systemctl daemon-reload && systemctl restart apt-daily-upgrade.timer", "output": "" },
    { "cmd": "systemctl show apt-daily-upgrade.timer -p TimersCalendar -p RandomizedDelayUSec", "output": "TimersCalendar={ OnCalendar=*-*-* 00:30:00 ; next_elapse=Thu 2026-12-10 00:30:00 UTC }\nTimersCalendar={ OnCalendar=*-*-* 06:00:00 ; next_elapse=Wed 2026-12-09 06:00:00 UTC }\nRandomizedDelayUSec=15min" },
    { "comment": "right: reset the list first" },
    { "cmd": "printf '[Timer]\\nOnCalendar=\\nOnCalendar=*-*-* 00:30\\nRandomizedDelaySec=15m\\n' > /etc/systemd/system/apt-daily-upgrade.timer.d/override.conf && systemctl daemon-reload && systemctl restart apt-daily-upgrade.timer", "output": "" },
    { "cmd": "systemctl show apt-daily-upgrade.timer -p TimersCalendar -p RandomizedDelayUSec", "output": "TimersCalendar={ OnCalendar=*-*-* 00:30:00 ; next_elapse=Thu 2026-12-10 00:30:00 UTC }\nRandomizedDelayUSec=15min" },
    { "cmd": "systemctl list-timers apt-daily-upgrade.timer | head -2", "output": "NEXT                        LEFT LAST                        PASSED UNIT                    ACTIVATES\nThu 2026-12-10 00:43:36 UTC  21h Wed 2026-12-09 01:59:35 UTC      - apt-daily-upgrade.timer apt-daily-upgrade.service" }
  ]
}
```

`systemctl edit apt-daily-upgrade.timer` creates the same file. With the override in place we restarted the timer 300 times, and every scheduled time fell between 00:30:13 and 00:44:58 UTC.

What we learned doing this on our own server:

- **Move only `apt-daily-upgrade.timer`.** The download timer can keep its random schedule: it does not install anything.
- **Keep some randomness if many servers share the schedule**, so they do not all restart at the same minute. 15 minutes was enough for us.
- **Put the drop-in in your provisioning** (cloud-init, Ansible, your image), not only on the server where you noticed the restart. A new server starts with the 06:00 default again.
- **The timer does not cover a person running `apt upgrade`** in the middle of the day. The same `postinst` and needrestart restarts happen then too.

### 2. Tell needrestart what it may restart

To keep needrestart away from Redis but let it restart everything else, exclude the service in a conf.d file. In our test this was the only needrestart setting that kept Redis running and still restarted SSH, journald and the rest onto the new OpenSSL:

```perl
# /etc/needrestart/conf.d/50-redis.conf
$nrconf{override_rc}{qr(^redis-server\.service$)} = 0;
```

Redis then runs the old library until you restart it, and needrestart lists it as deferred after every upgrade. `$nrconf{restart} = 'l'` or `NEEDRESTART_MODE=l` turn off all automatic restarts, which also leaves SSH and the systemd daemons on the old library.

None of these settings affect the `postinst` restart when Redis itself is updated. That one happens inside dpkg, before needrestart runs.

### 3. policy-rc.d: block the package's own restart

`deb-systemd-invoke` and `invoke-rc.d`, which package scripts use to start and stop services, ask `/usr/sbin/policy-rc.d` first. Exit code 101 means "action forbidden". This one blocks package scripts from touching Redis:

```bash
#!/bin/sh
# /usr/sbin/policy-rc.d
case "$1" in
  redis-server|redis-server.service) exit 101 ;;
esac
exit 0
```

On its own, it did not keep Redis running. dpkg skipped the restart, and then needrestart restarted Redis anyway, because the running process was now an old binary that had been deleted from disk:

```text
Setting up redis-server (5:7.0.15-1ubuntu0.24.04.6) ...
invoke-rc.d: policy-rc.d denied execution of restart.
/usr/sbin/policy-rc.d returned 101, not running 'restart redis-server.service'
...
Restarting services...
 systemctl restart redis-server.service
```

With `policy-rc.d` and the `override_rc` line from above, Redis kept its PID through the upgrade. The kernel showed its binary as deleted (`/proc/<pid>/exe -> ... (deleted)`), and needrestart listed `redis-server.service` as deferred. So the update was installed, but the running Redis was still the old, unpatched code, and it stays that way until someone restarts it. `policy-rc.d` is also a single file for the whole system, used mostly by container builds and chroots, so another tool can overwrite it. We would only use it with a scheduled restart behind it, and at that point moving the timer is simpler.

### 4. Package-Blacklist: why we did not

`Unattended-Upgrade::Package-Blacklist` stops `unattended-upgrade` from installing a package at all:

```text
// /etc/apt/apt.conf.d/51redis-blacklist
Unattended-Upgrade::Package-Blacklist {
    "redis-server";
};
```

It worked as written, and that is the problem:

```text
INFO Initial blacklist: redis-server
INFO No packages found that can be upgraded unattended and no pending auto-removals
INFO Package redis-server is blacklisted.
INFO Package redis-tools is kept back because a related package is kept back or due to local apt_preferences(5).
```

Redis stayed on `5:7.0.15-1build2`. The update it skipped, `5:7.0.15-1ubuntu0.24.04.6`, fixes 8 CVEs according to its changelog (`apt-get changelog redis-server`), among them a Lua script running in the context of another user and invalid memory access in `RESTORE`. With the blacklist, those fixes wait until someone remembers to run `apt upgrade`. The blacklist also held back `redis-tools`, which is upgraded together with the server package. Unlike the timer, a blacklist changes whether you get the fix, not when.

### 5. Automatic-Reboot-Time only schedules reboots

`Unattended-Upgrade::Automatic-Reboot-Time` sounds like the setting for when upgrades are allowed to disrupt things, but it only applies to reboots. When an update creates `/var/run/reboot-required` (a new kernel, for example) and `Automatic-Reboot` is `"true"`, `unattended-upgrade` schedules a reboot for that time:

```terminal
{
  "title": "results/65-reboot-time.txt",
  "autoplay": false,
  "steps": [
    { "comment": "/var/run/reboot-required exists; Ubuntu default, Automatic-Reboot not set" },
    { "cmd": "unattended-upgrade -v 2>&1 | tail -2", "output": "Initial whitelist (not strict): \nNo packages found that can be upgraded unattended and no pending auto-removals" },
    { "cmd": "cat /run/systemd/shutdown/scheduled 2>/dev/null || echo \"no shutdown scheduled\"", "output": "no shutdown scheduled" },
    { "comment": "with Automatic-Reboot \"true\" and Automatic-Reboot-Time \"02:30\"" },
    { "cmd": "unattended-upgrade -v 2>&1 | tail -2", "output": "Found /var/run/reboot-required, rebooting\nShutdown msg: b\"Reboot scheduled for Thu 2026-12-10 02:30:00 UTC, use 'shutdown -c' to cancel.\"" }
  ]
}
```

It does not delay installs, and it does not delay the service restarts above. Ubuntu's default is no automatic reboot, so a new kernel waits until someone reboots. If you turn it on, pick a time next to your upgrade window, and remember that the reboot restarts Redis too, with the outage above plus the boot.

## Make the workers ride it out

Moving the timer chooses when the upgrade restart happens. Redis still restarts for other reasons: a reboot, a crash, a manual upgrade. The clients should treat it as normal:

- **With ioredis, keep the defaults that helped here.** `enableOfflineQueue: true` holds commands while the connection is down, and `enableReadyCheck: true` waits until Redis has loaded, so no command saw `LOADING`. The default `retryStrategy` reconnects after `min(times * 50, 2000)` ms.
- **Set `maxLoadingRetryTime` lower than 10 seconds**, for example 1000, so a bad loading estimate cannot hold your clients for 10 seconds after Redis is ready.
- **Keep `maxRetriesPerRequest: null` on BullMQ workers.** BullMQ's production guide says workers using ioredis need it, and a `Worker` sets it by default when BullMQ creates the connection; if you pass your own ioredis instance, set it yourself. For `Queue` instances (for example in an API that adds jobs) the same guide suggests `enableOfflineQueue: false`, so a call fails fast and your code decides what to do. Our lab used plain `GET` clients, not BullMQ workers.
- **A client without a ready check needs its own retry.** Retry `LOADING` and connection errors with a short backoff (50 to 100 ms, capped at a second or two). Keep jobs idempotent: a command that was in flight when Redis stopped may or may not have run.
- **Alert on the length of the outage, not on single errors.** A burst of `ECONNREFUSED` during a planned restart is expected. A connection that stays down longer than your longest measured restart, with margin, is not.

If Redis matters enough that even a planned restart is a problem, a replica and a failover setup is the real fix, and also a reason to compare options such as [Valkey vs Redis](/comparisons/valkey-vs-redis). We did not test either here.

## What we could not conclude

- **One host, one size.** All numbers come from a 1 vCPU, 512 MB droplet with a local SSD, Redis 7.0.15 and two dataset sizes, with the runs for each setup done one after another, not interleaved. We did not test whether the same order holds on other hosts or workloads.
- **The ioredis fix is not measured.** We measured the 12-second wait twice, and a loading estimate of 17 seconds in a separate test; the link between them comes from the ioredis code. We did not measure the `maxLoadingRetryTime` cap preventing it.
- **The clients ran on the same host as Redis.** Over a network, reconnects add round trips.
- **Our production numbers stay private.** The lab rebuilt the same package upgrade with our own test data. We did not time the production restart from its logs beyond "a few seconds".
- **We did not test** replicas, Sentinel, Valkey, Redis from Redis's own apt repository, or Debian.

## Summary

The checklist we use now:

- [ ] `apt-daily-upgrade.timer` has a drop-in with an empty `OnCalendar=` and your chosen time, checked with `systemctl list-timers`.
- [ ] The drop-in is in your provisioning, so new servers get it too.
- [ ] You know which of your services restart on upgrade: `grep -l 'deb-systemd-invoke $_dh_action' /var/lib/dpkg/info/*.postinst`.
- [ ] needrestart excludes, with `override_rc`, only the services you will restart yourself, and you have a plan for when.
- [ ] No security-critical package is in `Package-Blacklist`.
- [ ] Redis persistence is chosen on purpose: the final snapshot at shutdown was most of our outage.
- [ ] Clients retry through a restart, and ioredis has a `maxLoadingRetryTime` below 10 seconds.
- [ ] `Automatic-Reboot` is either off with a reminder, or on with a time you picked.

The update that restarted our Redis fixed real CVEs, and we want the next one too. We only changed when it arrives.
