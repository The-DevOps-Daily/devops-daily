---
title: 'Tailscale vs Cloudflare Tunnel vs WireGuard on a Droplet'
excerpt: 'We put a private service on a $4 droplet and reached it three ways. WireGuard and Tailscale added under a millisecond per request, and Tailscale needed no open port at all. A Cloudflare quick tunnel added 22 ms, served the "private" app to anyone with the URL, and came back from a reboot with a new hostname.'
category:
  name: 'Networking'
  slug: 'networking'
date: '2026-12-23'
publishedAt: '2026-12-23T07:07:00Z'
updatedAt: '2026-12-23T07:07:00Z'
readingTime: '15 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Networking
  - Tailscale
  - Cloudflare Tunnel
  - WireGuard
  - DigitalOcean
  - Security
  - Zero Trust
---

You have an admin panel, a Postgres or a metrics page on a droplet, and only your team should reach it. The three usual answers are a WireGuard tunnel you run yourself, Tailscale, and Cloudflare Tunnel.

All three keep the service off the open internet, but they differ in what they open, what they add to every request, and what happens when the server reboots or your laptop changes networks.

We measured all three on two of the smallest DigitalOcean droplets: one runs the private service, the other plays the laptop. Every number below comes from those runs, with at least three rounds per test. The scripts and raw results are in a public repo, so you can repeat it in about an hour for a few cents.

Our pick for a team reaching a private service is **Tailscale**. It needed no inbound port, added under a millisecond per request, and moved more data than kernel WireGuard on a single vCPU.

Plain WireGuard is the choice when you do not want a vendor in the path and can manage keys. Cloudflare Tunnel is for publishing HTTP to people outside your network, and only with Cloudflare Access in front of it.

## Key numbers

|                                               | Direct, IP allowlist | WireGuard         | Tailscale  | Cloudflare quick tunnel     |
| --------------------------------------------- | -------------------- | ----------------- | ---------- | --------------------------- |
| Inbound ports on the droplet                  | 1 TCP, one source IP | 1 UDP, any source | 0          | 0                           |
| HTTP request on an open connection            | 0.66 ms              | 0.73 ms           | 1.47 ms    | 22.2 ms                     |
| 100 MiB download                              | 2,374 Mbit/s         | 504 Mbit/s        | 839 Mbit/s | 463 Mbit/s                  |
| Answering again after a server reboot         | 21 s                 | 24 s              | 28 s       | 48 s, new hostname          |
| Answering again after a client network change | first probe          | first probe       | 1.5 s      | first probe                 |
| Scripted setup, two droplets                  | n/a                  | 24 s              | 32 s       | 18 s, 1 of 5 never resolved |

All values are medians. Latency is over 250 requests in five rounds, throughput over five downloads, reboots over three runs and network changes over six.

## Prerequisites

- A DigitalOcean account ([referral link](https://m.do.co/c/2a9bba940f39)) and `doctl` logged in
- A Tailscale tailnet where you can create tagged pre-auth keys (the free plan works)
- `nmap` and Python 3 on the machine you run the scripts from
- About an hour, and two $4/month droplets for that hour

## How we tested

Both droplets are `s-1vcpu-512mb-10gb` (1 vCPU, 512 MB) on Ubuntu 24.04 in the same region. The server runs nginx with a tiny `/ping` and a 100 MiB file of random bytes. nginx listens only on loopback (for `cloudflared`), the WireGuard and Tailscale addresses, and the public IP for the baseline, which the firewall opens to the client alone.

```diagram
{
  "type": "graph",
  "columns": [
    [
      { "id": "client", "label": "client droplet", "sub": "plays the laptop", "icon": "cpu", "tone": "slate" }
    ],
    [
      { "id": "direct", "label": "Cloud Firewall", "sub": "tcp/8080 from client IP", "icon": "shield", "tone": "amber", "detail": "The baseline: no tunnel, the client's IP is allowlisted." },
      { "id": "wg", "label": "WireGuard", "sub": "udp/51820 open", "icon": "lock", "tone": "violet", "detail": "Kernel WireGuard, keys exchanged by our script." },
      { "id": "ts", "label": "Tailscale", "sub": "no inbound port", "icon": "net", "tone": "blue", "detail": "Tagged pre-auth keys, direct path over the public IPs." },
      { "id": "cf", "label": "Cloudflare edge", "sub": "quick tunnel", "icon": "cloud", "tone": "accent", "detail": "cloudflared dials out to Cloudflare; requests come back down that connection." }
    ],
    [
      { "id": "svc", "label": "nginx :8080", "sub": "the private service", "icon": "server", "tone": "green" }
    ]
  ],
  "edges": [
    ["client", "direct", "public IP"],
    ["client", "wg", "10.44.0.1"],
    ["client", "ts", "100.x"],
    ["client", "cf", "https"],
    ["direct", "svc"],
    ["wg", "svc"],
    ["ts", "svc"],
    ["cf", "svc", "outbound"]
  ]
}
```

Each droplet gets a DigitalOcean Cloud Firewall attached by droplet ID right after it is created, plus a host nftables default-drop. We attach by ID because, in an earlier lab, a tag-only attachment did not filter droplets created a moment before. Before installing anything, the script opens a throwaway listener and proves from outside that it cannot be reached:

```terminal
{
  "title": "02-harden.sh",
  "prompt": "$",
  "steps": [
    { "comment": "a listener on 0.0.0.0 on both droplets, probed from outside" },
    { "cmd": "./scripts/02-harden.sh", "output": "closed from outside: port 9999 on server\nclosed from outside: port 8080 on server\nclosed from outside: port 9999 on client\nclient->server:8080 200\nclient->server:9999 closed\nfirewall proven closed from outside" }
  ]
}
```

The measurements, in the order we ran them:

- Setup: five rounds per method on the same two droplets, each starting after the previous install was purged and ending when the client gets `/ping` through the new path.
- Latency: five rounds of 20 pings, 50 HTTP requests on one open connection, and 20 requests that each open a new connection, with the four paths interleaved.
- Throughput: five rounds of a 100 MiB download per path.
- Reboot: three server reboots while the client probes every path about three times a second. A failed probe takes up to 1.25 s, so recovery times are good to about a second.
- Network change: six rounds of cutting all client traffic for 10 seconds, then reconnecting with a new UDP source port.
- Exposure: `nmap` from our admin machine, which may use SSH, and from the client, with every rule in place and again after removing all inbound rules except SSH.

For Cloudflare we used a **quick tunnel**, the `cloudflared tunnel --url` mode that needs no account. It uses the same `cloudflared` connector and the same edge as a named tunnel.

A named tunnel needs a domain on Cloudflare and Access needs a Zero Trust organization, and we kept this run on accounts we already had. The difference matters in two places below, and we point them out there.

## Two shortcuts that would have broken the comparison

Our first Tailscale numbers were wrong in an instructive way. Both droplets were in one region, so they shared a DigitalOcean VPC, and Tailscale found the private VPC addresses and used them. A laptop has no such path, so we dropped client traffic to the server's VPC address.

We could not just take the VPC interface down: the droplet's DNS resolver lives at a VPC address, and package installs started failing. Blocking only the server's VPC address kept DNS working.

The second shortcut was stranger. With WireGuard running, `tailscale ping` reported `direct 10.44.0.1:41641`. Tailscale had found the server's WireGuard address as an endpoint and was running its tunnel inside our WireGuard tunnel.

A rule that drops UDP port 41641 on `wg0` put it back on the public path, and we checked the path before the latency runs and again after them.

If you benchmark mesh VPNs on cloud VMs, check `tailscale status` for the endpoint it uses. The [mesh VPN control plane outage post](/posts/mesh-vpn-control-plane-outage-what-keeps-working) has more on how Tailscale picks and keeps its paths.

## What each method opens to the internet

WireGuard needs one inbound port, and the other two need none. With a laptop that roams, the WireGuard port has to accept any source address, because you do not know the next IP in advance.

| Path                    | Inbound rule on the droplet | `nmap` from an outside machine           | Who can use the service            |
| ----------------------- | --------------------------- | ---------------------------------------- | ---------------------------------- |
| Direct                  | tcp/8080 from one IP        | port filtered, except from that IP       | that IP                            |
| WireGuard               | udp/51820 from anywhere     | `open\|filtered`, same as a blocked port | holders of a peer key              |
| Tailscale               | none                        | nothing                                  | devices your tailnet policy allows |
| Cloudflare quick tunnel | none                        | nothing                                  | anyone with the URL                |

The WireGuard row is better than it looks. WireGuard does not answer a packet that lacks a valid handshake, so `nmap` reports the open port 51820 exactly like port 41641, which the Cloud Firewall drops. A scanner cannot tell that anything listens.

The quick tunnel row is the one to remember. The droplet had no open port, and a TCP scan showed nothing. We then fetched the tunnel's URL from a machine that is allowlisted nowhere and got `HTTP 200`.

A Cloudflare Tunnel publishes a service; Cloudflare Access is what makes it private. Our [localhost on the internet experiment](/posts/what-happens-when-you-put-localhost-on-the-internet) looked at how fast strangers find such a URL.

Then we removed every inbound rule from the server's Cloud Firewall except SSH, and forced new sessions for each method:

```terminal
{
  "title": "50-lockdown.sh",
  "prompt": "$",
  "steps": [
    { "comment": "only SSH from the admin IP left; new WireGuard, Tailscale and cloudflared sessions" },
    { "cmd": "./scripts/50-lockdown.sh", "output": "server cloud firewall inbound rules now: 1 (SSH from the admin IP only)\ndirect: 0/20 requests answered\nwg: 0/20 requests answered\nts: 20/20 requests answered\ncf: 20/20 requests answered\ntailscale path: pong from dpa-server-7 (<tailscale-ip>) via <public ip:port> in 1ms" }
  ]
}
```

Tailscale still made a direct connection through two stateful firewalls with no inbound rule. Both sides send UDP to each other at the same time, and each firewall lets the other side's packets in as replies. It did not need to fall back to Tailscale's DERP relays.

## WireGuard and Tailscale add under a millisecond

On a connection that is already open, WireGuard added 0.07 ms per HTTP request over the direct path, and Tailscale added 0.8 ms. Cloudflare added 21.5 ms, because every request goes from the client to a Cloudflare data center and back down the tunnel.

```chart
{
  "type": "bar",
  "title": "HTTP GET /ping on an open connection, median",
  "unit": "ms",
  "caption": "250 requests per path over five rounds, client and server droplets in the same DigitalOcean region, all traffic over public IPs. Cloudflare p90 was 38 ms.",
  "rows": [
    { "label": "Direct, IP allowlist", "value": 0.66, "series": "baseline" },
    { "label": "WireGuard", "value": 0.73, "series": "tunnel" },
    { "label": "Tailscale", "value": 1.47, "series": "tunnel" },
    { "label": "Cloudflare quick tunnel", "value": 22.19, "series": "edge" }
  ],
  "series": [
    { "name": "baseline", "color": "#94a3b8" },
    { "name": "tunnel", "color": "#10b981" },
    { "name": "edge", "color": "#f59e0b" }
  ]
}
```

New connections show a bigger gap. A request that opens its own connection took about 2 to 3 ms over WireGuard and Tailscale, and 105 ms through Cloudflare. There the client also does a TLS handshake with the edge, a cost a CLI tool or a cron job pays on every call.

Ping showed the same order, from 0.8 ms direct to 1.6 ms over Tailscale. ICMP does not pass through a Cloudflare HTTP tunnel, so it has no ping number.

Our two droplets were close together, so read these as overheads, not as the latency you will see from a laptop. We did not measure from farther away. Cloudflare's cost will also depend on how far your laptop and your server each sit from their nearest Cloudflare data center.

## Tailscale moved more data than kernel WireGuard

Over five 100 MiB downloads, Tailscale reached a median 839 Mbit/s, ahead of WireGuard and the quick tunnel at about 500 Mbit/s each. The direct path did 2,374 Mbit/s, so every method cost bandwidth on a 1 vCPU droplet.

```chart
{
  "type": "bar",
  "title": "100 MiB download, median of five",
  "unit": " Mbit/s",
  "caption": "Two s-1vcpu-512mb-10gb droplets. Spread: direct 2,272-2,577, WireGuard 489-510, Tailscale 591-887, Cloudflare 399-528.",
  "rows": [
    { "label": "Direct, IP allowlist", "value": 2374, "series": "baseline" },
    { "label": "WireGuard", "value": 504, "series": "tunnel" },
    { "label": "Tailscale", "value": 839, "series": "tunnel" },
    { "label": "Cloudflare quick tunnel", "value": 463, "series": "edge" }
  ],
  "series": [
    { "name": "baseline", "color": "#94a3b8" },
    { "name": "tunnel", "color": "#10b981" },
    { "name": "edge", "color": "#f59e0b" }
  ]
}
```

A userspace client beating kernel WireGuard surprised us, so we sampled whole-machine CPU during one extra run per path. The WireGuard client droplet was 89% busy and the Tailscale client 76%, so the receiving side's single vCPU looks like the limit.

Tailscale's client batches packets with UDP segmentation offload, which Tailscale [described in 2023](https://tailscale.com/blog/more-throughput). That is a likely reason for the gap, but we did not profile it.

For the quick tunnel, the busier side was the server, at 62% while `cloudflared` relayed the download. On a larger droplet all three numbers would move, and we did not test that.

## Setup took under 40 seconds, once the keys existed

Scripted on two droplets with the previous install purged, every method was ready in under 40 s, and the key numbers table has the medians. Package installs were most of it: Tailscale's install script took 21 s, against 4 s for the `cloudflared` package.

Those times hide the work a script does for you. WireGuard needs a key pair on each end, each public key copied to the other side, a config file on both, and the UDP port opened. Every new laptop repeats the key exchange.

Tailscale needs a pre-auth key from the admin console and one `tailscale up` per machine. The quick tunnel needs one command, and the client needs nothing.

The quick tunnel was also the least predictable. `cloudflared` printed its hostname about 8 s after the service started, and in the median round the name resolved at 1.1.1.1 about 5 s after that. In the slowest round it took 24 s.

In the fifth round the hostname never resolved: it was still NXDOMAIN five minutes later, while `cloudflared` reported a registered connection. The restart after that took 94 s to resolve.

Cloudflare's [quick tunnel documentation](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) says plainly that quick tunnels are for testing and have no uptime guarantee. Our run agrees.

## After a server reboot, WireGuard was back first by median

nginx answered on the direct path a median 21 s after we ran `reboot`. WireGuard followed a few seconds later and Tailscale a few seconds after that, though Tailscale beat WireGuard in the third run. The quick tunnel came back with a new hostname, up to 92 s after the reboot.

| Path                    | Median after `reboot` | Range over 3 runs | Same address afterwards |
| ----------------------- | --------------------- | ----------------- | ----------------------- |
| Direct, IP allowlist    | 21.2 s                | 21.1-24.1 s       | yes                     |
| WireGuard               | 23.8 s                | 23.3-29.8 s       | yes                     |
| Tailscale               | 28.3 s                | 28.0-30.1 s       | yes                     |
| Cloudflare quick tunnel | 47.8 s                | 30.3-91.6 s       | no, new hostname        |

The WireGuard lag is its handshake timing. After the reboot the server has no session, and the client retries its handshake every few seconds. Tailscale has to start `tailscaled`, fetch its network map from the control server and find a path to the peer again.

The quick tunnel number counts the hostname lookup, which our probe could only do after we read the new name from the server's log.

`cloudflared` itself had reconnected to Cloudflare a median 29 s after the reboot. Most of the rest was the new name becoming reachable, the same delay we saw during setup. A named tunnel keeps its hostname, so a reboot would cost only the reconnect. We did not measure that.

## After a network change, only Tailscale paused

To act like a laptop moving from office Wi-Fi to a phone hotspot, we cut all client traffic for 10 seconds. Then we reconnected with a new UDP source port for WireGuard and Tailscale. The server saw the client's packets from a new port, as after a NAT rebinding; we could not give a droplet a new IP address.

WireGuard answered on the first probe in all six rounds. A WireGuard peer accepts a valid packet from a new source address or port and updates its endpoint on the spot. The direct path and the quick tunnel also answered at once, since every HTTP request opened a new TCP connection anyway.

Tailscale needed a median 1.5 s, up to 2.7 s, and answered on the first probe in two of six rounds. It has to rediscover the path through its disco messages.

On a real laptop the operating system also reports the network change to Tailscale. Our simulation gave it no such signal, and we did not test the real thing.

## What it costs to run

Nothing for a side project, and not much for a small team. The limits are the thing to check before you pick.

| Option                            | Free allowance           | Limits that matter here                             |
| --------------------------------- | ------------------------ | --------------------------------------------------- |
| DigitalOcean Cloud Firewall       | free                     | none for this use                                   |
| WireGuard                         | free, open source        | you distribute and rotate every key yourself        |
| Tailscale Personal                | free, non-commercial use | 6 users, 50 tagged resources such as servers        |
| Cloudflare Tunnel with Zero Trust | free                     | 50 users for Access                                 |
| Cloudflare quick tunnel           | free, no account         | 200 in-flight requests, no SSE, no uptime guarantee |

The lab itself cost about two cents in droplet hours: two $4/month droplets for 75 minutes. It also sent about 4 GB out of the server, which counts against DigitalOcean's pooled transfer allowance. A team using Tailscale at work needs a paid plan, from $8 per user per month.

## What we would do

For a private admin app, a database or a Grafana that your team reaches from laptops, we would use Tailscale. It needs no open port, its overhead is too small to notice, and on the smallest droplet it had the best throughput of the three.

The cost is a vendor's control plane between you and your server. Its data plane keeps working when that control plane is down, which [we tested separately](/posts/mesh-vpn-control-plane-outage-what-keeps-working).

We would pick plain WireGuard when the clients are few and fixed, such as a CI runner or an office router, or when you do not want a third party involved.

It recovered fastest by median from both events we tried, and its one open port is silent to scanners. Managing the keys yourself is the price, and it grows with every person you add.

We would use Cloudflare Tunnel when the service is HTTP and people outside your network need it: a dashboard for a client, a webhook receiver, a status page.

Run a named tunnel and put Access in front of it, or route a private network through it to the WARP client. A quick tunnel, or a named tunnel with a public hostname and no Access policy, is public. Keep quick tunnels for a demo that lasts an afternoon.

Whichever you pick, keep a Cloud Firewall attached by droplet ID with only what that method needs. For our recommended setup that is SSH from your own IP, or nothing at all once SSH also runs over the tunnel. The [Tailscale vs Cloudflare Tunnel comparison](/comparisons/tailscale-vs-cloudflare-tunnel) covers the feature differences, and [our one-droplet production setup](/posts/one-server-done-right-2027) shows how to close port 22.

## What we did not check

- A named Cloudflare Tunnel, Cloudflare Access or private network routing with WARP. We expect latency close to the quick tunnel, since the connector and edge are the same, but did not measure it.
- Clients behind NAT, a real laptop, or a client that changes its IP address. Both our droplets had public IPs, which makes direct Tailscale connections easy. Behind strict NAT, Tailscale may relay through DERP, which is slower.
- A larger droplet. On 1 vCPU, CPU limits throughput for every tunnel.
- Long distances. Both droplets were in one region, so our latency numbers are overheads, not end-to-end times.
- Other mesh VPNs such as NetBird or ZeroTier, and SSH port forwarding, which many people use for exactly this job.
- More than three reboots or six network changes. The ranges above are small samples.

## Run it yourself

The repo has every script, the raw samples and a summary with per-run spreads. The scripts create two droplets, prove the firewalls are closed, run each test and delete everything, including the Tailscale devices and keys. If you want to practise the WireGuard part first, the [WireGuard chapter of our networking guide](/guides/networking-fundamentals/10-network-concepts) builds a tunnel step by step.

```github
https://github.com/The-DevOps-Daily/droplet-private-access
```
