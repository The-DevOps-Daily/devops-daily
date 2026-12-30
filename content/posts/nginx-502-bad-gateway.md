---
title: '502 Bad Gateway in nginx: 9 Causes, Reproduced and Fixed'
excerpt: 'A 502 from nginx means it got no usable answer from your app, and the error log says which of nine reasons it was. We reproduced all nine, plus a 504 and a wrong-port lookalike, and show the log line and the fix for each, including the keepalive race that fails POST requests while GETs are retried.'
category:
  name: 'Networking'
  slug: 'networking'
date: '2027-01-13'
publishedAt: '2027-01-13T07:07:00Z'
updatedAt: '2027-01-13T07:07:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Networking
  - nginx
  - Reverse Proxy
  - Troubleshooting
  - Linux
  - HTTP
---

A `502 Bad Gateway` that nginx generates means nginx could not get a usable answer from the thing behind it. nginx tried to get a response from the upstream (your app, PHP-FPM, another proxy) and could not get a valid one. The page the browser shows never says why. The error log does, in one line, for every 502 that nginx generates itself. (A 502 that your app returns is passed through like any other response and logs no error.)

We reproduced nine causes of a 502 with nginx 1.22.1, the Debian 12 package, running as an unprivileged user in front of small Python backends that each fail in one way. Two Linux network namespaces stood in for a backend that moves to a new IP address. Every log line and status code below is from those runs.

Our advice: do not restart anything until you have read the error log line for one failing request. The text after the timestamp narrows the cause to one or two of the causes below, and most of them have a fix that a restart does not touch.

## The nine causes and their log lines

Each row is a cause we set up and requested with `curl`. The log line is the part of nginx's `error.log` entry that identifies it.

| Cause                                    | error.log says                                                | Fix                                          |
| ---------------------------------------- | ------------------------------------------------------------- | -------------------------------------------- |
| Nothing listens on the upstream port     | `connect() failed (111: Connection refused)`                  | Start the app, fix the port or bind address  |
| App closes the connection without answer | `upstream prematurely closed connection`                      | App logs: crash, killed worker               |
| Response headers too large               | `upstream sent too big header`                                | `proxy_buffer_size` with `proxy_buffers`     |
| Unix socket permissions                  | `connect() to unix:... failed (13: Permission denied)`        | Socket owner, group and mode                 |
| Unix socket missing                      | `connect() to unix:... failed (2: No such file or directory)` | Start the app, fix the path                  |
| `https://` to a plain HTTP backend       | `SSL_do_handshake() failed (... wrong version number)`        | Match the scheme to the backend              |
| Every server in the pool marked down     | `no live upstreams`                                           | Fix the servers; `max_fails`, `fail_timeout` |
| Upstream name does not resolve           | `could not be resolved (3: Host not found)`                   | Name, `resolver`                             |
| Backend moved, nginx kept the old IP     | `connect() failed (113: No route to host)` to the old address | Re-resolve: reload, `resolver`, `resolve`    |
| Stale keepalive connection, POST         | `upstream prematurely closed connection`, GETs are retried    | Upstream `keepalive_timeout` below the app's |

That is ten rows for nine causes: a Unix socket fails in two ways with one fix in common. Two lookalikes did not return a 502 at all: an upstream that is too slow gives a `504`, and a non-HTTP port gave an empty reply.

## Prerequisites

- Read access to nginx's error log (`/var/log/nginx/error.log` on Debian and Ubuntu, or the path in `error_log`).
- Permission to edit the nginx config and run `nginx -t` and `nginx -s reload`.
- If you want to repeat the lab: nginx, Python 3 and curl, plus root for the network namespace part (cause 8). nginx runs as a normal user with `-p` and `-c`, a config whose paths (pid, logs, temp directories) all point into one directory, and ports above 1024.

## Log the upstream status first

The default access log shows a 502, but not which upstream returned it or whether nginx retried. Add the upstream variables to a log format, and the access log tells you how each request went:

```nginx
log_format upstream '$status $request_uri upstream=$upstream_addr '
                    'upstream_status=$upstream_status time=$upstream_response_time';
access_log /var/log/nginx/access.log upstream;
```

These are lines from our runs. The pool request tried two servers, and both failed:

```text
200 /ok upstream=127.0.0.1:18105 upstream_status=200 time=0.001
502 /refused upstream=127.0.0.1:18101 upstream_status=502 time=0.000
504 /slow upstream=127.0.0.1:18104 upstream_status=504 time=3.015
502 /pool upstream=127.0.0.1:18101, 127.0.0.1:18106 upstream_status=502, 502 time=0.000, 0.000
502 /dns upstream=- upstream_status=- time=-
```

`$upstream_status` is the status nginx assigned to each attempt, separated by commas. For the `/dns` request, `-` means nginx never got as far as picking an address, which narrows the cause to name resolution. In production, add `$time_iso8601` and `$request_method` to the format, so each access log line is easy to match with its error log line.

## 1. Nothing listens on the upstream port

The simplest 502 is an app that is not running, or not on the port nginx expects. nginx connects, the kernel answers with a reset, and the 502 comes back in about a millisecond:

```text
$ curl -s -o /dev/null -w '%{http_code} %{time_total}s\n' http://127.0.0.1:18080/refused
502 0.001018s

$ tail -1 /var/log/nginx/error.log
[error] *3 connect() failed (111: Connection refused) while connecting to upstream, client: 127.0.0.1, server: , request: "GET /refused HTTP/1.1", upstream: "http://127.0.0.1:18101/refused", host: "127.0.0.1:18080"
```

The `upstream:` field shows the exact address nginx used. On the backend host, `ss -tlnp` lists what listens where. Look for the port, and for an app that listens on `127.0.0.1` while nginx connects to the host's network address, or the other way round. During deploys, this is the 502 you see while the app restarts, and the fix is two instances restarted one at a time. Our [nginx load balancing exercise](/exercises/nginx-load-balancing-reverse-proxy) sets up such a pool.

## 2. The app closes the connection without an answer

If the app accepts the request and then closes the connection before sending response headers, nginx logs `upstream prematurely closed connection`. Our backend read the request and closed the socket, as a crashing worker does:

```text
[error] *5 upstream prematurely closed connection while reading response header from upstream, client: 127.0.0.1, server: , request: "GET /crash HTTP/1.1", upstream: "http://127.0.0.1:18102/crash", host: "127.0.0.1:18080"
```

nginx cannot tell you why the app closed. Its own logs can. The usual reasons are an unhandled exception that kills the worker, a worker killed by the app server's own timeout (Gunicorn's `--timeout` defaults to 30 seconds), or the kernel's OOM killer. Gunicorn's timeout measures how long a worker stays silent, which for sync workers is usually one slow request. `journalctl -u <app>` and `dmesg | grep -i oom` cover the last two. Fix the crash, or raise the app server's timeout if the logs show requests that are slow on purpose.

## 3. The response headers are too large

nginx reads the upstream's response headers into one buffer, `proxy_buffer_size`. Its default is one memory page, 4 KB on our machine. Our backend sent a `Set-Cookie` header with a 6,000 byte value:

```text
[error] *7 upstream sent too big header while reading response header from upstream, client: 127.0.0.1, server: , request: "GET /bigheader HTTP/1.1", upstream: "http://127.0.0.1:18103/bigheader", host: "127.0.0.1:18080"
```

Large session cookies, long `Link` headers and auth tokens in headers cause this. The fix is a larger buffer, but raising `proxy_buffer_size` alone failed the config test:

```text
$ nginx -t
[emerg] "proxy_busy_buffers_size" must be less than the size of all "proxy_buffers" minus one buffer in nginx.conf:44
```

`proxy_busy_buffers_size` defaults to the size of two buffers, 32 KB once the header buffer is 16 KB. It must stay below all of `proxy_buffers` minus one buffer, and the default `proxy_buffers 8 4k` leaves only 28 KB. So a 16 KB header buffer needs larger `proxy_buffers`, or a `proxy_busy_buffers_size` set explicitly within that limit. This passed `nginx -t` and returned a 200 with 6,143 bytes of headers:

```nginx
location / {
    proxy_pass http://app;
    proxy_buffer_size 16k;
    proxy_buffers 4 16k;
}
```

For PHP-FPM the same error and fix use `fastcgi_buffer_size` and `fastcgi_buffers`. If a cookie keeps growing, shrink the cookie: browsers and other proxies have header limits of their own.

## 4. The Unix socket has the wrong permissions or is missing

nginx needs write permission on a Unix socket to connect to it, and search permission on every directory above it. We changed our app's socket to mode `000` with `chmod`, and then pointed nginx at a socket path that did not exist:

```text
[crit] *13 connect() to unix:/tmp/errposts-nginx/run/app.sock failed (13: Permission denied) while connecting to upstream, client: 127.0.0.1, server: , request: "GET /sock HTTP/1.1", upstream: "http://unix:/tmp/errposts-nginx/run/app.sock:/sock", host: "127.0.0.1:18080"
[crit] *15 connect() to unix:/tmp/errposts-nginx/run/missing.sock failed (2: No such file or directory) while connecting to upstream, client: 127.0.0.1, server: , request: "GET /nosock HTTP/1.1", upstream: "http://unix:/tmp/errposts-nginx/run/missing.sock:/nosock", host: "127.0.0.1:18080"
```

Both lines are logged at `[crit]`, not `[error]`, so a `grep '\[error\]'` misses them. Check the socket with `ls -l` and compare its owner, group and mode with the user nginx workers run as (`www-data` on Debian). The socket is created by the app, so fix it there: `listen.owner`, `listen.group` and `listen.mode` in a PHP-FPM pool, or the user, group and umask of a Gunicorn or uWSGI service. A missing socket usually means the app is not running, or the app and nginx disagree on the path. A one-off `chmod` is lost the next time the app starts.

## 5. https:// in proxy_pass for a plain HTTP backend

With `proxy_pass https://...`, nginx starts a TLS handshake. A backend that speaks plain HTTP answers with HTTP bytes, and OpenSSL reports a version error:

```text
[error] *17 SSL_do_handshake() failed (SSL: error:0A00010B:SSL routines::wrong version number) while SSL handshaking to upstream, client: 127.0.0.1, server: , request: "GET /tls HTTP/1.1", upstream: "https://127.0.0.1:18105/tls", host: "127.0.0.1:18080"
```

This happens when a config is copied from a setup with TLS to the backends, or when an app turns off its own TLS. Match the scheme to what the backend listens for. If the backend does use TLS and the handshake fails for another reason, the log line names the OpenSSL error. The settings to check are `proxy_ssl_server_name` and `proxy_ssl_name` (SNI, off by default), `proxy_ssl_protocols`, and, if you turned verification on, `proxy_ssl_verify` with `proxy_ssl_trusted_certificate`.

## 6. Every server in the pool is marked down

In an `upstream` block with several servers, nginx stops sending to a server for `fail_timeout` after `max_fails` failed attempts within `fail_timeout` (defaults: 1 failure, 10 seconds). When all of them are marked down, nginx returns a 502 without trying any of them. Our pool had two servers, neither running, with `max_fails=1 fail_timeout=30s`:

```text
[error] *21 connect() failed (111: Connection refused) while connecting to upstream, ... upstream: "http://127.0.0.1:18101/pool"
[warn]  *21 upstream server temporarily disabled while connecting to upstream, ... upstream: "http://127.0.0.1:18101/pool"
[error] *21 connect() failed (111: Connection refused) while connecting to upstream, ... upstream: "http://127.0.0.1:18106/pool"
[warn]  *21 upstream server temporarily disabled while connecting to upstream, ... upstream: "http://127.0.0.1:18106/pool"
[error] *24 no live upstreams while connecting to upstream, ... upstream: "http://app_pool/pool"
[error] *25 no live upstreams while connecting to upstream, ... upstream: "http://app_pool/pool"
```

The first request tried both servers. The next two failed in under a millisecond with `no live upstreams`, and the access log shows `upstream=app_pool` instead of an address. `no live upstreams` means nginx had no server it was allowed to pick. Usually that is a symptom: search further back in the log for the first failure of each server, which is one of the other causes here. Servers marked `down` or at their `max_conns` limit give the same message without earlier failures. The [load balancing chapter of our networking guide](/guides/networking-fundamentals/05-load-balancing#h2-when-a-server-dies) shows how `max_fails` and `fail_timeout` behave with one server down. The [nginx docs](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#server) note that a group with a single server ignores `max_fails` and never marks it down.

## 7. The upstream name does not resolve

When `proxy_pass` contains a variable, nginx resolves the name at request time through the DNS server in `resolver`, and caches the answer for its TTL or the `valid` time. A name that does not exist gives a 502 with no upstream address at all:

```nginx
resolver 192.0.2.53 valid=10s;   # your DNS server; we used a local one
location /dns {
    set $backend api.example.invalid;
    proxy_pass http://$backend:8080;
}
```

```text
[error] *26 api.example.invalid could not be resolved (3: Host not found), client: 127.0.0.1, server: , request: "GET /dns HTTP/1.1", host: "127.0.0.1:18080"
```

Fix the name, or the resolver. When nginx runs in a container on a Docker user-defined network, which includes the default Compose network, service names resolve through Docker's embedded DNS server at `127.0.0.11`, so `resolver 127.0.0.11;` is the usual line. nginx's resolver does not read `/etc/hosts`. A static `proxy_pass http://name:8080;` behaves differently: nginx resolves it once at start, and an unknown name stops nginx from starting with `host not found in upstream`.

## 8. The backend moved and nginx kept the old IP

Resolving a static name only once at start is why nginx sends traffic to an address the backend left long ago. In container setups, a recreated backend often comes back with a new IP while nginx keeps the old one. We ran nginx in one network namespace with `proxy_pass http://api:8080;`, where `api` resolved through that namespace's hosts file to `10.77.0.2`. Then we moved the backend to `10.77.0.3` and updated the hosts file:

```text
before: 200 0.002965s
after move: 502 3.054347s
again: 502 6.136220s
after reload: 200 0.002537s
```

```text
502 / upstream=10.77.0.2:8080 upstream_status=502 time=3.054
[error] *11 connect() failed (113: No route to host) while connecting to upstream, client: 10.77.0.1, server: , request: "GET / HTTP/1.1", upstream: "http://10.77.0.2:8080/", host: "10.77.0.1:18080"
```

The name already pointed at `10.77.0.3`, and nginx kept connecting to `10.77.0.2` until the reload. The error number depends on what is at the old address now: `No route to host` after 3 seconds of failed ARP here, a timeout (and a 504) if packets to it are dropped, a refused connection if another host took the address with nothing on that port, or even a wrong 200 if it runs another app on the same port.

There are four fixes. Reload nginx as part of each deploy. Point nginx at an address that does not change, like a Kubernetes Service or a load balancer. Use a variable in `proxy_pass` with a `resolver`, as in cause 7, so nginx looks the name up again once the cached answer expires; this needs a DNS record, because the resolver ignores `/etc/hosts`. Or, on nginx 1.27.3 or newer, add the `resolve` parameter to a `server` in an `upstream` block that has a shared memory `zone`, with a `resolver` set. nginx then re-resolves the name and keeps the upstream block's features, such as keepalive.

## 9. A stale keepalive connection fails POST requests

With `keepalive` in an `upstream` block, nginx reuses idle connections to the backend. If the backend closes an idle connection at the moment nginx sends a new request on it, the request fails. nginx retries such a failure on a new connection, but not for POST, PATCH and LOCK requests. Those are not retried, and the client gets a 502.

The real race is a timing window of milliseconds. We simulated its result on every reused connection: our backend answered the first request on each connection with keep-alive and closed the connection when the second one arrived. Three GETs and three POSTs through `keepalive 4`:

```text
GET   200
GET   200
GET   200
POST  502
POST  200
POST  502
```

```text
200 /ka upstream=127.0.0.1:18107 upstream_status=200 time=0.001
200 /ka upstream=127.0.0.1:18107, 127.0.0.1:18107 upstream_status=502, 200 time=0.000, 0.001
200 /ka upstream=127.0.0.1:18107, 127.0.0.1:18107 upstream_status=502, 200 time=0.000, 0.001
502 /ka upstream=127.0.0.1:18107 upstream_status=502 time=0.000
200 /ka upstream=127.0.0.1:18107 upstream_status=200 time=0.001
502 /ka upstream=127.0.0.1:18107 upstream_status=502 time=0.000
```

Every request was sent on a reused connection except the first GET and the second POST, which opened new ones. The GETs hit the closed connection too (`upstream_status=502, 200`), and nginx retried them on a new connection. The client never knew. The error log had the same `upstream prematurely closed connection` line for all four failures, GET and POST alike.

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "client", "label": "Client" },
    { "id": "nginx", "label": "nginx", "sub": "keepalive 4" },
    { "id": "app", "label": "App", "sub": "idle timeout" }
  ],
  "messages": [
    { "from": "app", "to": "app", "label": "idle timeout fires on a pooled connection" },
    { "from": "client", "to": "nginx", "label": "POST /orders" },
    { "from": "nginx", "to": "app", "label": "POST on the reused connection" },
    { "from": "app", "to": "nginx", "label": "connection closed, no response", "kind": "error" },
    { "from": "nginx", "to": "client", "label": "502: POST is not retried", "kind": "error" }
  ]
}
```

In production this shows up as rare 502s, mostly on POST and PATCH, often with nothing in the app logs because the app never read the request. The fix is to make nginx drop idle connections before the app does. Set `keepalive_timeout` in the `upstream` block (default 60 seconds) below the app's idle timeout, or raise the app's. Node.js is the common case: `server.keepAliveTimeout` defaults to 5 seconds, which we confirmed on Node 24 (recent Node 24 releases add a 1 second buffer on top):

```nginx
upstream app {
    server 127.0.0.1:3000;
    keepalive 16;
    keepalive_timeout 4s;   # below Node's 5 s keepAliveTimeout
}
server {
    location / {
        proxy_pass http://app;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
    }
}
```

`proxy_next_upstream error timeout non_idempotent` also hides the 502s, by retrying POST, PATCH and LOCK requests on another connection. Use it only if every such handler is safe to run twice.

## The lookalikes: 504 and an empty reply

An upstream that is too slow for nginx's timeout does not give a 502. Our backend waited 10 seconds before answering, behind `proxy_read_timeout 3s`:

```text
504 /slow upstream=127.0.0.1:18104 upstream_status=504 time=3.015
[error] *9 upstream timed out (110: Connection timed out) while reading response header from upstream, client: 127.0.0.1, server: , request: "GET /slow HTTP/1.1", upstream: "http://127.0.0.1:18104/slow", host: "127.0.0.1:18080"
```

504 means an nginx timeout ran out: connecting, sending the request or waiting between two reads of the response. 502 means nginx got an error or an invalid answer. Both `proxy_connect_timeout` and `proxy_read_timeout` default to 60 seconds. If the app server kills a slow request first, as Gunicorn does, nginx sees a closed connection and you get a 502 after all.

The second lookalike was a surprise. We pointed `proxy_pass` at port 22, where `sshd` answers with its banner instead of HTTP. nginx 1.22.1 logged `upstream sent no valid HTTP/1.0 header`, treated the banner as an HTTP/0.9 response, then logged `readv() failed (104: Connection reset by peer)` when sshd closed the connection. The access log shows `009`, nginx's marker for an HTTP/0.9 response. curl got no status line at all:

```text
$ curl -sS http://127.0.0.1:18080/ssh
curl: (52) Empty reply from server

009 /ssh upstream=127.0.0.1:22 upstream_status=200 time=0.034
```

A proxy pointed at a database, Redis or SSH port can show up as empty replies rather than 502s, at least on this nginx version.

## What we would do

Read one error log line before you touch anything. The text after the connection number (`*21`) narrows down the cause, and the `upstream:` field names the exact address nginx tried. Add `$upstream_addr` and `$upstream_status` to the access log on every proxy you run, so the next 502 already shows which server failed and whether nginx retried.

For new setups, three settings prevent three of the causes above before they happen: a deploy that reloads nginx or a stable upstream address, an upstream `keepalive_timeout` below the app's idle timeout, and `proxy_buffer_size` with `proxy_buffers` sized for your largest headers. If you are choosing a proxy, our [nginx vs Traefik comparison](/comparisons/nginx-vs-traefik) covers how Traefik follows container IPs for you.

## What we did not check

- nginx versions other than 1.22.1. Log wording is stable across versions, but the HTTP/0.9 handling of a non-HTTP port may differ in newer releases.
- Real PHP-FPM, Gunicorn and Node.js backends. Our Python backends reproduced the failure each would cause, and the Gunicorn timeout and Node.js defaults come from their docs and a check on Node 24.
- SELinux on Red Hat family systems, where the default policy can block nginx's connections to upstream ports. The error log shows the same `(13: Permission denied)` as for a Unix socket; the audit log (`ausearch -m avc`) shows the denial, and the `httpd_can_network_connect` boolean or a port label is the usual fix.
- ingress-nginx in Kubernetes, which builds the same nginx config with its own defaults and logs.
- The real keepalive race. We forced the close on every reused connection instead of measuring how often the race hits.
