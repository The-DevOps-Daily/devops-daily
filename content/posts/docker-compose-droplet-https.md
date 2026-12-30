---
title: 'Deploy Docker Compose to a DigitalOcean Droplet With HTTPS'
excerpt: 'Run a Docker Compose app on one DigitalOcean Droplet with Caddy for automatic HTTPS, a Cloud Firewall that Docker cannot bypass, and the ufw route rules that the current Docker 1-Click image needs before ports 80 and 443 open. Every command and price is checked against the DigitalOcean docs.'
category:
  name: 'Docker'
  slug: 'docker'
date: '2027-01-15'
publishedAt: '2027-01-15T15:00:00Z'
updatedAt: '2027-01-15T15:00:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Docker
  - Docker Compose
  - DigitalOcean
  - Caddy
  - HTTPS
  - Cloud
---

If your app already runs with `docker compose up` on your laptop, the shortest path to production is often one Droplet running the same Compose file, with Caddy in front for HTTPS. You get a real server with a public IP address, certificates that renew themselves, and a deploy that is a tag change and one command.

This post sets that up on DigitalOcean from start to finish: a Cloud Firewall, the Droplet, DNS, the server, the Compose file, Caddy, deploys, rollbacks and backups. It also covers a change that catches people right now. On 14 December 2026, DigitalOcean changed the Docker 1-Click image's build scripts so that ufw filters published container ports. On a Droplet built from that image, Caddy starts, but nobody on the internet can reach ports 80 and 443 until you add `ufw route` rules for them.

Our opinion: for one app with a database and modest traffic, this setup is easier to run and debug than Kubernetes or a PaaS, and it costs $14.40 a month with weekly backups. We did not create a Droplet for this post. Commands come from the DigitalOcean, Docker and Caddy documentation and the 1-Click build scripts, all read on 30 December 2026; we checked the Compose file and the Caddyfile with `docker compose config` and `caddy validate`.

## What it costs

A 2 GiB Droplet is enough for a typical web app, Postgres and Caddy. The prices below come from `doctl compute size list` and the DigitalOcean pricing docs on 30 December 2026.

| Item                                                                                                       | Monthly price          |
| ---------------------------------------------------------------------------------------------------------- | ---------------------- |
| Droplet `s-1vcpu-2gb` (1 vCPU, 2 GiB RAM, 50 GiB disk, 2,000 GiB outbound transfer)                        | $12.00                 |
| [Weekly Droplet backups](https://docs.digitalocean.com/products/backups/details/pricing/) (Basic plan)     | $2.40 (20% of $12)     |
| [Cloud Firewall](https://docs.digitalocean.com/products/networking/firewalls/details/pricing/)             | $0                     |
| [DigitalOcean DNS](https://docs.digitalocean.com/products/networking/dns/details/pricing/)                 | $0                     |
| [Reserved IPv4](https://docs.digitalocean.com/products/networking/reserved-ips/details/pricing/), assigned | $0 ($5 if left unused) |

Daily backups cost 30% of the Droplet price instead of 20%, so $3.60 here. Off-server copies of the database dumps (Step 8) cost extra wherever you keep them. The $6 Droplet (1 GiB RAM, 25 GiB disk) runs the same stack if the app is small, but Postgres and a Node or Python app share 1 GiB tightly; we covered that size in [Your App on One $6 Droplet, Done Properly](/posts/one-server-done-right-2027).

## What we are building

One Droplet runs three containers. Only Caddy publishes ports. The app and the database have no published ports, so they are reachable only from the Droplet itself and from containers on the same Compose network, and the Cloud Firewall in front of the Droplet drops everything except SSH from your address and web traffic.

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "Browser", "icon": "globe", "tone": "slate" },
    { "label": "Cloud Firewall", "sub": "22 from you, 80/443 from all", "icon": "shield", "tone": "red" },
    { "label": "Caddy :443", "sub": "Let's Encrypt cert", "icon": "lock", "tone": "green" },
    { "label": "web :3000", "icon": "box", "tone": "blue" }
  ],
  "groups": [
    {
      "label": "Droplet s-1vcpu-2gb",
      "sub": "Docker 1-Click, Ubuntu 24.04",
      "icon": "server",
      "tone": "blue",
      "nodes": [
        { "label": "caddy", "sub": "publishes 80, 443", "icon": "lock", "tone": "green" },
        { "label": "web", "sub": "your image, no published ports", "icon": "box", "tone": "blue" },
        { "label": "db", "sub": "Postgres 18, volume", "icon": "database", "tone": "violet" }
      ]
    }
  ]
}
```

## Prerequisites

- A DigitalOcean account with a payment method. If you do not have one, this [sign-up link](https://m.do.co/c/2a9bba940f39) is a referral link: new accounts get DigitalOcean's standard [sign-up credit](https://docs.digitalocean.com/platform/billing/signup-credit/) ($5, valid for 90 days), and if you later spend and pay for $25 of usage there, DevOps Daily gets $25 in credit.
- `doctl` installed and authenticated (`doctl auth init`), and an SSH key added to your account (`doctl compute ssh-key list`).
- A domain name whose DNS you control. The examples use `app.example.com`.
- An app image in a registry that listens on `0.0.0.0:3000` inside the container (not only on `127.0.0.1`, or Caddy cannot reach it), has a health endpoint at `/healthz`, and retries its database connection at startup.

If Compose itself is new, the [Docker Compose chapter of our Docker guide](/guides/introduction-to-docker/08-docker-compose) covers services, networks and volumes first.

## Step 1: Create the Cloud Firewall first

Docker writes its own iptables rules for published ports, and traffic to a container port is forwarded before ufw's normal input rules see it. Docker's documentation says it directly: [Docker and ufw are incompatible](https://docs.docker.com/engine/network/packet-filtering-firewalls/) in this way, so `ufw deny 5432` does not protect a Postgres port you published with `ports:`.

A DigitalOcean Cloud Firewall avoids the problem. It filters at the network layer, before traffic reaches the Droplet, so nothing Docker does on the host can open a port in it. It is also free. Create a tag that only this app uses, and the firewall for it, before the Droplet exists, so the Droplet is never online without it:

```bash
# Your public IPv4 address; stop if the lookup fails
MY_IP=$(curl -4fsS https://ifconfig.me/ip) || exit 1
echo "$MY_IP"

doctl compute tag create compose-app

doctl compute firewall create --name compose-app-fw --tag-names compose-app \
  --inbound-rules "protocol:tcp,ports:22,address:${MY_IP}/32 \
protocol:tcp,ports:80,address:0.0.0.0/0,address:::/0 \
protocol:tcp,ports:443,address:0.0.0.0/0,address:::/0 \
protocol:udp,ports:443,address:0.0.0.0/0,address:::/0" \
  --outbound-rules "protocol:tcp,ports:all,address:0.0.0.0/0,address:::/0 \
protocol:udp,ports:all,address:0.0.0.0/0,address:::/0 \
protocol:icmp,address:0.0.0.0/0,address:::/0"
```

UDP 443 is for HTTP/3, which Caddy serves by default. Keep the outbound rules: a Cloud Firewall [blocks all outbound traffic](https://docs.digitalocean.com/products/networking/firewalls/how-to/configure-rules/) when it has no outbound rules, and then the Droplet cannot pull images, resolve DNS or reach Let's Encrypt. Rules from every firewall that applies to a Droplet add up, so if another firewall already covers your Droplets through a broader tag, check what it allows too.

If you SSH in from changing addresses, use a VPN or a bastion rather than opening port 22 to everyone; our [SSH hardening checklist](/checklists/ssh-hardening) covers the rest of the SSH side.

## Step 2: Create the Droplet from the Docker 1-Click image

The Docker 1-Click image is Ubuntu 24.04 with Docker Engine from Docker's own apt repository. Its slug is still `docker-20-04` for historical reasons, but `doctl compute image list-application --public` lists it as "Docker on Ubuntu 24.04", and its build scripts in [digitalocean/droplet-1-clicks](https://github.com/digitalocean/droplet-1-clicks/tree/master/docker-24-04) start from `ubuntu-24-04-x64`.

```bash
# Find your SSH key's fingerprint first
doctl compute ssh-key list --format Name,FingerPrint

doctl compute droplet create app-1 \
  --image docker-20-04 \
  --size s-1vcpu-2gb \
  --region fra1 \
  --ssh-keys "YOUR_KEY_FINGERPRINT" \
  --tag-names compose-app \
  --enable-monitoring \
  --enable-backups \
  --backup-policy-plan weekly \
  --backup-policy-weekday SUN \
  --backup-policy-hour 4 \
  --wait
```

The tag attaches the Droplet to the firewall from Step 1. `--enable-monitoring` installs the free metrics agent, which you need for memory and disk alerts. `doctl`'s help says `--enable-backups` alone means daily backups, the 30% plan, so the three `--backup-policy` flags pick weekly backups on Sunday at 04:00 UTC.

Pick the region closest to your users. Bundled Droplets are billed per second with a monthly cap of 672 hours, and you keep paying while a Droplet is powered off; only [destroying it](https://docs.digitalocean.com/products/droplets/details/pricing/) stops billing.

## Step 3: Point DNS at the Droplet

Caddy can only get a certificate once `app.example.com` resolves to the Droplet, because Let's Encrypt connects back to it on port 80 or 443 to check that you control the name. Create the record before you start Caddy:

```bash
IP=$(doctl compute droplet get app-1 --format PublicIPv4 --no-header)

# If the domain's DNS is hosted at DigitalOcean (nameservers ns1-3.digitalocean.com)
doctl compute domain records create example.com \
  --record-type A --record-name app --record-data "$IP" --record-ttl 300

# Check it before going further
dig +short app.example.com
```

If your DNS is elsewhere, create the same A record there. If you plan to replace the Droplet later, put a [reserved IP](https://docs.digitalocean.com/products/networking/reserved-ips/details/pricing/) on it and point DNS at that instead: a reserved IPv4 address is free while assigned, and you can move it to a new Droplet in the same datacenter without waiting for DNS.

Keep this setup IPv4-only unless you have tested IPv6 from end to end. The 1-Click firewall rules below only cover IPv4, and Let's Encrypt tries IPv6 first when a name has an AAAA record, so a half-working IPv6 path can make certificate issuance fail. The [DNS simulator](/games/dns-simulator) is a quick way to see how a resolver follows these records.

## Step 4: Prepare the server

Everything in this step runs on the Droplet as root. SSH in once:

```bash
ssh root@app.example.com
```

### Open ports 80 and 443 in ufw

The Docker 1-Click [build scripts changed](https://github.com/digitalocean/droplet-1-clicks/blob/master/common/scripts/014-ufw-docker.sh) on 14 December 2026: the image now enables ufw with SSH only and adds rules to Docker's `DOCKER-USER` chain that send forwarded traffic for published ports through ufw. The login message says it too:

```text
To keep this Droplet secure, the UFW firewall is enabled.
All ports are BLOCKED except 22 (SSH).

Docker-published ports (-p / compose ports:) are filtered by UFW via DOCKER-USER.
To publish a container port publicly, allow it explicitly, e.g.:
  ufw route allow proto tcp from any to any port 8080
```

Check whether your Droplet has those rules, and if it does, allow Caddy's ports:

```bash
grep -c 'BEGIN UFW AND DOCKER' /etc/ufw/after.rules # 1 means the new rules are installed

ufw route allow proto tcp from any to any port 80
ufw route allow proto tcp from any to any port 443
ufw route allow proto udp from any to any port 443
ufw status verbose
```

Three details from the [install script](https://github.com/digitalocean/droplet-1-clicks/blob/master/common/files/var/lib/digitalocean/install-ufw-docker-user.sh). The rules filter new connections from public IPv4 addresses; traffic from private ranges such as DigitalOcean's VPC (`10.0.0.0/8`) is let through. They match the container's port after Docker translates the address, so with `8080:80` you allow port 80, not 8080. And a route rule for port 80 applies to every container that listens on port 80, so keep other containers off published ports. `ufw status` does not list the `DOCKER-USER` rules themselves; `iptables -S DOCKER-USER` shows them.

On a Droplet built from an older image, or from plain Ubuntu with Docker installed by hand, the `grep` prints 0 and ufw does not filter published ports at all. There the Cloud Firewall from Step 1 is your only filter for them, which is why it comes first.

### Create a deploy user with Compose

The 1-Click build script also downloads a Compose binary into root's `~/.docker/cli-plugins`, which only root's `docker` command uses. Install the Compose package from Docker's apt repository, which the image already has configured, so every user gets the same version:

```bash
apt-get update && apt-get install -y docker-compose-plugin
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
install -d -o deploy -g deploy -m 700 /home/deploy/.ssh /home/deploy/backups
install -o deploy -g deploy -m 600 ~/.ssh/authorized_keys /home/deploy/.ssh/
su - deploy -c 'docker compose version'
```

Membership in the `docker` group is equal to root on this host, because anyone who can start containers can mount the host's disk. It still keeps day-to-day deploys out of a root shell, which helps against mistakes, not attackers.

### Turn on log rotation

Docker's default `json-file` driver [does not rotate logs](https://docs.docker.com/engine/logging/configure/), and a chatty container can fill the 50 GiB disk. The `local` driver rotates by default (5 files of 20 MB per container). Set it before the first container starts, because it only applies to containers created after the restart:

```bash
cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "local"
}
EOF
systemctl restart docker
```

## Step 5: The Compose file and the Caddyfile

The rest runs as `deploy` (`ssh deploy@app.example.com`). If the image is private, log in to its registry once with a read-only token; GitHub Container Registry packages are private by default:

```bash
echo "$GHCR_READ_TOKEN" | docker login ghcr.io -u YOUR_GITHUB_USER --password-stdin
```

The layout:

```text
/home/deploy/app/
├── compose.yaml
├── .env              # image tag and database password, mode 600
└── conf/
    └── Caddyfile
```

The Compose file. Only `caddy` has `ports:`:

```yaml
# /home/deploy/app/compose.yaml
services:
  caddy:
    image: caddy:2.11
    restart: unless-stopped
    ports:
      - '80:80'
      - '443:443'
      - '443:443/udp' # HTTP/3
    volumes:
      - ./conf:/etc/caddy:ro
      - caddy_data:/data # certificates and ACME account: must persist
      - caddy_config:/config
    depends_on:
      web:
        condition: service_healthy

  web:
    image: ghcr.io/your-org/web:${WEB_TAG:?set WEB_TAG in .env}
    restart: unless-stopped
    environment:
      DATABASE_URL: postgresql://app:${DB_PASSWORD:?set DB_PASSWORD in .env}@db:5432/app
      PORT: '3000'
    healthcheck:
      # assumes the image has wget; use curl or your runtime if not
      test: ['CMD', 'wget', '-qO-', 'http://127.0.0.1:3000/healthz']
      interval: 10s
      timeout: 3s
      retries: 3
      start_period: 20s
    depends_on:
      db:
        condition: service_healthy

  db:
    image: postgres:18
    restart: unless-stopped
    environment:
      POSTGRES_USER: app
      POSTGRES_DB: app
      POSTGRES_PASSWORD: ${DB_PASSWORD:?set DB_PASSWORD in .env}
    volumes:
      - pgdata:/var/lib/postgresql
    healthcheck:
      # -h makes it check TCP, which is only up after the init scripts finish
      test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U app -d app']
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  caddy_data:
  caddy_config:
  pgdata:
```

A few choices in there are worth explaining. The `:?` syntax makes Compose refuse to start when the tag or password is missing, so nobody deploys an empty tag by accident. The Postgres 18 image keeps its data under `/var/lib/postgresql` (a version subdirectory inside), which is why the volume mounts there and not at `/var/lib/postgresql/data` as with older images. `POSTGRES_USER` is a superuser; once the app works, give it a role with only the privileges it needs.

`restart: unless-stopped` plus Docker's systemd service, which the 1-Click enables, brings the containers back after a reboot. Docker restarts them on its own, without Compose's `depends_on` ordering, which is why the app must retry its database connection. Reboot the Droplet once before you go live and check that everything comes back.

The Caddyfile is a few lines. Caddy sees a public hostname, gets a certificate for it, redirects HTTP to HTTPS and renews before expiry:

```text
# /home/deploy/app/conf/Caddyfile
{
	email ops@example.com
}

app.example.com {
	encode zstd gzip
	reverse_proxy web:3000
}
```

The `email` line is worth keeping. In Caddy 2.11, the [ZeroSSL fallback](https://github.com/caddyserver/caddy/blob/v2.11.9/modules/caddytls/automation.go) is only added to the default issuers when an email address is set; without it, Caddy uses Let's Encrypt alone. The `conf` directory is mounted instead of the single file because the [Caddy image docs](https://hub.docker.com/_/caddy) warn against mounting `/etc/caddy/Caddyfile` directly: editors replace the file, and the container keeps seeing the old one.

Create `.env` once, on the first install only. Postgres reads `POSTGRES_PASSWORD` only when it creates the database, so a new password in `.env` later would lock the app out:

```bash
cd ~/app
[ -e .env ] || (umask 077 && printf 'WEB_TAG=1.4.2\nDB_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env)
docker compose config --quiet && echo "compose file OK"
```

## Step 6: Start it and check the certificate

```terminal
{
  "title": "first start on the Droplet",
  "prompt": "deploy@app-1:~/app$",
  "steps": [
    { "comment": "pull images, start, and wait until health checks pass" },
    { "cmd": "docker compose up -d --wait --wait-timeout 180" },
    { "comment": "watch Caddy until it reports the certificate for app.example.com (Ctrl-C to stop)" },
    { "cmd": "docker compose logs --follow caddy" },
    { "comment": "then, from your laptop" },
    { "cmd": "curl -fsS -o /dev/null -w '%{http_code}\\n' https://app.example.com/" }
  ]
}
```

We left out the output because we did not run this on a Droplet. `--wait` only covers the health checks; Caddy gets the certificate in the background after it starts, so give it a few seconds before the `curl`. If issuance fails, the cause is almost always one of three things: DNS does not point at the Droplet yet, ports 80 and 443 are closed (the Cloud Firewall, or the ufw route rules from Step 4), or the `caddy_data` volume was deleted and recreated many times.

That last one matters more than it looks. [Caddy's docs](https://caddyserver.com/docs/automatic-https) say that when issuance fails, it retries with backoff and switches to Let's Encrypt's staging environment during retries. Each fresh `caddy_data` volume asks for a new certificate, and Let's Encrypt allows [five certificates for the same set of names per 7 days](https://letsencrypt.org/docs/rate-limits/), refilled gradually, so a few rebuilds in a row can leave you waiting a day or more. Keep `caddy_data` on a named volume and never run `docker compose down -v` on this stack.

Let's Encrypt moves to 64-day certificates on 10 February 2027. Caddy manages renewal itself, so there is nothing to change in this setup; we tested when other ACME clients renew under the shorter lifetime in [Let's Encrypt goes to 64-day certificates](/posts/lets-encrypt-64-day-certificates-renewal-check).

## Step 7: Deploy a new version and roll back

A deploy is a tag change. Pull the new image first, so the old container keeps serving while the download runs, then recreate only the app:

```bash
cd ~/app
sed -i 's/^WEB_TAG=.*/WEB_TAG=1.4.3/' .env
docker compose pull web
docker compose up -d --no-deps --wait --wait-timeout 120 web
```

`--no-deps` keeps Compose from touching the database, and `--wait` returns an error if the new container is not healthy within the timeout, which you can catch in a script. Compose stops the old container before it starts the new one, so expect a few seconds of 502 responses from Caddy during each deploy. For most internal tools and small products that is fine. If it is not, you need a blue-green setup with two separately addressed app services and a Caddy config switch, or a platform that does rolling deploys for you.

A rollback is the same command with the previous tag. That only works if the previous version still runs against the current database, so keep migrations backward compatible for at least one release, and use version tags you never overwrite.

```bash
sed -i 's/^WEB_TAG=.*/WEB_TAG=1.4.2/' .env
docker compose up -d --no-deps --wait --wait-timeout 120 web
```

To run deploys from GitHub Actions, note that the firewall only lets SSH in from your own address, and GitHub-hosted runners come from other addresses. Use a self-hosted runner, a VPN such as Tailscale, or a runner with a fixed IP address that you add to the firewall. Our [Docker multi-stage build exercise](/exercises/docker-multi-stage-build) covers keeping the image small, which shortens the pull step.

## Step 8: Backups that cover the database

Droplet backups are whole-disk images taken while the Droplet runs. They are good for putting the whole server back in one step, but Postgres in the image is only crash-consistent: it recovers like after a power cut. Add a nightly logical dump that you can restore into any compatible Postgres:

```bash
# /etc/cron.d/pg-dump (root-owned, mode 644): nightly dump at 03:15, keep 7 days
15 3 * * * deploy cd /home/deploy/app && f=/home/deploy/backups/app-$(date +\%F).dump && docker compose exec -T db pg_dump -U app -Fc app > "$f.tmp" && mv "$f.tmp" "$f" && find /home/deploy/backups -type f -name 'app-*.dump' -mtime +6 -delete
```

The dump goes to a temporary file and is renamed only when `pg_dump` succeeds, so a failed run never leaves a broken file with a good name. Restore one now and then (`pg_restore --list` at least checks that the archive is readable), and copy the dumps off the Droplet: a backup on the same disk does not survive losing the disk. In [the $6 Droplet post](/posts/one-server-done-right-2027) we used restic to push encrypted backups to Spaces and timed a full restore onto a new Droplet; point the same kind of restic job at `/home/deploy/backups`, and include `.env`, `compose.yaml` and `conf/`.

## When this setup is the wrong choice

One Droplet is one machine. A kernel update that needs a reboot, a host problem, or a full disk takes the app down until it comes back, and Droplet backups restore to the last snapshot, not to the minute.

If you want deploys from a Git push with no server to patch, DigitalOcean App Platform is the managed option, and [Coolify on a Droplet](/posts/coolify-self-hosted-paas-digitalocean) gives you a self-hosted version of the same idea. If you need several machines, zero-downtime rollouts and self-healing, that is what Kubernetes is for, though [it is often the wrong default](/posts/when-kubernetes-is-wrong-default) for a team with one app. And if the database matters more than the rest, moving it to a managed database is the first upgrade we would make: it takes backups off your list, and automatic failover too if you add a standby node.

## What we would do

For a small product or an internal tool, we would run exactly this: a Cloud Firewall created before the Droplet, a 2 GiB Droplet from the Docker 1-Click image, Caddy as the only container with published ports, `local` log rotation, and image tags in `.env` so that every deploy and rollback is one line. We would turn on weekly backups and add a nightly `pg_dump` copied to a second place.

The one thing we would check on every new Droplet is the ufw step. A Droplet from the current Docker 1-Click image blocks published ports from the internet until you add the `ufw route allow` rules, and a Droplet from an older image or plain Ubuntu does not filter them at all. Run `ufw status verbose` and `docker compose ps` side by side, and make sure the Cloud Firewall agrees with both.

## What we did not check

- We did not create a Droplet or a firewall for this post, so there is no measured output. Commands and prices come from DigitalOcean's docs, `doctl` 1.175.0 help text and `doctl compute size list`, all on 30 December 2026.
- We validated the Compose file with `docker compose config` (Compose 5.8.1) and the Caddyfile with `caddy validate` (Caddy 2.11.9), not by running them on a Droplet.
- The ufw behaviour comes from the 1-Click build scripts in DigitalOcean's public repository as of 30 December 2026. We could not see when the published image was last rebuilt, so check the `grep` in Step 4 on your own Droplet.
