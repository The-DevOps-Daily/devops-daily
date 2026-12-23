---
title: 'PgBouncer 1.26.2: Which of 10 Fixes Matter for Your Config'
excerpt: 'PgBouncer 1.26.2 fixes ten CVEs, four of them rated critical. We mapped each one to the settings that expose you, wrote a script that reads your pgbouncer.ini and tells you which fixes apply, and measured how fast distros and images shipped the release.'
category:
  name: 'Security'
  slug: 'security'
date: '2026-12-29'
publishedAt: '2026-12-29T15:00:00Z'
updatedAt: '2026-12-29T15:00:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Security
  - PostgreSQL
  - PgBouncer
  - CVE
  - Patch Management
  - Kubernetes
---

PgBouncer 1.26.2 came out on 15 December 2026 with ten security fixes. Four have a critical CVSS score, and the worst one, rated 9.9, lets a client with one valid login run SQL as a different user in a different database. That one only happens in transaction or statement pooling mode, the modes you pick when many clients share a few server connections.

The ten fixes do not all apply to every install. A config that keeps PgBouncer's defaults (session pooling, `md5` auth, no `auth_user`) is touched by four of them: memory bugs that can crash the process, none of which lets anyone log in. The authentication bypasses need a setting you chose: transaction pooling, `auth_user` with `auth_query`, SCRAM with empty passwords, or an HBA file with LDAP rules.

Our advice: if you use transaction pooling or `auth_query`, upgrade this week and do not wait for your distribution. On day 8, Debian stable, every Ubuntu release except the development one, Alpine 3.25, Fedora and EPEL still shipped an older version. The PostgreSQL project's own repositories had 1.26.2 within an hour.

This is a patching guide. It describes each bug at the level of the changelog and the CVE records, and it contains no exploit code and no attack steps.

## Key numbers

| What                                               | Value                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------- |
| Security fixes in 1.26.2                           | 10 CVEs, CVSS 5.9 to 9.9 (4 critical, 4 high)                     |
| Fixes that apply with all defaults (1.26.1)        | 4, all crashes or memory errors                                   |
| Fixes that apply to our Kubernetes sample (1.26.1) | 7 (transaction pooling, SCRAM, `auth_user`)                       |
| Fastest package                                    | PGDG yum for RHEL, 15 minutes after the release                   |
| Distro channels still without 1.26.2 on 23 Dec     | Debian 12/13, Ubuntu 24.04/26.04/26.10, Alpine 3.25, Fedora, EPEL |

## Prerequisites

- The `pgbouncer.ini` you run, plus the `auth_file` and `auth_hba_file` it points to
- The version you run: `pgbouncer --version`, or `SHOW VERSION;` on the admin console
- Python 3.7 or later for the checker script (standard library only)

## The ten fixes and the settings that expose you

Every fix depends on two things: your version, and one or two settings. The table lists each CVE with the setting that turns it on, the affected versions from the CVE record, and whether PgBouncer's defaults are enough. CVSS scores are the ones the PostgreSQL CNA published in the [CVE records](https://www.cve.org/CVERecord?id=CVE-2026-145683) on 16 December.

| CVE             | CVSS | What goes wrong                                             | You are exposed when                                            | Versions         | Default?          |
| --------------- | ---- | ----------------------------------------------------------- | --------------------------------------------------------------- | ---------------- | ----------------- |
| CVE-2026-145683 | 9.9  | Part of a packet reaches another user's server connection   | `pool_mode = transaction` or `statement`, anywhere              | before 1.26.2    | No                |
| CVE-2026-145679 | 9.8  | Replication logins are checked against the wrong HBA rule   | `auth_type = hba` and the HBA file has `ldap` rules             | 1.25.0 to 1.26.1 | No                |
| CVE-2026-145680 | 9.8  | SCRAM accepts an empty password                             | `auth_type = scram-sha-256` and users with no stored password   | before 1.26.2    | No                |
| CVE-2026-145678 | 9.1  | The string `md5` works as a password                        | `auth_user` set, and roles whose password is expired or missing | 1.6.0 to 1.26.1  | No                |
| CVE-2026-145682 | 8.8  | A client's queries run as `auth_user`                       | `auth_query` with `plain`, `trust`, `cert` or `peer` auth       | before 1.26.2    | No                |
| CVE-2026-145681 | 8.5  | Double free when memory runs out during a Parse message     | `max_prepared_statements` above 0                               | 1.21.0 to 1.26.1 | Yes, since 1.24.0 |
| CVE-2026-145684 | 8.4  | Use-after-free when a database is killed                    | Any config, when you run `KILL` or remove a database and reload | before 1.26.2    | Yes               |
| CVE-2026-145686 | 7.5  | An over-long password stalls or crashes PgBouncer           | Clear-text password auth for users with a SCRAM secret          | before 1.26.2    | No                |
| CVE-2026-145687 | 5.9  | A too-long user name makes PgBouncer read freed memory      | `log_connections = 1`                                           | 1.23.0 to 1.26.1 | Yes               |
| CVE-2026-145685 | 5.9  | Stack overflow of up to 45 bytes during SCRAM to the server | A PostgreSQL server you connect to is malicious                 | 1.25.2 to 1.26.1 | Yes               |

### Transaction and statement pooling (CVE-2026-145683)

In transaction and statement mode, PgBouncer could hand a server connection back to the pool while a client was still in the middle of sending a packet to it, for example a large `CopyData` message. The rest of that packet then went to whichever connection reused the slot next, which could belong to another pool logged in as another user. The [changelog](https://www.pgbouncer.org/changelog.html) says a client with one valid login could use this to run SQL as that other user.

Session pooling, the default, is not affected. That makes this the fix where the mode you set matters most. Check `[databases]` and `[users]` too, because both accept a per-entry `pool_mode`, and a single `pool_mode=transaction` there is enough. The [PgBouncer section of our PostgreSQL production guide](/guides/introduction-to-postgres/10-production-best-practices) uses transaction mode too, so if you followed it, this fix applies to you.

### auth_user and auth_query (CVE-2026-145678, CVE-2026-145682)

When `auth_user` is set, PgBouncer looks up users that are not in `auth_file` by running `auth_query` against the database. Two of the fixes are in that path.

CVE-2026-145678 is the older bug: since 1.6.0, when `auth_query` returned a NULL password, PgBouncer stored the string `md5` as the password and then accepted it. The default `auth_query` returns NULL for roles whose `VALID UNTIL` is in the past, and any query returns NULL for a role that has no password. The changelog notes that this undoes the fix for CVE-2025-2291 in 1.24.1, which was about exactly those expired passwords. It applies with `plain`, `md5` and `scram-sha-256` auth.

CVE-2026-145682 is a race in the same lookup. PgBouncer resumed a client's login before it detached the client from the `auth_user` connection that ran the query, so a client could finish logging in while still holding that connection, and its queries ran with `auth_user`'s privileges. This affects `plain`, `trust`, `cert` and `peer` auth. `md5`, `scram-sha-256` and `pam` are not affected.

Also check per-database settings here: an `auth_user=` inside a `[databases]` connection string turns `auth_query` on for that database even when the global setting is empty.

### SCRAM and empty passwords (CVE-2026-145680)

With `auth_type = scram-sha-256`, PgBouncer accepted a SCRAM login with an empty password for any user whose stored password was empty. The CVE record lists three cases: a user in `auth_file` with `""` as the password, a user removed from `auth_file` followed by a reload, and, when `auth_user` is set, password-less entries such as the built-in `pgbouncer` admin user when `auth_query` returns no row for them. After the upgrade, these users fail SCRAM like a wrong password.

The middle case is easy to miss, because it leaves no trace in the file. If you removed users from `auth_file` and ran `RELOAD` instead of a restart, assume you are in range.

### HBA files with LDAP rules (CVE-2026-145679)

LDAP support in the HBA file arrived in 1.25.0, and so did this bug. With `auth_type = hba` and an `ldap` rule for normal (non-replication) connections, PgBouncer checked the wrong rule for replication connections. The changelog says an unauthenticated client could then log in as any user that has no entry in `auth_file`. If your HBA file has no `ldap` method, or you are on 1.24 or older, this one does not apply.

### Clear-text passwords (CVE-2026-145686)

With `auth_type = plain`, or a `password` rule in the HBA file, an unauthenticated client could send an over-long clear-text password and make PgBouncer unresponsive for every client. This needs users whose stored password is a SCRAM secret. A crash also needs `max_packet_size` raised above its default of 2147483647.

1.26.2 now rejects passwords longer than the maximum supported length before any check. LDAP and PAM authentication previously truncated such passwords, and now reject them as well, which is worth knowing before you upgrade (see the rollback section).

### The four that apply with defaults

The remaining four are memory bugs, and the defaults are enough to be in range. None of them is an authentication bypass.

CVE-2026-145681 needs prepared statement support, which has been on by default since 1.24.0 (`max_prepared_statements = 200`). An out-of-memory error while handling a Parse message could free prepared statement data twice and put a server connection with mismatched state back in the pool. Out-of-memory is the trigger, so this is hard to hit on a healthy host.

CVE-2026-145687 needs `log_connections`, which is on by default: an unauthenticated client could make PgBouncer read freed memory, and possibly crash, with a large startup message and a too-long user name. CVE-2026-145684 is a use-after-free when you `KILL` a database or remove it from the config and reload while a client is waiting, so it needs an operator action. CVE-2026-145685 completes an earlier fix for a stack overflow, and only a malicious PostgreSQL server can trigger it, which matters if PgBouncer connects to databases run by someone else.

### What TLS changes

None of the fixes depend on TLS settings. Five of them need no login (CVE-2026-145678, -145679, -145680, -145686 and -145687), so it matters who can reach port 6432 at all. With `client_tls_sslmode = verify-ca` or `verify-full`, PgBouncer requires TCP clients to use TLS with a valid client certificate, which should stop clients without one before the password check. We did not test how far such a client gets, so treat it as an extra layer on top of the upgrade.

`require` checks no certificate, and Unix socket connections skip TLS. If `listen_addr` is not set at all, PgBouncer only listens on its Unix socket.

## How urgent is it

The CVSS scores say "patch now" for four of the ten, but the other signals are calmer. CISA's enrichment on the CVE records, added on 16 December, lists exploitation as "none" for all ten. It marks four of them (CVE-2026-145678, -145679, -145680 and -145686) as automatable, which means an attacker could script them against many targets. None of the ten was in the KEV catalog version of 22 December (our [look at the CISA KEV catalog in numbers](/posts/cisa-kev-exploited-cves-in-numbers) explains what getting listed there means).

We read it like this: the auth bypasses are cheap to attempt and need only network access to PgBouncer, so an exposed pooler with `auth_query` or an LDAP HBA file is the most urgent case. A pooler on a private network, reachable only from your application pods, is still at risk from CVE-2026-145683, because any compromised client with one login can reach other users' data. Neither case should wait for the next maintenance window.

## Check your config with a script

The script below reads `pgbouncer.ini`, follows `%include` lines, and reads the `auth_hba_file` and `auth_file` it names when it can. It never connects to PgBouncer or PostgreSQL. Pass the version with `--version`, or let it ask the local `pgbouncer` binary. It exits with 1 when at least one fix applies, so you can run it in CI against the config in your repository.

```python
#!/usr/bin/env python3
"""Which PgBouncer 1.26.2 fixes matter for this pgbouncer.ini?

Usage: python3 check_pgbouncer_1262.py /etc/pgbouncer/pgbouncer.ini [--version 1.25.1]
Reads the config (and its %include files, auth_hba_file and auth_file when
readable). Never connects to PgBouncer or PostgreSQL.
"""
import argparse, os, re, shlex, subprocess, sys

def ver(s):
    return tuple(int(x) for x in re.findall(r"\d+", s)[:3])

def find(p, ini):
    # PgBouncer resolves relative paths from its working directory; fall back to the ini's folder
    return p if os.path.isabs(p) or os.path.exists(p) else os.path.join(os.path.dirname(os.path.abspath(ini)), p)

def parse_ini(path, cfg=None, section="pgbouncer"):
    cfg = cfg if cfg is not None else {"pgbouncer": {}, "databases": {}, "users": {}}
    for raw in open(path, encoding="utf-8", errors="replace"):
        line = raw.strip()
        if not line or line[0] in ";#":
            continue
        if line.lower().startswith("%include"):
            inc = line.split(None, 1)[1].strip()
            parse_ini(find(inc, path), cfg, section)
            continue
        m = re.match(r"\[(\w+)\]", line)
        if m:
            section = m.group(1).lower()
            cfg.setdefault(section, {})
            continue
        if "=" in line:
            k, v = line.split("=", 1)
            cfg.setdefault(section, {})[k.strip().strip('"').lower()] = v.strip()
    return cfg

def conn_params(value):
    # "host=db port=5432 pool_mode=transaction" -> dict
    out = {}
    try:
        toks = shlex.split(value, posix=True)
    except ValueError:
        toks = value.split()
    for tok in toks:
        if "=" in tok:
            k, v = tok.split("=", 1)
            out[k.lower()] = v
    return out

def hba_methods(path):
    rules = []  # (database field, method)
    for raw in open(path, encoding="utf-8", errors="replace"):
        f = raw.split("#", 1)[0].split()
        if len(f) < 4:
            continue
        if f[0] == "local":
            method = f[3]
        elif len(f) > 5 and re.fullmatch(r"[\d.]+|[0-9a-fA-F:]+", f[4]) and "/" not in f[3]:
            method = f[5]  # address and netmask in two columns
        else:
            method = f[4] if len(f) > 4 else ""
        rules.append((f[1], method.lower()))
    return rules

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ini")
    ap.add_argument("--version", help="PgBouncer version, e.g. 1.25.1 (default: ask the local binary)")
    a = ap.parse_args()

    v = a.version
    if not v:
        try:
            v = subprocess.run(["pgbouncer", "--version"], capture_output=True, text=True).stdout
        except OSError:
            v = ""
    v = ver(v) if v and re.search(r"\d", v) else None

    cfg = parse_ini(a.ini)
    g = cfg["pgbouncer"]
    rel = lambda p: find(p, a.ini)

    auth_type = g.get("auth_type", "md5").lower()
    dbs = {k: conn_params(v) for k, v in cfg["databases"].items()}
    users = {k: conn_params(v) for k, v in cfg["users"].items()}
    auth_query = bool(g.get("auth_user")) or any("auth_user" in d for d in dbs.values())
    modes = {g.get("pool_mode", "session").lower()}
    modes |= {d["pool_mode"].lower() for d in list(dbs.values()) + list(users.values()) if "pool_mode" in d}

    methods, hba_ldap_non_repl = {auth_type}, False
    if auth_type == "hba":
        hba = g.get("auth_hba_file")
        if hba and os.path.exists(rel(hba)):
            rules = hba_methods(rel(hba))
            methods = {m for _, m in rules}
            hba_ldap_non_repl = any(m == "ldap" and db != "replication" for db, m in rules)
        else:
            methods = {"unknown"}
            print("note: auth_hba_file not readable, HBA-based checks are guesses")
    methods = {"plain" if m == "password" else m for m in methods}

    empty_pw = False
    af = g.get("auth_file")
    af_read = bool(af) and os.path.exists(rel(af))
    if af_read:
        for line in open(rel(af), encoding="utf-8", errors="replace"):
            parts = re.findall(r'"((?:[^"]|"")*)"', line)
            if len(parts) >= 2 and parts[1] == "":
                empty_pw = True

    default_ps = "200" if (v is None or v >= (1, 24, 0)) else "0"
    prepared = int(g.get("max_prepared_statements", default_ps) or 0) > 0
    log_conn = g.get("log_connections", "1") not in ("0", "off", "no", "false")
    big_packets = int(g.get("max_packet_size", "2147483647")) > 2147483647
    scram = "scram-sha-256" in methods
    unknown = "unknown" in methods

    tx = "/".join(sorted(modes & {"transaction", "statement"}))
    weak = "/".join(sorted(methods & {"plain", "trust", "cert", "peer"})) or "HBA"
    # (CVE, CVSS, first affected version, applies?, depends on HBA rules?, condition, effect)
    checks = [
        ("CVE-2026-145683", 9.9, "0", bool(tx), False,
         f"pool_mode {tx}", "a client can run SQL as another user"),
        ("CVE-2026-145679", 9.8, "1.25.0", auth_type == "hba" and (hba_ldap_non_repl or unknown), True,
         "ldap rules in the HBA file", "replication logins are checked against the wrong rule"),
        ("CVE-2026-145680", 9.8, "0", (scram or unknown) and (empty_pw or auth_query or not af_read), True,
         "SCRAM with " + ("an empty password in auth_file" if empty_pw else "auth_user set" if auth_query else "auth_file not readable"),
         "an empty password is accepted"),
        ("CVE-2026-145678", 9.1, "1.6.0", auth_query and bool(methods & {"md5", "plain", "scram-sha-256", "unknown"}), True,
         "auth_user/auth_query", "expired or password-less roles accept the password md5"),
        ("CVE-2026-145682", 8.8, "0", auth_query and bool(methods & {"plain", "trust", "cert", "peer", "unknown"}), True,
         f"auth_query with {weak} auth", "queries can run as auth_user"),
        ("CVE-2026-145681", 8.5, "1.21.0", prepared, False,
         "max_prepared_statements > 0", "double free on out-of-memory while handling Parse"),
        ("CVE-2026-145684", 8.4, "0", True, False,
         "every config", "KILL, or removing a database and reloading, can crash PgBouncer"),
        ("CVE-2026-145686", 7.5, "0", bool(methods & {"plain", "unknown"}), True,
         "clear-text password auth", "an over-long password stalls PgBouncer" + (" or crashes it (max_packet_size raised)" if big_packets else "")),
        ("CVE-2026-145687", 5.9, "1.23.0", log_conn, False,
         "log_connections = 1 (default)", "a long user name makes PgBouncer read freed memory"),
        ("CVE-2026-145685", 5.9, "1.25.2", True, False,
         "every config", "only a malicious PostgreSQL server can trigger it"),
    ]

    print(f"PgBouncer version: {'.'.join(map(str, v)) if v else 'unknown (pass --version)'}")
    print(f"auth_type={auth_type} methods={','.join(sorted(methods))} pool_modes={','.join(sorted(modes))} "
          f"auth_query={'yes' if auth_query else 'no'} listen_addr={g.get('listen_addr', '(unix socket only)')}")
    if v and v >= (1, 26, 2):
        print("1.26.2 or later: all ten fixes are in.")
        return 0
    hits = 0
    for cve, score, first, applies, hba_based, cond, effect in checks:
        if not applies or (v and v < ver(first)):
            continue
        hits += 1
        if unknown and hba_based:
            print(f"  CHECK     {cve}  CVSS {score:<4} {effect} (depends on your HBA rules)")
        else:
            print(f"  AFFECTED  {cve}  CVSS {score:<4} {cond}: {effect}")
    if g.get("client_tls_sslmode", "disable") in ("verify-ca", "verify-full"):
        print("note: client certificates are required on TCP, which narrows the unauthenticated network paths")
    if v and v < (1, 26, 1):
        print("note: upstream security releases since this version also apply; distro packages may backport some")
    print(f"{hits} of 10 fixes apply to this config. Upgrade to 1.26.2.")
    return 1 if hits else 0

if __name__ == "__main__":
    sys.exit(main())
```

The script answers "is this setting on", and stops there. It cannot see runtime state: users removed from `auth_file` before a reload, which roles have expired passwords, or whether your servers are trusted. It also reads `md5` as the default `auth_type` and `200` as the default `max_prepared_statements` from 1.24.0 on, as the [configuration docs](https://www.pgbouncer.org/config.html) say.

We tested it on five sample configs and several versions. This is the second sample, a typical Kubernetes setup with SCRAM, `auth_user` and transaction pooling:

```ini
[databases]
* = host=postgres.db.svc port=5432

[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432
auth_type = scram-sha-256
auth_file = userlist-authuser.txt
auth_user = pgbouncer_auth
pool_mode = transaction
max_client_conn = 2000
default_pool_size = 20
```

Here is the output for it on 1.26.1 and 1.26.2, for a session-mode config on Debian 12's 1.18.0, and for an HBA file with LDAP rules:

```terminal
{
  "title": "check_pgbouncer_1262.py on sample configs",
  "prompt": "$",
  "autoplay": false,
  "steps": [
    { "comment": "the Kubernetes config above, on 1.26.1" },
    {
      "cmd": "python3 check_pgbouncer_1262.py samples/02-k8s-transaction-authquery.ini --version 1.26.1",
      "output": "PgBouncer version: 1.26.1\nauth_type=scram-sha-256 methods=scram-sha-256 pool_modes=transaction auth_query=yes listen_addr=0.0.0.0\n  AFFECTED  CVE-2026-145683  CVSS 9.9  pool_mode transaction: a client can run SQL as another user\n  AFFECTED  CVE-2026-145680  CVSS 9.8  SCRAM with auth_user set: an empty password is accepted\n  AFFECTED  CVE-2026-145678  CVSS 9.1  auth_user/auth_query: expired or password-less roles accept the password md5\n  AFFECTED  CVE-2026-145681  CVSS 8.5  max_prepared_statements > 0: double free on out-of-memory while handling Parse\n  AFFECTED  CVE-2026-145684  CVSS 8.4  every config: KILL, or removing a database and reloading, can crash PgBouncer\n  AFFECTED  CVE-2026-145687  CVSS 5.9  log_connections = 1 (default): a long user name makes PgBouncer read freed memory\n  AFFECTED  CVE-2026-145685  CVSS 5.9  every config: only a malicious PostgreSQL server can trigger it\n7 of 10 fixes apply to this config. Upgrade to 1.26.2."
    },
    { "comment": "the same config after the upgrade" },
    {
      "cmd": "python3 check_pgbouncer_1262.py samples/02-k8s-transaction-authquery.ini --version 1.26.2",
      "output": "PgBouncer version: 1.26.2\nauth_type=scram-sha-256 methods=scram-sha-256 pool_modes=transaction auth_query=yes listen_addr=0.0.0.0\n1.26.2 or later: all ten fixes are in."
    },
    { "comment": "session pooling, md5, no auth_user, on Debian 12's 1.18.0" },
    {
      "cmd": "python3 check_pgbouncer_1262.py samples/01-default-session.ini --version 1.18.0",
      "output": "PgBouncer version: 1.18.0\nauth_type=md5 methods=md5 pool_modes=session auth_query=no listen_addr=127.0.0.1\n  AFFECTED  CVE-2026-145684  CVSS 8.4  every config: KILL, or removing a database and reloading, can crash PgBouncer\nnote: upstream security releases since this version also apply; distro packages may backport some\n1 of 10 fixes apply to this config. Upgrade to 1.26.2."
    },
    { "comment": "HBA file with ldap rules, client certificates, prepared statements and log_connections off" },
    {
      "cmd": "python3 check_pgbouncer_1262.py samples/03-hba-ldap.ini --version 1.26.1",
      "output": "PgBouncer version: 1.26.1\nauth_type=hba methods=ldap,peer,scram-sha-256 pool_modes=session,transaction auth_query=no listen_addr=*\n  AFFECTED  CVE-2026-145683  CVSS 9.9  pool_mode transaction: a client can run SQL as another user\n  AFFECTED  CVE-2026-145679  CVSS 9.8  ldap rules in the HBA file: replication logins are checked against the wrong rule\n  AFFECTED  CVE-2026-145684  CVSS 8.4  every config: KILL, or removing a database and reloading, can crash PgBouncer\n  AFFECTED  CVE-2026-145685  CVSS 5.9  every config: only a malicious PostgreSQL server can trigger it\nnote: client certificates are required on TCP, which narrows the unauthenticated network paths\n4 of 10 fixes apply to this config. Upgrade to 1.26.2."
    }
  ]
}
```

The Debian 12 result shows why "older" is not the same as "safer". Upstream 1.18.0 predates four of the bugs, so only one fix applies to that config, but every upstream security release since December 2022 applies to it. Debian backports some of those fixes into its package, which the script cannot see, so it prints a note instead.

## Who shipped 1.26.2, and how fast

We read the timestamps from each package index on 23 December, eight days after the release. The clock starts at the GitHub release, 12:31 UTC on 15 December. The PostgreSQL project's own repositories (PGDG) were first: the yum repository for RHEL 8, 9 and 10 had the RPMs at 12:45, and the apt repository had builds for Debian 12, 13, 14 and unstable and for Ubuntu 22.04 to 26.10 by 13:28.

```chart
{
  "type": "bar",
  "title": "Hours from the PgBouncer 1.26.2 release to a package",
  "unit": " h",
  "precision": 1,
  "caption": "Only channels that shipped 1.26.2 by 23 December 2026. The channels that had not are in the table below.",
  "method": "Start: GitHub release at 12:31 UTC on 15 Dec 2026. End: HTTP Last-Modified of the PGDG files, snapshot.debian.org first_seen, the Homebrew bottle commit, the Alpine APKINDEX build time, the image tag push time, and the Launchpad publication time. Read on 23 Dec 2026.",
  "source": { "label": "PgBouncer 1.26.2 release", "url": "https://github.com/pgbouncer/pgbouncer/releases/tag/pgbouncer_1_26_2" },
  "rows": [
    { "label": "PGDG yum (RHEL 8-10)", "value": 0.24 },
    { "label": "PGDG apt (Debian, Ubuntu)", "value": 0.95 },
    { "label": "Debian unstable", "value": 2.09 },
    { "label": "Homebrew bottles", "value": 3.14 },
    { "label": "Alpine edge", "value": 21.45 },
    { "label": "CloudNativePG pgbouncer image", "value": 21.98 },
    { "label": "Ubuntu 27.04 (development)", "value": 33.39 },
    { "label": "edoburu/pgbouncer image", "value": 50.1 }
  ]
}
```

Debian testing got 1.26.2 when it migrated from unstable on 18 December. The ghcr.io image that CloudNativePG builds was tagged `1.26.2` the morning after the release, and the `edoburu/pgbouncer` image on Docker Hub, the most pulled PgBouncer image we found there, followed two days after the release. There is no Docker Official Image for PgBouncer.

The stable distribution channels are a different story. This is what each one carried on day 8:

| Channel (23 Dec 2026)                             | Version it ships               | 1.26.2 CVEs in that version's range |
| ------------------------------------------------- | ------------------------------ | ----------------------------------- |
| Debian 13 trixie (incl. security)                 | 1.24.1-1+deb13u3               | 8                                   |
| Debian 12 bookworm (incl. security)               | 1.18.0-1+deb12u2               | 6                                   |
| Ubuntu 26.10 / 26.04 LTS / 24.04 LTS              | 1.25.2 / 1.25.1 / 1.22.0       | 10 / 9 / 7                          |
| Alpine 3.25                                       | 1.26.1-r0                      | 10                                  |
| Fedora 44 and Rawhide, EPEL 9 and 10              | 1.26.1                         | 10                                  |
| CloudNativePG 1.31.0, default Pooler image        | 1.26.1                         | 10                                  |
| `pgbouncer/pgbouncer` on Docker Hub (third party) | 1.25.2                         | 10                                  |
| `bitnamilegacy/pgbouncer`                         | 1.24.1 (frozen since Aug 2025) | 8                                   |

The last column counts the CVEs whose affected range covers that upstream version. Debian may backport fixes without changing the version, so for Debian we checked the [security tracker](https://security-tracker.debian.org/tracker/CVE-2026-145683) as well. On 23 December it listed bookworm and trixie as vulnerable to all ten and only forky and sid as fixed. Ubuntu's pages for the CVEs we checked marked every release "Needs evaluation", and its LTS packages come from `universe`.

Two of those rows need a note. CloudNativePG bumped its default image to `1.26.2` on its main branch on 16 December, but the latest release, 1.31.0 from 10 December, still defaults to `1.26.1`. The `pgbouncer/pgbouncer` repository on Docker Hub belongs to a third party that says it is not affiliated with the PgBouncer project, and its newest tag on 23 December was from September. Bitnami's free `bitnami/pgbouncer` image is gone, and the legacy copy no longer gets updates.

Helm charts are spread thin. A search for PgBouncer on Artifact Hub returned 33 charts, exporters included. On 23 December one of them had an `appVersion` of 1.26.2, and the most starred PgBouncer chart had 4 stars and an `appVersion` of 1.26.1. Most charts let you override the image tag, which is faster than waiting for a chart release.

The pattern matches what we saw with [the NFS2ROOT kernel fix](/posts/nfs2root-cve-2026-99362-nfs-server-exposure-patch-lag): stable distributions take days or weeks, and the upstream-run repositories take minutes. If you install PgBouncer from your distribution's default repository, your patch speed is the distribution's.

## Upgrade steps

1.26.2 is a patch release with no new settings, so the same `pgbouncer.ini` works. Changing the binary still needs a process restart, which drops connected clients unless you run several processes.

### From the PGDG repositories

On Debian and Ubuntu with the PGDG apt repository, and on RHEL-family systems with the PGDG yum repository:

```bash
# Debian / Ubuntu (apt.postgresql.org)
sudo apt-get update
apt-cache policy pgbouncer           # the candidate should be 1.26.2-1.pgdg...
sudo apt-get install --only-upgrade pgbouncer

# RHEL 8, 9, 10 (download.postgresql.org)
sudo dnf upgrade pgbouncer           # pgbouncer-1.26.2-42PGDG...

pgbouncer --version
psql -h 127.0.0.1 -p 6432 -U pgbouncer pgbouncer -c 'SHOW VERSION;'
```

If your hosts use the distribution's package today, adding the PGDG repository changes more than PgBouncer: it also offers PostgreSQL and extension packages at newer versions. Pin it to `pgbouncer` if that matters to you.

If you jump from an older distro version, such as 1.22 or 1.24, to 1.26.2, read the 1.26.0 notes first. Since 1.26.0, PgBouncer tracks `search_path` (on PostgreSQL 18 and later) and `default_transaction_read_only` by default, and since 1.26.1 `ignore_startup_parameters = search_path` brings the 1.25 behavior back. Prepared statement support has been on by default since 1.24.0.

### Containers and Kubernetes

Move the image tag, roll the pods, and check the version in the logs or with `SHOW VERSION;`. For CloudNativePG, until a release defaults to 1.26.2, set the image in the `Pooler` template:

```yaml
apiVersion: postgresql.cnpg.io/v1
kind: Pooler
metadata:
  name: app-pooler-rw
spec:
  cluster:
    name: app
  instances: 2
  type: rw
  pgbouncer:
    poolMode: transaction
  template:
    spec:
      containers:
        - name: pgbouncer
          image: ghcr.io/cloudnative-pg/pgbouncer:1.26.2
```

Pin images by digest in production, and remove the override once your operator version ships 1.26.2 by default.

### Without dropping clients

PgBouncer's [usage docs](https://www.pgbouncer.org/usage.html) describe a zero-downtime restart with several processes that share a port through `so_reuseport = 1`. You restart them one at a time: send `SHUTDOWN WAIT_FOR_CLIENTS` to one process, let its clients reconnect to the others, start it again on the new binary, and move on. On Kubernetes, a rolling update of a Deployment with several replicas and a readiness probe does the same job.

### If you cannot upgrade today

Each of these comes from the wording of the changelog. They narrow the exposure; we did not test them as replacements for the upgrade, and each one has a cost.

1. CVE-2026-145683: switch to `pool_mode = session`. Session mode is not affected, but it needs many more server connections.
2. CVE-2026-145678: make `auth_query` return no row, instead of a NULL password, for roles that are expired or have no password. The bug triggers on a NULL password.
3. CVE-2026-145680: remove entries with an empty password from `auth_file`, and restart instead of reloading after you remove users.
4. CVE-2026-145682: use `md5` or `scram-sha-256` instead of `plain`, `trust`, `cert` or `peer` for users looked up with `auth_query`.
5. CVE-2026-145687 and CVE-2026-145681: set `log_connections = 0` and `max_prepared_statements = 0`. The second breaks clients that rely on protocol-level prepared statements in transaction mode.
6. CVE-2026-145686: move off `plain` and `password` rules, and keep `max_packet_size` at its default.

## Rollback notes

Rolling back reopens all ten bugs, so roll back only for a real breakage, and fix the client instead where you can. Before you upgrade, note the exact package version you run (`apt-cache policy pgbouncer` or `rpm -q pgbouncer`) and keep the previous image tag. The PGDG repositories keep older builds in their indexes, so a rollback is `sudo apt-get install pgbouncer=1.26.1-1.pgdg24.04+1` (with your old version string), `sudo dnf downgrade pgbouncer`, or the old image tag.

Three changes in 1.26.2 can reject logins that used to work, and each one is intended:

- Users with an empty stored password can no longer log in with SCRAM. Look for monitoring or health-check users in `auth_file` with `""` as the password.
- Passwords longer than the maximum supported length are now rejected, also for LDAP and PAM, which used to truncate them. A service account with a very long password can start failing.
- A PostgreSQL server that sends a SCRAM nonce that is too long is now refused. Normal PostgreSQL servers are not affected.

If logins fail after the upgrade, check the PgBouncer log for the user name before you roll back. For the first two, fix the password or the `auth_file` entry and keep the new binary. The third points at the server, so look there.

## What we would do

Run the script against every `pgbouncer.ini` you deploy, today. If it reports CVE-2026-145683 or any of the auth fixes, upgrade this week from the PGDG repositories or a current image, because your distribution's stable repository may not have 1.26.2 yet. For CloudNativePG, set the `Pooler` image yourself instead of waiting for an operator release.

If the script reports only the four default-config bugs, you have a little more time, but not much: one of them lets an unauthenticated client crash PgBouncer with a long user name. Put it in this week's maintenance window. After the upgrade, look at who can reach port 6432, and test your setup with the [database scaling simulator](/games/database-replication-sharding-scaling) if you want to see what session pooling would cost you in connections.

## What we did not check

- We did not reproduce any of the bugs. Every description here comes from the PgBouncer changelog and the CVE records.
- The script reads configuration only. It does not know which roles have expired or empty passwords, what was removed before the last reload, or whether a server is trusted.
- Package dates are from public indexes on 23 December 2026. We did not check commercial images (Bitnami Secure Images, Red Hat Hardened Images), cloud-managed poolers, or Ubuntu Pro.
- The mitigations in "If you cannot upgrade today" follow the changelog wording and were not tested.
