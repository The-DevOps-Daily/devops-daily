---
title: 'Node.js December 2026 Security Release: Which Apps the 4 High CVEs Actually Hit'
excerpt: 'Node.js 22.24.0, 24.24.0 and 26.15.0 fix 17 CVEs, four of them high. For each high one, here is who is actually exposed, a check you can run in a minute, and the repro we ran on 24.22.3 and 24.24.0. It also covers why a pm2 app can hang on one PEM key while pm2 still reports it online.'
category:
  name: 'Security'
  slug: 'security'
date: '2026-12-09'
publishedAt: '2026-12-09T20:30:00Z'
updatedAt: '2026-12-09T20:30:00Z'
readingTime: '15 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Security
  - Node.js
  - CVE
  - TLS
  - HTTP/2
  - pm2
  - Patch Management
---

On 9 December 2026 the Node.js project released 22.24.0, 24.24.0 and 26.15.0. The advisory lists 17 CVEs: four high, twelve medium and one low. This is the third Node.js security release in seven weeks, after [October](/posts/node-october-2026-security-release-find-every-node) and [November](/posts/node-november-2026-security-release-track-and-patch).

You should still upgrade everything. But on release day you also need to know which services to move first, and whether one of them can be hit right now. Each of the four high-severity bugs needs a specific setup before an attacker can reach it, and for most of them a grep and one command tell you whether you have that setup. This post covers them one at a time: what breaks, who is exposed, how to check, and a small repro you can run on your own machine. We ran every repro on Node.js 24.22.3 (the November release) and on 24.24.0. The patch steps come after that, including the pm2 trap that leaves the daemon on the old Node.

## TL;DR

- **Fixed versions:** **22.24.0**, **24.24.0** and **26.15.0**. `dist/index.json` marks all three as security releases. End-of-life lines such as 20.x and 25.x get no fix.
- **CVE-2026-143941 (HTTP/2, remote crash):** servers that send files with `respondWithFD()` to clients that speak HTTP/2 to Node directly. `respondWithFile()` goes through the same code, so count it too.
- **CVE-2026-143942 (TLS, impersonation):** mTLS servers with `requestCert: true` and `rejectUnauthorized: false` that check `socket.authorized` themselves and still accept TLS 1.2.
- **CVE-2026-143943 (TLS, man in the middle):** clients that pass a bracketed IPv6 literal such as `[fd00::10]` as `servername`, usually copied from `new URL().hostname`. In our tests, `fetch()` and `https.get(urlString)` were not affected.
- **CVE-2026-143948 (crypto, event loop hang):** code that parses PEM public keys or certificates from untrusted input, in a process whose stdin is an open pipe or that has a terminal. A pm2 fork-mode app has an open pipe on stdin. In our test it hung on one key, and pm2 still showed it as `online`.
- **Until you upgrade:** set `minVersion: 'TLSv1.3'` on mTLS servers, reject PEM input with `Proc-Type` or `DEK-Info` headers, and never put brackets in `servername`.
- **Patch:** move each app with a health check, then move the pm2 daemon through its systemd unit. Do not use `pm2 update`. Verify `node_version` in `pm2 jlist`.

## Prerequisites

- Shell access to the hosts that run Node, as the app user. You need root to edit systemd units and to read `/proc` for other users' processes.
- The source of your services and their `node_modules`, for the grep checks
- A local Node 22, 24 or 26 to run the repros. They only use loopback and kill their own child processes.
- The `openssl` CLI to make throwaway certificates for the renegotiation repro, and `curl` built with HTTP/2 support

## What was fixed

The four high-severity CVEs, as the [advisory](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases) describes them:

| CVE             | Component | What happens                                                                                               | Lines      |
| --------------- | --------- | ---------------------------------------------------------------------------------------------------------- | ---------- |
| CVE-2026-143941 | HTTP/2    | A client resets a `respondWithFD()` stream while a file read is pending, and the server segfaults          | 22, 24, 26 |
| CVE-2026-143942 | TLS       | A client keeps `socket.authorized === true` after renegotiating with a certificate that fails verification | 22, 24, 26 |
| CVE-2026-143943 | TLS       | A bracketed IPv6 host is matched against DNS names, so a `DNS:[::1]` certificate authenticates `[::1]`     | 22, 24, 26 |
| CVE-2026-143948 | crypto    | A PEM public key with `Proc-Type`/`DEK-Info` headers makes OpenSSL wait for a pass phrase on stdin or TTY  | 22, 24, 26 |

The twelve medium ones fall into a few groups:

- **HTTP/2 resource exhaustion:** sessions and sockets that never close after a GOAWAY and a protocol error (CVE-2026-143884), and inbound DATA that bypasses `maxSessionMemory` (CVE-2026-143936, 24 and 26).
- **mTLS and session resumption:** an SNI context with `ca: []` that still trusts the default client CA (CVE-2026-143938), a CRL-only SNI context whose CRL is never applied (CVE-2026-143940), external session caches that resume a session across SNI hostnames (CVE-2026-143947), PSK sessions resumed across services (CVE-2026-143937), and a session from a failed identity check that a later verified connection resumes (CVE-2026-144277).
- **Refused clients that still get served:** calling `socket.destroy()` in a `'secureConnection'` listener does not stop requests that arrived in the same read (CVE-2026-144283).
- **Client side:** proxy credentials in `ERR_PROXY_INVALID_CONFIG` messages (CVE-2026-144275), and `http.request()` with an `https.Agent` that skips a per-request `checkServerIdentity` on a reused socket (CVE-2026-144276).
- **Everything else:** a `net.Server` `blockList` that is dropped when the server moves to a Worker (CVE-2026-143949, 24 and 26), and a Permission Model race in `fs.readFile`/`fs.writeFile` with Buffer paths (CVE-2026-143946, 26 only).

The low one is CVE-2026-123873, a Permission Model bypass through `v8.setHeapSnapshotNearHeapLimit()`. All three lines also update OpenSSL to 3.5.10, llhttp to 9.5.0 and zstd to 1.6.0, and each line gets a newer bundled undici.

If you patched in November, you are not finished. Nine of the 17 CVEs are labelled in the advisory as incomplete fixes or gaps in earlier fixes, and six of those follow CVEs from the November release.

:::note
The counts per line differ a little. The release notes list 17 CVEs for 26.15.0, 16 for 24.24.0 and 15 for 22.24.0. The 22.24.0 notes include CVE-2026-143936, which the advisory scopes to 24 and 26 only. The action is the same either way: upgrade.
:::

The timeline, in UTC:

- **2 December:** pre-alert published. 26.x, 24.x and 22.x, highest severity HIGH.
- **9 December, 08:56:** GitHub releases for all three lines published.
- **10:01:** the advisory page updated with the CVE details.
- **About 17:50:** the official Docker images (`node:24-slim`, `node:24.24.0-alpine` and the others) updated on Docker Hub.

## 1. HTTP/2 file responses: CVE-2026-143941

**What happens.** `stream.respondWithFD()` hands the file read to the libuv thread pool. The read only refers to its native `FileHandle` through a raw pointer. If the client sends `RST_STREAM` while the read is still pending, the handle can be garbage collected, and when the read completes, libuv touches freed memory and the process dies with a segmentation fault. The advisory says it works over TLS and cleartext HTTP/2, with default settings, from an unauthenticated client.

The advisory only names `respondWithFD()`. In the Node source, `respondWithFile()` opens the file and then goes through the [same `processRespondWithFD()` and native file pipe](https://github.com/nodejs/node/blob/v24.22.3/lib/internal/http2/core.js#L2770-L2818), so treat it the same way. The [fix](https://github.com/nodejs/node/commit/81e53063a5) keeps the `FileHandle` alive until the read finishes.

**You are exposed if** both of these are true:

1. Node itself speaks HTTP/2 to clients you do not control, through `http2.createSecureServer()` or `http2.createServer()`.
2. Your code or a dependency calls `respondWithFD()` or `respondWithFile()`.

**You are not exposed** if a reverse proxy terminates HTTP/2 and talks HTTP/1.x to Node, which is what nginx `proxy_pass` does. The client's `RST_STREAM` stops at the proxy.

**Check.** First the code, including dependencies:

```bash
INC=(--include='*.js' --include='*.mjs' --include='*.cjs' --include='*.ts')
grep -rnE 'respondWith(FD|File)\(' "${INC[@]}" src/ node_modules/
```

The `node_modules` scan can take a while on a large app. Then check whether Node is the HTTP/2 endpoint. Run this on the host, against the Node port directly, not the public URL:

```bash
curl -sk --http2 -o /dev/null -w '%{http_version}\n' https://127.0.0.1:3000/
# 2 means Node negotiated HTTP/2 itself. For cleartext h2c servers:
curl -s --http2-prior-knowledge -o /dev/null -w '%{http_version}\n' http://127.0.0.1:3000/
```

We ran the regression test that ships with the fix against 24.22.3 three times on an arm64 box, and it did not crash. The bug is a race between the stream reset, garbage collection and the thread pool. A test that passes on your machine does not prove you are safe, so go by the two conditions above.

**Until you upgrade:** move HTTP/2 termination to a proxy in front of Node. That also takes the two medium HTTP/2 CVEs off the table.

## 2. mTLS and TLS 1.2 renegotiation: CVE-2026-143942

**What happens.** A Node TLS server sets `socket.authorized = true` when a client certificate verifies, but before the fix it never set it back to `false` when a later handshake failed. TLS 1.2 renegotiation is a later handshake. So on a server with `requestCert`, a `ca` and `rejectUnauthorized: false`, a client can connect with any certificate from your CA, renegotiate with a certificate for a different identity from a CA you do not trust, and still be reported as authorized. If your app reads the identity from the certificate and trusts `authorized`, that client is now someone else. The [fix](https://github.com/nodejs/node/commit/91d834b605) resets `authorized` at the start of every handshake.

**You are exposed if** all of these are true:

1. Node terminates TLS itself (`tls.createServer`, `https.createServer` or `http2.createSecureServer`). If nginx or Envoy handles client certificates, this bug is not in your path.
2. The server sets `requestCert: true` and `rejectUnauthorized: false`.
3. Your code decides access with `socket.authorized`, which is `req.socket.authorized` or `req.client.authorized` in Express.
4. The server accepts TLS 1.2. Node's default `minVersion` is `TLSv1.2`, so it does unless you changed it.

`rejectUnauthorized: false` with your own `authorized` check is a common pattern. It lets you return a readable 401 or 403 instead of a failed handshake, so look for it before you rule yourself out.

**Check.** Find the servers that ask for client certificates, then see how they handle them:

```bash
INC=(--include='*.js' --include='*.mjs' --include='*.cjs' --include='*.ts')
grep -rlE 'requestCert' "${INC[@]}" src/ |
  xargs -r grep -HnE 'rejectUnauthorized|\.authorized\b|minVersion|maxVersion'
```

Then ask the running server whether it still accepts TLS 1.2:

```bash
openssl s_client -connect 127.0.0.1:8443 -tls1_2 </dev/null 2>&1 | grep -E 'Protocol *:|alert'
```

`Protocol  : TLSv1.2` means renegotiation is possible. A TLS 1.3-only server answers with `tlsv1 alert protocol version`.

**Repro.** Node's TLS client cannot switch its certificate in the middle of a connection, so this does the same thing as the regression test in the fix: the server swaps the CA it trusts between the two handshakes. The effect on `socket.authorized` is the same. First make two throwaway CAs, a server certificate and a client certificate, all valid for two days:

```bash
mkdir pki && cd pki
for ca in ca1 ca2; do      # two throwaway CAs
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
    -keyout $ca.key -out $ca.crt -days 2 -subj "/CN=$ca" 2>/dev/null
done
for name in server alice; do  # both issued by ca1
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
    -keyout $name.key -out $name.csr -subj "/CN=$name" 2>/dev/null
  openssl x509 -req -in $name.csr -CA ca1.crt -CAkey ca1.key -CAcreateserial \
    -out $name.crt -days 2 2>/dev/null
done
cd ..
```

Then save this as `reneg-check.mjs` next to the `pki` directory:

```javascript
// reneg-check.mjs: does socket.authorized survive a renegotiation that fails
// client-certificate verification (CVE-2026-143942)? Same idea as the fix's
// regression test: Node's client cannot switch certificates mid-connection,
// so the server switches which CA it trusts instead. Loopback only.
import tls from 'node:tls';
import { once } from 'node:events';
import { readFileSync as r } from 'node:fs';

const maxVersion = process.argv[2] || 'TLSv1.2';
const key = r('pki/server.key'),
  cert = r('pki/server.crt');
const trusting = { key, cert, ca: r('pki/ca1.crt') }; // issued alice's cert
const distrusting = { key, cert, ca: r('pki/ca2.crt') }; // did not

const server = tls.createServer({
  ...trusting,
  requestCert: true,
  rejectUnauthorized: false,
  maxVersion,
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');

const client = tls.connect({
  host: '127.0.0.1',
  port: server.address().port,
  key: r('pki/alice.key'),
  cert: r('pki/alice.crt'),
  rejectUnauthorized: false,
});
const [[socket]] = await Promise.all([
  once(server, 'secureConnection'),
  once(client, 'secureConnect'),
]);
const tag = `${process.version} ${socket.getProtocol()}`;
console.log(`${tag}  first handshake: authorized=${socket.authorized}`);

socket.setKeyCert(distrusting);
const secured = once(socket, 'secure'); // listen before renegotiating
const err = await new Promise((done) => client.renegotiate({}, done));
if (err) {
  console.log(`${tag}  renegotiation refused: ${err.code}`);
} else {
  await secured;
  console.log(`${tag}  after renegotiating with an untrusted CA: authorized=${socket.authorized}`);
}
client.destroy();
server.close();
```

Our output, on the November release and on today's:

```terminal
{
  "title": "renegotiation check",
  "prompt": "$",
  "steps": [
    { "cmd": "node reneg-check.mjs", "output": "v24.22.3 TLSv1.2  first handshake: authorized=true\nv24.22.3 TLSv1.2  after renegotiating with an untrusted CA: authorized=true" },
    { "cmd": "node reneg-check.mjs", "output": "v24.24.0 TLSv1.2  first handshake: authorized=true\nv24.24.0 TLSv1.2  after renegotiating with an untrusted CA: authorized=false" },
    { "comment": "the stopgap: no TLS 1.2, no renegotiation" },
    { "cmd": "node reneg-check.mjs TLSv1.3", "output": "v24.22.3 TLSv1.3  first handshake: authorized=true\nv24.22.3 TLSv1.3  renegotiation refused: ERR_SSL_WRONG_SSL_VERSION" }
  ]
}
```

**Until you upgrade:** set `minVersion: 'TLSv1.3'` on the mTLS server if every client supports TLS 1.3. TLS 1.3 has no renegotiation, so the second handshake never happens. Our [TLS chapter](/guides/cryptography-essentials/03-tls-ssl) covers which versions to allow and how to test them with `openssl s_client`.

The same servers are where most of the medium CVEs land. If you reject clients by calling `socket.destroy()` in a `'secureConnection'` listener, CVE-2026-144283 means a request that arrived in the same read as the end of the handshake still reaches your handler. If you run per-host mTLS with `server.addContext()`, read CVE-2026-143938, CVE-2026-143940 and CVE-2026-143947 in the advisory. Per-host client CAs come from a private CA, and the [PKI chapter](/guides/cryptography-essentials/04-pki) explains how those chains are built.

## 3. Bracketed IPv6 literals: CVE-2026-143943

**What happens.** `tls.checkServerIdentity()` uses `net.isIP()` to decide whether the host is an IP address. `net.isIP('[::1]')` returns 0, so a bracketed IPv6 literal is matched against the certificate's DNS names instead of its IP addresses. A certificate with `DNS:[::1]` and no IP SAN is accepted for `[::1]`, and the correct certificate with `IP Address:::1` is refused. The advisory says such a certificate is typically issued by a private or internal CA. This is an incomplete fix of CVE-2026-106072 from October.

The brackets come from `new URL()`:

```javascript
new URL('https://[fd00::10]:8443/').hostname; // '[fd00::10]', brackets kept
```

**Which call styles pass the brackets through.** The advisory names `https.request()` and `tls.connect()`. We tested common client calls against a local HTTPS server on `[::1]`, once with a `DNS:[::1]` certificate and once with an `IP:::1` certificate, both from a private CA the client trusts. On 24.22.3:

| Client call                                                | `DNS:[::1]` cert | `IP:::1` cert |
| ---------------------------------------------------------- | ---------------- | ------------- |
| `fetch('https://[::1]:port/')`                             | refused          | accepted      |
| `https.get('https://[::1]:port/')`                         | refused          | accepted      |
| `tls.connect({ host: '::1' })`, no `servername`            | refused          | accepted      |
| `https.request({ hostname: url.hostname })`                | `ENOTFOUND`      | `ENOTFOUND`   |
| `https.request({ host: '::1', servername: url.hostname })` | **accepted**     | refused       |
| `tls.connect({ host: '::1', servername: '[::1]' })`        | **accepted**     | refused       |

On 24.24.0 the last two rows flip, and every other row stays the same. With a URL string, Node strips the brackets before it checks the certificate. When `hostname` has brackets, the DNS lookup fails before TLS starts. So the risky pattern is a bracketed name in `servername`, or code that calls `tls.checkServerIdentity(url.hostname, cert)` itself.

**You are exposed if** your clients connect to IPv6 literal addresses, pass the bracketed form as `servername` (or into `checkServerIdentity`), and trust a CA that an attacker could get a `DNS:[...]` certificate from.

**Check.** Look for the call pattern and for bracketed literals in config:

```bash
INC=(--include='*.js' --include='*.mjs' --include='*.cjs' --include='*.ts')
grep -rnE 'servername *:|checkServerIdentity\(' "${INC[@]}" src/
grep -rnE '\[[0-9a-fA-F]*:[0-9a-fA-F:.]*\]' config/ .env* 2>/dev/null
```

Then see how your Node matches a bracketed host. This calls the function directly, with no network:

```javascript
// ipv6-identity-check.mjs: how does this Node match a bracketed IPv6 host
// against a certificate (CVE-2026-143943)? Pure function call, no network.
import { checkServerIdentity } from 'node:tls';

const host = new URL('https://[::1]:8443/').hostname; // '[::1]', brackets kept
const certs = {
  'DNS:[::1] (wrong cert)': { subject: {}, subjectaltname: 'DNS:[::1]' },
  'IP Address:::1 (right cert)': { subject: {}, subjectaltname: 'IP Address:::1' },
};

for (const [name, cert] of Object.entries(certs)) {
  const err = checkServerIdentity(host, cert);
  console.log(`${process.version}  ${host}  ${name.padEnd(28)} ${err ? 'rejected' : 'ACCEPTED'}`);
}
```

```text
v24.22.3  [::1]  DNS:[::1] (wrong cert)       ACCEPTED
v24.22.3  [::1]  IP Address:::1 (right cert)  rejected
v24.24.0  [::1]  DNS:[::1] (wrong cert)       rejected
v24.24.0  [::1]  IP Address:::1 (right cert)  ACCEPTED
```

**Watch out when you upgrade.** On older versions, the correct IP SAN certificate fails with `ERR_TLS_CERT_ALTNAME_INVALID` when the code passes a bracketed `servername`. If someone worked around that error by issuing a certificate with a bracketed DNS name, that connection breaks on 24.24.0. Reissue the certificate with an IP SAN (`subjectAltName=IP:fd00::10`) before you roll out the new Node.

**Until you upgrade:** do not set `servername` for IP literals. Pass the unbracketed address as `host` and let Node check it against the IP SANs, which is the third row in the table.

## 4. PEM public keys and stdin: CVE-2026-143948

**What happens.** When Node parses `PUBLIC KEY`, `RSA PUBLIC KEY` or `CERTIFICATE` PEM data, it gave OpenSSL no pass phrase callback. A PEM block with `Proc-Type: 4,ENCRYPTED` and `DEK-Info` headers makes OpenSSL fall back to its default callback. That callback prints a prompt and reads synchronously from the terminal or from stdin. The functions the advisory lists are `crypto.createPublicKey()`, `crypto.verify()`, `Verify#verify()`, `crypto.publicEncrypt()`, `crypto.publicDecrypt()` and `crypto.encapsulate()`. `try/catch` does not help, because the read never returns, and the whole event loop stops with it. The [fix](https://github.com/nodejs/node/commit/e9191853be) passes Node's own callback, so the parse fails instead of prompting.

The code is only half of it. Whether the process hangs depends on what its file descriptor 0 is, and on whether it has a controlling terminal. That is a deployment detail, so this is where an ops check helps most.

**Repro.** This script builds a normal EC public key, adds the two headers, and parses it in a child process that is killed after 3 seconds. It runs the child twice: once with stdin as an open, idle pipe (the `child_process.spawn()` default) and once with `/dev/null`.

```javascript
// pem-stdin-check.mjs: does this Node block on a PEM public key that carries
// Proc-Type/DEK-Info headers (CVE-2026-143948)? Each parse runs in a child
// process that is killed after 3 s, so nothing here can hang your shell.
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';

const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const lines = publicKey.export({ type: 'spki', format: 'pem' }).trim().split('\n');
const pem =
  [
    lines[0],
    'Proc-Type: 4,ENCRYPTED',
    'DEK-Info: AES-128-CBC,00000000000000000000000000000000',
    '',
    ...lines.slice(1),
  ].join('\n') + '\n';

const childCode = `
  try { require('node:crypto').createPublicKey(process.env.PEM); console.log('parsed'); }
  catch (e) { console.log('threw ' + (e.code || e.message)); }`;

function run(label, stdin) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, ['-e', childCode], {
      env: { ...process.env, PEM: pem },
      stdio: [stdin, 'pipe', 'ignore'], // 'pipe' stays open and idle, like spawn()'s default
      detached: true, // no controlling terminal, like a daemon
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    child.on('close', () => {
      clearTimeout(timer);
      const result = out.trim() || 'HUNG, killed after 3 s';
      console.log(`${process.version}  ${label.padEnd(20)} ${result} (${Date.now() - t0} ms)`);
      resolve();
    });
  });
}

await run('stdin: idle pipe', 'pipe');
await run('stdin: /dev/null', 'ignore');
```

```terminal
{
  "title": "PEM check",
  "prompt": "$",
  "steps": [
    { "cmd": "node pem-stdin-check.mjs", "output": "v24.22.3  stdin: idle pipe     HUNG, killed after 3 s (3034 ms)\nv24.22.3  stdin: /dev/null     threw ERR_OSSL_CRYPTO_INTERRUPTED_OR_CANCELLED (127 ms)" },
    { "cmd": "node pem-stdin-check.mjs", "output": "v24.24.0  stdin: idle pipe     threw ERR_OSSL_CRYPTO_INTERRUPTED_OR_CANCELLED (127 ms)\nv24.24.0  stdin: /dev/null     threw ERR_OSSL_CRYPTO_INTERRUPTED_OR_CANCELLED (117 ms)" }
  ]
}
```

The child's `try/catch` never ran on 24.22.3. We then tried the setups you find on real servers. All of them parse the same key:

| How the process runs                                    | What fd 0 is      | 24.22.3                            | 24.24.0 |
| ------------------------------------------------------- | ----------------- | ---------------------------------- | ------- |
| Child from `spawn()` with default stdio                 | `socket:[...]`    | hung                               | threw   |
| stdin `/dev/null`, no terminal                          | `/dev/null`       | threw                              | threw   |
| stdin `/dev/null`, inside a terminal (we used `script`) | `/dev/null`       | hung at `Enter PEM pass phrase:`   | threw   |
| pm2 fork mode app                                       | `socket:[...]`    | hung, pm2 still showed it `online` | threw   |
| pm2 cluster mode worker                                 | the daemon's fd 0 | threw in our test                  | threw   |

Three things stand out:

- **Node's `'pipe'` stdio is a Unix socket pair,** so `/proc/<pid>/fd/0` shows `socket:[...]`, not `pipe:[...]`. A pm2 fork-mode app gets its own, and pm2 keeps it open. Cluster-mode workers share the daemon's fd 0, so for them the result depends on how the daemon was started.
- **`/dev/null` is not enough if the process has a controlling terminal.** OpenSSL opens the terminal directly. We tested this under `script`; an app started by hand in a tmux or screen session has a terminal in the same way.
- **pm2 does not notice.** The hung fork-mode app kept its `online` status. pm2 restarts an app when it exits or hits `max_memory_restart`, and a blocked event loop does neither. Only a health check that sends a real request with a timeout catches it.

**You are exposed if** your code passes PEM from outside to one of the listed functions, and the process has an open pipe or socket on stdin, or a controlling terminal. Keys you load from your own config are not the risk. Keys that arrive in a request body, an upload, a database row users can write, or a fetch from a URL a user chose are. Typical places are webhook senders that register their own public key, "bring your own key" features, and user-uploaded certificates.

**Check the code:**

```bash
INC=(--include='*.js' --include='*.mjs' --include='*.cjs' --include='*.ts')
grep -rnE 'createPublicKey|publicEncrypt|publicDecrypt|crypto\.verify\(|createVerify|\.encapsulate\(' "${INC[@]}" src/
```

**Check the processes.** This lists every Node process with its controlling terminal and what fd 0 is. Run it as root to see other users' processes:

```bash
# Every Node process: PID, controlling terminal, what fd 0 is, command line
for p in /proc/[0-9]*; do
  exe=$(readlink "$p/exe" 2>/dev/null) || continue
  case "$exe" in */node) ;; *) continue ;; esac   # match the binary, not the name
  pid=${p#/proc/}
  tty=$(ps -o tty= -p "$pid" | tr -d ' ')
  printf '%-8s %-6s %-20s %s\n' "$pid" "$tty" "$(readlink "$p/fd/0")" \
    "$(tr '\0' ' ' < "$p/cmdline" | cut -c1-60)"
done
```

A `?` in the terminal column and `/dev/null` on fd 0 means the parse fails fast instead of hanging. That is the default for systemd services, where `StandardInput=` defaults to `null`. A `socket:[...]`, `pipe:[...]` or `/dev/pts/N` on fd 0, or a terminal name in the second column, means the process can hang. Containers vary with how they were started, so run the same loop inside them rather than assuming.

**Until you upgrade:**

- Refuse PEM input that carries encryption headers before you parse it. A public key never needs them:

  ```javascript
  if (/^(Proc-Type|DEK-Info):/m.test(pem))
    throw new Error('encrypted PEM headers are not accepted');
  ```

- Better, accept user keys as JWK or DER instead of PEM. `crypto.createPublicKey({ key, format: 'jwk' })` never goes near the PEM parser.
- For child processes you spawn, pass `stdio: ['ignore', 'pipe', 'pipe']` so stdin is `/dev/null`.

## Patch it

Move first the services that matched a check above, then everything else on 22, 24 or 26.

Under nvm (or fnm), install the new version and make it the default. Global packages such as pm2 live inside each Node version, so install pm2 again:

```bash
nvm install 24.24.0 && nvm alias default 24.24.0 && nvm use 24.24.0
npm install -g pm2@6.0.14     # the pm2 version you already run
cp ~/.pm2/dump.pm2 ~/.pm2/dump.pm2.bak-$(date -u +%Y%m%dT%H%M)
# fnm: fnm install 24.24.0 && fnm default 24.24.0
```

Then move the apps one at a time, with a health check after each, and only then move the pm2 daemon:

```bash
# Apps whose interpreter is bare "node": --update-env picks up the new PATH
pm2 restart web --update-env && curl -fsS -m 5 http://127.0.0.1:3000/health

# Apps with an absolute interpreter path: recreate them from the ecosystem file
pm2 delete api && pm2 start ecosystem.config.cjs --only api

pm2 save
```

:::warning
**Do not use `pm2 update` to move the daemon.** It restarts the daemon from your current shell, on whatever Node that shell runs. From a root shell, a `sudo` session or a shell that still has the old version active, the daemon comes back on the old Node, and so does every app without its own interpreter path, including all cluster-mode workers. Point the systemd unit that `pm2 startup` wrote at the new version instead (`sed -i 's#/node/v[0-9][0-9.]*/#/node/v24.24.0/#g'` on the unit, then `systemctl daemon-reload`), run `pm2 save` and `pm2 kill` as the app user, and `systemctl restart` the unit as root.
:::

The reverse also happens: the daemon moves and an app stays behind. So check every process, not just the daemon:

```bash
pm2 jlist | python3 -c 'import sys,json; [print(p["name"], p["pm2_env"].get("node_version"), p["pm2_env"]["status"], sep="\t") for p in json.load(sys.stdin)]'
readlink "/proc/$(cat ~/.pm2/pm2.pid)/exe"   # the daemon's real binary
```

Every app should report `24.24.0`, and the daemon's binary should be under `v24.24.0/`. Our [November post](/posts/node-november-2026-security-release-track-and-patch) walks through the same sequence with the systemd unit edits and a rollback, and the [October post](/posts/node-october-2026-security-release-find-every-node) has an audit script for the Nodes that hide in cron jobs, helper scripts and old systemd paths.

The rest of the fleet:

- **Containers:** the official `node:22`, `node:24` and `node:26` images were updated at about 17:50 UTC on release day. Rebuild with `docker build --pull` and confirm with `docker run --rm --pull always node:24-slim node -v`.
- **CI:** `actions/setup-node` with `node-version: 24` gets 24.24.0 once the runner's tool cache has it. Pin `'24.24.0'` if you want it today.
- **Bun:** this advisory covers Node.js builds only. If you also run services on Bun (see our [Bun vs Node.js comparison](/comparisons/bun-vs-nodejs)), follow its release notes separately.

A Node runtime that is weeks behind is a [vulnerable component](/guides/owasp-top-10/06-vulnerable-components) like any library. At three security releases in seven weeks, the upgrade steps need to be routine, not a project.

## Checklist

**Today**

1. Grep for `respondWithFD`/`respondWithFile`, `requestCert`, `servername`, and the PEM-parsing functions, across `src/` and `node_modules/`.
2. Run the stdin loop on every host that parses keys from users.
3. Probe Node ports for HTTP/2 with `curl --http2` and for TLS 1.2 with `openssl s_client -tls1_2`.
4. Upgrade the services that matched any check to 22.24.0, 24.24.0 or 26.15.0.
5. Move apps one at a time with health checks, then the pm2 daemon through systemd. Never `pm2 update`.
6. Verify `node_version` in `pm2 jlist` and the daemon's binary in `/proc`.

**This week**

7. Upgrade everything else on 22, 24 and 26, and move anything still on 20 or 25.
8. Rebuild images with `--pull`, and pin the new version in CI.
9. Reissue any certificate that uses a bracketed IPv6 DNS name.
10. Add a request-based health check with a timeout to pm2 apps, so a blocked event loop is caught even when pm2 says `online`.
11. Once the new version has run cleanly for a day, `nvm uninstall` the old one so nothing can fall back to it.

Every repro in this post runs on loopback and finishes in a few seconds. Run them before and after you patch: they tell you which Node a host actually runs, faster than reading version strings.
