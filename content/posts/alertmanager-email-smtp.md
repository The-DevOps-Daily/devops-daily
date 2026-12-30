---
title: 'Alertmanager Email Alerts: SMTP Config and Common Errors'
excerpt: 'Alertmanager can email alerts without an extra service, but it needs a smarthost, a From address, TLS and credentials set right. Here is a working alertmanager.yml with the password in a file, the same setup in Docker Compose and kube-prometheus-stack, a test with amtool, and the real log lines for a wrong key, a skipped STARTTLS, a missing port and an unreadable secret.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-21'
publishedAt: '2027-01-21T15:00:00Z'
updatedAt: '2027-01-21T15:00:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Prometheus
  - Alertmanager
  - Alerting
  - SMTP
  - Email
  - Kubernetes
---

Alertmanager has an email receiver built in, so you can send Prometheus alerts to an inbox without running anything else. It does not send mail itself, though. It hands every message to an SMTP server, the smarthost, and most "Alertmanager email not working" threads come down to how that handoff is configured: the port, TLS, the credentials, or the From address.

This post builds a working email setup for Alertmanager: the global SMTP settings, a receiver, a route that sends only the alerts that need a person, the password in a file instead of the config, and the same thing in Docker Compose and in Kubernetes with kube-prometheus-stack. Then it fires a test alert with `amtool` and lists the errors you are likely to hit, with the exact log lines.

We ran Alertmanager 0.35.1, the current release on 30 December 2026, against a real SMTP relay with a fake key to collect those log lines, and checked every config in this post with `amtool check-config`. Nothing was sent. The relay in the examples is SMTPfast, which is our product; the Alertmanager settings are the same for any SMTP provider, and the last sections cover the others.

## The settings that matter

The settings come from Alertmanager's [configuration reference](https://prometheus.io/docs/alerting/latest/configuration/#email_config) and its [email notifier source](https://github.com/prometheus/alertmanager/blob/v0.35.1/notify/email/email.go). The SMTP settings can be set globally (`smtp_` prefix) or per email receiver; `send_resolved` exists only per receiver. Six settings cause most of the trouble:

| Setting                        | Default           | What to know                                                                                                  |
| ------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| `smtp_smarthost`               | none              | Must be `host:port`. Port 465 switches to implicit TLS; other ports use STARTTLS.                             |
| `smtp_require_tls`             | `true`            | On ports other than 465, refuses to send if the server does not offer STARTTLS. Leave it on.                  |
| `smtp_from`                    | none              | Exactly one address, and it must pass the provider's sender verification. SMTPfast needs a verified domain.   |
| `smtp_auth_password_file`      | none              | Read on every send, so you can rotate the key without a reload. Cannot be combined with `smtp_auth_password`. |
| `smtp_hello`                   | `localhost`       | The name sent in `EHLO`. Some relays and spam filters do not like `localhost`.                                |
| `send_resolved` (per receiver) | `false` for email | Without it, you get the "firing" email and never the "resolved" one.                                          |

Two details from the source explain errors you may see later. Alertmanager authenticates only if the server advertises `AUTH`, and many relays advertise it only after STARTTLS. And it supports `PLAIN`, `LOGIN` and `CRAM-MD5`, with no OAuth2, so a mailbox that only accepts OAuth2 for SMTP cannot be used.

This is the conversation with `smtp_require_tls: true` on port 587, and where each check in the source happens:

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "am", "label": "Alertmanager", "sub": "email receiver", "tone": "blue" },
    { "id": "relay", "label": "SMTP relay", "sub": "smtp.smtpfa.st:587", "tone": "green" }
  ],
  "messages": [
    { "from": "am", "to": "relay", "label": "EHLO alertmanager.example.com" },
    { "from": "relay", "to": "am", "label": "250 STARTTLS (no AUTH yet)", "kind": "return" },
    { "from": "am", "to": "relay", "label": "STARTTLS, then EHLO again" },
    { "from": "relay", "to": "am", "label": "250 AUTH PLAIN LOGIN", "kind": "return" },
    { "from": "am", "to": "relay", "label": "AUTH PLAIN smtpfast + API key" },
    { "from": "am", "to": "relay", "label": "MAIL FROM, RCPT TO, DATA" },
    { "from": "relay", "to": "am", "label": "250 queued, or 4xx/5xx reply", "kind": "return" }
  ]
}
```

## Prerequisites

- Alertmanager 0.35 or close to it, receiving alerts from Prometheus. The settings above have been stable for several releases; `force_implicit_tls` and `threading` are newer.
- `amtool`, which ships in the same release archive and in the container image.
- An SMTP relay account and a sending domain with SPF and DKIM set up. The [email authentication lab](/games/email-auth-lab) shows how SPF, DKIM and DMARC fit together if that part is new.

## Step 1: Create a narrow SMTP credential

Alertmanager's credential sits in a config file or a Kubernetes Secret, so give it its own key that can do as little as possible. If it leaks, the damage stays small.

The SMTPfast settings, from the [SMTP docs](https://smtpfa.st/docs/smtp):

```text
Host:     smtp.smtpfa.st
Port:     587 or 2525
Security: STARTTLS
Username: smtpfast
Password: an API key with the email:send scope
```

There is no port 465, so Alertmanager's implicit TLS mode does not apply here; use 587, or 2525 where a network blocks 587. When we connected on 30 December 2026, both ports offered STARTTLS and only offered `AUTH PLAIN LOGIN` after TLS started.

Create a separate API key with these settings from the [API key docs](https://smtpfa.st/docs/api-keys):

- Scope `email:send` only.
- SMTP category `transactional`. Mail over SMTP is marketing by default, which adds an unsubscribe header; a teammate who clicks it would stop getting alerts. The config below also sets the `X-SMTPfast-Category` header, which SMTPfast reads and removes before delivery.
- Allowed recipients: your on-call addresses or `@example.com`. SMTPfast refuses the message if any recipient is outside the list.
- A sending domain, so the key can only send from `alerts.example.com`.
- A per-hour send limit, such as 60, as a backstop against an alert storm (more on that below).

Other providers have similar controls. Amazon SES SMTP credentials belong to an IAM user whose policy can limit the From address, and Postmark gives each server its own token. Whatever you use, do not reuse your application's sending key.

## Step 2: Write alertmanager.yml

This is the whole file. SMTP settings go in `global`, so every email receiver shares them, and the route sends everything to the team except `info` alerts:

```yaml
global:
  smtp_smarthost: smtp.smtpfa.st:587
  smtp_from: 'Alertmanager <alertmanager@alerts.example.com>'
  smtp_hello: alertmanager.example.com
  smtp_auth_username: smtpfast
  smtp_auth_password_file: /etc/alertmanager/secrets/smtp_password
  smtp_require_tls: true # the default; written out so nobody turns it off

route:
  receiver: team-email
  group_by: ['alertname', 'cluster']
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  routes:
    - receiver: 'null'
      matchers:
        - severity = "info"

receivers:
  - name: 'null'
  - name: team-email
    email_configs:
      - to: 'oncall@example.com, lead@example.com'
        send_resolved: true
        headers:
          Subject: '[{{ .Status | toUpper }}] {{ .CommonLabels.alertname }} ({{ .Alerts | len }})'
          X-SMTPfast-Category: transactional
```

Keep the file in an `alertmanager` directory, with the API key in `alertmanager/secrets/smtp_password` and nothing else in that file. Alertmanager trims surrounding whitespace, so a trailing newline from `echo` is harmless, but `printf` keeps the file clean:

```bash
install -d -m 700 alertmanager/secrets
printf '%s' 'YOUR_SMTPFAST_API_KEY' > alertmanager/secrets/smtp_password
chmod 600 alertmanager/secrets/smtp_password
```

Replace the `example.com` addresses with real ones before you test: SMTPfast, like most relays, refuses reserved example domains.

A few lines of the file deserve a note. The `to` field takes a comma-separated list, and Alertmanager sends one message to all of them. The `Subject` header replaces the default subject template; drop it if you like the default. And the `null` receiver has no integrations, so routing `info` alerts to it silences them on purpose.

Check the file before you deploy it:

```terminal
{
  "title": "amtool",
  "steps": [
    { "cmd": "amtool check-config alertmanager.yml", "output": "Checking 'alertmanager.yml'  SUCCESS\nFound:\n - global config\n - route\n - 0 inhibit rules\n - 2 receivers\n - 0 templates" },
    { "comment": "which receiver gets an alert with these labels?" },
    { "cmd": "amtool config routes test --config.file=alertmanager.yml alertname=DiskAlmostFull severity=critical", "output": "team-email" },
    { "cmd": "amtool config routes test --config.file=alertmanager.yml alertname=Watchdog severity=info", "output": "null" }
  ]
}
```

`check-config` catches syntax errors and a missing port. It does not connect to the smarthost, so a wrong key or a blocked port shows up only when the first alert fires.

## Step 3: Run it in Docker Compose

The official image runs as the `nobody` user, reads `/etc/alertmanager/alertmanager.yml`, and keeps its state in `/alertmanager`, per its [Dockerfile](https://github.com/prometheus/alertmanager/blob/v0.35.1/Dockerfile). Mount the whole `alertmanager` directory there, read-only:

```yaml
services:
  alertmanager:
    image: prom/alertmanager:v0.35.1
    ports:
      - '127.0.0.1:9093:9093' # no auth on the UI and API; keep it off the internet
    volumes:
      - ./alertmanager:/etc/alertmanager:ro # alertmanager.yml and secrets/
      - alertmanager-data:/alertmanager
    restart: unless-stopped

volumes:
  alertmanager-data:
```

The `nobody` user must be able to read the password file. With the modes above, owned by your user, it cannot, and every send fails with a `permission denied` error (shown in the errors section). Give the secrets directory and the file to uid 65534 with `sudo chown -R 65534:65534 alertmanager/secrets`; the modes stay strict, and you edit the key with `sudo`. The config file only needs to be world-readable, which it is by default.

We mount the directory rather than single files on purpose. A single-file bind mount follows the file's inode, so an editor that saves by writing a new file and renaming it leaves the container reading the old config or the old key.

After changing `alertmanager.yml`, reload without a restart with `curl -X POST http://127.0.0.1:9093/-/reload`. Changing only the key in the password file needs no reload at all.

## Step 4: Kubernetes with kube-prometheus-stack

kube-prometheus-stack runs Alertmanager through the Prometheus Operator, and the chart's `alertmanager.config` value becomes the config file. Keep the API key out of the values file: put it in a Secret and mount it with `alertmanagerSpec.secrets`, which the [operator API reference](https://prometheus-operator.dev/docs/api-reference/api/) mounts at `/etc/alertmanager/secrets/<secret-name>/` in the Alertmanager container.

```bash
kubectl -n monitoring create secret generic alertmanager-smtp \
  --from-literal=password='YOUR_SMTPFAST_API_KEY'
```

```yaml
# values.yaml for kube-prometheus-stack (checked against chart 96.14.0)
alertmanager:
  alertmanagerSpec:
    secrets:
      - alertmanager-smtp
  config:
    global:
      resolve_timeout: 5m
      smtp_smarthost: smtp.smtpfa.st:587
      smtp_from: 'Alertmanager <alertmanager@alerts.example.com>'
      smtp_hello: alertmanager.example.com
      smtp_auth_username: smtpfast
      smtp_auth_password_file: /etc/alertmanager/secrets/alertmanager-smtp/password
    route:
      receiver: team-email
      group_by: ['namespace', 'alertname']
      group_wait: 30s
      group_interval: 5m
      repeat_interval: 4h
      routes:
        - receiver: 'null'
          matchers:
            - alertname = "Watchdog"
        - receiver: 'null'
          matchers:
            - severity = "info"
    receivers:
      - name: 'null'
      - name: team-email
        email_configs:
          - to: 'oncall@example.com'
            send_resolved: true
            headers:
              X-SMTPfast-Category: transactional
```

Helm merges your maps into the chart's defaults but replaces lists whole. So once you set `receivers`, the chart's default list, which holds the `null` receiver, is gone. Keep `null` in your list, as above, and keep the route that sends the always-firing `Watchdog` alert to it, or your inbox gets that alert every 4 hours.

The operator also has an `AlertmanagerConfig` resource, where `emailConfigs` takes `authPassword` as a reference to a key in a Secret. It suits teams that own their own routes per namespace. For one shared email route, the Helm values above are simpler to read.

## Step 5: Fire a test alert

You do not have to wait for a real incident. `amtool alert add` posts an alert straight to Alertmanager, which routes and groups it like any other:

```bash
amtool --alertmanager.url=http://127.0.0.1:9093 alert add \
  alertname=TestEmail severity=critical \
  --annotation='summary="Test alert from amtool"'
```

Quote annotation values that contain spaces with inner double quotes, as above. Without them, `amtool` 0.35.1 logs a long warning about falling back to the old matcher parser.

Alertmanager hands the email to the relay after `group_wait`, 30 seconds here. If nothing arrives, read the Alertmanager log: the first failed attempt is logged at `WARN` with the error, usually the SMTP reply, and a retry cycle that gives up is logged at `ERROR`. In Kubernetes, port-forward the Alertmanager service first and use the same command.

The alert resolves on its own after `resolve_timeout`, 5 minutes by default. With `send_resolved: true`, the resolved email goes out on the next `group_interval` tick after that, so expect it 5 to 10 minutes after the first one.

## The errors you will see, and what each means

These lines come from running Alertmanager 0.35.1 against SMTPfast with a fake key on 30 December 2026, using test variants of the config above. They are excerpts: we shortened the paths to the ones in this post and dropped a repeated copy of the permission error, which Alertmanager logs once per auth mechanism. The first failure of a cycle logs `msg="Notify attempt failed, will retry later"` with the error in `err=`:

```text
# Wrong key on port 587
err="*smtp.plainAuth auth: 535 \"Authentication failed\""

# smtp_require_tls: false on port 2525
err="send MAIL command: 530 \"Authentication required\""

# Password file not readable by the Alertmanager process
err="find auth mechanism: could not read /etc/alertmanager/secrets/smtp_password: open /etc/alertmanager/secrets/smtp_password: permission denied"

# smarthost without a port, from amtool check-config
FAILED: address smtp.smtpfa.st: missing port in address
```

The second line is the confusing one. With `require_tls` off on a port other than 465, Alertmanager never starts TLS, the relay never offers `AUTH`, and Alertmanager quietly skips authentication. The relay then refuses the sender with "Authentication required", which sends people looking for a wrong password when the real fix is to turn TLS back on.

| Error                                                                                      | Cause                                                      | Fix                                                                |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------ |
| `535 "Authentication failed"`                                                              | Wrong username or key, or a key without `email:send`       | Check the key; the SMTPfast username is always `smtpfast`          |
| `send MAIL command: 530 "Authentication required"`                                         | TLS was skipped, so authentication was skipped too         | Set `smtp_require_tls: true` and use 587 or 2525                   |
| `does not advertise the STARTTLS extension`                                                | The server or port has no STARTTLS                         | Use the provider's STARTTLS port, or 465 if it offers implicit TLS |
| `could not read ...: permission denied`                                                    | The password file is not readable by the Alertmanager user | Fix the owner or mode (Step 3)                                     |
| `delivery failure: 550 "This API key can only send from addresses at alerts.example.com."` | `smtp_from` is outside the key's sending domain            | Set `smtp_from` on that domain                                     |
| `delivery failure: 451 "This API key's sending limit of 60 emails per hour is reached."`   | The key's hourly cap                                       | Wait for the window, or fix the noisy route                        |

The STARTTLS text is from Alertmanager's source. The last two rows combine Alertmanager's `delivery failure:` prefix with SMTPfast's reply text from its code; we did not trigger them with a real key. SMTPfast checks the sender and the recipients after the message is sent with `DATA`, so those problems show up as a delivery failure rather than at `MAIL FROM`.

One behaviour is worth knowing for all of these. Alertmanager 0.35.1 retries SMTP rejections, even permanent ones such as a `550`, until the group interval runs out; only problems in its own config, templates or message building stop at the first attempt. Our wrong-key run, with a 30-second group interval for the test, logged `notify retry canceled after 9 attempts` at `ERROR` level when the interval ran out, then started again on the next one. A broken credential therefore fills the log, not the inbox.

## Keep an alert storm from becoming an email storm

Alertmanager groups alerts before it notifies. Alerts with the same values for the `group_by` labels go into one email, sent `group_wait` after the first one fires. Changes to the group go out at most every `group_interval`, and an unchanged firing group is repeated every `repeat_interval`. The defaults are 30 seconds, 5 minutes and 4 hours.

Two choices make email volume worse in practice. Grouping by a label with many values, such as `instance`, turns one outage into one email per host. A short `repeat_interval` on a noisy rule sends the same email all night. Our [alert fatigue post](/posts/alert-fatigue-measured) measured how much routing and grouping choices change the number of pages, and the same logic applies to email.

The per-hour limit on the API key is the backstop. Once Alertmanager reaches it, SMTPfast answers with the temporary `451` above until the hour's window ends, and Alertmanager keeps retrying. Set the limit well above your normal hourly volume, because during a real incident it also blocks the alerts you want. SMTPfast's [free plan](https://smtpfa.st/pricing) includes 3,000 emails a month and one sending domain (pricing page, 30 December 2026), and the plan's limit is 100 emails an hour across the account. The monthly allowance counts each recipient, so budget for every group's firing email, its resolved email and its repeats, times the number of addresses. Fifty incidents a day with a firing and a resolved email each, to one address, use up the whole month.

Alertmanager 0.35 can also thread emails. With `threading: {enabled: true, thread_by_date: daily}` in an `email_configs` entry, every notification for the same group carries the same `References` and `In-Reply-To` headers, so mail clients show them as one conversation per group and day. Set `thread_by_date` explicitly: in our test, `amtool check-config` 0.35.1 rejected `enabled: true` on its own. Threading also needs a relay that passes those headers on, and SMTPfast's SMTP bridge currently forwards only custom headers that start with `X-`, so through SMTPfast each notification arrives as its own email.

## Email cannot tell you that Alertmanager is down

If Prometheus, Alertmanager or the network path to the relay breaks, no email arrives, and silence looks the same as "all quiet". kube-prometheus-stack ships the `Watchdog` alert for this: it always fires, so a missing notification means the pipeline is broken. Route it to a dead man's switch service that alerts you when the heartbeat stops, not to email. Our [on-call rotation and escalation policy guide](/posts/on-call-rotation-escalation-policy-guide) covers where email fits next to paging for the alerts that need someone awake.

## Choosing a relay

Any provider that accepts `PLAIN` or `LOGIN` authentication over STARTTLS, or over implicit TLS on port 465, works with the settings above. A server that only offers `CRAM-MD5` needs `smtp_auth_secret_file` instead of the password file. Change `smtp_smarthost`, `smtp_auth_username` and the password file, set `smtp_from` to a sender the provider allows, and drop the `X-SMTPfast-Category` header.

Amazon SES is the usual low-cost choice if you already run on AWS. Postmark and Mailgun both offer port 2525 for networks that block 587. Google Workspace's SMTP relay works for internal alerts if your company already pays for it. A local Postfix that relays to your provider also works and queues mail when the provider is down, at the cost of one more service to run. Our [SMTPfast vs Resend comparison](/comparisons/smtpfast-vs-resend) puts two of the hosted options side by side.

For alert email, three things matter more than price: a port your network does not block, a key that can only send, and a cap on how much one key can send. Whichever you pick, publish SPF, DKIM and DMARC for the sending domain, so alerts are less likely to land in spam.

## What we would do

We would give Alertmanager its own send-only key, restricted to our alert domain and our team's addresses, capped per hour, and set to transactional so nobody can unsubscribe from alerts by accident. The key goes in a file, mounted from a Secret in Kubernetes, never inline in `alertmanager.yml`.

We would leave `smtp_require_tls` on, set `smtp_hello` to a real hostname and `send_resolved: true`, and route only alerts that need a person to email. Then we would fire a test with `amtool` after every Alertmanager upgrade and send `Watchdog` to a heartbeat service. If you are still choosing a monitoring stack, the [Prometheus vs Datadog comparison](/comparisons/prometheus-vs-datadog) covers how alerting differs between them.

## What we did not check

- We did not deliver a real email. The log lines come from Alertmanager 0.35.1 running on our machine against SMTPfast with a fake key, so authentication failed before anything was sent. The `550` and `451` rows are built from Alertmanager's and SMTPfast's source, not observed.
- We did not run the Docker Compose file or install the Helm chart. The image details come from Alertmanager's Dockerfile for 0.35.1, and the Helm values from kube-prometheus-stack 96.14.0's `values.yaml` and the Prometheus Operator API reference, all read on 30 December 2026. We checked both Alertmanager configs with `amtool check-config`.
- We did not test port 465 or `force_implicit_tls`, because SMTPfast does not listen on 465.
