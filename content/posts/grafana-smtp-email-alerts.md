---
title: 'Grafana SMTP Setup: Email Alerts in Docker and Kubernetes'
excerpt: 'Self-hosted Grafana cannot send a single alert email until you fill in its [smtp] section. Here are the exact settings for grafana.ini, Docker Compose and the Helm chart, an email contact point you can provision from a file, and the real error messages for a missing port, a wrong key, a skipped STARTTLS and an unverified From address.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-12'
publishedAt: '2027-01-12T11:00:00Z'
updatedAt: '2027-01-12T11:00:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Grafana
  - Alerting
  - SMTP
  - Email
  - Kubernetes
  - Docker
---

If you add an email contact point to a self-hosted Grafana and press Test, the first thing you usually see is this:

```text
SMTP not configured, check your grafana.ini config file's [smtp] section
```

Grafana OSS ships with email turned off. Its `[smtp]` section defaults to `enabled = false` and `host = localhost:25`, and the [email integration docs](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/integrations/configure-email/) say you must configure SMTP before email notifications work. Grafana Cloud does not need this; it sends email for you.

This post sets it up three ways: in `grafana.ini`, in Docker Compose with environment variables, and in Kubernetes with the Helm chart that kube-prometheus-stack also uses. Then it adds an email contact point, tests it, and lists the errors you are likely to hit, with the exact text. We use SMTPfast as the relay in the examples. SMTPfast is our product; the Grafana settings are the same for any SMTP provider, and the last section covers a few others.

## The settings that matter

All settings come from Grafana's [configuration reference](https://grafana.com/docs/grafana/latest/setup-grafana/configure-grafana/#smtp) and the 13.4.1 source, the current release on 30 December 2026. Five of them cause most of the trouble:

| Setting           | Default                   | What to know                                                                                            |
| ----------------- | ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `host`            | `localhost:25`            | Must include the port. Grafana splits it into host and port and fails without one.                      |
| `from_address`    | `admin@grafana.localhost` | Hosted relays, SMTPfast included, refuse to send from a domain you have not verified, so change it.     |
| `startTLS_policy` | empty (opportunistic)     | `MandatoryStartTLS` refuses to send without TLS instead of quietly sending in plain text.               |
| `skip_verify`     | `false`                   | `true` turns off certificate checks. The docs wording is confusing; the code sets `InsecureSkipVerify`. |
| `password`        | empty                     | Wrap it in triple quotes in `grafana.ini` if it contains `#` or `;`.                                    |

Port 465 is implicit TLS, and Grafana switches to it on its own when the port is 465. On 587 and 2525 it connects in plain text and upgrades with STARTTLS.

One more setting outside `[smtp]` matters: `root_url` under `[server]`. Alert emails link back to Grafana, and with the default `root_url` and server settings, those links point to `http://localhost:3000/`.

## Prerequisites

- Grafana OSS or Enterprise that you run yourself. We checked the settings against Grafana 13.4.1; the `[smtp]` keys have been the same across recent releases. If you are not on a patched release, read our post on [the Grafana SQL expressions RCE](/posts/grafana-sql-expressions-rce-cve-2026-142621) first.
- An SMTP relay account with a sending domain you have verified (SPF and DKIM), for example `alerts.example.com`.
- A shared inbox for alerts, such as `oncall@example.com`.

## Step 1: Create a narrow SMTP credential

Give Grafana its own credential that can only send, and only to your team. If it leaks from a config file or a Kubernetes Secret, that limits the damage.

The SMTPfast settings, from the [SMTP docs](https://smtpfa.st/docs/smtp):

```text
Host:     smtp.smtpfa.st
Port:     587 or 2525
Security: STARTTLS
Username: smtpfast
Password: an API key with the email:send scope
```

Create a separate API key for Grafana with these settings from the [API key docs](https://smtpfa.st/docs/api-keys):

- Scope `email:send` only.
- SMTP category `transactional`. Without it, mail over SMTP is marketing by default, which adds an unsubscribe header, and a teammate who clicks it stops getting alerts.
- Allowed recipients, such as your on-call addresses or `@example.com`. SMTPfast refuses the whole message if any recipient is outside the list. Grafana uses the same `[smtp]` settings for invitations and password resets, so leave this out if Grafana users outside that list need those emails.
- A sending domain, so the key can only send from `alerts.example.com`.
- A per-hour send limit, such as 60, as a backstop against an alert storm (more on that below).

Other relays have similar controls. Postmark gives each server its own token, and Amazon SES SMTP credentials belong to an IAM user whose policy can restrict the From address. Do not reuse your application's sending key.

We checked both SMTPfast ports from outside before writing this. Both offer STARTTLS with a Let's Encrypt certificate for `smtp.smtpfa.st` and only offer `AUTH PLAIN LOGIN` after TLS starts. Before TLS, an `AUTH` command gets `530 Must issue STARTTLS before AUTH`.

## Step 2: Configure grafana.ini

For a deb or RPM package install, edit `/etc/grafana/grafana.ini`. For a standalone binary install, put the settings in `conf/custom.ini` in the install directory:

```ini
[server]
root_url = https://grafana.example.com/

[smtp]
enabled = true
host = smtp.smtpfa.st:587
user = smtpfast
password = """YOUR_SMTPFAST_API_KEY"""
from_address = grafana@alerts.example.com
from_name = Grafana
startTLS_policy = MandatoryStartTLS

[smtp.static_headers]
X-SMTPfast-Category = transactional
```

The last section is optional with SMTPfast when the key is already set to transactional. `[smtp.static_headers]` adds the same headers to every email Grafana sends, and SMTPfast reads `X-SMTPfast-Category` and removes it before delivery. Grafana checks header names: every hyphen-separated part must start with an upper-case letter, so `X-SMTPfast-Category` passes and `x-smtpfast-category` returns an error.

Restart Grafana after the change (`sudo systemctl restart grafana-server` on a package install). The file now holds a credential, so make sure it is not world-readable.

If Grafana runs on a DigitalOcean Droplet, use port 2525. DigitalOcean [blocks ports 25, 465 and 587](https://docs.digitalocean.com/support/why-is-smtp-blocked/) on Droplets, and a blocked port shows up as a connection timeout, not as an SMTP error.

## Step 3: Docker Compose

Every `grafana.ini` key has an environment variable named `GF_<SECTION>_<KEY>` in upper case, so `startTLS_policy` becomes `GF_SMTP_STARTTLS_POLICY`. The standard `grafana/grafana` image also reads any `GF_*` variable that ends in `__FILE` from that file, which keeps the key out of `docker inspect` output:

```yaml
# compose.yaml
services:
  grafana:
    image: grafana/grafana:13.4.1
    restart: unless-stopped
    ports:
      - '127.0.0.1:3000:3000' # behind your HTTPS reverse proxy
    environment:
      GF_SERVER_ROOT_URL: https://grafana.example.com/
      GF_SMTP_ENABLED: 'true'
      GF_SMTP_HOST: smtp.smtpfa.st:587
      GF_SMTP_USER: smtpfast
      GF_SMTP_PASSWORD__FILE: /run/secrets/smtp_password
      GF_SMTP_FROM_ADDRESS: grafana@alerts.example.com
      GF_SMTP_FROM_NAME: Grafana
      GF_SMTP_STARTTLS_POLICY: MandatoryStartTLS
      ALERT_EMAILS: oncall@example.com # used by the provisioning file in Step 5
    secrets:
      - smtp_password
    volumes:
      - grafana-data:/var/lib/grafana
      - ./grafana/provisioning/alerting:/etc/grafana/provisioning/alerting:ro

secrets:
  smtp_password:
    file: ./secrets/smtp_password.txt # owned by UID 472, mode 400, not in Git

volumes:
  grafana-data:
```

Compose mounts a file-based secret with its permissions from the host, and Grafana runs as UID 472 in the container. A key file that only your own user can read comes through empty, and SMTP auth fails. Give the file to UID 472:

```bash
mkdir -p secrets && printf '%s' 'YOUR_SMTPFAST_API_KEY' > secrets/smtp_password.txt
sudo chown 472 secrets/smtp_password.txt && sudo chmod 400 secrets/smtp_password.txt
```

The `__FILE` handling is in the image's [`run.sh`](https://github.com/grafana/grafana/blob/v13.4.1/packaging/docker/run.sh). It refuses to start if both `GF_SMTP_PASSWORD` and `GF_SMTP_PASSWORD__FILE` are set to non-empty values.

An environment variable cannot add a static header. It can only change the value of a header that is already in the ini file: for a key that is not there, Grafana 13.4.1 builds a lower-case name, so `GF_SMTP_STATIC_HEADERS_X_SMTPFAST_CATEGORY` would become a header named `x_smtpfast_category`, which fails the check above (older releases ignore such variables). If you want the header in Docker, copy the image's own `grafana.ini`, add the section, and mount the result. Copy rather than replace the file: the image's `grafana.ini` is mostly comments, but it does set a few values, such as a 30-second timeout for recording rules.

```bash
mkdir -p grafana
docker run --rm --entrypoint cat grafana/grafana:13.4.1 /etc/grafana/grafana.ini > grafana/grafana.ini
# add the header under the existing (empty) section
sed -i 's/^\[smtp\.static_headers\]$/&\nX-SMTPfast-Category = transactional/' grafana/grafana.ini
grep -A2 '^\[smtp.static_headers\]' grafana/grafana.ini
# then add to the service's volumes:
#   - ./grafana/grafana.ini:/etc/grafana/grafana.ini:ro
```

## Step 4: Kubernetes with the Helm chart

The Grafana Helm chart moved to [grafana-community/helm-charts](https://github.com/grafana-community/helm-charts) in 2026, and kube-prometheus-stack 96.14.0 depends on it (chart 15.7.1, Grafana 13.4.1). The chart has a `smtp.existingSecret` value that turns two Secret keys into `GF_SMTP_USER` and `GF_SMTP_PASSWORD`. Everything else goes in the `grafana.ini` value.

Create the Secret first:

```bash
# the key in a file without a trailing newline, so it does not show up in ps output
kubectl -n monitoring create secret generic grafana-smtp \
  --from-literal=user=smtpfast \
  --from-file=password=./smtp_password.txt
```

Then the values. With kube-prometheus-stack, nest all of this under a top-level `grafana:` key:

```yaml
# values.yaml for the grafana chart (under grafana: for kube-prometheus-stack)
smtp:
  existingSecret: grafana-smtp
  userKey: user
  passwordKey: password

grafana.ini:
  server:
    root_url: https://grafana.example.com/
  smtp:
    enabled: true
    host: smtp.smtpfa.st:587
    from_address: grafana@alerts.example.com
    from_name: Grafana
    startTLS_policy: MandatoryStartTLS
  smtp.static_headers:
    X-SMTPfast-Category: transactional
```

Do not put the password under `grafana.ini.smtp`. The chart's `assertNoLeakedSecrets` check, on by default, fails the install with `Sensitive key 'smtp.password' should not be defined explicitly in values`, because that value would end up in a ConfigMap. The Secret route keeps it out.

The chart renders `grafana.ini` into a file, so static headers work here, unlike with environment variables.

## Step 5: Add an email contact point

In the UI, go to Alerts & IRM, Alerting, Notification configuration, Contact points, then New contact point. Pick the Email integration, enter the addresses, and save. Grafana separates several addresses with semicolons, and Single email sends one message to all of them instead of one each.

For a setup that lives in Git, provision the contact point from a file in `provisioning/alerting`. Grafana [replaces `$VARIABLE`](https://grafana.com/docs/grafana/latest/alerting/set-up/provision-alerting-resources/file-provisioning/) with the environment variable's value in these files:

```yaml
# grafana/provisioning/alerting/contact-points.yaml
apiVersion: 1
contactPoints:
  - orgId: 1
    name: oncall-email
    receivers:
      - uid: oncall-email
        type: email
        settings:
          addresses: $ALERT_EMAILS # e.g. oncall@example.com;lead@example.com
          singleEmail: true
        disableResolveMessage: false
```

`ALERT_EMAILS` must be set in Grafana's environment, as in the Compose file above; an unset variable becomes an empty string and the contact point has no recipients. Grafana reads provisioning files at startup, so restart it after adding one. With the Helm chart, put the same YAML under the chart's `alerting` value (for example `alerting: { contact-points.yaml: {...} }`) and the variable under `env`.

A contact point only gets alerts that are sent to it. Either pick it directly in an alert rule's notification settings, or route to it with notification policies: make it the default policy's contact point, or add a child policy that matches labels such as `severity=critical`. The [on-call rotation and escalation policy guide](/posts/on-call-rotation-escalation-policy-guide) covers which alerts should page and which can wait in an inbox.

## Step 6: Send a test and read the result

Open the contact point (Edit for one made in the UI, View for a provisioned one), press Test, and send the predefined test notification. Testing needs the permission to test contact points and works with Grafana's built-in Alertmanager. Grafana builds the email, connects to the relay and reports the result in the dialog.

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "g", "label": "Grafana", "sub": "contact point test", "tone": "blue" },
    { "id": "r", "label": "SMTP relay", "sub": "smtp.smtpfa.st:587", "tone": "violet" },
    { "id": "i", "label": "Inbox", "sub": "oncall@", "tone": "green" }
  ],
  "messages": [
    { "from": "g", "to": "r", "label": "EHLO, STARTTLS, EHLO again over TLS" },
    { "from": "g", "to": "r", "label": "AUTH PLAIN smtpfast + API key" },
    { "from": "r", "to": "g", "label": "235 Authentication successful", "kind": "return" },
    { "from": "g", "to": "r", "label": "MAIL FROM, RCPT TO, DATA" },
    { "from": "r", "to": "g", "label": "250 Queued as <id>", "kind": "return" },
    { "from": "r", "to": "i", "label": "deliver with DKIM for alerts.example.com" }
  ]
}
```

A success in the dialog means the relay accepted the message, not that it arrived. If nothing shows up, look at the relay's logs for a bounce or a suppressed address before you change anything in Grafana.

## The errors you will see, and what each means

To get the exact messages, we ran Grafana's mail library (`gopkg.in/mail.v2` v2.3.1, the version Grafana 13.4.1 pins) with the same dialer settings Grafana builds, against SMTPfast with a fake key. Nothing was sent.

```terminal
{
  "title": "Grafana's SMTP client against smtp.smtpfa.st (real run, fake key)",
  "prompt": "$",
  "autoplay": false,
  "steps": [
    { "comment": "three cases: host without a port; 587 with MandatoryStartTLS and a wrong key; 2525 with NoStartTLS" },
    {
      "cmd": "go run .",
      "output": "host=\"smtp.smtpfa.st\" policy= -> address smtp.smtpfa.st: missing port in address\nhost=\"smtp.smtpfa.st:587\" policy=MandatoryStartTLS -> 535 \"Authentication failed\"\nhost=\"smtp.smtpfa.st:2525\" policy=NoStartTLS -> gomail: could not send email 1: 530 \"Authentication required\""
    }
  ]
}
```

The `NoStartTLS` case is worth a closer look. Without TLS, the relay does not offer `AUTH`, so the mail library skips authentication without an error and the relay refuses the message at `MAIL FROM`. The message says authentication is required, which sends people looking for a wrong password when the real problem is the TLS policy.

The full list, with the usual cause and fix for each. Grafana adds its own prefix (`failed to send email:`) in the UI and logs, so search for the part shown here:

| Error text                                                                 | Usual cause                                                                                  | Fix                                                                     |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `SMTP not configured, check your grafana.ini config file's [smtp] section` | `enabled` is still `false`, or the variable did not reach the container                      | Set `enabled = true` or `GF_SMTP_ENABLED=true` and restart              |
| `missing port in address`                                                  | `host` has no port                                                                           | `smtp.smtpfa.st:587`                                                    |
| `535 Authentication failed`                                                | Wrong user or key, or a key without `email:send`                                             | Check the key and its scope; the SMTPfast username is always `smtpfast` |
| `530 Authentication required`                                              | `startTLS_policy = NoStartTLS`, or an empty `user`                                           | Use `MandatoryStartTLS` and set `user`                                  |
| `550 This API key can only send from addresses at alerts.example.com.`     | `from_address` outside the key's sending domain, often the default `admin@grafana.localhost` | Set `from_address` to an address on that domain                         |
| `550 Domain alerts.example.com is not verified...`                         | `from_address` on a domain the relay has not verified yet                                    | Finish the domain's DNS setup at the relay                              |
| `dial tcp ...: i/o timeout`                                                | The port is blocked on the way out, often by the cloud provider                              | Port 2525, or open egress to the relay                                  |
| `x509: certificate ...`                                                    | Wrong host name, a TLS-intercepting proxy, old CA certificates or a wrong clock              | Fix the cause; do not set `skip_verify = true`                          |

The two `550` lines come from SMTPfast's code. With a key limited to one sending domain, any other From address gets the key restriction error first; a From domain that is not verified yet gets `Domain <domain> is not verified. Add and verify it in the dashboard first.` A recipient outside the key's allowed list also gets a 550. If you want to see what each of these SMTP replies means in the conversation, our post on [sending an email by hand with raw SMTP](/posts/send-an-email-by-hand-raw-smtp) walks through every step, and the [SMTP flow simulator](/games/smtp-flow-simulator) lets you click through it.

## Keep an alert storm from becoming an email storm

Grafana groups alerts before it notifies. With the [defaults](https://grafana.com/docs/grafana/latest/alerting/fundamentals/notifications/group-alert-notifications/), it groups by alert rule and folder, waits 30 seconds before the first email of a group, sends updates for that group at most every 5 minutes, and uses a 4-hour repeat interval for an unchanged firing alert (checked at the next group interval, so a reminder can come a few minutes later). That already keeps the volume sane for most teams.

Two settings make it worse in practice. A short repeat interval on a noisy rule sends the same email all night, and grouping by a high-cardinality label such as `instance` turns one outage into one email per host. Keep the defaults until you have a reason to change them.

The per-hour limit on the API key is the backstop. Once Grafana reaches it, SMTPfast answers further sends from that key with a temporary `451` until the hour's window ends, and Grafana logs the failure. Set it well above your normal hourly volume, because it also blocks the alerts you want during a real incident.

The plan's monthly allowance is the other limit to watch, and it counts differently: the key's hourly limit counts messages, while the monthly allowance counts recipients. With Single email on, one alert to ten addresses is one message for the key and ten emails for the month. SMTPfast's [free plan](https://smtpfa.st/pricing) includes 3,000 emails a month and one sending domain (pricing page, 30 December 2026), which a short repeat interval on a noisy rule could use up in days.

## Choosing a relay

Any provider that accepts a username and password over STARTTLS, or over implicit TLS on port 465, works with the settings above: change `host`, `user` and `password`, set `from_address` to a sender the provider allows, and drop the SMTPfast header. A mailbox that only accepts OAuth2 for SMTP does not work, because Grafana's mail library has no OAuth2 support. Amazon SES is the usual low-cost choice if you already run on AWS, Postmark and Mailgun both listen on 2525 as well, and Resend uses 2587 for the same purpose. Google Workspace's SMTP relay works for internal alerts if your company already pays for it. Our [SMTPfast vs Resend comparison](/comparisons/smtpfast-vs-resend) covers two of them side by side.

For alert email, three things matter more than price: a port your network does not block, a key that can only send, and a cap on how much one key sends. Whichever you pick, publish SPF, DKIM and DMARC for the sending domain, which makes it less likely that alerts land in spam; the [email authentication lab](/games/email-auth-lab) shows how the three checks fit together.

## What we would do

We would give Grafana its own send-only key, restricted to our own domain and capped per hour, and set it to transactional so nobody can unsubscribe from alerts by accident. In Kubernetes, the key goes in a Secret through `smtp.existingSecret`; in Docker, through `GF_SMTP_PASSWORD__FILE`. We would always set `startTLS_policy = MandatoryStartTLS`, `from_address` on the verified domain and `root_url`, because those three are behind most "email does not work" threads.

Then we would provision the contact point from a file, route only the alerts that need a human to it, and press Test after every Grafana upgrade. If you are still deciding between dashboards tools, the [Grafana vs Kibana comparison](/comparisons/grafana-vs-kibana) covers how alerting differs between them.

## What we did not check

- We did not run a full Grafana server and send a real alert for this post. The settings come from the Grafana 13.4.1 docs and source, the Docker image's `run.sh` and the Helm chart templates (grafana 15.7.1), read on 30 December 2026. We checked the Compose file with `docker compose config` and rendered the Helm values with `helm template` against chart 15.7.1, which is also where the `assertNoLeakedSecrets` error text comes from.
- The error messages come from Grafana's mail library with Grafana's dialer settings, run against SMTPfast with a fake key on 30 December 2026. Grafana may wrap them in its own text in the UI and logs.
- We did not test the Enterprise-only scheduled email reports, which use the same `[smtp]` settings.
