---
title: 'x509: Certificate Signed by Unknown Authority, Fixed per Tool'
excerpt: 'We built a private CA and a TLS registry, then reproduced "x509: certificate signed by unknown authority" and its curl, Node and git versions. Each tool has its own trust store, so here is the verified fix for curl, Go, Node.js, git, Docker and containerd, plus the missing-intermediate case.'
category:
  name: 'Docker'
  slug: 'docker'
date: '2027-01-08'
publishedAt: '2027-01-08T09:00:00Z'
updatedAt: '2027-01-08T09:00:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Docker
  - TLS
  - Certificates
  - containerd
  - Go
  - Node.js
  - Git
  - Troubleshooting
---

`x509: certificate signed by unknown authority` means the client could not build a chain from the server's certificate to a root CA it trusts. Usually the server uses a private or corporate CA that this client has never heard of. Less often, the server forgot to send its intermediate certificate, and the client cannot connect the leaf to a root even though the root is trusted.

The exact text comes from Go's `crypto/x509` package, so you see it from Go programs: Docker, containerd, kubectl, Helm, Terraform and your own services. curl, Node.js and git hit the same problem and word it differently. The fix depends on the tool, because each one reads its trust store from a different place.

We built a private root and intermediate CA, put a container registry behind a certificate from it, and reproduced the error in curl, Go, Node.js, git, Docker and containerd. Every output below is from those runs. Our advice: check the chain with `openssl s_client` first, add the CA to the system trust store where the tool reads it, and use tool-specific settings only for tools that ignore the system store. Never "fix" it with `-k` or `InsecureSkipVerify`.

## The error in each tool, and the fix we verified

All six tools failed against the same server with only the private root missing. Each fix below made the same request succeed.

| Tool                 | What it printed                                                                        | Fix we verified                            |
| -------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------ |
| curl 7.88 (OpenSSL)  | `SSL certificate problem: unable to get local issuer certificate`                      | `--cacert root.crt`, or the system store   |
| Go 1.26              | `tls: failed to verify certificate: x509: certificate signed by unknown authority`     | `SSL_CERT_DIR` or `SSL_CERT_FILE`          |
| Node.js 24           | `fetch failed`, cause `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`                              | `NODE_EXTRA_CA_CERTS=root.crt`             |
| git 2.39 (GnuTLS)    | `server certificate verification failed. CAfile: none CRLfile: none`                   | `http.<url>.sslCAInfo`                     |
| Docker 29            | `... tls: failed to verify certificate: x509: certificate signed by unknown authority` | `/etc/docker/certs.d/<host>:<port>/ca.crt` |
| containerd 2.4 (ctr) | Same Go text as Docker                                                                 | `hosts.toml` with `ca = "ca.crt"`          |

## Prerequisites

- `openssl` to inspect certificates, and shell access to the client machine or image.
- The CA certificate that signed the server's certificate, in PEM format. Ask whoever runs the server or your internal PKI for the root CA, not the server's own certificate.
- Root access on the host for the Docker, containerd and system store fixes.

## How we reproduced it

We used `openssl` to make a three-level chain: `Lab Root CA` signs `Lab Intermediate CA`, which signs a leaf certificate for `registry.lab.test`. The registry (`registry:2`, version 2.8.3) served the leaf plus the intermediate on port 5443, the way a correctly configured server should. The clients trusted only what we gave them.

```bash
# Root CA (P-256, 10 years)
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout root.key -out root.crt -days 3650 -subj "/CN=Lab Root CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"

# Intermediate CA, signed by the root
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout int.key -out int.csr -subj "/CN=Lab Intermediate CA"
printf "basicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n" > int.ext
openssl x509 -req -in int.csr -CA root.crt -CAkey root.key -CAcreateserial \
  -out int.crt -days 1825 -extfile int.ext

# Leaf for the registry, signed by the intermediate
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout leaf.key -out leaf.csr -subj "/CN=registry.lab.test"
printf "basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:registry.lab.test\n" > leaf.ext
openssl x509 -req -in leaf.csr -CA int.crt -CAkey int.key -CAcreateserial \
  -out leaf.crt -days 90 -extfile leaf.ext

cat leaf.crt int.crt > fullchain.crt   # what the server sends
```

The lab ran on a Debian 12 arm64 host with Docker 29.10.2, containerd 2.4.3, Go 1.26.5, Node.js 24.24.0, curl 7.88.1 and git 2.39.5. The registry listened on `10.254.254.1`, a private address we added to the host's loopback interface so only the host could reach it, and `registry.lab.test` resolved to it through `/etc/hosts`. We avoided `127.0.0.1` on purpose: the [dockerd docs](https://docs.docker.com/reference/cli/dockerd/#insecure-registries) say registries in `127.0.0.0/8` are marked insecure automatically, which would hide the error. `ctr` talked to the containerd instance that Docker runs.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Lab Root CA", "sub": "client trust store", "icon": "shield", "tone": "violet" },
    { "label": "Intermediate", "sub": "sent by the server", "icon": "lock", "tone": "blue" },
    { "label": "Leaf", "sub": "registry.lab.test", "icon": "server", "tone": "slate" },
    { "label": "Client", "sub": "builds the chain", "icon": "check", "tone": "green" }
  ]
}
```

The client must link the leaf to the intermediate and the intermediate to a root it already has. A missing root and a missing intermediate both break that chain, and Go reports both with the same text.

## Check the chain first with openssl s_client

Before you change any trust store, look at what the server sends. `-showcerts` prints each certificate in the chain with its subject (`s:`) and issuer (`i:`):

```text
$ openssl s_client -connect registry.lab.test:5443 -servername registry.lab.test -showcerts </dev/null 2>/dev/null | grep -E "^ *[0-9] s:|^ *i:"
 0 s:CN = registry.lab.test
   i:CN = Lab Intermediate CA
 1 s:CN = Lab Intermediate CA
   i:CN = Lab Root CA
```

That is a complete chain: the leaf, then the intermediate that signed it. The last issuer, `Lab Root CA`, is the certificate the client needs in its trust store. Add `-CAfile root.crt` and `s_client` verifies the chain with that root:

```text
$ openssl s_client -connect registry.lab.test:8444 -servername registry.lab.test -showcerts -CAfile root.crt </dev/null 2>&1 | grep -E "^ *[0-9] s:|^ *i:|^depth|verify error|Verify return code"
depth=2 CN = Lab Root CA
depth=1 CN = Lab Intermediate CA
depth=0 CN = registry.lab.test
 0 s:CN = registry.lab.test
   i:CN = Lab Intermediate CA
 1 s:CN = Lab Intermediate CA
   i:CN = Lab Root CA
Verify return code: 0 (ok)
```

If you see `Verify return code: 0 (ok)` with the CA file you were given, the CA file is right and the problem is only where each tool looks for it. If you see only certificate `0`, skip to [the missing intermediate](#h2-the-server-sends-only-the-leaf-certificate) section. Our [TLS handshake simulator](/games/ssl-tls-handshake) walks through where the certificate check sits in the handshake.

## curl: --cacert or the system trust store

curl on Debian uses OpenSSL and the system bundle. Without the lab root it fails with exit code 60:

```text
$ curl -sS https://registry.lab.test:5443/v2/
curl: (60) SSL certificate problem: unable to get local issuer certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

For one command, point curl at the CA with `--cacert`:

```text
$ curl -sS -w "%{http_code}\n" --cacert root.crt https://registry.lab.test:5443/v2/_catalog
{"repositories":[]}
200
```

For a whole machine or image, add the CA to the system store. On Debian, Ubuntu and Alpine that means copying a `.crt` file into `/usr/local/share/ca-certificates/` and running `update-ca-certificates`. We tested it in an Alpine 3.22 container, the same steps you would put in a Dockerfile:

```text
$ docker run --rm --network host --add-host registry.lab.test:10.254.254.1 -v $PWD/root.crt:/tmp/lab-root.crt:ro alpine:3.22 sh -c "apk add -q --no-cache curl ca-certificates; curl -sS https://registry.lab.test:5443/v2/; echo; cp /tmp/lab-root.crt /usr/local/share/ca-certificates/lab-root.crt && update-ca-certificates 2>&1; curl -sS https://registry.lab.test:5443/v2/_catalog"
curl: (60) SSL certificate problem: unable to get local issuer certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the webpage mentioned above.

{"repositories":["tools/alpine"]}
```

The first curl failed and the one after `update-ca-certificates` worked. RHEL and Fedora use `/etc/pki/ca-trust/source/anchors/` and `update-ca-trust` instead; we did not test those.

## Go: SSL_CERT_FILE and SSL_CERT_DIR

A Go program prints the error this post is named after. We built a small client that calls `http.Get` and prints the status or the error:

```text
$ ./gocheck https://registry.lab.test:5443/v2/
error: Get "https://registry.lab.test:5443/v2/": tls: failed to verify certificate: x509: certificate signed by unknown authority
```

On Linux, Go reads the system bundle and the system certificate directories. Two environment variables override them, and both worked:

```text
$ SSL_CERT_FILE=root.crt ./gocheck https://registry.lab.test:5443/v2/
200 OK

$ mkdir -p extra-ca && cp root.crt extra-ca/ && SSL_CERT_DIR=extra-ca ./gocheck https://registry.lab.test:5443/v2/ && SSL_CERT_DIR=extra-ca ./gocheck https://github.com/
200 OK
200 OK
```

The detail to know is that each variable replaces one default location, not the whole store. `SSL_CERT_FILE` replaces the bundle file, but Go still scans the default directories, so on our Debian host `SSL_CERT_FILE=root.crt` still reached `github.com`. With both variables pointing away from the system store, public sites broke:

```text
$ SSL_CERT_FILE=root.crt SSL_CERT_DIR=/nonexistent ./gocheck https://github.com/
error: Get "https://github.com/": tls: failed to verify certificate: x509: certificate signed by unknown authority
```

So test public endpoints too after setting either variable. In a container image, the cleaner fix is the system store step from the curl section: Go picks up `update-ca-certificates` output without any variables. Most Go tools you run (Docker CLI, kubectl, Helm, Terraform) use the same system pool, so the same fix applies to them.

## Node.js: NODE_EXTRA_CA_CERTS

Node.js ships its own copy of the Mozilla root store, so it ignores the system store by default. `fetch` hides the reason in `error.cause`:

```text
$ node fetch.js https://registry.lab.test:5443/v2/
fetch failed | UNABLE_TO_GET_ISSUER_CERT_LOCALLY | unable to get local issuer certificate
```

Our `fetch.js` prints `error.message`, `error.cause.code` and `error.cause.message`. If your logs only say `fetch failed`, log the cause.

`NODE_EXTRA_CA_CERTS` adds certificates to the bundled roots instead of replacing them, so public sites kept working:

```text
$ NODE_EXTRA_CA_CERTS=root.crt node fetch.js https://registry.lab.test:5443/v2/
200

$ NODE_EXTRA_CA_CERTS=root.crt node fetch.js https://github.com/
200
```

Node reads the variable once at startup, so set it in the environment of the process (systemd unit, Dockerfile `ENV`, CI variables), not from inside your code.

## git: http.sslCAInfo, scoped to one host

git on Debian is built against GnuTLS, and its message does not mention a CA at all:

```text
$ git ls-remote https://registry.lab.test:5443/team/app.git
fatal: unable to access 'https://registry.lab.test:5443/team/app.git/': server certificate verification failed. CAfile: none CRLfile: none
```

`http.sslCAInfo` points git at a CA file. The registry is not a git server, so the 404 below is the success signal: TLS passed and the server answered.

```text
$ git -c http.sslCAInfo=$PWD/root.crt ls-remote https://registry.lab.test:5443/team/app.git
remote: 404 page not found
fatal: repository 'https://registry.lab.test:5443/team/app.git/' not found
```

We prefer the per-URL form, which applies the CA to one host only. With it, the lab host passed TLS and `github.com` still worked:

```text
$ git -c http.https://registry.lab.test:5443/.sslCAInfo=$PWD/root.crt ls-remote https://registry.lab.test:5443/team/app.git; git -c http.https://registry.lab.test:5443/.sslCAInfo=$PWD/root.crt ls-remote https://github.com/git/git.git HEAD
remote: 404 page not found
fatal: repository 'https://registry.lab.test:5443/team/app.git/' not found
dec13ab65fd1479d0d70a320aeac692fd289dcf2	HEAD
```

To make it permanent: `git config --global http.https://git.internal.example:443/.sslCAInfo /path/to/root.crt`. Git over SSH does not use TLS at all, so none of this applies to `git@host:` remotes.

## Docker: /etc/docker/certs.d/host:port/ca.crt

The Docker daemon, not the CLI, talks to the registry, so the CA must be on the daemon's machine. Docker 29 with the containerd image store failed like this:

```text
$ docker pull registry.lab.test:5443/tools/alpine:3.22
Error response from daemon: failed to resolve reference "registry.lab.test:5443/tools/alpine:3.22": failed to do request: Head "https://registry.lab.test:5443/v2/tools/alpine/manifests/3.22": tls: failed to verify certificate: x509: certificate signed by unknown authority
```

Docker reads per-registry CAs from `/etc/docker/certs.d/<registry>/ca.crt`. We added the root there, then pushed and pulled without restarting the daemon:

```text
$ sudo mkdir -p /etc/docker/certs.d/registry.lab.test:5443 && sudo cp root.crt /etc/docker/certs.d/registry.lab.test:5443/ca.crt
$ docker tag alpine:3.22 registry.lab.test:5443/tools/alpine:3.22 && docker push -q registry.lab.test:5443/tools/alpine:3.22 && docker rmi -f registry.lab.test:5443/tools/alpine:3.22 >/dev/null && docker pull -q registry.lab.test:5443/tools/alpine:3.22
registry.lab.test:5443/tools/alpine:3.22
...
registry.lab.test:5443/tools/alpine:3.22
```

The folder name must match the registry exactly as you type it in the image name, port included. We renamed the folder to `registry.lab.test` (no port) and the pull failed again with the same x509 error. Moving it back fixed it. [Docker's docs](https://docs.docker.com/engine/security/certificates/) say the reverse too: for a registry used without a port, leave the port out of the folder name.

Two more Docker gotchas. Because registries in `127.0.0.0/8` count as insecure, a quick test against `localhost` will not show you this error. And `certs.d` only covers the daemon's registry traffic; a `RUN curl` inside `docker build` uses the image's own trust store, so it needs the system store fix from the curl section.

## containerd and Kubernetes nodes: hosts.toml

Kubernetes nodes running containerd do not read `/etc/docker/certs.d`. containerd uses a `hosts.toml` file per registry. We first pulled with `ctr` and no host config:

```text
$ ctr image pull registry.lab.test:5443/tools/alpine:3.22
ctr: failed to resolve image: failed to do request: Head "https://registry.lab.test:5443/v2/tools/alpine/manifests/3.22": tls: failed to verify certificate: x509: certificate signed by unknown authority
```

Then we created a host directory with the CA next to a `hosts.toml`. A relative `ca` path is read relative to the `hosts.toml` file:

```toml
# certs.d/registry.lab.test:5443/hosts.toml
server = "https://registry.lab.test:5443"

[host."https://registry.lab.test:5443"]
  capabilities = ["pull", "resolve"]
  ca = "ca.crt"
```

With `--hosts-dir`, the pull went through:

```text
$ ctr image pull --hosts-dir $PWD/certs.d registry.lab.test:5443/tools/alpine:3.22 | tail -3
...
application/vnd.oci.image.manifest.v1+json sha256:e233f2058b0628266762f745a2c17e623b418e0090f47d223909d1f9a7d4367e
Completed pull from OCI Registry (registry.lab.test:5443/tools/alpine:3.22)	elapsed: 0.6 s	total:  3.9 Mi	(6.7 MiB/s)
```

For the kubelet, the directory is the CRI plugin's `config_path`, usually `/etc/containerd/certs.d`. We did not run a kubelet in this lab. Per the [containerd hosts docs](https://github.com/containerd/containerd/blob/main/docs/hosts.md), containerd 2.x (config version 3) sets it like this:

```toml
version = 3

[plugins."io.containerd.cri.v1.images".registry]
   config_path = "/etc/containerd/certs.d"
```

containerd 1.x (config version 2) uses `[plugins."io.containerd.grpc.v1.cri".registry]` for the same key. Put the same `certs.d/<host>:<port>/hosts.toml` layout under that path on every node that pulls from the registry. In a pod, this failure shows up as `ErrImagePull` and then `ImagePullBackOff`; our post on [why a deleted pod comes back](/posts/why-does-kubernetes-pod-get-recreated-when-deleted) lists it with the other image pull errors. If you are choosing a private registry in the first place, the [Harbor vs Docker Hub comparison](/comparisons/harbor-vs-docker-hub) covers self-hosting one.

## The server sends only the leaf certificate

The second cause needs a server-side fix. We started `openssl s_server` with the leaf only, no intermediate, and pointed the clients at it with the root trusted. `s_client` shows a single certificate and error 21:

```text
$ openssl s_client -connect registry.lab.test:8443 -servername registry.lab.test -showcerts -CAfile root.crt </dev/null 2>&1 | grep -E "^ *[0-9] s:|^ *i:|^depth|verify error|Verify return code|^-----BEGIN"
depth=0 CN = registry.lab.test
verify error:num=20:unable to get local issuer certificate
depth=0 CN = registry.lab.test
verify error:num=21:unable to verify the first certificate
depth=0 CN = registry.lab.test
 0 s:CN = registry.lab.test
   i:CN = Lab Intermediate CA
-----BEGIN CERTIFICATE-----
Verify return code: 21 (unable to verify the first certificate)
```

The leaf says its issuer is `Lab Intermediate CA`, but the server never sent that certificate and the client does not have it. With the root trusted, curl still failed, Go still said `signed by unknown authority`, and Node gave a different code:

```text
$ SSL_CERT_FILE=root.crt ./gocheck https://registry.lab.test:8443/; NODE_EXTRA_CA_CERTS=root.crt node fetch.js https://registry.lab.test:8443/
error: Get "https://registry.lab.test:8443/": tls: failed to verify certificate: x509: certificate signed by unknown authority
fetch failed | UNABLE_TO_VERIFY_LEAF_SIGNATURE | unable to verify the first certificate; if the root CA is installed locally, try running Node.js with --use-system-ca
```

This is why Go's message misleads people: adding the root again changes nothing. Node's `UNABLE_TO_VERIFY_LEAF_SIGNATURE` points at the real problem, though its hint about `--use-system-ca` does not apply here.

The fix is to send the full chain. In nginx, `ssl_certificate` should point at the leaf followed by the intermediate (the `fullchain.crt` we built above, or `fullchain.pem` from certbot). Our second `s_server` on port 8444 sent both, and every client passed with only the root trusted:

```text
$ curl -sS -o /dev/null -w "%{http_code}\n" --cacert root.crt https://registry.lab.test:8444/; SSL_CERT_FILE=root.crt ./gocheck https://registry.lab.test:8444/
200
200 ok
```

Do not fix this by adding the intermediate to every client. Intermediates rotate more often than roots, and the next renewal breaks every client that pinned the old one. Shorter certificate lifetimes make that more likely; see [what breaks first with 47-day TLS certificates](/posts/tls-certificates-47-days-what-breaks-first).

## Why -k and InsecureSkipVerify are not fixes

`curl -k`, `git -c http.sslVerify=false`, `NODE_TLS_REJECT_UNAUTHORIZED=0`, Go's `InsecureSkipVerify: true` and Docker's `insecure-registries` all make the error go away by turning off the check. The connection is still encrypted, but the client no longer knows who it is talking to, so anyone on the path can present their own certificate and read or change the traffic.

These settings also spread. A flag added to get one pipeline green ends up in a base image, a shared script or a Helm chart, and stays there long after the CA was installed properly. Use them for a one-off test you delete right after, if at all. The [PKI chapter of our cryptography guide](/guides/cryptography-essentials/04-pki) explains what the chain check protects.

## What we would do

Run `openssl s_client -showcerts` against the server first. If it shows one certificate, fix the server to send the full chain, and stop there. If the chain is complete, get the root CA file and confirm it with `-CAfile` until you see `Verify return code: 0 (ok)`.

Then put that root where each client looks. For hosts and images you control, the system store is the one place that covers curl, Go programs and most other tools. Add `NODE_EXTRA_CA_CERTS` for Node.js, `certs.d/<host>:<port>/ca.crt` for the Docker daemon and `hosts.toml` for containerd and Kubernetes nodes. Scope git's `sslCAInfo` per URL. When a root is removed from the public stores instead, as with the [eMudhra CA compromise](/posts/emudhra-ca-compromise-trust-stores-comodo-aaa), the same trust store map tells you what to update.

## What we did not check

- A kubelet pulling through the CRI plugin. We tested `hosts.toml` with `ctr --hosts-dir`, and the kubelet `config_path` snippets come from containerd's docs.
- Docker Desktop on macOS and Windows, rootless Docker (which uses `$XDG_CONFIG_HOME/docker/certs.d`) and the older Docker image store without containerd.
- RHEL and Fedora's `update-ca-trust`, macOS Keychain, Windows certificate stores and Node's `--use-system-ca`.
- git builds that use OpenSSL instead of GnuTLS, which word the error differently.
- Python (`requests` and `certifi` keep their own CA bundle) and Java (its own `cacerts` keystore).
- Other x509 errors such as `certificate has expired or is not yet valid`, which often comes from [clock skew](/posts/clock-skew-incidents-tls-jwt-chrony), and `certificate is valid for X, not Y`, which is a name mismatch.
