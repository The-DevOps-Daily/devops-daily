---
title: 'Too Many Open Files: Which Limit You Hit and How to Fix It'
excerpt: 'Too many open files is EMFILE, and on Linux it comes from the per-process descriptor limit or from a per-user inotify limit that has nothing to do with files. We reproduced both, plus the systemd default of 1024, the fs.nr_open ceiling and the select() crash behind that default. Then we raised the limit on a leaking process and watched it fail again.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2027-01-13'
publishedAt: '2027-01-13T15:00:00Z'
updatedAt: '2027-01-13T15:00:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Linux
  - systemd
  - ulimit
  - File Descriptors
  - Troubleshooting
  - inotify
---

`Too many open files` is the text of `EMFILE`, errno 24. A process asked the kernel for a new file descriptor, and a limit said no. Sockets, pipes and inotify instances are file descriptors too, so the process that hits it is often a web server or a database client with no files open at all.

The fix depends on which limit you hit. Two kernel limits return this error: the per-process descriptor limit and a per-user inotify limit. Several settings decide the first one. We reproduced them on a Debian 12 arm64 machine with kernel 6.12 and systemd 252: the soft and hard values of the per-process limit, the systemd service default, the `fs.nr_open` ceiling, the inotify limit and the `select()` problem that explains why the default is still 1024. Every output below is from those runs.

Our advice: find the process and read its own limits in `/proc` before changing anything, and count what its descriptors are. In our leak test, raising the limit 4 times only moved the failure from request 254 to request 1022, 14 seconds after the first failure.

## The limits behind the error

These are the limits we hit, where each is set, and how to read it for a running process.

| Limit                                    | Set by                                     | Error                                       | Check                                      |
| ---------------------------------------- | ------------------------------------------ | ------------------------------------------- | ------------------------------------------ |
| Soft `RLIMIT_NOFILE` of the process      | `ulimit -n`, `LimitNOFILE=`, `setrlimit()` | `EMFILE` (24) Too many open files           | `grep 'open files' /proc/<pid>/limits`     |
| Hard `RLIMIT_NOFILE`                     | Same, can only go down without root        | `Operation not permitted` when raising      | Same                                       |
| `fs.nr_open`, ceiling for the hard limit | sysctl, 1048576 by default                 | `Operation not permitted` even as root      | `cat /proc/sys/fs/nr_open`                 |
| `fs.inotify.max_user_instances`          | sysctl, 128 by default, per user           | `EMFILE` from `inotify_init()`              | inotify descriptors per process in `/proc` |
| `fs.file-max`, all processes together    | sysctl                                     | `ENFILE` (23) Too many open files in system | `cat /proc/sys/fs/file-nr`                 |

We did not hit the last one. On our host `fs.file-max` is 9223372036854775807, and `/proc/sys/fs/file-nr` showed 3639 allocated file handles on the whole system.

## Prerequisites

- A shell on the host, and root (or `sudo`) to raise hard limits and change systemd units.
- `lsof`, `ss` and `prlimit` (util-linux). All three ship with most distributions.

## What the error looks like

A process fails when it asks for one descriptor more than its soft limit allows. We ran a Python script and a Node.js script that open files until they fail, in a subshell with `ulimit -n 256`:

```text
$ (ulimit -n 256; python3 openmany.py)
RLIMIT_NOFILE soft=256 hard=256
opened 253 files, then: [Errno 24] Too many open files: '/dev/null'

$ (ulimit -n 256; node openmany.mjs)
opened 236 files, then: EMFILE: too many open files, open '/etc/hostname'
```

Python got 253 files: descriptors 0, 1 and 2 are stdin, stdout and stderr. Node.js got 236, because the runtime holds about 20 descriptors of its own for its event loop and worker threads. The limit counts every descriptor the process has, not only the ones your code opened. Messages differ per runtime and call: Java, for example, often reports `java.io.IOException: Too many open files` or a `FileNotFoundException` with that text, and a Go server logs `accept4: too many open files` from its listener.

## Find the process and read its own limit

The limit that matters is the one of the failing process, not your shell's. Our shell had `ulimit -n` of 1048576, which said nothing about a service started by systemd. Every process exposes its limits and its descriptors in `/proc`:

```text
$ grep 'open files' /proc/3474064/limits
Max open files            256                  256                  files

$ ls /proc/3474064/fd | wc -l
256
```

The two numbers are equal, so this process is at its limit. The next question is what the descriptors are. `lsof` shows the type of each one:

```text
$ lsof -p 3474064 -a -d 0-9999 | awk 'NR>1 {print $5}' | sort | uniq -c
    253 IPv4
      2 REG
      1 unix
```

253 IPv4 sockets and almost nothing else; the `ss` output further down confirms they are TCP. That is a network client or server, and the next step is to look at the state of those sockets, below. `-d 0-9999` limits `lsof` to numbered descriptors, so memory-mapped libraries and the working directory do not pad the count. Our [post on disk space that du cannot find](/posts/disk-full-du-disagrees-deleted-open-files) uses the same `/proc/<pid>/fd` directory to find deleted files that are still open.

## Soft and hard limits

Every process has two values. The soft limit is the one enforced. The hard limit is the ceiling up to which the process can raise its own soft limit without privileges. An unprivileged process can lower its hard limit, but not raise it:

```text
$ (ulimit -n 4096; ulimit -Sn 2048; ulimit -Sn 4096; echo soft=$(ulimit -Sn) hard=$(ulimit -Hn); ulimit -Sn 8192)
soft=4096 hard=4096
bash: ulimit: open files: cannot modify limit: Invalid argument

$ (ulimit -n 4096; ulimit -Hn 8192)
bash: ulimit: open files: cannot modify limit: Operation not permitted
```

Lowering the soft limit to 2048 and raising it back to 4096 worked. A soft limit above the hard limit is `Invalid argument`, and raising the hard limit without root is `Operation not permitted`. `ulimit -n` without `-S` or `-H` sets both values at once, which is why it is easy to lock a shell out of its own higher limits.

Root can raise the hard limit, but not above `fs.nr_open`:

```text
$ sudo prlimit --pid $$ --nofile=2000000:2000000
prlimit: failed to set the NOFILE resource limit: Operation not permitted
$ cat /proc/sys/fs/nr_open
1048576
```

The message is the same as for a missing privilege, which is confusing when you run it as root. Raise `fs.nr_open` first if you need more than about a million descriptors in one process.

## systemd services ignore ulimit and limits.conf

A service gets its limits from its unit file and from systemd's defaults, not from your shell or `/etc/security/limits.conf`. Since systemd 240, the upstream defaults for services are a soft limit of 1024 and a hard limit of 524288, and our Debian host used them:

```text
$ systemctl show -p DefaultLimitNOFILE -p DefaultLimitNOFILESoft
DefaultLimitNOFILE=524288
DefaultLimitNOFILESoft=1024
```

We ran the same script as a transient service, once with the defaults and once with a limit set:

```text
$ sudo systemd-run --quiet --wait --pipe --uid=nobody python3 /tmp/errposts-fd/openmany.py
RLIMIT_NOFILE soft=1024 hard=524288
opened 1021 files, then: [Errno 24] Too many open files: '/dev/null'

$ sudo systemd-run --quiet --wait --pipe --uid=nobody -p LimitNOFILE=65536 python3 /tmp/errposts-fd/openmany.py
RLIMIT_NOFILE soft=65536 hard=65536
opened 65533 files, then: [Errno 24] Too many open files: '/dev/null'
```

To show that `limits.conf` does not reach services, we added a one-line file for the `nobody` user, `nobody - nofile 4096`, in `/etc/security/limits.d/`, and compared a `sudo` session with a service:

```text
$ sudo -u nobody bash -c 'echo soft=$(ulimit -Sn) hard=$(ulimit -Hn)'
soft=4096 hard=4096

$ sudo systemd-run --quiet --wait --pipe --uid=nobody bash -c 'echo soft=$(ulimit -Sn) hard=$(ulimit -Hn)'
soft=1024 hard=524288
```

On Debian, `sudo` and SSH logins go through PAM, and `pam_limits` applies `limits.conf`. systemd starts ordinary services without a PAM session (unless the unit sets `PAMName=`), so the file has no effect on them. We removed it after the test. This is a common reason for "I raised the limit and the service still fails".

For a service, set the limit in a drop-in and restart it:

```ini
# sudo systemctl edit myapp, then add:
[Service]
LimitNOFILE=65536:524288
```

```bash
sudo systemctl restart myapp
grep 'open files' /proc/$(systemctl show -p MainPID --value myapp)/limits
```

A single value, as in `LimitNOFILE=65536`, sets both the soft and the hard limit, so it also lowers the hard limit from the default 524288. The `soft:hard` form keeps the hard limit where it was.

`LimitNOFILE=infinity` does not mean unlimited. Our transient service with it got `(1048576, 1048576)`: systemd falls back to its own hard limit, which on our host equals `fs.nr_open`. For containers, the runtime sets the limit: `docker run --ulimit nofile=65536:65536`, or the default of the Docker daemon. We did not test containers for this post.

## Why the soft limit is still 1024

systemd keeps the soft limit at 1024 because of `select()`. That old API uses a fixed-size bit set, `FD_SETSIZE`, of 1024 descriptors. A program that passes a descriptor number of 1024 or higher to `FD_SET` breaks, even if it got that descriptor legally. We compiled a small C program with the usual hardening flags, raised the limit to 4096 and let it open files until it held descriptor 1102:

```text
$ gcc -O2 -D_FORTIFY_SOURCE=2 -o selectfd selectfd.c
$ (ulimit -n 4096; ./selectfd)
last fd = 1102, FD_SETSIZE = 1024
*** bit out of range 0 - FD_SETSIZE on fd_set ***: terminated
Aborted
```

glibc caught it and aborted. Without fortification, the behaviour is undefined: the program can write past the end of the bit set and corrupt memory. That is why a global soft limit of 65536 for every process is not free, and why systemd's choice is a low soft limit with a high hard limit.

The intended pattern is that a program that needs many descriptors raises its own soft limit to the hard limit at startup. Under the systemd defaults, that gave our Python service 524288 descriptors with no unit change:

```text
$ sudo systemd-run --quiet --wait --pipe --uid=nobody python3 -c '...setrlimit(RLIMIT_NOFILE, (hard, hard))...'
start 1024 524288
after setrlimit (524288, 524288)
```

Some runtimes do this for you. Go has raised the soft limit toward the hard limit at startup since Go 1.19, according to its release notes. Node.js does it too, which we saw when we kept the hard limit above the soft one:

```text
$ (ulimit -Sn 256; ulimit -Hn 4096; node openmany.mjs; python3 openmany.py)
opened 4076 files, then: EMFILE: too many open files, open '/etc/hostname'
RLIMIT_NOFILE soft=256 hard=4096
opened 253 files, then: [Errno 24] Too many open files: '/dev/null'
```

Node.js used almost all of the 4096 hard limit, while Python stayed at the soft limit of 256. That also explains the first test: `ulimit -n 256` set both limits, so Node.js had no room to raise. nginx has `worker_rlimit_nofile` for its workers. For Python and many other runtimes, you set it in the unit or in the code.

## Raising the limit on a leaking process

A higher limit fixes a process that needs many descriptors. It does not fix one that leaks them. Our test client made HTTP requests to a local server and never closed its sockets, with a limit of 256. The first run failed at request 254; these lines are from a second, identical run:

```text
15:42:40 100 requests ok
15:42:41 200 requests ok
15:42:42 request 254 failed: [Errno 24] Too many open files
```

`prlimit` changes the limit of a running process. Raising the hard limit needs root (the `CAP_SYS_RESOURCE` capability), even for your own process. The first command was against the first run:

```text
$ prlimit --pid 3474064 --nofile=1024:1024
prlimit: failed to set the NOFILE resource limit: Operation not permitted

$ sudo prlimit --pid $PID --nofile=1024:1024
$ grep 'open files' /proc/$PID/limits
Max open files            1024                 1024                 files
```

In the second run we raised the limit with `sudo prlimit` a few seconds after the first failure. The next attempt succeeded, and the client failed again at request 1022, 14 seconds after its first failure:

```text
15:42:47 300 requests ok
...
15:42:56 1000 requests ok
15:42:56 request 1022 failed: [Errno 24] Too many open files
```

```chart
{
  "type": "bar",
  "title": "Requests before the leaking client failed",
  "rows": [
    { "label": "Limit 256", "value": 253 },
    { "label": "Limit 1024 (raised with prlimit)", "value": 1021 }
  ],
  "caption": "Four times the limit bought four times the requests and 14 more seconds. The leak was still there.",
  "summary": "Raising the limit from 256 to 1024 moved the failure from request 254 to request 1022.",
  "method": "Sequential Python requests to a local http.server with a 10 ms pause after each, sockets never closed; counts are successful requests before the first EMFILE; limit raised on the running process with prlimit, 1 run each."
}
```

The sockets told us it was a leak before the second failure. A client that does not close its side leaves its sockets in `CLOSE-WAIT` after the server closes:

```text
$ ss -tanp state close-wait | grep -c pid=3474064
253
```

`CLOSE-WAIT` means the peer closed the connection and this process has not. A few can be normal; hundreds that keep growing on one process point to a missing `close()`: an HTTP response that is never read to the end or closed, or a database connection taken from a pool and never returned. If the leaked descriptors are regular files instead, `lsof -p <pid>` lists their paths, and the most repeated path points at the code. Our [Linux performance troubleshooting exercise](/exercises/linux-performance-troubleshooting) walks through the same tools on a slow server.

## inotify: the same message, a different limit

`tail -f`, file watchers in dev servers, and log shippers use inotify. The kernel limits inotify instances per user, 128 by default, and `inotify_init()` fails with the same `EMFILE` when the user has them all. We created 128 instances as one unprivileged user and ran `tail -f` as the same user:

```text
$ cat /proc/sys/fs/inotify/max_user_instances
128

inotify_init1 #129 failed: Too many open files

$ tail -f app.log
hello
tail: inotify cannot be used, reverting to polling: Too many open files
```

The test process held 128 inotify instances, far below its own descriptor limit of 1024. Raising `ulimit -n` does nothing here. To find which process holds the instances, count the inotify descriptors per process:

```text
$ sudo find /proc/[0-9]*/fd -lname 'anon_inode:inotify' 2>/dev/null | cut -d/ -f3 | sort | uniq -c | sort -rn | head -3
    128 3478685
      5 1
      3 2016912
```

Process 3478685 was our test, holding all 128. On a real host this is usually an IDE server, a file sync tool, or many containers whose processes run as the same user ID. Raise the limit with a sysctl file, `fs.inotify.max_user_instances = 1024` in `/etc/sysctl.d/`, then `sudo sysctl --system`. The related limit on watches, `fs.inotify.max_user_watches`, fails with `No space left on device` instead, a different misleading message for the same family of problem.

## What we would do

When a process reports `Too many open files`, read `/proc/<pid>/limits` and count `/proc/<pid>/fd` for that process first. If the count is far below the limit, suspect inotify, or check that you looked at the right process while it was failing. If the count is at the limit, use `lsof` and `ss` to see what the descriptors are before you raise anything: a few thousand busy sockets on a proxy is normal, and a growing pile of `CLOSE-WAIT` sockets on a client is a leak.

For services, set `LimitNOFILE=` in a drop-in, not in `limits.conf` or a shell profile, and check the result in `/proc` after the restart. Size it from the connections you expect, with headroom. For your own programs, raise the soft limit to the hard limit at startup and use `poll()` or `epoll()`, never `select()`, in anything that might hold more than 1,024 descriptors. Our [post on raising Linux's TCP connection limits](/posts/increasing-the-maximum-number-of-tcp-ip-connections-in-linux) covers the ports, backlog and conntrack limits you hit next. The [Linux terminal simulator](/games/linux-terminal) lets you practise `ls`, `grep` and `wc` without a server, and the [Linux quiz](/quizzes/linux-quiz) covers processes and permissions.

## What we did not check

- The system-wide `fs.file-max` limit and its `ENFILE` error. Lowering it on a shared host is not safe, and it is effectively unlimited on ours.
- Containers and Kubernetes, where the container runtime and its own systemd unit set the default limits.
- Distributions with systemd older than 240, where services start with the kernel's defaults of 1024 soft and 4096 hard.
- The inotify watch limit, `max_user_watches`, and the Java, Go and nginx behaviour: we quote those from their docs and source, not from runs.
