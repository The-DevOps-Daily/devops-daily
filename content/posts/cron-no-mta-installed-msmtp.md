---
title: 'No MTA Installed, Discarding Output: Fix Cron Email With msmtp'
excerpt: 'Cron logs "No MTA installed, discarding output" when a job prints something and the server has no way to send mail. Here is how to fix it with msmtp and an SMTP relay, send systemd failures by email too, get around blocked SMTP ports on cloud servers, and keep a failing job from sending 1,440 emails a day.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2027-01-08'
publishedAt: '2027-01-08T15:00:00Z'
updatedAt: '2027-01-08T15:00:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Linux
  - Cron
  - systemd
  - Email
  - SMTP
  - msmtp
---

If your syslog or journal has lines like this one, a cron job printed something and cron had nowhere to send it:

```text
CRON[7245]: (CRON) info (No MTA installed, discarding output)
```

Cron collects whatever a job writes to stdout and stderr and mails it to the job's owner, or to `MAILTO`. To send mail it runs `/usr/sbin/sendmail`. Many minimal and cloud images of Ubuntu and Debian ship without a mail transport agent (MTA), so that program does not exist, and cron drops the output. `ls -l /usr/sbin/sendmail` tells you which case you are in. If the output was an error message, nobody sees it.

The fix is small: install msmtp as the `sendmail` program and point it at an SMTP relay. This post sets that up, adds email alerts for failed systemd services, and covers the three things that usually go wrong: blocked SMTP ports on cloud servers, a From address the relay rejects, and a broken job that sends an email every minute. We use SMTPfast as the relay in the examples. SMTPfast is our product; the msmtp setup is the same for any provider, and the port table below lists a few others.

## Why msmtp and not Postfix

msmtp is an SMTP client that can stand in for `sendmail`. It takes the message from cron, opens one authenticated TLS connection to your relay, and hands the message over. There is no daemon, no queue and no open port on the server.

Postfix can do the same job as a relay-only MTA, and it adds a local queue that retries when the relay is down. That matters on a mail-heavy server. For a server that only sends a handful of alerts, the queue is the one thing you give up with msmtp, and we cover how to live without it further down.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "cron job", "sub": "prints an error", "icon": "gear", "tone": "slate" },
    { "label": "/usr/sbin/sendmail", "sub": "msmtp", "icon": "box", "tone": "blue" },
    { "label": "SMTP relay", "sub": "STARTTLS, port 2525", "icon": "lock", "tone": "violet" },
    { "label": "Your inbox", "sub": "oncall@", "icon": "check", "tone": "green" }
  ]
}
```

## Prerequisites

- A Debian 12 or Ubuntu 24.04 (or newer) server where you have root. The configuration below needs msmtp 1.8.20 or later; on Ubuntu 22.04, which ships 1.8.16, leave out the `allow_from_override` line. Package names differ on other distributions; the msmtp configuration does not.
- An SMTP relay account with a sending domain you have verified (SPF and DKIM set up), which makes it less likely that the alerts end up in spam.
- An inbox for the alerts, ideally a shared one such as `oncall@` or `alerts@`.

## Step 1: Install msmtp as the system sendmail

Two packages: `msmtp` is the client, and `msmtp-mta` adds the `/usr/sbin/sendmail` symlink that cron looks for.

```bash
sudo apt-get update
sudo apt-get install msmtp msmtp-mta moreutils
```

`moreutils` is for the `chronic` command in Step 5. If the server already has an MTA such as Postfix or Exim, APT will offer to remove it, because only one package can provide `sendmail`. Read the list of removals before you confirm.

The install asks whether to enable msmtp's AppArmor profile. The default is no. If you say yes, msmtp can only read its config from the usual places and can only run a short list of password helpers, which can cause confusing permission errors if you later use `passwordeval` with your own script.

`msmtp-mta` also ships `msmtpd`, a small local SMTP server, which the package installs disabled. You do not need it for cron or systemd.

## Step 2: Create narrow SMTP credentials

Use credentials that can only send, and only to your own team. If they leak from the server, that limits what someone can do with them.

With SMTPfast, the SMTP settings from the [SMTP docs](https://smtpfa.st/docs/smtp) are:

```text
Host:     smtp.smtpfa.st
Port:     587 or 2525
Security: STARTTLS
Username: smtpfast
Password: an API key with the email:send scope
```

Create a separate API key for each server or group of servers, with these settings from the [API key docs](https://smtpfa.st/docs/api-keys):

- Scope `email:send` only.
- SMTP category `transactional`. Cron cannot add SMTPfast's category header, so the key's setting decides. The default, marketing, adds an unsubscribe header, and someone who unsubscribes would stop getting alerts.
- Allowed recipients, such as `@example.com`: the key can then only send to your own domain, and SMTPfast refuses the whole message if any recipient is outside the list.
- A sending domain, so the key can only send from that domain.
- A per-hour send limit, such as 30. More on why in Step 5.

Other relays have their own versions of this. Postmark, for example, gives each server its own token, and Amazon SES's IAM-based SMTP credentials belong to an IAM user whose policy you control. Whichever you use, do not reuse your application's sending key on every server.

### Use port 2525 on cloud servers that block SMTP

Many cloud providers block outgoing SMTP ports to stop spam. DigitalOcean [blocks ports 25, 465 and 587 on all Droplets](https://docs.digitalocean.com/support/why-is-smtp-blocked/) and recommends a third-party email service instead. msmtp then fails with a connection error, and the alert is lost.

Most relays also listen on another port for this reason:

| Relay    | STARTTLS ports                                                                                         | Implicit TLS ports |
| -------- | ------------------------------------------------------------------------------------------------------ | ------------------ |
| SMTPfast | [587, 2525](https://smtpfa.st/docs/smtp)                                                               | none               |
| Postmark | [25, 587, 2525](https://postmarkapp.com/developer/user-guide/send-email-with-smtp)                     | none listed        |
| Mailgun  | [25, 587, 2525](https://documentation.mailgun.com/docs/mailgun/user-manual/sending-messages/send-smtp) | 465                |
| Resend   | [25, 587, 2587](https://resend.com/docs/send-with-smtp)                                                | 465, 2465          |

On a Droplet, use 2525 (or 2587 with Resend). On a host with no block, 587 is the standard submission port and works the same.

## Step 3: Configure msmtp

Create `/etc/msmtprc` readable by root only before you put the API key in it, then edit it:

```bash
sudo install -m 600 -o root -g root /dev/null /etc/msmtprc
sudoedit /etc/msmtprc
```

The system-wide configuration:

```text
# /etc/msmtprc
defaults
auth            on
tls             on
tls_starttls    on
syslog          LOG_MAIL
aliases         /etc/aliases
set_from_header on
allow_from_override off

account         default
host            smtp.smtpfa.st
port            2525
user            smtpfast
password        YOUR_SMTPFAST_API_KEY
from            alerts@example.com
```

msmtp checks the relay's certificate against the system CA store by default, so no `tls_trust_file` line is needed. `syslog LOG_MAIL` writes one line per message to the journal, which is the first place to look when an alert does not arrive.

### Why set_from_header matters

The relay only sends from an address on a domain you have verified, and it reads that address from the message's From header. Cron writes its own From header with a local user name such as `root`, which is not an address on your domain, so the relay rejects the message. With SMTPfast, the SMTP bridge takes the From header first and only falls back to the envelope sender when there is no From header.

`set_from_header on` makes msmtp replace any From header with the `from` address, and `allow_from_override off` stops a program from changing the envelope sender with `-f`. Every message sent through this msmtp account then comes from `alerts@example.com`, whatever program handed it over.

### Map local users to real addresses

Cron sends to local user names (`root`, or the owner of the crontab). The `aliases` file tells msmtp where those go:

```text
# /etc/aliases
root: oncall@example.com
default: oncall@example.com
```

`default` catches any local name that is not listed. Aliases change only the envelope recipients, not the To header. That is fine for cron mail: SMTPfast uses the envelope recipients when the To header is not a full address.

### Keep the API key readable by root only

The `install -m 600` command above created the file readable and writable by root only. Since version 1.8.22, Debian's msmtp is no longer setgid, so it reads `/etc/msmtprc` with the permissions of the user who runs it. A file only root can read means only root's jobs can send mail. That is what you want on most servers: put alerting jobs in root's crontab or in system units. If other users must send mail, they need their own `~/.msmtprc` with their own key, not read access to root's.

### Check the settings msmtp will use

Print the settings without sending anything:

```bash
sudo msmtp --pretend root < /dev/null | grep -E '^(host|port|from|set_from_header|allow_from_override) ='
```

The output should show port 2525, your `from` address, `set_from_header = on` and `allow_from_override = off`. We checked this file with msmtp 1.8.23 from Debian 12. Name the account `default` as above: a variant with a named account plus the common `account default : smtpfast` line printed `from = (not set)` once `allow_from_override off` was in `defaults`, so check the output whichever layout you use.

## Step 4: Send a test message

Send one message by hand to test the path from `sendmail` to your inbox:

```bash
printf 'Subject: msmtp test from %s\n\nIf you can read this, msmtp and the relay work.\n' "$(hostname)" \
  | sudo /usr/sbin/sendmail root
```

Then check the log line msmtp wrote:

```bash
sudo journalctl -t msmtp -n 5 --no-pager
```

A message the relay accepted has `smtpstatus=250` and `exitcode=EX_OK` in that line. Accepted is not the same as delivered, so if nothing arrives, check the relay's logs for a bounce. Typical failures are an authentication error for a wrong key, a connection error or timeout for a blocked port, and a rejection or failed send for a From domain you have not verified. For a closer look at what happens on the wire, we walked through an SMTP session one command at a time in [send an email by hand with raw SMTP](/posts/send-an-email-by-hand-raw-smtp).

## Step 5: Send cron email only when a job fails

Cron mails any output, not only errors. A backup script that prints "done" every night trains everyone to ignore the alert folder within a week. Make jobs quiet on success, and set where the mail goes at the top of root's crontab (`sudo crontab -e`):

```text
MAILTO=oncall@example.com

# chronic (from moreutils) prints the output only if the command fails
15 3 * * * chronic -v /usr/local/bin/backup.sh
*/5 * * * * chronic -v /usr/local/bin/check-disk.sh
```

`chronic` runs the command, keeps its output, and prints it only when the exit code is not zero, so cron only has something to mail when the job fails. Cron sends nothing when a job prints nothing, so a script that fails silently would never alert. `-v` makes chronic add the exit code (`RETVAL: 1`) to the output of a failed run, which guarantees there is something to mail.

To test the whole cron path once, add a temporary line such as `* * * * * echo "cron mail test"`, wait for the email, and remove the line. If you are unsure what a schedule like `*/5` means, check it in the [cron expression simulator](/games/cron-expression-simulator).

### Stop one broken job from sending 1,440 emails a day

A job that runs every minute and starts failing sends one email per failed run: 60 an hour, 1,440 a day. That fills the inbox, can use up a free plan's monthly quota in two or three days, and teaches everyone to filter the alerts away.

The per-hour limit on the API key from Step 2 is the backstop. Once the key reaches it, SMTPfast refuses further sends from that key until its hourly window ends (the window starts at the key's first send in it). The first few alerts have already told you what you need, but the cap also blocks alerts from other jobs that share the key, so keep the limit well above your normal hourly volume. Then fix the noise at the source: run frequent jobs less often if you can, and for health checks, alert from your monitoring system, which can deduplicate, instead of from cron.

## Step 6: Email when a systemd service fails

systemd timers do not mail output the way cron does, but a unit can start another unit when it fails with `OnFailure=`. One template unit can send the alert for every service on the server.

First, a small script that mails the status and the last log lines of a unit:

```bash
#!/bin/sh
# /usr/local/bin/systemd-email: mail the status of a failed unit
unit="$1"

/usr/sbin/sendmail -t <<EOF
To: oncall@example.com
Subject: [$(hostname)] $unit failed

$(systemctl status --full --no-pager "$unit" 2>&1)

Last 50 log lines:
$(journalctl -u "$unit" -n 50 --no-pager 2>&1)
EOF
```

```bash
sudo chmod 755 /usr/local/bin/systemd-email
```

Then the template unit that runs it:

```ini
# /etc/systemd/system/notify-email@.service
[Unit]
Description=Email the status of %i

[Service]
Type=oneshot
ExecStart=/usr/local/bin/systemd-email %i
```

Add one line to every unit you want alerts for. `%n` is replaced with the full name of the unit that failed:

```ini
# /etc/systemd/system/backup.service
[Unit]
Description=Nightly backup
OnFailure=notify-email@%n.service

[Service]
Type=oneshot
ExecStart=/usr/local/bin/backup.sh
```

Reload systemd and test the whole path with a unit that always fails:

```bash
printf '[Unit]\nOnFailure=notify-email@%%n.service\n\n[Service]\nType=oneshot\nExecStart=/bin/false\n' \
  | sudo tee /etc/systemd/system/fail-test.service
sudo systemctl daemon-reload
sudo systemctl start fail-test.service # fails, which starts notify-email@fail-test.service.service
```

Once the email arrives, delete `fail-test.service` and reload again. systemd services send their stdout and stderr to the journal by default, subject to journald's retention settings, so the email only needs to say that something failed and show enough to start looking. In [six ways a cron job fails quietly](/posts/cron-failure-modes-smallest-fix), we reproduced the "No MTA installed" case and measured `OnFailure=` firing in the same second as the failure.

## What this setup does not catch

msmtp sends the message immediately or fails. If the relay is unreachable when a job fails, msmtp exits with an error, cron logs it, and the alert is lost. For alerts that must not be lost, run Postfix as a relay-only MTA, which queues and retries, or use the `msmtpq` queue script that Debian ships in `/usr/libexec/msmtp`.

Email also only reports failures that happen. A job that never runs, because the timer was disabled or the server is off, sends nothing. Pair the email alerts with a dead-man check from outside the server: the job pings a URL when it succeeds, and the monitoring service alerts when the ping does not arrive on time.

And the alerts are only as reliable as their delivery. Publish SPF, DKIM and DMARC for the sending domain; our post on [what changed in DMARCbis](/posts/dmarcbis-what-changed-new-dmarc) covers the DMARC side.

## Choosing a relay

Any provider with SMTP credentials works with the configuration above. Change `host`, `port`, `user` and `password`, and make sure the `from` address is on a domain verified with the new provider. On a STARTTLS port keep `tls_starttls on`; on an implicit TLS port such as 465 or 2465, set `tls_starttls off`.

For server alerts, three things matter more than price. Check that the relay listens on a port your host does not block, that you can create a key that only sends, and that you can cap how much one key sends. SMTPfast's [free plan](https://smtpfa.st/pricing) includes 3,000 emails a month and one sending domain, which covers alerts for a small fleet. Our [SMTPfast vs Resend comparison](/comparisons/smtpfast-vs-resend) compares two of the options in more detail.

## What we would do

On every server, we would install msmtp and msmtp-mta, give each server or group its own send-only key limited to our own domain and capped per hour, and keep `/etc/msmtprc` readable by root only. We would set `set_from_header on`, because cron's own From header is not an address the relay will send from, and the failure is easy to miss when the setup otherwise looks correct.

Then we would wrap cron jobs in `chronic -v` and give systemd units an `OnFailure=` handler, so that an email from a server always means something is broken. We would add an outside dead-man check for the jobs that matter most, because email can only report failures that happen.
