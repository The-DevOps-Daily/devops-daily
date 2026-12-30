---
title: 'Connection Refused vs Connection Timed Out: What Each Means'
excerpt: 'Connection refused means something answered your SYN with a no. Connection timed out means nothing answered at all. We reproduced nine ways a TCP connect fails, with packet captures, and measured how long each takes to fail: from under a millisecond to 134 seconds.'
category:
  name: 'Networking'
  slug: 'networking'
date: '2027-01-12'
publishedAt: '2027-01-12T15:00:00Z'
updatedAt: '2027-01-12T15:00:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Networking
  - TCP
  - Troubleshooting
  - Linux
  - Firewall
  - tcpdump
---

`Connection refused` and `Connection timed out` both mean your TCP connection never opened, but they tell you different things. Refused means a packet came back that said no: a TCP reset, or an ICMP error that the kernel turns into the same message. Timed out means nothing came back before the client gave up.

We reproduced both, plus `No route to host`, `Network is unreachable` and `Connection reset by peer`, between two Linux network namespaces joined by a virtual Ethernet link. A packet capture ran on the client side for every case. Every output below is from those runs, on a Debian 12 arm64 machine with kernel 6.12 and curl 7.88.

Our advice: treat refused as "you reached a machine, look at that machine", and timed out as "find where the packets stop". Then run `curl -v` before anything else, because recent curl versions hide the difference in their one-line error.

## The nine cases at a glance

Each row is one cause we set up and hit with `curl`. The time is curl's own `after N ms` figure, except for the `DROP` row, which we timed with a Python client that had no timeout of its own.

| Cause                                             | What came back        | Error (errno)                | Time to fail       |
| ------------------------------------------------- | --------------------- | ---------------------------- | ------------------ |
| Nothing listens on the port                       | TCP RST               | Connection refused (111)     | 0 ms               |
| App listens on 127.0.0.1 only                     | TCP RST               | Connection refused (111)     | 0 ms               |
| Firewall `REJECT --reject-with tcp-reset`         | TCP RST               | Connection refused (111)     | 0 ms               |
| Firewall `REJECT` (default ICMP port unreachable) | ICMP port unreachable | Connection refused (111)     | 0 ms               |
| Firewall `REJECT` with ICMP host unreachable      | ICMP host unreachable | No route to host (113)       | 0 ms               |
| Firewall `DROP`                                   | nothing               | Connection timed out (110)   | 134 s              |
| App alive but its accept queue is full            | nothing, SYNs dropped | curl timeout (exit 28)       | 10 s, curl's limit |
| IP on the local subnet that nobody has            | nothing, ARP fails    | No route to host (113)       | 3.1 s              |
| No route to the network at all                    | nothing sent          | Network is unreachable (101) | 0 ms               |

Three of the four refused rows are not "the service is down". Two of them are a firewall, and one is a service bound to the wrong address. The rest of this post shows how to tell them apart.

## Prerequisites

- A shell on the client, and ideally on the server too.
- `curl`, `ss` and `ip` (iproute2). `tcpdump` for the packet-level checks, which needs root or the `CAP_NET_RAW` capability.
- If you want to repeat the lab: root on any Linux box. Two namespaces and a veth pair keep every rule off the host's own interfaces:

```bash
ip netns add cli && ip netns add srv
ip link add veth-c type veth peer name veth-s
ip link set veth-c netns cli && ip link set veth-s netns srv
ip -n cli addr add 10.77.0.1/24 dev veth-c && ip -n srv addr add 10.77.0.2/24 dev veth-s
for n in cli srv; do ip -n $n link set lo up; done
ip -n cli link set veth-c up && ip -n srv link set veth-s up
# run any command on the client side with: ip netns exec cli <command>
```

To clean up, stop the servers and captures you started in the namespaces, then run `ip netns del cli; ip netns del srv`.

## curl hides the difference unless you add -v

In recent curl releases (we used 7.88), the one-line error for most failed connects is the same, `Couldn't connect to server`, with exit code 7. The real reason is only in the verbose output. This is the same request to a port with nothing listening, without and with `-v`:

```text
$ curl -sS http://10.77.0.2:8081/
curl: (7) Failed to connect to 10.77.0.2 port 8081 after 0 ms: Couldn't connect to server

$ curl -sS -v http://10.77.0.2:8081/
*   Trying 10.77.0.2:8081...
* connect to 10.77.0.2 port 8081 failed: Connection refused
* Failed to connect to 10.77.0.2 port 8081 after 0 ms: Couldn't connect to server
* Closing connection 0
curl: (7) Failed to connect to 10.77.0.2 port 8081 after 0 ms: Couldn't connect to server
```

Refused, no route to host and network unreachable all print `Couldn't connect to server` on the last line. In our runs with `--connect-timeout`, a timeout was the exception: curl exited with code 28 and said `Timeout was reached`. Old blog posts and runbooks quote `curl: (7) Failed to connect ... Connection refused`, which is what older curl printed. If you grep CI logs for that string, it no longer matches.

Other clients pass the kernel's error through, so the errno is easy to read:

```text
# Python, socket.connect()
ConnectionRefusedError: [Errno 111] Connection refused
OSError: [Errno 113] No route to host
OSError: [Errno 101] Network is unreachable
TimeoutError: [Errno 110] Connection timed out

# Node.js 24, net.connect()
ECONNREFUSED: connect ECONNREFUSED 10.77.0.2:8081
EHOSTUNREACH: connect EHOSTUNREACH 10.77.0.2:8084
ENETUNREACH: connect ENETUNREACH 192.0.2.10:8080 - Local (0.0.0.0:0)
```

## Connection refused: a reset came back

A refused connection is fast because the answer comes back in one round trip. The client sends a SYN, and the other side replies with a reset (`R.` in tcpdump). This is the capture for the port with nothing listening:

```text
$ tcpdump -i veth-c -n 'tcp or icmp or arp'
IP 10.77.0.1.54576 > 10.77.0.2.8081: Flags [S], seq 1393079565, win 64240, ...
IP 10.77.0.2.8081 > 10.77.0.1.54576: Flags [R.], seq 0, ack 1393079566, win 0, length 0
```

Something that answers for the server's IP address received the SYN and refused it. Usually that is the server's own kernel, finding no socket for the port, though a firewall or load balancer on the path can send the same reset. Either way the packets got there and back, so check that DNS gave you the address you meant, then look at the server.

### 1. Nothing listens on that port

The most common cause is that the service is not running, crashed, or listens on another port. On the server, `ss -tlnp` lists every listening TCP socket in its network namespace, with the owning process when you run it as root:

```text
$ ss -tlnp        (trimmed)
State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
LISTEN 0      5          127.0.0.1:9090      0.0.0.0:*    users:(("python3",pid=3470433,fd=3))
LISTEN 0      5            0.0.0.0:8080      0.0.0.0:*    users:(("python3",pid=3470432,fd=3))
```

No line for 8081, so the reset is expected. The fix is on the service side: start it, read why it stopped (`journalctl -u <unit>`), or point the client at the right port. Our [Linux process management chapter](/guides/introduction-to-linux/07-process-management) covers finding and restarting the process.

### 2. The app listens on 127.0.0.1 only

Port 9090 above is listening, but on `127.0.0.1`. A connection to the server's real address gets the same reset as a closed port:

```text
$ curl -sS -v http://10.77.0.2:9090/
*   Trying 10.77.0.2:9090...
* connect to 10.77.0.2 port 9090 failed: Connection refused
```

This is the classic "it works on the server with curl localhost, but not from anywhere else". It happens with dev servers that bind to localhost by default, with databases (`listen_addresses = 'localhost'` in Postgres) and inside containers, where `localhost` is the container's own loopback. Check the `Local Address` column in `ss -tlnp`. The fix is to bind to `0.0.0.0` or the specific interface address, then limit access with a firewall rather than with the bind address.

### 3. A firewall rejects with a TCP reset

`iptables -j REJECT --reject-with tcp-reset` (or `reject with tcp reset` in nftables) sends the same reset a closed port would. Our server had a process listening on 8085, and the client still saw this:

```text
$ curl -sS -v http://10.77.0.2:8085/
*   Trying 10.77.0.2:8085...
* connect to 10.77.0.2 port 8085 failed: Connection refused

$ tcpdump ... (client side)
IP 10.77.0.1.37924 > 10.77.0.2.8085: Flags [S], seq 1518484472, ...
IP 10.77.0.2.8085 > 10.77.0.1.37924: Flags [R.], seq 0, ack 1518484473, win 0, length 0
```

From the client, this is identical to case 1. That is the reason to check both `ss -tlnp` and the firewall on the server: if the port is in the `ss` output and you still get refused from outside, list the rules with `iptables -S` or `nft list ruleset`. Cloud load balancers and some security appliances send resets too.

### 4. A firewall rejects with ICMP port unreachable

A plain `-j REJECT` in iptables sends an ICMP port unreachable message instead of a reset. The kernel maps that to the same `ECONNREFUSED`:

```text
$ curl -sS -v http://10.77.0.2:8083/
*   Trying 10.77.0.2:8083...
* connect to 10.77.0.2 port 8083 failed: Connection refused

$ tcpdump ... (client side)
IP 10.77.0.1.36536 > 10.77.0.2.8083: Flags [S], seq 1804675052, ...
IP 10.77.0.2 > 10.77.0.1: ICMP 10.77.0.2 tcp port 8083 unreachable, length 68
```

The error string is the same, but the capture is not. A closed port answers a SYN with a TCP reset, so an ICMP port unreachable in reply to a SYN points to an explicit reject rule. The ICMP packet's source address tells you which device sent it. A capture on the client is the quickest way to know whether to look at the service or at the rules.

## No route to host: often a firewall too

`No route to host` (`EHOSTUNREACH`) sounds like a routing problem. We got it two ways, and neither was a missing route.

### 5. A firewall that rejects with ICMP host unreachable

`REJECT --reject-with icmp-host-unreachable` makes a firewall report the host as unreachable, while it answers from that same host:

```text
$ curl -sS -v http://10.77.0.2:8084/
*   Trying 10.77.0.2:8084...
* connect to 10.77.0.2 port 8084 failed: No route to host

$ tcpdump ... (client side)
IP 10.77.0.1.59108 > 10.77.0.2.8084: Flags [S], seq 93387053, ...
IP 10.77.0.2 > 10.77.0.1: ICMP host 10.77.0.2 unreachable, length 68
```

The same host answered `ping` and served port 8080 the whole time. firewalld's default reject sends an ICMP "host prohibited" or "administratively prohibited" message, depending on its backend, and Linux clients report both as `No route to host`. So if you can ping a host and a port gives you `No route to host`, check its firewall before the routing table. Our [networking guide's Drop or Reject section](/guides/networking-fundamentals/04-network-security-and-firewalls-basics#h2-drop-or-reject) shows the nftables versions of these rules.

### 6. Nobody on the local subnet has that IP

When the target is on the client's own subnet and the client has no cached entry for it, the client first asks for its MAC address with ARP. If nobody answers, the kernel gives up after three requests, about 3 seconds with the default neighbor settings:

```text
$ curl -sS -v http://10.77.0.99:8080/
*   Trying 10.77.0.99:8080...
* connect to 10.77.0.99 port 8080 failed: No route to host
* Failed to connect to 10.77.0.99 port 8080 after 3070 ms: Couldn't connect to server

$ tcpdump ... (client side)
ARP, Request who-has 10.77.0.99 tell 10.77.0.1, length 28
ARP, Request who-has 10.77.0.99 tell 10.77.0.1, length 28
ARP, Request who-has 10.77.0.99 tell 10.77.0.1, length 28

$ ip neigh show 10.77.0.99
10.77.0.99 dev veth-c FAILED
```

No TCP packet left the client, and `ip neigh` shows the entry as `FAILED`. The host is down, has a different IP than you think (a VM or container that came back with a new address), or is on another VLAN. Fix the address, or bring the host back.

## Network is unreachable: the client has no route

`Network is unreachable` (`ENETUNREACH`) usually comes from the client's own routing table, before any packet is sent; a router's ICMP "network unreachable" gives the same error. Our client namespace had no default route, so any address outside `10.77.0.0/24` failed at once:

```text
$ curl -sS -v http://192.0.2.10:8080/
*   Trying 192.0.2.10:8080...
* Immediate connect fail for 192.0.2.10: Network is unreachable

$ ip route get 192.0.2.10
RTNETLINK answers: Network is unreachable
```

The capture was empty. On a real server this means a missing default gateway, a VPN that removed or replaced routes, or an IPv6 address on a host with no IPv6 route. `ip route get <address>` shows the route the kernel would use, or this error.

## Connection timed out: nothing came back

A connect timeout means the handshake did not finish in time. The usual reason is that the client sent SYNs and got no answer of any kind. The packet was dropped somewhere: by a firewall, by a cloud security group, on a broken path, or by the server itself. It is the slowest failure, and the hardest to place, because silence looks the same from everywhere.

### 7. A firewall drops the SYN

We added `iptables -A INPUT -p tcp --dport 8082 -j DROP` on the server, with a process listening on 8082. With a 10 second connect timeout, curl gave up and the capture showed the SYN going out again and again:

```text
$ curl -sS -v --connect-timeout 10 http://10.77.0.2:8082/
*   Trying 10.77.0.2:8082...
* ipv4 connect timeout after 10000ms, move on!
* Failed to connect to 10.77.0.2 port 8082 after 10003 ms: Timeout was reached
curl: (28) Failed to connect to 10.77.0.2 port 8082 after 10003 ms: Timeout was reached

$ tcpdump ... (client side, times only)
15:31:43.783 Flags [S]
15:31:44.812 Flags [S]
15:31:45.836 Flags [S]
15:31:46.864 Flags [S]
15:31:47.884 Flags [S]
15:31:48.908 Flags [S]
15:31:50.924 Flags [S]
```

Without a client timeout, the kernel decides. We ran a Python `socket.connect()` with no timeout against the same port. It failed with `TimeoutError: [Errno 110] Connection timed out` after 134.4 seconds, and the client sent 11 SYNs:

```chart
{
  "type": "line",
  "title": "When each SYN left the client, against a DROP rule",
  "unit": "s",
  "x": ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th"],
  "series": [
    { "name": "Seconds since the first SYN", "data": [0, 1.02, 2.04, 3.07, 4.10, 5.12, 7.13, 11.23, 19.42, 35.55, 68.83] }
  ],
  "caption": "Five retransmissions 1 second apart, then the gap doubles. connect() returned ETIMEDOUT at 134.4 s, about 66 s after the last SYN.",
  "summary": "The kernel sent 11 SYNs over 69 seconds and gave up at 134 seconds.",
  "method": "Python socket.connect() with no timeout, kernel 6.12 defaults (tcp_syn_retries 6, tcp_syn_linear_timeouts 4), timestamps from tcpdump on the client side, 1 run."
}
```

Our kernel has `net.ipv4.tcp_syn_retries = 6` and, since kernel 6.5, `net.ipv4.tcp_syn_linear_timeouts = 4`. The first few retries are 1 second apart, then the gap doubles. The [kernel documentation](https://docs.kernel.org/networking/ip-sysctl.html) gives 67 seconds to the last retransmission and 131 seconds to the final timeout for these defaults, which matches what we saw. Older kernels without linear timeouts send 7 SYNs with the familiar 1, 2, 4, 8 second gaps and give up after about 127 seconds.

Most applications should not wait 2 minutes. Set a connect timeout in the client: `curl --connect-timeout`, `connect_timeout` in libpq, the `timeout` argument in Python, `connectTimeout` in most JDBC drivers. A few seconds is enough inside one data center. Lowering `tcp_syn_retries` also works, but it changes every new outgoing connection in the host's network namespace.

To find the drop, capture on both ends. If the SYN leaves the client and never arrives at the server, the drop is in between: a security group, a network ACL, a host firewall on a router. If it arrives and neither a SYN-ACK nor a reset leaves, the server dropped it: its firewall, a full accept queue (next section) or another kernel drop. While a connection hangs, the client shows it in `SYN-SENT`:

```text
$ ss -tn state syn-sent
Recv-Q Send-Q Local Address:Port  Peer Address:Port
0      1          10.77.0.1:59146    10.77.0.2:8082
```

### 8. The app is up, but its accept queue is full

On Linux with default settings, a server whose app has stopped calling `accept()` produces timeouts, not refusals. The kernel completes handshakes into the listen socket's accept queue. When the queue is full, Linux drops new SYNs and the client retries. We started a Python server with a backlog of 1 that never accepts, and opened two connections to fill it. Then:

```text
$ ss -ltn 'sport = :8090'        (on the server)
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 2      1            0.0.0.0:8090      0.0.0.0:*

$ curl -sS -v --connect-timeout 10 http://10.77.0.2:8090/
*   Trying 10.77.0.2:8090...
* ipv4 connect timeout after 10000ms, move on!
curl: (28) Failed to connect to 10.77.0.2 port 8090 after 10004 ms: Timeout was reached

$ nstat -az TcpExtListenOverflows TcpExtListenDrops        (on the server)
TcpExtListenOverflows           7                  0.0
TcpExtListenDrops               7                  0.0
```

For a listening socket, `Recv-Q` is the number of connections waiting to be accepted and `Send-Q` is the backlog limit. Linux lets the queue hold one more than the backlog, which is why a backlog of 1 held our two connections. `Recv-Q` above `Send-Q` and a rising `ListenOverflows` counter mean the app is too slow to accept, or stuck. The counters are for the whole network namespace and started at zero in ours, so the seven drops match the seven SYNs curl sent in 10 seconds.

In production this looks like an outage of a service that is "up": the port is open, `systemctl status` is green, and new clients hang. The fix is in the app. Find out why its workers are busy (a slow database, a deadlock, too few workers), and raise the backlog only if bursts are the cause: the `listen()` argument, capped by `net.core.somaxconn` (4096 on our kernel). Our [post on raising Linux's connection limits](/posts/increasing-the-maximum-number-of-tcp-ip-connections-in-linux) covers the related sysctls.

## The lookalike: connection reset by peer

`Connection reset by peer` (`ECONNRESET`) is not a connect error. The handshake worked, and the other side sent a reset later. We ran a server that accepts, reads the request and closes with `SO_LINGER` enabled and a linger time of 0, which sends a reset instead of a normal close:

```text
$ curl -sS -v http://10.77.0.2:8091/
*   Trying 10.77.0.2:8091...
* Connected to 10.77.0.2 (10.77.0.2) port 8091 (#0)
* Recv failure: Connection reset by peer
curl: (56) Recv failure: Connection reset by peer
```

The `Connected to` line and the capture show that the reset came after the handshake. The network path works, and something on the other side, often a proxy, a load balancer, a stateful firewall or the app itself, gave up on the connection. Start with that side's logs and idle timeouts. Our post on [close() vs shutdown()](/posts/close-vs-shutdown-socket) explains when a close turns into a reset.

## How to read the two errors

The error tells you which side to look at. A diagram of the decisions we used:

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Client sends SYN", "icon": "net", "tone": "slate" },
    { "label": "What came back?", "sub": "curl -v, tcpdump", "icon": "activity", "tone": "amber" }
  ],
  "branch": [
    { "label": "TCP reset: check ss -tlnp, bind address, firewall", "variant": "bad" },
    { "label": "ICMP error: a firewall or router answered", "variant": "bad" },
    { "label": "Nothing: find where the SYN stops", "variant": "bad" }
  ]
}
```

Refused is the good failure. It is fast, it proves packets get there and back, and it usually points at one machine. Timed out costs every caller its full connect timeout and says nothing about where the packet died.

## What we would do

Run `curl -v` (or read the errno from your client) before you guess, because the summary line of modern curl does not say refused, and only says `Timeout was reached` when curl's own timer fired. For refused, go to the server: `ss -tlnp` for the port and bind address, then the firewall rules, and a capture if you need to know which of the two answered. For timed out, capture on both ends and walk the path, and check `ss -ltn` for a full accept queue before you blame the network.

Inside your own network, reject instead of drop, so that clients fail in milliseconds rather than minutes. Give every client a connect timeout of a few seconds no matter what the firewalls do. The [TCP vs UDP simulator](/games/tcp-vs-udp) animates the handshake and retransmissions this post captured, and the [networking fundamentals quiz](/quizzes/networking-fundamentals-quiz) covers the TCP basics.

## What we did not check

- Real routers and cloud networks. Every case ran over one virtual Ethernet link; cloud security groups drop silently, as in case 7, but we did not measure them.
- IPv6, where the ICMPv6 codes differ and the client uses neighbor discovery instead of ARP.
- Clients other than curl 7.88, Python 3.11 and Node.js 24. Newer curl releases word the summary line in their own way.
- Python's blocking `connect()` reported the ICMP cases (4 and 5) only after 1.0 s on our link, after a second SYN, while curl and Node reported them at once. We did not dig into why.
- Kubernetes Services, where kube-proxy rules decide whether a client sees refused or timed out. In our CrashLoopBackOff lab, a Service with no endpoints timed out where we expected a refusal.
