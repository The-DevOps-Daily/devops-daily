---
title: 'Your App on One $6 Droplet, Done Properly (2027 Edition)'
excerpt: 'A copy-paste setup for a Node.js and Postgres app on the cheapest useful DigitalOcean droplet, then every claim tested: five reboots, kill -9 on each service, a memory spike with and without swap, and a restore onto a brand-new droplet. Two packaged services did not restart by themselves.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2026-12-09'
publishedAt: '2026-12-09T07:07:00Z'
updatedAt: '2026-12-09T08:00:00Z'
readingTime: '20 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
coverArt: blueprint
tags:
  - Linux
  - DigitalOcean
  - systemd
  - Caddy
  - PostgreSQL
  - Backups
  - Self-Hosting
---

Most "deploy your app to a VPS" guides stop when the page loads over HTTPS. That is the easy part. The hard part is the night the kernel update reboots the box, the morning the app crashes, and the day you need last night's backup. So we built the whole setup on the cheapest useful DigitalOcean droplet, and then tried to break it.

The short version: five reboots on each droplet came back by themselves in about half a minute, `kill -9` on any service healed in 2 to 8 seconds, a big job that the OOM killer stopped without swap finished with it, and a brand-new droplet was restored from the backup and verified in about six minutes. The two failures we found came from packaged defaults, not from our code: **neither Postgres nor Caddy restarts by itself after a crash** on Ubuntu 26.04. A three-line systemd drop-in fixes each.

This post gives you the setup as one script, explains each piece, and shows the numbers from every test, including the ones that went badly.

_Not sponsored: DigitalOcean did not pay for or review this post. The DigitalOcean sign-up links in it are referral links, explained under Prerequisites._

## TLDR

- Setup: Ubuntu 26.04 on a $6 droplet (1 vCPU, 1 GiB RAM, 25 GiB disk), a non-root user with SSH keys, a Cloud Firewall plus `ufw`, automatic security updates with a reboot window, a swap file, Postgres 18, the app under systemd with memory limits, Caddy for HTTPS, a capped journal, and nightly restic backups to Spaces.
- One script does the server side: `sudo ./deploy/setup.sh`, or paste the cloud-init file into the droplet's user data. The Cloud Firewall, the bucket and its key, the backup settings and the alerts are separate steps, all shown below.
- Five reboots on each droplet: the app answered over HTTPS again 26 to 34 seconds after `reboot`, with every service, timer, swap and the firewall back, and no manual step.
- `kill -9` on each service: the app and Caddy were back in about 2.5 seconds, Postgres in 6 to 8, but only after we added `Restart=on-failure` to Postgres and Caddy. Their packaged units stayed down.
- The $6 droplet served 200 requests per second at a p95 of 49 ms and hit its CPU limit at 400 with memory to spare. The $4 droplet ran short of memory at 400 and swapped heavily.
- Swap: under normal traffic the $6 droplet did no swap I/O at all. A 768 MiB job in the middle of traffic was OOM-killed every time without swap and finished every time with it, while the app stayed up with no failed requests either way.
- A brand-new droplet went from nothing to restored and verified in 6 minutes 7 seconds; the restore script itself (a 70 MiB database and 98 MiB of files, every row and file checked) took 11 seconds.
- Monthly cost: $6 for the droplet plus $5 for Spaces, so $11, as long as you stay inside the included transfer. The Cloud Firewall, metrics, alerts and one uptime check are free.

| Test                                         | $6 droplet (1 GiB)                     | $4 droplet (512 MiB)                   |
| -------------------------------------------- | -------------------------------------- | -------------------------------------- |
| Create to HTTPS, with the first-boot reboot  | 5 min 55 s                             | 4 min 42 s                             |
| Hardening checks                             | 33 of 33                               | 33 of 33                               |
| `reboot` to HTTPS 200, 5 runs                | 30.6 to 34.3 s                         | 26.0 to 26.5 s                         |
| `kill -9`: app / Caddy / Postgres back       | 2.4 to 2.6 / 2.4 to 2.5 / 6.0 to 6.2 s | 2.3 to 2.5 / 2.2 to 2.4 / 5.7 to 7.7 s |
| Caddy and Postgres with their packaged units | stay down                              | stay down                              |
| p95 at 200 requests/s                        | 49 ms                                  | 53 ms                                  |
| At 400 requests/s                            | CPU at 97%, p95 1.17 s                 | heavy swapping, 147 good responses/s   |
| Big job under load, no swap                  | job OOM-killed                         | job OOM-killed                         |
| Big job under load, with swap                | finished, no failed requests           | finished, no failed requests           |
| New droplet to restored and verified         | 6 min 7 s                              | not tested                             |
| Uptime check notices the app is down         | 117 s                                  | not tested                             |

## Prerequisites

- A DigitalOcean account. If you do not have one, this [sign-up link](https://m.do.co/c/2a9bba940f39) is a referral link: new accounts get DigitalOcean's standard [sign-up credit](https://docs.digitalocean.com/platform/teams/refer-others/), and if you later spend $25 there, DevOps Daily gets $25 in credit.
- An SSH key in your DigitalOcean account (Settings, Security).
- A domain is optional. Without one, the setup uses `<your-ip>.sslip.io`, a free wildcard DNS name that points at your IP, so Caddy can still get a real Let's Encrypt certificate.
- Basic Linux and SSH. If `systemctl` and `journalctl` are new to you, the [Linux system administration chapter](/guides/introduction-to-linux/10-system-administration) covers them.
- About 20 minutes.

## What we built

The app is small on purpose, but it has the parts that make a server hard to run: a database, files on disk, logs and a health check. It is a notes and file upload API in Node.js with Postgres. Everything sits on one droplet:

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "Internet", "icon": "globe", "tone": "slate" },
    { "label": "Cloud Firewall", "sub": "22 from your IP, 80/443", "icon": "shield", "tone": "red" },
    { "label": "Caddy :443", "sub": "Let's Encrypt", "icon": "lock", "tone": "green" },
    { "label": "app :3000", "sub": "127.0.0.1 only", "icon": "box", "tone": "blue" }
  ],
  "groups": [
    {
      "label": "$6 droplet",
      "sub": "Ubuntu 26.04, 1 vCPU, 1 GiB, swap file",
      "icon": "server",
      "tone": "blue",
      "nodes": [
        { "label": "Caddy", "sub": "HTTPS, restarts on crash", "icon": "lock", "tone": "green" },
        { "label": "Node.js app", "sub": "systemd, MemoryMax", "icon": "box", "tone": "blue" },
        { "label": "Postgres 18", "sub": "Unix socket only", "icon": "database", "tone": "violet" },
        { "label": "restic timer", "sub": "nightly, 03:15", "icon": "gear", "tone": "amber" }
      ]
    },
    {
      "label": "Spaces bucket",
      "sub": "encrypted restic repository",
      "icon": "cloud",
      "tone": "slate",
      "nodes": [
        { "label": "one snapshot per night", "sub": "dump + files + settings", "icon": "box", "tone": "slate" }
      ]
    }
  ]
}
```

Everything is in the companion repo, including the scripts that ran every test in this post:

```github
https://github.com/The-DevOps-Daily/one-server-done-right
```

## Step 1: Create the droplet

Pick the plan first. We checked DigitalOcean's [Droplet pricing page](https://www.digitalocean.com/pricing/droplets) and the API on 2 December 2026:

| Plan                        | vCPU | RAM     | Disk   | Transfer  | Price     |
| --------------------------- | ---- | ------- | ------ | --------- | --------- |
| Basic, `s-1vcpu-512mb-10gb` | 1    | 512 MiB | 10 GiB | 500 GiB   | $4/month  |
| Basic, `s-1vcpu-1gb`        | 1    | 1 GiB   | 25 GiB | 1,000 GiB | $6/month  |
| Basic, `s-1vcpu-2gb`        | 1    | 2 GiB   | 50 GiB | 2,000 GiB | $12/month |

We tested the $4 and the $6 plans side by side. The $6 plan is the one to pick; the load and swap sections show why.

[Create a droplet](https://m.do.co/c/2a9bba940f39) (referral link) with these settings:

1. **Image:** Ubuntu 26.04 LTS.
2. **Size:** Basic, Regular SSD, $6/month.
3. **Authentication:** SSH key. Do not create a root password.
4. **Monitoring:** tick it. It installs the free metrics agent, which gives you memory and disk graphs and alerts.
5. **Advanced options, user data:** paste [`deploy/cloud-init.yaml`](https://github.com/The-DevOps-Daily/one-server-done-right/blob/main/deploy/cloud-init.yaml) from the repo. It downloads the repo at the `v1.0.0` tag and runs the setup script on first boot. Read the script before you run it as root; that goes for any script from the internet.
6. Add a tag such as `web`.

Then create a **Cloud Firewall** (Networking, Firewalls) for that tag: SSH (22) from your IP only, HTTP (80) and HTTPS (443, TCP and UDP) from anywhere. Cloud Firewalls are [free](https://docs.digitalocean.com/products/networking/firewalls/details/pricing/) and drop traffic before it reaches the droplet. Keep port 80 open: Caddy answers Let's Encrypt's HTTP challenge there and redirects visitors to HTTPS. With `doctl`:

```bash
doctl compute firewall create --name web-fw --tag-names web \
  --inbound-rules "protocol:tcp,ports:22,address:$(curl -s https://api.ipify.org)/32 protocol:tcp,ports:80,address:0.0.0.0/0,address:::/0 protocol:tcp,ports:443,address:0.0.0.0/0,address:::/0 protocol:udp,ports:443,address:0.0.0.0/0,address:::/0" \
  --outbound-rules "protocol:tcp,ports:all,address:0.0.0.0/0,address:::/0 protocol:udp,ports:all,address:0.0.0.0/0,address:::/0 protocol:icmp,address:0.0.0.0/0,address:::/0"
```

:::warning
Do not put secrets in user data. Any process on the droplet can read it back from the metadata service at `169.254.169.254`. You copy the backup keys over SSH afterwards (shown below), and the setup blocks the app itself from reaching the metadata service.
:::

On our test droplets the whole first boot took under six minutes with no hands on the keyboard. The $6 droplet was `active` 37 seconds after the create call and served the app over HTTPS after 5 minutes 16 seconds. cloud-init then rebooted once to load the patched kernel (the script waits until `/var/run/reboot-required` is gone, which only a reboot clears), and the app was back at 5 minutes 55 seconds. The $4 droplet was ready after 4 minutes 42 seconds; with one droplet of each size, we would not read much into the difference.

If you prefer to run it by hand on an existing Ubuntu 26.04 server:

```bash
git clone https://github.com/The-DevOps-Daily/one-server-done-right
cd one-server-done-right
sudo DOMAIN=app.example.com ACME_EMAIL=you@example.com ./deploy/setup.sh
```

You can run the script again to re-apply the setup. It overwrites the files it manages and restarts services, so a change you make by hand to one of those files (the sudo rule, the Caddyfile) is replaced on the next run. Pass the same `DOMAIN` every time. On an existing server, check that you can log in as `deploy` in a second terminal before you close the first one: the script sets `AllowUsers deploy`.

## Step 2: What the setup script does

The script is about 220 lines of Bash. Here is each piece and why it is there. The unit and config excerpts below are shortened; the full files are in `deploy/files/`.

### Log in as a normal user, with keys only

The script creates a `deploy` user, copies your SSH key to it, and gives it `sudo`. Then it locks SSH down with a drop-in file:

```text
# /etc/ssh/sshd_config.d/10-onebox.conf
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers deploy
MaxAuthTries 3
```

The file name matters. sshd uses the **first** value it reads for most settings, and cloud images often put their own files in the same folder (cloud-init can write a `50-cloud-init.conf` that turns password login on). A name that sorts before them, such as `10-`, wins. Check what sshd actually uses with `sudo sshd -T`, not by reading the files.

The `deploy` user gets passwordless `sudo`. That is a trade-off: with key-only login there is no password to type, and scripts need `sudo` without a prompt. If you want an extra check before root actions, give `deploy` a password and remove `/etc/sudoers.d/90-deploy` (and that step from the script, or the next run puts it back). The [SSH hardening checklist](/checklists/ssh-hardening) goes further.

Do you need fail2ban? Not if the Cloud Firewall allows SSH only from your IP: nobody else reaches port 22. If your IP changes too often for that, keep port 22 open with key-only login, and fail2ban mostly cuts down log noise.

### Two firewalls

The Cloud Firewall is the first layer. `ufw` on the box is the second, for the day someone detaches the Cloud Firewall or you move the server:

```bash
ufw default deny incoming
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443        # TCP and UDP, so HTTP/3 works
ufw --force enable
```

The more important rule is what does not listen. Postgres has `listen_addresses = ''`, so it uses only its Unix socket. The app binds to `127.0.0.1:3000`. Only Caddy faces the internet.

### Optional: close port 22, or every port

If your IP changes often, or you do not want SSH on the internet at all, two free tools remove the open ports. We did not test them on the droplets in this post.

**Tailscale for SSH.** [Tailscale](https://tailscale.com/kb/1031/install-linux) puts the server and your laptop on a private network. It connects out, so the server needs no open inbound port. Keep OpenSSH and allow it only on the Tailscale interface:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
# In a second terminal, check this works first: ssh deploy@<the server's 100.x address>
sudo ufw allow in on tailscale0 to any port 22 proto tcp
sudo ufw delete allow OpenSSH
```

Then remove the SSH rule from the Cloud Firewall. Two things prevent a lockout: [turn off key expiry](https://tailscale.com/kb/1028/key-expiry) for the server in the Tailscale admin console (node keys expire after 180 days by default), and add Tailscale's package repository to the `unattended-upgrades` origins, like any third-party repo.

**Cloudflare Tunnel for the website.** [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) runs `cloudflared` on the server, which connects out to Cloudflare and sends your site's traffic down that connection. With it, you can close 80 and 443 too, and the server has no public ports at all. The costs: your domain's DNS must be on Cloudflare, Cloudflare ends TLS and sees the traffic, and your site is reachable only through Cloudflare. [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) can also put a login in front of admin pages. The [Tailscale vs Cloudflare Tunnel comparison](/comparisons/tailscale-vs-cloudflare-tunnel) covers which one fits which job.

### Automatic security updates, with a reboot window

Ubuntu 26.04 already installs security updates every day with `unattended-upgrades`. It does not reboot, so a patched kernel waits until you remember. It also only patches Ubuntu's own packages, so Node.js and Caddy from their own repos would never update. The script adds this:

```text
// /etc/apt/apt.conf.d/52unattended-onebox
Unattended-Upgrade::Origins-Pattern {
        "site=deb.nodesource.com";
        "site=dl.cloudsmith.io";
};
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-WithUsers "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
```

and moves the upgrade run from about 06:00 to 04:00 UTC plus up to 15 random minutes (a timer drop-in), so a needed reboot usually happens at 04:30 the same night. If an upgrade runs past 04:30, the reboot waits until 04:30 the next day, and package upgrades can restart services at other times too. The script sets the clock to UTC, so these times mean what they say. To check the policy, we faked "an update needs a reboot" and ran it:

```terminal
{
  "title": "unattended-upgrades reboot policy (15-reboot-policy.sh)",
  "prompt": "$",
  "steps": [
    {
      "comment": "pretend an update needs a reboot, then run the upgrader"
    },
    {
      "cmd": "sudo touch /var/run/reboot-required && sudo unattended-upgrade -v | tail -3",
      "output": "No packages found that can be upgraded unattended and no pending auto-removals\nFound /var/run/reboot-required, rebooting\nShutdown msg: b\"Reboot scheduled for Thu 2026-12-03 04:30:00 UTC, use 'shutdown -c' to cancel.\""
    },
    {
      "cmd": "cat /run/systemd/shutdown/scheduled",
      "output": "USEC=1796272200000000\nWARN_WALL=1\nMODE=reboot\nUID=0"
    },
    {
      "cmd": "sudo shutdown -c",
      "output": ""
    },
    {
      "comment": "the script then removes the marker it created"
    }
  ]
}
```

Why NodeSource and not Ubuntu's `nodejs`? Ubuntu 26.04 ships [Node.js 22](https://packages.ubuntu.com/resolute/nodejs) in `universe`, with `npm` as a separate package. NodeSource gives the current LTS (Node.js 26) with `npm` included, and adding its origin above keeps it patched. Caddy is the same story: Ubuntu has [2.6.2](https://packages.ubuntu.com/resolute/caddy), Caddy's own repo had 2.11.9 when we tested.

### Swap: a safety net, not more RAM

DigitalOcean droplets come with no swap. On a 1 GiB box that means one big job, such as a build, a large import or `npm install`, can make the kernel's OOM killer stop a process. The script adds a swap file. On a 1 GiB droplet it does the equivalent of:

```bash
fallocate -l 1912M /swapfile  # 2x the 956 MiB the kernel sees, at most 2048 MiB
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
sysctl vm.swappiness=10        # saved in /etc/sysctl.d/60-onebox.conf
sysctl vm.vfs_cache_pressure=50
```

The size and both values come from DigitalOcean's own [swap tutorial](https://www.digitalocean.com/community/tutorials/how-to-add-swap-space-on-ubuntu-22-04) (last checked by DigitalOcean on 4 May 2026, read by us on 2 December 2026): about twice the RAM for servers with 2 GB or less, and `swappiness=10` for "general Ubuntu servers, VPS hosts, Droplets". You may remember older advice. In 2020 the same tutorial said: "we do not recommend enabling swap on DigitalOcean or any other provider that utilizes SSD storage" ([archived copy](https://web.archive.org/web/20200107120136/https://www.digitalocean.com/community/tutorials/how-to-add-swap-space-on-ubuntu-18-04)). The current versions no longer say that; the [Ubuntu 20.04 version](https://www.digitalocean.com/community/tutorials/how-to-add-swap-space-on-ubuntu-20-04) says swap performance on SSD "is typically acceptable for this role".

The script computes the size from the RAM, does nothing if `/swapfile` is already on, and makes the file smaller if creating it would leave less than 3 GiB of disk free, which matters on the 10 GiB $4 plan. The swap section below shows what swap did and did not do in our tests.

### Postgres, sized for a small box

Postgres 18 comes from Ubuntu's `main` repository, so `unattended-upgrades` patches it. The script adds a small config:

```text
listen_addresses = ''          # Unix socket only
max_connections = 30
shared_buffers = 119MB         # RAM / 8
work_mem = 4MB
maintenance_work_mem = 32MB
effective_cache_size = 478MB   # RAM / 2
```

The app connects as the `app` role over the Unix socket with peer authentication. There is no database password, so there is no password to leak.

Then one more file, because of the first thing that failed in our tests:

```text
# /etc/systemd/system/postgresql@.service.d/10-onebox.conf
[Service]
Restart=on-failure
RestartSec=3
```

The packaged `postgresql@.service` has no `Restart=` line. We sent `kill -9` to the Postgres main process without this file, and Postgres stayed down: after 60 seconds `systemctl is-active` still said `failed`, and the app answered every health check with a 500. With the file, it came back every time.

### The app under systemd

```ini
[Unit]
Description=Notes API (Node.js)
Wants=postgresql.service
After=network-online.target postgresql.service
StartLimitIntervalSec=120
StartLimitBurst=10

[Service]
User=app
WorkingDirectory=/opt/app
EnvironmentFile=/etc/app/app.env
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=2

# Slow the app down at MemoryHigh, kill it at MemoryMax.
MemoryHigh=283M
MemoryMax=334M
TasksMax=128
LimitNOFILE=8192

# /var/lib/app, created and owned by systemd for the app user.
StateDirectory=app
NoNewPrivileges=true
# The filesystem is read-only for the app, except StateDirectory and a private /tmp.
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
# No access to the droplet metadata service.
IPAddressDeny=169.254.169.254

[Install]
WantedBy=multi-user.target
```

A few lines worth explaining:

- **`Restart=on-failure` with `RestartSec=2`** brings the app back after a crash. `StartLimitBurst=10` stops a crash loop after 10 tries in 2 minutes, so a broken deploy fails loudly instead of restarting forever.
- **`MemoryMax`** is 35% of RAM. If the app leaks memory, the kernel kills the app inside its own limit and systemd restarts it. That keeps a leak from eating the memory Postgres needs; it does not reserve memory for Postgres or limit other processes. (We did not test a leak.)
- **The code is owned by root** in `/opt/app`. The app can write to `/var/lib/app` and its own private `/tmp`, nothing else. A bug in the app cannot rewrite the app.
- **Postgres may start after the app on boot.** `After=` orders the start, but Postgres can still need a second before it accepts connections. The app retries the database up to 30 times, one second apart, instead of crashing on the first try.

The API needs a bearer token for everything under `/api/` (the script generates one into `/etc/app/app.env`). Uploads are limited to 5 MiB each and 1 GiB in total (counted over stored files, not the whole disk), at most four at once, and the total is checked inside a database transaction with a lock. A public demo app on the internet must not become a free file host. We tested the lock by removing it: two uploads at the same time both got in, past the quota, in 2 of 5 test runs. With the lock, the test passed in all 3 runs, and it runs in CI.

### HTTPS with Caddy

```text
app.example.com {
	encode zstd gzip
	request_body {
		max_size 6MB
	}
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		-Server
	}
	reverse_proxy 127.0.0.1:3000
}
```

That is the whole config. Caddy gets the certificate, renews it, and redirects HTTP to HTTPS. If you are used to nginx and Certbot, the [nginx vs Traefik comparison](/comparisons/nginx-vs-traefik) covers the trade-offs of the other popular proxies.

And the second thing that failed: the `caddy.service` from Caddy's own package also has no `Restart=` line. After `kill -9`, Caddy stayed `failed`, and the site was down while the app behind it was healthy. The fix is the same three-line drop-in.

### Logs

journald keeps the logs. Ubuntu already stores them on disk; the script caps them:

```text
# /etc/systemd/journald.conf.d/10-onebox.conf
[Journal]
Storage=persistent
SystemMaxUse=300M
SystemKeepFree=1G
MaxRetentionSec=30day
```

The app writes one JSON line per event to stdout, so `journalctl -u app -o cat | jq` works. After each reboot in our tests, `journalctl -b -1` still showed the previous boot.

### Backups that you can restore

The backup job runs every night at 03:15 (plus up to 20 random minutes) from a systemd timer with `Persistent=true`, so a server that was off at 03:15 runs it at the next boot. It uses [restic](https://restic.net/) to an S3-compatible bucket. restic encrypts, deduplicates and prunes in one tool.

Each run makes **one** snapshot that holds the Postgres dump, a manifest, the uploaded files and the app settings. One snapshot per run means a restore can never pair tonight's database with last week's files. The files and the database are not frozen at the same instant, though. That is fine for this app because uploaded files are never changed or deleted (each is named by its sha256), and the file is written before its database row. An app that edits files in place needs a filesystem snapshot or a pause instead. The manifest records the row counts and a checksum of every row, taken inside the same database snapshot as `pg_dump`:

```bash
# Simplified from deploy/files/onebox-backup: not runnable on its own.
# On the server, run: sudo onebox-backup
coproc PSQL { runuser -u app -- psql -X -q -tA -v ON_ERROR_STOP=1 -d app; }
echo "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();" >&"${PSQL[1]}"
read -r snapshot <&"${PSQL[0]}"
cat /usr/local/lib/onebox/manifest.sql >&"${PSQL[1]}"     # counts + checksums
read -r manifest <&"${PSQL[0]}"
runuser -u app -- pg_dump --snapshot="$snapshot" --format=custom app > "$STAGE/app.dump"
echo "COMMIT;" >&"${PSQL[1]}"
jq -e . <<<"$manifest" > "$STAGE/manifest.json"

restic backup --tag onebox "$STAGE/app.dump" "$STAGE/manifest.json" \
  /var/lib/app/uploads /etc/app/app.env
restic forget --tag onebox --prune --keep-daily 7 --keep-weekly 4 --keep-monthly 6
```

Three details that are easy to get wrong:

- **The dump and the manifest come from the same snapshot.** Without `--snapshot`, a row committed between the two would make a good backup look broken.
- **Nothing runs as the Postgres superuser.** The dump and the checks run as the `app` role. Running them as `postgres` on tables the app controls lets a compromised app plant a function that runs with superuser rights.
- **The restic password must live somewhere other than this server.** If the server is gone and so is the password, the backups are noise.

For the bucket, create a Spaces access key limited to that one bucket (Spaces Keys, limited access), not a full-access key. Spaces costs [$5 per month](https://docs.digitalocean.com/products/spaces/details/pricing/) for 250 GiB, prorated by the hour. Any S3-compatible storage works with restic; we tested only Spaces. Spaces is in the same company as your droplet, so for real off-site copies use a second provider as well.

Fill in `backup.env` from [`deploy/backup.env.example`](https://github.com/The-DevOps-Daily/one-server-done-right/blob/main/deploy/backup.env.example) on your own machine (bucket URL, the bucket-limited key, and a long random restic password), then copy it over SSH, straight into a new root-only file (the `rm` matters on a rerun: `umask` only applies to new files):

```bash
chmod 600 backup.env
ssh deploy@<ip> 'sudo sh -c "umask 077; rm -f /etc/app/backup.env; cat > /etc/app/backup.env" && sudo systemctl enable --now onebox-backup.timer' < backup.env
```

`onebox-restore` does the reverse, and it does not touch live data until the backup is checked: it restores the snapshot into a staging directory, checks every file against its sha256 name, loads the dump into a new database, compares row counts and checksums with the manifest, and only then swaps the database and the files. The old database and files stay until you delete them; the app settings file is replaced with the backed-up one. If a step fails after the swap starts, you finish it by hand: there is no automatic rollback.

### Alerts

Two free things, both from DigitalOcean:

- **An Uptime check** on `https://your-domain/healthz`, with an alert to email or Slack. DigitalOcean credits [one check per month](https://docs.digitalocean.com/products/uptime/details/pricing/); more cost $1 per check per month.
- **Resource alerts** from the metrics agent, for example memory above 90% or disk above 80% for 5 minutes. They are [free](https://docs.digitalocean.com/products/monitoring/details/pricing/).

`/healthz` checks more than "the process is running": it runs `SELECT 1`, checks the upload directory's permissions, and fails when less than 200 MiB of disk is free. It does not write a file or a row, so it is a cheap early warning, not a full end-to-end test.

## Step 3: Prove it

A setup you have not tested is a list of hopes. These are the tests we ran, with the scripts in the repo's `scripts/` folder. Every number below comes from a JSON file in `results/`, recorded on fresh droplets in `fra1` built from the same server-side commit (`ff2f135`, saved in `/etc/onebox-version` on each server). A small load droplet (2 vCPU, 4 GiB) in the same region generated traffic with [k6](https://k6.io/).

### The hardening checks

`scripts/20-checks.sh` checks 33 things from three places: from our machine (root login, password login), from another droplet that is not on the SSH allowlist (which ports answer), and on the server (sshd, ufw, swap, restart policies, the backup timer). All 33 passed on both droplets. Some of the more useful ones:

```terminal
{
  "title": "20-checks.sh onebox-1gb (11 of 33 lines)",
  "prompt": "$",
  "steps": [
    {
      "cmd": "./scripts/20-checks.sh onebox-1gb",
      "output": "PASS  root login over SSH: denied\nPASS  password login offered: no (publickey only)\nPASS  port 22 from another droplet: closed\nPASS  port 5432 from another droplet: closed\nPASS  API without a token (from another droplet): 401\nPASS  listening on public interfaces: 22 80 443\nPASS  postgres restart policy: on-failure\nPASS  caddy restart policy: on-failure\nPASS  app can reach metadata service: no (IPAddressDeny=169.254.169.254/32)\nPASS  metadata service without the deny rule: 200\nPASS  unattended-upgrades allows nodesource+caddy: yes"
    }
  ]
}
```

### Reboot test

`scripts/50-reboot.sh` runs `sudo systemctl reboot` five times on each droplet. From our machine it probes `https://<host>/healthz` in a loop (a 0.25 s pause between probes, each probe gives up after 2 s) and records when the app answered again. The times include SSH and network overhead. After each boot it checks that the boot ID changed, no unit failed, the app, Caddy, Postgres, SSH, `ufw`, `unattended-upgrades` and the metrics agent are active, both timers are active, swap is on, and `journalctl -b -1` still has the previous boot.

| Droplet      | Reboot command to HTTPS 200, 5 runs | Median | Everything else back |
| ------------ | ----------------------------------- | ------ | -------------------- |
| $6 (1 GiB)   | 30.6 to 34.3 s                      | 32.6 s | 5 of 5               |
| $4 (512 MiB) | 26.0 to 26.5 s                      | 26.2 s | 5 of 5               |

On the $6 droplet, the kernel and initrd took about 6 seconds and userspace another 16 to 18 (`systemd-analyze`). The app logged `listening` 22.5 to 24.0 seconds after the kernel started. The rest is shutdown, the restart of the VM and our probe loop. We did not expect the cheaper droplet to boot faster; it ran on a different host, and with one droplet of each size we cannot say whether that is the plan or the host.

So an automatic security reboot at 04:30 costs about half a minute of downtime. If that is too much, you need a second server, not a better config.

### Kill test

`scripts/55-kill.sh` sends `kill -9` to the main process of each service five times on each droplet. It counts the app and Postgres as back only when systemd runs a new main process and `/healthz` on the app's local port answers; for Caddy it times HTTPS through Caddy on the droplet itself:

| Service       | $6 droplet, 5 runs | $4 droplet, 5 runs | Packaged unit, without our drop-in                 |
| ------------- | ------------------ | ------------------ | -------------------------------------------------- |
| app (Node.js) | 2.4 to 2.6 s       | 2.3 to 2.5 s       | (our own unit)                                     |
| Caddy         | 2.4 to 2.5 s       | 2.2 to 2.4 s       | still `failed` after 30 s                          |
| Postgres      | 6.0 to 6.2 s       | 5.7 to 7.7 s       | still `failed` after 60 s, `/healthz` returned 500 |

Most of each number is the `RestartSec` delay we set (2 seconds for the app and Caddy, 3 for Postgres). That delay is on purpose: a service that crashes on start should not restart in a tight loop and eat the only CPU. Postgres also runs crash recovery before it accepts connections, and the app's connection pool has to notice that its old connections are dead.

The right-hand column is the important one. Ubuntu's `postgresql@.service` (PostgreSQL 18.6 from Ubuntu 26.04) and the `caddy.service` from Caddy's repo (2.11.9; the [unit in Caddy's dist repo](https://github.com/caddyserver/dist/blob/master/init/caddy.service) has no `Restart=` either) both leave `Restart=` at its default, `no`. We tested SIGKILL of each main process; an OOM kill of that process does the same, and it stays down until a person notices. Check every service you depend on:

```bash
systemctl show postgresql@18-main caddy app -p Id -p Restart
```

### How much traffic the $6 box takes

`scripts/40-load.sh` runs k6 from the load droplet against the app over HTTPS, at a fixed arrival rate: 25, 50, 100, 200 and 400 requests per second, one minute each. The mix is 70% "list the newest 20 notes", 15% "get one note by ID", 10% "create a note" and 5% "download a file" (20 KiB to 1 MiB). The database held 200,000 notes and 200 files (a 67 MiB database and 98 MiB of files). A sampler on the droplet recorded memory, swap and CPU every second.

```chart
{
  "type": "line",
  "title": "p95 latency by request rate, swap on",
  "unit": "ms",
  "caption": "k6 p95 of all requests, one minute per step, swap on. Recorded 2 December 2026 in fra1. Source: results/load-*/k6-*.json in the repo.",
  "x": ["25", "50", "100", "200", "400"],
  "series": [
    { "name": "$6 (1 GiB)", "data": [13.3, 10.6, 14.1, 49.3, 1171.1], "color": "#0080ff" },
    { "name": "$4 (512 MiB)", "data": [16.1, 12.6, 16.3, 52.5, 9116.1], "color": "#f59e0b" }
  ]
}
```

| Droplet | Target req/s | Completed req/s | Not started | p50    | p95    | p99    | Failed | Lowest MemAvailable | CPU busy |
| ------- | ------------ | --------------- | ----------- | ------ | ------ | ------ | ------ | ------------------- | -------- |
| $6      | 100          | 100             | 0           | 3.7 ms | 14 ms  | 34 ms  | 0%     | 626 MiB             | 40%      |
| $6      | 200          | 200             | 0           | 4.4 ms | 49 ms  | 228 ms | 0%     | 589 MiB             | 68%      |
| $6      | 400          | 393             | 386         | 95 ms  | 1.17 s | 1.50 s | 0%     | 508 MiB             | 97%      |
| $4      | 100          | 100             | 0           | 4.2 ms | 16 ms  | 40 ms  | 0%     | 201 MiB             | 39%      |
| $4      | 200          | 200             | 0           | 4.6 ms | 53 ms  | 201 ms | 0%     | 170 MiB             | 61%      |
| $4      | 400          | 160             | 9,733       | 3.0 s  | 9.1 s  | 40.6 s | 7.7%   | 101 MiB             | 71%      |

"Completed" counts every request that finished, successfully or not (a timeout counts too); "not started" is k6's count of scheduled requests it could not start because all its virtual users were still busy. CPU busy is everything except idle and I/O wait, so it includes time the hypervisor gave to other tenants (steal).

What this says:

- **On the $6 droplet, the CPU ran out first.** At 400 requests per second the single vCPU was 97% busy, the median went from 4 ms to 95 ms and 386 requests never started, but 508 MiB of memory was still available and there was no swap I/O. TLS, JSON and Postgres all share one core.
- **On the $4 droplet, memory ran out first.** At 400 requests per second it completed 160 requests per second, 7.7% of them failed (147 good responses per second), 9,733 never started, and the p99 was 40 seconds, while the CPU was only 71% busy. It had pushed 386 MiB into swap and taken 206,215 major page faults over the 91-second step: it spent much of its time waiting for pages to come back from disk.
- **Up to 200 requests per second, both plans were fine** in our runs: no failures, nothing dropped, p95 around 50 ms.

Two warnings about these numbers. First, Basic droplets share their CPU with other customers, and our runs varied. On an earlier $6 droplet, built from an older commit of the repo (results kept in `results/earlier-revisions/`), the 200 requests per second step held with a p95 of 58 ms. Nine minutes later, after we re-ran the setup script to add the Caddy fix (which restarted the services), the same step fell over: a p95 of 5.9 seconds. We did not find out why. Plan for 100 requests per second on the $6 plan and treat 200 as the edge. Second, 5% of this mix is file downloads, so at 200 requests per second the box sent about 5.7 MiB per second. Kept up all day, that is far more than the 1,000 GiB of transfer included per month; overage is $0.01 per GiB. Your traffic mix decides the bandwidth bill as much as the request rate does.

### Swap: with and without

We ran two experiments for swap: the same step load with swap on and off, and a memory spike in the middle of steady traffic.

**Under normal load, the $6 droplet did no swap I/O.** With swap on, 0.4 MiB sat in swap from before the test and nothing moved in or out at any step. Up to 200 requests per second, the swap-off run looked the same. At 400 it was slower (p95 2.3 s against 1.2 s). With no swap activity in either run, swap does not explain that difference; we did not find out what does.

**On the $4 droplet, swap is already part of the memory.** It had 98 MiB in swap while idle. During the 400 requests per second step it pushed 386 MiB into swap, and right after that run, our two attempts at `sudo swapoff -a` were both OOM-killed. They worked only after we restarted Caddy and the app. With swap off (after those restarts), the 400 step completed 7 good requests in total; with swap on (from the earlier, fuller state) it served 147 good requests per second. At 200, the p99 was 4.3 seconds without swap and 201 ms with it. The two runs started from different memory states, so read this as "the 512 MiB box under overload leans on swap", not as a clean measurement of swap's effect.

**The spike test** is the one that matters for most people. `scripts/45-spike.sh` sends 50 requests per second for 150 seconds. After 30 seconds it starts a job that allocates 768 MiB on the $6 droplet (384 MiB on the $4), touches every page, then touches all of it again three times, 10 seconds apart. That is roughly the memory shape of a build, `npm install` or a big import. Twice with swap and twice without, on each droplet. To compare like with like, the p95 column covers the same 90 seconds after the job started in every run:

| Droplet | Swap | The job                          | App p95, 90 s after job start | Slowest request in those 90 s | Failed requests | Not started (whole run) |
| ------- | ---- | -------------------------------- | ----------------------------- | ----------------------------- | --------------- | ----------------------- |
| $6      | off  | OOM-killed within 3 s (exit 137) | 17 to 18 ms                   | 1.3 to 1.6 s                  | 0               | 4 to 13                 |
| $6      | on   | finished in 82 to 83 s           | 58 to 62 ms                   | 1.2 to 2.0 s                  | 0               | 0 to 13                 |
| $4      | off  | OOM-killed within 2 s (exit 137) | 11 to 13 ms                   | 612 to 657 ms                 | 0               | 0                       |
| $4      | on   | finished in 49 to 53 s           | 33 to 302 ms                  | 3.2 to 4.0 s                  | 0               | 50 to 70                |

```chart
{
  "type": "line",
  "title": "App p95 every 5 seconds on the $6 droplet, 768 MiB job at second 30",
  "unit": "ms",
  "caption": "Run 1 of each. p95 of requests grouped by start time in 5-second buckets, 50 requests/s target. Swap off: the job was OOM-killed at once. Swap on: the job ran for 82.7 s. Source: results/spike-onebox-1gb-swap-*-1/ in the repo.",
  "x": [
    "0",
    "5",
    "10",
    "15",
    "20",
    "25",
    "30",
    "35",
    "40",
    "45",
    "50",
    "55",
    "60",
    "65",
    "70",
    "75",
    "80",
    "85",
    "90",
    "95",
    "100",
    "105",
    "110",
    "115",
    "120",
    "125",
    "130",
    "135",
    "140",
    "145"
  ],
  "series": [
    {
      "name": "swap off",
      "data": [
        27.5,
        32.7,
        49.5,
        16.1,
        17.5,
        15.2,
        1429.0,
        16.4,
        12.5,
        8.3,
        10.9,
        10.0,
        12.9,
        19.9,
        19.1,
        15.6,
        17.1,
        14.2,
        16.7,
        11.9,
        9.9,
        16.0,
        11.1,
        10.8,
        13.7,
        22.7,
        17.2,
        15.0,
        11.7,
        12.2
      ],
      "color": "#ef4444"
    },
    {
      "name": "swap on",
      "data": [
        24.5,
        14.7,
        20.2,
        21.6,
        20.4,
        16.0,
        1499.2,
        657.9,
        13.2,
        48.0,
        41.6,
        20.9,
        37.1,
        16.6,
        17.0,
        43.6,
        61.3,
        24.7,
        17.5,
        83.4,
        22.9,
        31.7,
        24.2,
        11.8,
        12.5,
        12.0,
        20.8,
        22.3,
        19.7,
        15.0
      ],
      "color": "#10b981"
    }
  ]
}
```

What we take from it:

1. **Without swap, the job died and the site barely noticed.** In all four runs the kernel log names the job as the OOM killer's victim (in one run Node's allocation is what triggered the OOM killer, but the job was the process it killed). App, Caddy and Postgres restart counts stayed at zero. The kernel chooses the victim by a badness score that is mostly memory size; here the job was by far the largest process. That is good for the site and bad for your deploy: the build you were running just died with exit code 137.
2. **With swap, the job finished and the app stayed up, but slower.** On the $6 droplet the p95 over those 90 seconds went from about 18 ms to about 60 ms, swap use peaked at about 895 MiB, and there were 90,000 to 94,000 major page faults while the job ran. On the $4 droplet one run stayed under 35 ms and the other reached 302 ms.
3. **Both cases had a short stall when the job started.** Requests that started while the job allocated its memory took up to 1.6 seconds without swap and 2.0 seconds with it on the $6 droplet (up to 4.0 seconds on the $4 with swap). That is the spike at second 30 in the chart.

So keep the swap file on a small droplet. It turns an occasional memory spike from "the job got killed" into "things got slower for a minute". Then watch for swap activity, not swap size: pages that sit in swap are harmless, but steady swap-in and swap-out (`vmstat 1`, the `si` and `so` columns) under normal traffic means the box is too small.

### Restore onto a new droplet

First the backup itself. `scripts/60-backup.sh` starts the same systemd unit the timer runs. With a 70 MiB database (209,022 notes after the load tests) and 98 MiB of files, the first backup took **13.1 seconds**, and restic reported 102 MiB of data in the repository. restic deduplicates, so later runs upload only new chunks; we measured only the first run.

Then the drill: `scripts/65-restore.sh` creates a **new** $6 droplet from the same cloud-init file, streams `backup.env` over SSH, runs `onebox-restore` for the latest snapshot of the old server, and then checks from outside: `/healthz` over HTTPS and an authenticated API call that must return at least one note (the row-by-row check is the manifest comparison inside the restore). The clock stops after those checks.

```terminal
{
  "title": "onebox-restore on a brand-new droplet",
  "prompt": "$",
  "steps": [
    {
      "cmd": "sudo RESTORE_HOST=onebox-1gb onebox-restore",
      "output": "1. restore snapshot latest of host onebox-1gb to /var/lib/onebox-restore\n   manifest: {\"notes\":209022,\"notes_md5\":\"fb529aa8b409bfa06f968b1eccdb4937\",\"files\":200,\"files_md5\":\"d209cb5b7f08415e1536630df97cacfc\",\"file_bytes\":102551555}\n   done at 2.4 s\n2. check uploaded files\n   200 files, 0 with a wrong checksum\n3. load the dump into app_restore and compare with the manifest\nNOTICE:  database \"app_restore\" does not exist, skipping\n   ok   notes=209022\n   ok   notes_md5=fb529aa8b409bfa06f968b1eccdb4937\n   ok   files=200\n   ok   files_md5=d209cb5b7f08415e1536630df97cacfc\n   ok   file_bytes=102551555\n   files referenced by the database but missing: 0\n   done at 9.5 s\n4. swap in the restored data (the old data is kept)\ncurl: (7) Failed to connect to 127.0.0.1 port 3000 after 0 ms: Could not connect to server\nrestore finished in 11.0 s\nold data kept as database app_before_restore_20261202092759 and /var/lib/app/uploads.before-restore-20261202092759 (delete them when you are happy)"
    }
  ]
}
```

The `curl: (7)` line is the restore script's first health probe, a moment before the app was listening; the next probe passed.

| Stage                                                   | Time          |
| ------------------------------------------------------- | ------------- |
| Create the droplet, cloud-init setup, first-boot reboot | 5 min 51 s    |
| Restore script (11.0 s) plus the outside checks         | 13.2 s        |
| **New, empty droplet to restored and verified**         | **6 min 7 s** |

The restore is the fast part. On a real bad day, the slow parts are the ones we did not time: noticing, deciding to rebuild instead of debugging, and pointing DNS at the new IP. Write those steps down now. The restore drill is also the only test that proves the restic password you stored "somewhere safe" is the right one.

### Does the uptime check notice?

`scripts/70-uptime.sh` creates a DigitalOcean Uptime check on `/healthz` from two regions, waits until it reports `UP`, runs `sudo systemctl stop app`, and polls the check's state through the API every 10 seconds:

| Event                                  | Time                |
| -------------------------------------- | ------------------- |
| New check reports `UP`                 | 64 s after creation |
| App stopped, all regions report `DOWN` | 117 s later         |
| App started, check reports `UP`        | 53 s later          |

So expect about two minutes between "the app is down" and "the check knows". The alert adds its own wait on top: it fires only when the check stays down for its period, and 2 minutes is the shortest period `doctl` accepts. Setting up both from the command line:

```bash
doctl monitoring uptime create app-health --target https://app.example.com/healthz --regions us_east,eu_west
doctl monitoring uptime alert create <check-id> --name app-down --type down --period 2m --emails you@example.com
```

We measured the check's state through the API, not the email arriving in an inbox, so the delivery time of the alert email is not in these numbers.

Two minutes is fine for a side project. If it is not fine for yours, that is another sign you have outgrown one server.

## What it costs per month

Prices from DigitalOcean's pricing pages, checked on 2 December 2026:

| Item                                                                         | Per month                                |
| ---------------------------------------------------------------------------- | ---------------------------------------- |
| Droplet, Basic `s-1vcpu-1gb` (1 vCPU, 1 GiB, 25 GiB SSD, 1,000 GiB transfer) | $6.00                                    |
| Spaces, for the backups (250 GiB storage and 1 TiB transfer included)        | $5.00                                    |
| Cloud Firewall                                                               | free                                     |
| Metrics agent and resource alerts                                            | free                                     |
| Uptime check                                                                 | first one credited, then $1.00 per check |
| **Total**                                                                    | **$11.00**                               |

Two notes. First, if you already pay for Spaces, the backups add nothing until you pass 250 GiB, so the box costs $6. Second, DigitalOcean's own droplet Backups are an option too: the Basic plans cost [20% of the droplet price for weekly or 30% for daily](https://docs.digitalocean.com/products/backups/details/pricing/), so $1.20 or $1.80 here. Those are whole-disk images, good for putting the whole server back in one step. They are a different tool from the database dump: the image is taken while Postgres runs (it recovers like after a power cut), you restore the whole disk rather than one database, and you can only restore it on DigitalOcean. The restic backup in Spaces can be restored anywhere, but it still lives with the same provider and account as the server, so a copy at a second provider protects you from more.

The $4 plan saves $2 a month. The load and swap sections above show what you give up for it.

Third, $11 assumes you stay inside the transfer that comes with the droplet (1,000 GiB a month on the $6 plan). Outbound transfer beyond it is [$0.01 per GiB](https://docs.digitalocean.com/platform/billing/bandwidth/).

Running every test in this post cost between 11 and 19 cents in droplet, Spaces and Uptime time, by our worksheet in the repo (`results/cost-2026-12-02.md`). All droplets were tagged, firewalled to our IP for SSH, and deleted at the end; `results/cleanup-2026-12-02.txt` has the check.

## Honest limits

One server is one point of failure. Everything above makes the single box recover from the failures it can recover from by itself: a crash, a reboot, a memory spike. It does nothing for the failures it cannot: the droplet's host dies, the region has an outage, or you delete the wrong thing. Your recovery time is then the restore drill time (6 minutes for us), plus DNS, plus the time it takes you to notice and start.

Some other limits we hit or know about:

- **Swap is a safety net, not RAM.** If the box keeps swapping in and out under normal traffic, resize it. Resizing a droplet to more RAM and CPU takes a reboot and a few minutes.
- **One vCPU is shared.** Basic droplets use shared CPU, so the same test can give different numbers on different days. On one earlier droplet, the 200 requests per second step had a p95 of 58 ms in one run and 5.9 seconds nine minutes later.
- **Deploys restart the app.** With one process, a deploy means some seconds of 502s; we did not measure a deploy. Two app instances behind Caddy, restarted one at a time, avoid that, at the cost of more memory.
- **Backups lose about a day.** A nightly dump means you can lose a day of writes, more if a backup fails and nobody notices. Set `HC_PING_URL` to a dead man's switch, or alert on the age of the newest snapshot. If a day is too much, you want WAL archiving and point-in-time recovery, which is where a managed database starts to make sense.

When should you move off one box? When you need any of these: failover without your hands on the keyboard, point-in-time recovery, zero-downtime deploys, or more than one region. A managed Postgres database removes the backup and patching work for the data, and App Platform removes the server. Both cost more per month and less per hour of your time. Our [Heroku vs self-hosting cost analysis](/posts/heroku-vs-self-hosting-cost-analysis) puts numbers on that trade, the [Heroku to DigitalOcean migration post](/posts/migrating-from-heroku-to-digitalocean) covers moving an app across, and if you want a dashboard on top of your own droplet, [Coolify](/posts/coolify-self-hosted-paas-digitalocean) is the self-hosted PaaS route. To compare DigitalOcean with the other cheap-VPS option, see [DigitalOcean vs AWS Lightsail](/comparisons/digitalocean-vs-aws-lightsail).

## What we could not conclude

- **A safe request rate.** We ran each load step once per droplet on the final build. With shared CPUs, and a p95 at 200 requests per second that went from 58 ms to 5.9 seconds on an earlier droplet, "100 is safe, 200 is the edge" is a rule of thumb, not a measured limit.
- **Whether the $4 plan boots faster.** It did in our runs (26 seconds against 32), but with one droplet of each size, on different hosts, that could be the host.
- **Swap on vs off on the $4 droplet under load, as a clean pair.** Before its swap-off run we had to restart Caddy and the app, because `swapoff` itself was OOM-killed twice right after the swap-on run. So the two runs started from different memory states.
- **A real kernel update reboot.** We faked "a reboot is required" to test the policy. We did not wait for Ubuntu to ship a kernel and watch the 04:30 reboot happen by itself.
- **Alert delivery, certificate renewal and a full disk.** We timed the uptime check's state, not an email arriving. Caddy renews certificates weeks before they expire, which a one-day test cannot show. We did not fill the disk to see `/healthz` turn red.
- **Backups over time.** We restored one snapshot. We did not test weeks of `forget --prune`, a damaged repository, or restoring from a second provider.

## The checklist

The repo has a full [CHECKLIST.md](https://github.com/The-DevOps-Daily/one-server-done-right/blob/main/CHECKLIST.md) with a command for each line. The short version:

- [ ] Cloud Firewall: SSH from your IP, 80 and 443 from anywhere (or SSH only over Tailscale)
- [ ] A `deploy` user with your key; root login and passwords off (`sudo sshd -T`)
- [ ] `ufw` active; only Caddy and SSH listen on public interfaces (`sudo ss -tln`)
- [ ] `unattended-upgrades` covers your third-party repos and reboots in a window
- [ ] A swap file with `vm.swappiness=10`
- [ ] `Restart=on-failure` on the app, Postgres **and** Caddy
- [ ] `MemoryMax` on the app
- [ ] journald persistent and capped
- [ ] Nightly backups of the database and files, one snapshot per run
- [ ] The restic password stored off the server
- [ ] An uptime check and memory/disk alerts
- [ ] Reboot test, kill test and restore test done, and done again after big changes

## Summary

A $6 droplet can run a real app properly, but "properly" means testing it, not just setting it up. In our tests the setup came back from ten reboots and from `kill -9` on every service, and its backup restored onto a brand-new droplet. The two failures we found were packaged defaults that a three-line drop-in fixes. Run the same tests on your own box: the [linux server security exercise](/exercises/linux-server-security) is a good warm-up, and the scripts in the repo do the rest.
