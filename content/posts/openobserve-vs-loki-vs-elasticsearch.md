---
title: 'OpenObserve vs Loki vs Elasticsearch: 30M Logs, Measured'
excerpt: 'We loaded the same 30 million nginx and app log lines into OpenObserve, Grafana Loki and Elasticsearch on three equal droplets, then measured ingest rate, disk, memory and warm and cold latency for eight common queries. Each engine won something, and each lost somewhere else.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-22'
publishedAt: '2026-12-22T07:07:00Z'
updatedAt: '2026-12-22T07:07:00Z'
readingTime: '18 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - Logging
  - Observability
  - OpenObserve
  - Loki
  - Elasticsearch
  - Benchmark
---

We loaded the same 30 million log lines into OpenObserve, Grafana Loki and Elasticsearch, each on its own 4 vCPU, 8 GB droplet. OpenObserve took them in 137 seconds, 6.7 times faster than Elasticsearch. Loki stored them in the least disk: 2.00 GB for 12.25 GB of raw JSON. With warm caches, Elasticsearch answered six of the eight queries fastest, most of them in under 20 ms. Loki needed 7 to 41 seconds for every query its labels could not narrow, and 35.5 ms for the label-scoped tail query. After a restart, OpenObserve was fastest on half the queries.

No engine won everything, and most losses follow from how each engine stores data. So the useful question is not "which is fastest" but "which queries does your team run every day". This post shows the numbers, the exact setup and queries, the checks we ran on our own method, and the things this test cannot tell you.

## TLDR

- **Ingest**, same client, same batches: OpenObserve 219,307 lines/s, Loki 111,732 lines/s, Elasticsearch 32,863 lines/s. All three used close to all 4 cores while they ingested.
- **Disk** for 12.25 GB of raw NDJSON: Loki 2.00 GB, OpenObserve 2.64 GB, Elasticsearch 4.74 GB. Elasticsearch 9.6 stored the logs in less space than the raw data. The old "an index costs 1.5 to 3 times the raw size" rule did not hold here.
- **Memory**: Elasticsearch reserves a 3.9 GiB heap and holds it while idle (4,579 MiB of anonymous memory). Loki averaged 575 MiB over a 3-minute idle sample, falling from 898 to 246 MiB, and OpenObserve 499 MiB.
- **Warm queries**: Elasticsearch had the lowest median on 6 of 8 queries. OpenObserve was fastest on the status breakdown, and its medians stayed between 12 ms and about 1 s on every query. Loki was fastest only on the label-scoped tail query, where all three medians were under 50 ms.
- **Cold queries** (engine restart and page cache drop before every run): OpenObserve had the lowest median on 4 of 8, Elasticsearch on 3 (two of them too close to call), Loki on the tail query. A cold reset (stop, drop caches, start, wait for ready) took 55 s for Elasticsearch, 19 s for Loki and 6 s for OpenObserve.
- Every one of the 984 timed query runs in the main phases, the 830 in the side checks and all warm-up passes passed the answer check against what the data generator computed: counts and top-10 lists exactly, Q7 by document count, Q8 by document count and newest and oldest timestamp. A separate spot check verified the returned request ID for Q7 and all 100 timestamps for Q8. A fast wrong answer would have counted as a failure.

## Prerequisites

To rerun this yourself you need:

- A DigitalOcean account and `doctl` with a registered SSH key. The engine droplets list at $48 a month each and the client at $24; at DigitalOcean's hourly rates that is about $0.25 an hour for all four.
- `rsync`, `jq` and `python3` on your machine.
- 5 to 6 hours if you run every stage one after another, most of it spent waiting on Loki's full scans and the cold runs. We ran the query phases of different engines at the same time and kept the droplets for 4 hours 17 minutes.

The code, configs, raw results and the report script are in the companion repo:

```github
https://github.com/The-DevOps-Daily/log-engine-benchmark
```

## The setup

Three equal engine droplets and one load generator, all in the same DigitalOcean region and VPC. The load generator wrote the dataset, sent it to one engine at a time and ran every query, so network distance and client code were the same for all three.

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "gen", "sub": "30M lines, seed 20261222", "icon": "gear", "tone": "slate" },
    { "label": "load", "sub": "10k lines per request, 8 at a time", "icon": "queue", "tone": "amber" },
    { "label": "query", "sub": "8 queries, warm and cold", "icon": "activity", "tone": "blue" }
  ],
  "groups": [
    {
      "label": "fra1 VPC",
      "sub": "firewall: SSH from one IP, all from the VPC",
      "icon": "cloud",
      "tone": "slate",
      "nodes": [
        { "label": "Elasticsearch 9.6.0", "sub": "s-4vcpu-8gb", "icon": "database", "tone": "amber" },
        { "label": "Loki 3.7.11", "sub": "s-4vcpu-8gb", "icon": "database", "tone": "green" },
        { "label": "OpenObserve v1.2.0", "sub": "s-4vcpu-8gb", "icon": "database", "tone": "violet" },
        { "label": "load generator", "sub": "s-2vcpu-4gb", "icon": "server", "tone": "blue" }
      ]
    }
  ]
}
```

Each engine ran its vendor's single-node Docker setup with the current stable release on the day of the test. Apart from the choices in the table below (mappings, one extra index, result caches off), we changed defaults only where a default was a rate limit or a guard for this dataset. Every change is in the repo's `engines/` folder, and the ones in config files are marked `bench:`.

|                         | Elasticsearch                                                                     | Loki                                                                                                                                                                    | OpenObserve                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Version                 | 9.6.0 (Lucene 10.5.2), basic license                                              | 3.7.11                                                                                                                                                                  | v1.2.0                                                                                        |
| Layout                  | single node, 1 shard, 0 replicas                                                  | single binary, filesystem store, TSDB v13                                                                                                                               | single node, local disk                                                                       |
| How the logs are stored | data stream `logs-nginx-default`, ES picked `logsdb` mode with `best_compression` | 48 streams from 4 labels (`env`, `app`, `instance`, `kind`), gzip chunks                                                                                                | Parquet files plus a Tantivy index                                                            |
| Indexed fields          | explicit mapping: keywords, `status` as `short`, `message` as `match_only_text`   | labels only                                                                                                                                                             | full-text on `message` (default), secondary index on `request_id`                             |
| Changes from defaults   | 0 replicas, explicit mapping                                                      | ingestion and per-stream rate limits raised, `reject_old_samples: false`, gRPC message limit 100 MiB, query timeout 10 min, `max_query_series: 1000`, results cache off | `ZO_INGEST_ALLOWED_UPTO` raised, `ZO_FEATURE_INDEX_EXTRA_FIELDS=request_id`, result cache off |
| Memory                  | default heap: 3.9 GiB of 8 GB                                                     | no limit                                                                                                                                                                | no limit                                                                                      |
| Auth on the HTTP API    | security off (no auth, no TLS)                                                    | off (`auth_enabled: false`)                                                                                                                                             | basic auth, no TLS                                                                            |

Two of those choices need a word. First, Elasticsearch 9.6 put our data stream in `logsdb` mode by default. That mode uses synthetic `_source` where the license allows it, and `LogsdbLicenseService` in the Elasticsearch source marks synthetic `_source` as an Enterprise feature with a fallback to stored `_source`. On the free basic license, our index settings read `"source":"STORED"`. So the Elasticsearch disk number below is what you get for free. A paid license would likely shrink it, but we did not measure that.

Second, we turned off the whole-result cache in all three engines (`request_cache=false`, `cache_results: false`, `ZO_RESULT_CACHE_ENABLED=false`). With those caches on, the second run of the same query returns a stored answer, and a warm test would measure a cache lookup instead of the engine. OpenObserve's responses reported a cache ratio of 0 on every run. Lower-level caches stayed on, because they are part of what "warm" means: the OS page cache for all three and Elasticsearch's filter cache. OpenObserve's in-memory file cache is off by default in v1.2.0, so its warm runs rely on the page cache.

## The dataset

The data is generated, not copied from any real system. A Go program with a seeded mulberry32 generator writes 24 hours of JSON lines for 2026-12-17 UTC, from four apps (`shop`, `api`, `checkout`, `auth`) on six instances, with a daily traffic curve that peaks at 15:00 UTC:

- **30,000,000 lines, 12,254,127,416 bytes** of NDJSON, about 408 bytes per line.
- **85% nginx access lines** (25,501,590): `remote_addr`, `request_method`, `uri`, `status`, `body_bytes_sent`, `request_time`, `http_referer`, `http_user_agent`, a 32-hex `request_id` and `user_id`. 330 distinct URIs (130 with a Zipf distribution for 95% of requests, 200 `/api/v{1,2}/users/<n>/orders` paths for the other 5%) and 15 status codes.
- **15% app lines** (4,498,410): `level`, a templated `message` such as `upstream timeout calling payments after 3120 ms`, `request_id` and `user_id`.

```json
{"@timestamp":"2026-12-17T00:00:00.257Z","app":"api","instance":"web-03","kind":"access","remote_addr":"64.174.135.153","request_method":"GET","uri":"/api/v2/search","status":401,"body_bytes_sent":28270,"request_time":0.036,"http_referer":"-","http_user_agent":"Mozilla/5.0 (Linux; Android 14; Pixel 8) ...","request_id":"a08d64117c68d102e29537efe9c3d59a","user_id":"u-61706"}
{"@timestamp":"2026-12-17T00:00:02.377Z","app":"shop","instance":"web-03","kind":"app","level":"info","message":"job expire-carts finished in 1944 ms","request_id":"3e833b149b1f81972b2a4f7b539642fa","user_id":"u-117903"}
```

While it writes the file, the generator also computes the correct answer to every benchmark query and stores it in `expected.json` with the file's SHA-256. The query runner compares every engine response with that file. This turned out to be the most useful part of the harness, because it catches a misconfigured engine before it shows up as a fast result.

## Ingest: OpenObserve first

Every engine got the same client: 10,000 lines per request, 8 requests in flight, sent through the engine's native bulk API (Elasticsearch `_bulk`, Loki protobuf with snappy, the same wire format Alloy uses, and OpenObserve `_json`). Engines were loaded one at a time. None of the three runs had a retry or a rejected document.

```chart
{
  "type": "bar",
  "title": "Ingest rate, 30M lines, same client and batches",
  "unit": " lines/s",
  "caption": "One run per engine, 10,000 lines per request, 8 concurrent requests, s-4vcpu-8gb engine droplets. Loki's client did more work per line (1.03 of 2 cores on average); whether that limited Loki was not tested.",
  "rows": [
    { "label": "OpenObserve", "value": 219307, "series": "OpenObserve" },
    { "label": "Loki", "value": 111732, "series": "Loki" },
    { "label": "Elasticsearch", "value": 32863, "series": "Elasticsearch" }
  ],
  "series": [
    { "name": "OpenObserve", "color": "#8b5cf6" },
    { "name": "Loki", "color": "#10b981" },
    { "name": "Elasticsearch", "color": "#f59e0b" }
  ]
}
```

| During ingest                                 | Elasticsearch     | Loki              | OpenObserve       |
| --------------------------------------------- | ----------------- | ----------------- | ----------------- |
| Wall time                                     | 913 s             | 269 s             | 137 s             |
| Raw MB/s                                      | 13.4              | 45.6              | 89.6              |
| Engine CPU, mean / p95 (of 4 cores)           | 3.67 / 3.97       | 3.3 / 3.67        | 3.91 / 3.98       |
| Anonymous memory, mean / peak                 | 4,605 / 4,622 MiB | 1,478 / 1,974 MiB | 2,164 / 2,909 MiB |
| Request latency, p50 / p95                    | 1,862 / 3,531 ms  | 554 / 885 ms      | 323 / 697 ms      |
| Load generator CPU without steal, mean (of 2) | 0.12              | 1.03              | 0.50              |

Elasticsearch and OpenObserve ran close to the 4-core ceiling (means of 3.67 and 3.91 cores, p95 of 3.97 and 3.98), so CPU was likely their limit for most of the run. Loki averaged 3.3 of 4 cores while the client used 1.03 of its 2 (1.37 at p95), so part of Loki's limit may have been our client. We did not test that.

Memory here means the container's anonymous memory from its cgroup: heap and other private allocations, without the page cache. Elasticsearch's number is flat because the JVM reserves its 3.9 GiB heap at startup (`-XX:+AlwaysPreTouch` is in its default JVM options) and keeps it.

One Elasticsearch request took 116 seconds, against a p95 of 3.5 seconds. We found nothing in the Elasticsearch log that explains it.

## Disk: Elasticsearch came in under the raw size

Disk is where the common rule of thumb was most wrong. These are the final allocated bytes we observed, measured at 02:22 UTC, more than three hours after the last write:

```chart
{
  "type": "bar",
  "title": "Disk used for 12.25 GB of raw NDJSON",
  "unit": " GB",
  "caption": "Allocated bytes of each engine's data directory (du -s -B1), single node, no replicas, 2026-12-19 02:22 UTC. Raw NDJSON shown for scale.",
  "rows": [
    { "label": "Raw NDJSON", "value": 12.25, "series": "Raw" },
    { "label": "Elasticsearch", "value": 4.74, "series": "Elasticsearch" },
    { "label": "OpenObserve", "value": 2.64, "series": "OpenObserve" },
    { "label": "Loki", "value": 2.0, "series": "Loki" }
  ],
  "series": [
    { "name": "Raw", "color": "#94a3b8" },
    { "name": "Elasticsearch", "color": "#f59e0b" },
    { "name": "OpenObserve", "color": "#8b5cf6" },
    { "name": "Loki", "color": "#10b981" }
  ]
}
```

|                                                 | Elasticsearch          | Loki                                                        | OpenObserve                                                  |
| ----------------------------------------------- | ---------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| Final disk, allocated                           | 4.74 GB                | 2.00 GB                                                     | 2.64 GB                                                      |
| Raw size / disk                                 | 2.6x                   | 6.1x                                                        | 4.6x                                                         |
| What is in it                                   | one index, 39 segments | gzip chunks, about 120 KB of TSDB index and its cached copy | 1.43 GB Parquet, 1.14 GB Tantivy index, 59 MB GeoIP database |
| Disk when the settle loop ended (apparent size) | 4.74 GB                | 2.00 GB                                                     | 4.62 GB                                                      |

**Loki is smallest** because it stores almost nothing but compressed log lines. Its index only has to know 48 streams, so it fits in about 120 KB, cached copy included. That is the whole design, and it is why its queries scan.

**Elasticsearch took less space than the raw data.** Our own [ELK stack vs Loki comparison](/comparisons/elk-stack-vs-loki-grafana) repeats the common rule that Elasticsearch needs 1.5 to 3 times the raw log size. On 9.6, with the `logsdb` mode and `best_compression` it picked by itself for a `logs-*` data stream, our explicit keyword mappings and no replica, it needed 0.39 times the raw size, and that is with stored `_source` because synthetic `_source` needs a paid license. That rule fits older defaults, where dynamic mapping indexed every string twice (as `text` and as `keyword`), and clusters with a replica. A replica would still double this number.

**OpenObserve's disk changes for hours after a burst of writes.** When our settle loop stopped, its data directory reported 4.62 GB. Two things shrank it to 2.64 GB. Its 520 MB internal WAL file is sparse and uses 4 KB on disk, so allocated bytes are the honest number. And it deletes files replaced by compaction only 120 minutes later. OpenObserve's own stream stats count 2.14 GB (1.00 GB of Parquet and 1.14 GB of index; the stats report MiB), while the Parquet directory held 1.43 GB. We did not find out whether the extra 0.43 GB was still waiting for deletion or was left behind by the restarts of the cold phases. If you size disks for OpenObserve, size them for the peak after a burst, not for the final number.

Memory tells a similar story. Elasticsearch holds its heap whether it works or not: 4,579 MiB of anonymous memory at idle. Loki averaged 575 MiB over the 3-minute idle sample, falling from 898 to 246 MiB as it returned memory, and OpenObserve averaged 499 MiB, staying between 499 and 500 MiB. All three also use the page cache for their files, which the OS can take back. That is not in these numbers.

## Queries: one engine per question

We ran eight queries that cover what people do with logs every day. Each is written the way that engine's docs recommend: Query DSL filters for Elasticsearch, a label selector plus line filter before the parser for Loki, SQL for OpenObserve. All eight are in the tabs at the end of this section and in `queries.json`.

- **Warm**: 2 untimed passes, then 30 rounds of all 8 queries, in a new random order every round.
- **Cold**: 10 rounds. Before every single query, the engine is stopped, the page cache is dropped, the engine is started, we wait until it reports ready, and the page cache is dropped again so files read during startup are not warm.

Times are measured by the client and include building the request, the network round trip and decoding the response. The query phases of different engines ran at the same time from the one load generator; each engine had its own droplet.

Two queries are not identical in form. For Q2 and Q7, Elasticsearch and OpenObserve match one field, while Loki searches the whole log line for a substring. On this dataset the answers are the same, because the generator checks that `timeout` and the selected Q7 request ID appear nowhere else, but on real logs a substring search can match more lines.

| Warm, ms (p50 / p95)              | Elasticsearch     | Loki            | OpenObserve       |
| --------------------------------- | ----------------- | --------------- | ----------------- |
| Q1 exact match: `status = 502`    | **11.8 / 16.0**   | 20,121 / 22,483 | 201.4 / 272.1     |
| Q2 full text: `timeout`           | **9.4 / 14.9**    | 20,799 / 23,246 | 23.5 / 39.8       |
| Q3 count of one hour              | **8.8 / 20.2**    | 7,283 / 8,321   | 12.0 / 17.5       |
| Q4 top-N by status                | 1,576 / 1,763     | 38,909 / 46,088 | **663.0 / 854.1** |
| Q5 top 10 URIs                    | **174.6 / 246.5** | 40,855 / 45,968 | 854.6 / 1,001.3   |
| Q6 regex on `uri`                 | **16.2 / 27.2**   | 20,796 / 24,876 | 981.7 / 1,142.8   |
| Q7 one `request_id`               | **11.6 / 20.4**   | 18,822 / 22,694 | 65.5 / 98.6       |
| Q8 newest 100 lines of `checkout` | 47.9 / 74.4       | **35.5 / 54.1** | 41.3 / 55.5       |

Bold marks the lowest median. "(close)" means the rough 95% interval for the ratio to the runner-up includes 1, so the run cannot tell the two apart.

| Cold, ms (p50 / slowest of 10)    | Elasticsearch             | Loki             | OpenObserve       |
| --------------------------------- | ------------------------- | ---------------- | ----------------- |
| Q1 exact match: `status = 502`    | **398.4 / 485.9** (close) | 21,139 / 23,673  | 422.2 / 703.3     |
| Q2 full text: `timeout`           | 420.2 / 600.8             | 22,240 / 24,350  | **247.9 / 434.7** |
| Q3 count of one hour              | 458.6 / 561.8             | 4,334 / 6,025    | **132.7 / 674.8** |
| Q4 top-N by status                | 2,067 / 2,617             | 41,399 / 43,319  | **1,035 / 1,484** |
| Q5 top 10 URIs                    | **1,108 / 1,421** (close) | 42,399 / 46,626  | 1,228 / 2,078     |
| Q6 regex on `uri`                 | **622.6 / 784.8**         | 21,648 / 24,430  | 1,324 / 1,515     |
| Q7 one `request_id`               | 578.7 / 789.5             | 20,406 / 21,529  | **333.6 / 576.4** |
| Q8 newest 100 lines of `checkout` | 695.8 / 898.4             | **80.1 / 197.8** | 197.4 / 222.3     |

What the tables say:

- **Warm, Elasticsearch leads on anything an index can answer.** Exact match, full text, a time-range count, regex and the `request_id` lookup all came back in 9 to 16 ms. Lucene indexes every mapped field, so these queries read a small part of the index, and the filter cache keeps the result of a repeated filter (more on that in the method section).
- **OpenObserve is close on some, far on others.** It was within 1.4 times of Elasticsearch on the hour count (12.0 against 8.8 ms) and 2.5 times on full text (23.5 against 9.4 ms), and it won the status breakdown outright (663 against 1,576 ms). Queries that have to read a column for the whole day without an index took longest: Q5 at 855 ms and the regex at 982 ms.
- **Loki is fast only where its labels do the work.** Q8 asks for the newest lines of one app, so Loki only reads the newest chunks of the `checkout` streams: 35.5 ms, the fastest of the three. Scoped to `{kind="app"}`, its Q2 took 3,153 ms instead of 20,799 ms (details in the next section). Every other query scans chunks. The one-hour count took 7.3 s, the full-day scans 19 to 41 s.
- **Cold, the order changes.** After a restart and a cache drop, OpenObserve had the lowest median on four queries (full text, hour count, status breakdown, `request_id`), and Elasticsearch on three, two of them too close to call. Elasticsearch's cold answers took 400 ms to 2.1 s, against 9 to 175 ms warm for most of the same queries. After a restart it has to read index files from disk again and its JVM starts cold, which likely explains most of that. Six of Loki's eight cold medians were within 9% of its warm ones, which fits a scan limited by CPU rather than disk, though we did not record CPU or disk use during queries. The exceptions: Q3 was faster cold (4.3 s against 7.3 s, see the limits section), and the tail query was slower cold (80 ms against 35.5 ms) but still the fastest of the three.
- **Restart time is part of cold.** A full reset (stop, drop caches, start, wait for ready, drop caches) took a median of 55 s for Elasticsearch, 19 s for Loki and 6 s for OpenObserve, over 80 resets each. If you restart nodes during upgrades or after crashes, that difference matters as much as query time.

```tabs
{
  "title": "The eight queries, as each engine ran them",
  "tabs": [
    {
      "label": "Elasticsearch (Query DSL)",
      "lang": "json",
      "code": "# Q1 Exact field match: status = 502\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":0,\"track_total_hits\":true,\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{START}}\",\"lt\":\"{{END}}\"}}},{\"term\":{\"status\":502}}]}}}\n\n# Q2 Full-text search: the word timeout anywhere\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":0,\"track_total_hits\":true,\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{START}}\",\"lt\":\"{{END}}\"}}},{\"match\":{\"message\":\"timeout\"}}]}}}\n\n# Q3 Time-range count: all lines in one hour\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":0,\"track_total_hits\":true,\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{HOUR_START}}\",\"lt\":\"{{HOUR_END}}\"}}}]}}}\n\n# Q4 Top-N: requests by status\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":0,\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{START}}\",\"lt\":\"{{END}}\"}}}]}},\"aggs\":{\"g\":{\"terms\":{\"field\":\"status\",\"size\":10}}}}\n\n# Q5 Top-N: 10 busiest URIs\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":0,\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{START}}\",\"lt\":\"{{END}}\"}}}]}},\"aggs\":{\"g\":{\"terms\":{\"field\":\"uri\",\"size\":10}}}}\n\n# Q6 Regex: /api/v[12]/users/<id>/orders\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":0,\"track_total_hits\":true,\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{START}}\",\"lt\":\"{{END}}\"}}},{\"regexp\":{\"uri\":{\"value\":\"/api/v[12]/users/[0-9]+/orders\"}}}]}}}\n\n# Q7 High-cardinality filter: one request_id in 30M lines\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":100,\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{START}}\",\"lt\":\"{{END}}\"}}},{\"term\":{\"request_id\":\"{{REQUEST_ID}}\"}}]}}}\n\n# Q8 Recent tail: newest 100 lines of one app, last 15 min\nPOST logs-nginx-default/_search?request_cache=false\n{\"size\":100,\"sort\":[{\"@timestamp\":\"desc\"}],\"query\":{\"bool\":{\"filter\":[{\"range\":{\"@timestamp\":{\"gte\":\"{{TAIL_START}}\",\"lt\":\"{{END}}\"}}},{\"term\":{\"app\":\"checkout\"}}]}}}\n"
    },
    {
      "label": "Loki (LogQL)",
      "lang": "logql",
      "code": "# Q1 Exact field match: status = 502  (instant, time={{END}})\nsum(count_over_time({kind=\"access\"} |= `\"status\":502,` | json status=\"status\" | status=\"502\" [24h]))\n\n# Q2 Full-text search: the word timeout anywhere  (instant, time={{END}})\nsum(count_over_time({env=\"prod\"} |= `timeout` [24h]))\n\n# Q3 Time-range count: all lines in one hour  (instant, time={{HOUR_END}})\nsum(count_over_time({env=\"prod\"}[1h]))\n\n# Q4 Top-N: requests by status  (instant, time={{END}})\ntopk(10, sum by (status) (count_over_time({kind=\"access\"} | json status=\"status\" [24h])))\n\n# Q5 Top-N: 10 busiest URIs  (instant, time={{END}})\ntopk(10, sum by (uri) (count_over_time({kind=\"access\"} | json uri=\"uri\" [24h])))\n\n# Q6 Regex: /api/v[12]/users/<id>/orders  (instant, time={{END}})\nsum(count_over_time({kind=\"access\"} |= `/users/` | json uri=\"uri\" | uri=~`/api/v[12]/users/[0-9]+/orders` [24h]))\n\n# Q7 High-cardinality filter: one request_id in 30M lines  (range {{START}} to {{END}}, limit 100, backward)\n{env=\"prod\"} |= `{{REQUEST_ID}}`\n\n# Q8 Recent tail: newest 100 lines of one app, last 15 min  (range {{TAIL_START}} to {{END}}, limit 100, backward)\n{app=\"checkout\"}\n"
    },
    {
      "label": "OpenObserve (SQL)",
      "lang": "sql",
      "code": "-- Q1 Exact field match: status = 502  (start {{START}}, end {{END}})\nSELECT count(*) AS c FROM \"nginx\" WHERE status = 502;\n\n-- Q2 Full-text search: the word timeout anywhere  (start {{START}}, end {{END}})\nSELECT count(*) AS c FROM \"nginx\" WHERE match_all('timeout');\n\n-- Q3 Time-range count: all lines in one hour  (start {{HOUR_START}}, end {{HOUR_END}})\nSELECT count(*) AS c FROM \"nginx\";\n\n-- Q4 Top-N: requests by status  (start {{START}}, end {{END}})\nSELECT status AS k, count(*) AS c FROM \"nginx\" WHERE kind = 'access' GROUP BY k ORDER BY c DESC LIMIT 10;\n\n-- Q5 Top-N: 10 busiest URIs  (start {{START}}, end {{END}})\nSELECT uri AS k, count(*) AS c FROM \"nginx\" WHERE kind = 'access' GROUP BY k ORDER BY c DESC LIMIT 10;\n\n-- Q6 Regex: /api/v[12]/users/<id>/orders  (start {{START}}, end {{END}})\nSELECT count(*) AS c FROM \"nginx\" WHERE re_match(uri, '^/api/v[12]/users/[0-9]+/orders$');\n\n-- Q7 High-cardinality filter: one request_id in 30M lines  (start {{START}}, end {{END}})\nSELECT * FROM \"nginx\" WHERE request_id = '{{REQUEST_ID}}';\n\n-- Q8 Recent tail: newest 100 lines of one app, last 15 min  (start {{TAIL_START}}, end {{END}})\nSELECT * FROM \"nginx\" WHERE app = 'checkout' ORDER BY _timestamp DESC LIMIT 100;\n"
    }
  ]
}
```

## Where each engine is not built for the question

A benchmark like this can make any engine look bad by picking the right question. So here is how each engine's storage design, and our configuration choices, may explain its losses.

**Loki on full-text, single-ID and aggregation queries.** Loki indexes only labels. Every query that its labels cannot narrow has to decompress and scan the chunks of all the streams its label selector picks for the time range. Q2 (the word `timeout`) and Q7 (one `request_id`) scan all 30 million lines because no label narrows them. Q4 and Q5 also run the `json` parser on all 25.5 million access lines to pull out one field. That is the documented trade: a tiny index and cheap ingest in exchange for scans. The fix in Loki is to put the thing you filter on into a label (only if it has few values) or to narrow the time range. For Q2 we also ran the Loki version a Loki user would write if they knew the word only appears in app logs: `` {kind="app"} |= `timeout` ``. It reads 15% of the lines, returned the same count, and dropped from 20,799 ms to 3,153 ms warm (p95 3,444 ms). Still 336 times Elasticsearch's 9.4 ms median, but a different order of magnitude from the unscoped query. Loki 3 also has bloom filters for single-ID lookups, but the [Loki 3.7 bloom filter docs](https://github.com/grafana/loki/blob/v3.7.11/docs/sources/operations/bloom-filters.md) mark them experimental, say they are "by design not supported in single binary deployment", and aim them at clusters that ingest more than 75 TB a month. They were not part of this test.

**Elasticsearch on the numeric status breakdown.** Q4 groups 25.5 million documents by `status`, which we mapped as `short`, a numeric type, as ECS does for `http.response.status_code`. It took 1,576 ms warm against 175 ms for the keyword field `uri` in Q5, which has 22 times as many distinct values. Our best guess is that a `terms` aggregation on a numeric field cannot use the global ordinals that make keyword aggregations fast, so mapping `status` as a `keyword` would help. We did not profile it or measure that change.

**OpenObserve on point lookups and regex.** OpenObserve stores columns in Parquet and scans them, with a Tantivy index for full text and for fields you choose. Q7 has the secondary index we turned on for `request_id` (in a manual check, the response reported time spent in that index), and still took 65.5 ms warm against Elasticsearch's 11.6 ms. Q6 is a regex over a column with no index: 982 ms against Elasticsearch's 16.2 ms. Our reading, not profiled, is that OpenObserve has to read the `uri` column for the whole day, while Lucene can match the regex against the 330 distinct values in its term dictionary.

## How we checked the method

Most benchmark mistakes are in the harness, not the engines, so we tested the harness as hard as the engines. These are the checks, and what each one changed.

**Every answer is checked.** The generator writes the correct answer for each query while it writes the data: the count, the top-10 list, Q7's document count, and Q8's document count with its newest and oldest timestamp. The runner compares every response with it and marks a mismatch as a failure, and the report script refuses to build a table if any timed run is wrong. On top of that, a spot check confirmed that each engine holds exactly 30,000,000 lines, that Q7 returns the line with the requested ID (not just any one line), and that Q8 returns exactly the 100 newest `checkout` timestamps.

**The checks caught real problems before any timing.** A 300,000-line smoke run found three (the exact error lines are in `results/raw/smoke-and-setup-notes.txt`). Loki rejected every push with `received message larger than max (4540259 vs. 4194304)`, because a 10,000-line batch is over the 4 MiB gRPC limit between Loki's own components. With 8 parallel batches, each covering 48 minutes of the small smoke dataset, Loki also rejected lines as `entry too far behind`: it accepts out-of-order lines only within about an hour per stream. In the full dataset 8 batches cover about 4 minutes, so the real run never hit that limit, but a parallel backfill of old logs will. And OpenObserve v1.2.0 refuses to start with a weak root password. It panics at boot instead of warning.

**Our first "settled" check was wrong for OpenObserve.** We waited until each data directory stopped changing for 5 minutes, at least 15 minutes after the last write. That worked for Elasticsearch and Loki. When the loop stopped for OpenObserve, its stream stats counted only 28.84 million of the 30 million lines in Parquet, with the rest still in its WAL, and it deletes files replaced by compaction only after `ZO_COMPACT_DELETE_FILES_DELAY_MINUTES`, 120 by default. Its first warm and cold runs happened in that state. We ran its warm and cold phases again from 01:27 UTC, more than 2 hours after its last write, when its data directory was already at its final size. The first runs are kept in the repo as `oo-warm-early` and `oo-cold-early`; they were slower than the later runs on every warm query, from 7% (Q6) to 4 times (Q2: 93.7 ms early, 23.5 ms later). Cold results moved less, within about 20% either way. This fix made OpenObserve look better, so you should know it happened.

**Apparent size is not disk use.** OpenObserve keeps a 520 MB WAL file for its internal usage stream that is sparse: it uses 4 KB on disk. The final disk numbers are allocated bytes (`du -s -B1`), with apparent sizes in the raw files.

**Interleaving and drift.** The warm runner shuffles the eight queries into a new order every round, so slow drift spreads over all queries instead of landing on one. The report then compares the median of the last 10 rounds with the first 10. Elasticsearch got faster as the run went on: its Q5 median in the last 10 rounds was 0.51 of the first 10. So we ran Elasticsearch and OpenObserve once more with 10 untimed passes instead of 2. Elasticsearch's medians dropped on seven of eight queries, by up to 45% (Q5 from 175 to 97 ms, Q4 from 1,576 to 1,217 ms); Q3 was 4% slower. OpenObserve's second run was 2% to 16% slower on every query. We cannot separate the effect of the longer warm-up from run-to-run variation, so read gaps of that size between any two runs with care. The tables keep the same protocol (2 passes) for all three engines; the 10-pass numbers are in `results/summary.md`. This check favours Elasticsearch: with a longer warm-up for both, its leads grow and its Q4 gap to OpenObserve shrinks from 2.4x to 1.7x. Loki got slower during its warm run, which we cover under limits.

**Warm repeats likely help Elasticsearch most.** Running the same query 30 times lets Elasticsearch's filter cache keep the result of a filter clause, even with the request cache off. To see how much repeats matter, we looked up 30 `request_id` values that had never been queried, after 30 other new IDs as warm-up. This check used curl, one new connection per request, instead of the Go client, which adds some time to every lookup. Elasticsearch's p50 went from 11.6 ms (same ID, 30 times) to 30.1 ms (p95 72.3 ms). OpenObserve did not change: 65.5 ms repeated, 63.1 ms fresh. Loki: 19,770 ms fresh against 18,822 ms repeated, the same within noise, because every lookup is a full scan either way. OpenObserve's numbers barely moving suggests the curl overhead is small. The fresh IDs also differ in result size: 24 of 30 matched one line, 5 matched two and 1 matched three, while the repeated Q7 ID matched one. On the single-line lookups alone, the medians were 31.7 ms for Elasticsearch and 63.2 ms for OpenObserve. So for the "find this request" case, Elasticsearch's warm lead over OpenObserve shrinks from 5.6 times to about 2 times when every lookup is new, which is how people use that query. We did not isolate how much of that is the filter cache.

**Resets are slow, so cold runs are few.** A cold reset took a median of 54.8 s for Elasticsearch, 19.2 s for Loki and 6.0 s for OpenObserve over 80 resets each (stop, drop caches, start, wait for ready, drop caches). That is why cold has 10 runs per query instead of 30. With 10 runs, the "slowest" column is a single run, not a p95. Reset time is not part of any query time.

**Rough intervals, not proof.** For each query, the report bootstraps the ratio between the fastest and the second-fastest median. That treats runs as independent, which drift says they are not quite, so read the intervals as a rough guide. Where they include 1, the table says "(close)".

**Steal.** These are shared-CPU droplets. Steal time on the engines averaged 2.2% to 3.8% during ingest. We did not record steal during the query phases.

## What this test cannot tell you

- **One run of each, one machine size.** Each ingest ran once, so there is no spread on the ingest numbers. The engines were on shared-vCPU droplets, so a noisy neighbour can move numbers by more than the gaps between close results. On 8 or 16 cores, or with object storage instead of local disk, the order could change.
- **Not a production layout.** Every engine was a single node with no replicas. Elasticsearch in production usually runs replicas, which roughly doubles its disk; Loki and OpenObserve usually run with object storage and several components. None of that was measured.
- **Synthetic data.** The dataset is realistic in shape, but it is regular: templated messages, 330 URIs and fixed field order. Real logs with free-form messages, stack traces and more distinct values compress worse and index differently.
- **Light tuning, by design.** Apart from the mappings, the `request_id` index and the cache switches in the setup table, we kept each vendor's defaults except for limits. Elasticsearch with `status` as keyword, a refresh interval of 30 s during bulk loads, or synthetic `_source` on a paid license would do better on some rows. Loki with more querier concurrency or smaller split intervals might scan faster. OpenObserve with more fields in its secondary index or with its memory cache on (it is off by default in v1.2.0) might answer point lookups faster. We did not try them, so we cannot say by how much.
- **Loki's ingest number may be a floor.** Our client did more work per line for Loki (protobuf and snappy) and used 1.03 on average (1.37 at p95, after taking out steal) of its 2 cores while Loki averaged 3.3 of 4. A bigger client might show a higher number.
- **Loki slowed down during its warm run** without an obvious cause: every query's last-10 median was higher than its first-10, Q3 more than twice as high (3.8 s to 8.1 s). Loki's own reported execution time rose by the same amount, so the time was spent inside Loki or its host, not in the network. Its cold median for Q3 (4.3 s), measured later with a restart before every query, was lower than its warm median (7.3 s). That suggests, but does not prove, that something in the long-running process caused it. We report the warm medians over all 30 rounds anyway. The first 10 rounds alone would put Loki's Q3 at about 3.8 s.
- **No dashboards, no concurrency.** Each engine got one query at a time, with different engines tested at the same time from the same client. Ten people opening dashboards at once is a different test.
- **Result caches were off.** Elasticsearch caches whole results for counts and aggregations by default, OpenObserve has a result cache that is on by default, and Loki can cache results when you configure it. A dashboard that repeats the same query would likely see lower numbers than our warm column. We did not measure that.

## Which one should you run

Pick by the questions you ask most, and by what you can spend on disk and memory:

- **Mostly "show me this request" and full-text search, and you have the memory:** Elasticsearch. It answered point lookups, full text and filtered counts in about 10 ms when warm and repeated, and a never-queried `request_id` in 30.1 ms. Cold, OpenObserve was faster on four of the eight queries. The cost is the slowest ingest here, a 4 GB heap held all the time, and about a minute to restart.
- **High volume, tight disk, and queries that start from a service or host:** Loki. It stored the logs in the least disk and answered the label-scoped tail query in 35.5 ms. Anything that needs to read the content of every line, it answers in tens of seconds on 4 cores. If your team searches by request ID across all services, plan for that or add labels and time ranges.
- **High ingest rate, SQL, and a balance between the two:** OpenObserve. It ingested fastest by a wide margin, stored the logs in 2.64 GB, and kept every warm median between 12 ms and about 1 s. It was never the slowest on any query and rarely the fastest when warm. Two things to know before you run it: its disk use keeps changing for about two hours after a burst of writes (its default delete delay is 120 minutes), and v1.2.0 would not start for us with a weak root password.

If you are coming from the [ELK stack vs Loki and Grafana comparison](/comparisons/elk-stack-vs-loki-grafana), these numbers add one correction: on Elasticsearch 9.6 with the `logsdb` mode it picks for log data streams, explicit mappings and no replica, "the index is bigger than the raw logs" did not hold for this kind of data. The query-side story in that comparison held up: Loki is cheap to store and slow to search outside its labels. For the UI side of the same choice, see [Grafana vs Kibana](/comparisons/grafana-vs-kibana). For what the storage line on your bill means in money, [your logs cost more than the service that emits them](/posts/your-logs-cost-more-than-the-service) works through it, and [Datadog alternatives with real prices](/posts/datadog-alternatives-2026-real-prices) prices the hosted versions of all three (Elastic Observability, Grafana Cloud and OpenObserve's cloud). To see how a shipping pipeline in front of these engines behaves under load, try the [log aggregation pipeline simulator](/games/log-aggregation-pipeline-simulator).

## Run it yourself

The repo has one script per stage, and each stage writes a file the next one reads. You can rerun any stage without starting over:

```bash
SSH_KEY_ID=<doctl ssh key id> ADMIN_IP=<your public IP> ./infra/up.sh
./scripts/01-check-closed.sh            # engine ports must time out from outside
OO_ENV=~/oo.env ./scripts/02-provision.sh
./scripts/03-generate.sh                # dataset + expected.json
for e in es loki oo; do ./scripts/04-ingest.sh $e; done
for e in es loki oo; do ./scripts/05-query.sh $e check; done
for e in es loki oo; do ./scripts/05-query.sh $e warm; done
for e in es loki oo; do ./scripts/05-query.sh $e cold; done
./scripts/07-final-state.sh             # at least 2 h after the last write
python3 scripts/06-report.py            # refuses mixed stamps or any wrong answer
./infra/destroy.sh
```

To test your own shape of data, change `cmd/gen` and the expected answers it writes, not the engines. To test a tuning change, change one file under `engines/`, rerun `04` and `05` for that engine, and compare with the published `results/raw/`.
