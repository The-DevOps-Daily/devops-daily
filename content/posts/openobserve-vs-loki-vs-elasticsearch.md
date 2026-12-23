---
title: 'OpenObserve vs Loki vs Elasticsearch: 30M Logs, Measured'
excerpt: 'We loaded the same 30 million log lines into OpenObserve, Loki and Elasticsearch and measured ingest, disk, memory and eight everyday queries, warm and cold. Each engine won a different kind of question, and the post shows which one to pick for yours.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-22'
publishedAt: '2026-12-22T07:07:00Z'
updatedAt: '2026-12-22T07:07:00Z'
readingTime: '14 min read'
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

We loaded the same 30 million log lines into OpenObserve, Grafana Loki and Elasticsearch, each on its own 4 vCPU, 8 GB droplet. Then we timed ingest, measured disk and memory, and ran eight everyday queries warm and cold.

No engine won everything, and most losses follow from how each one stores data. Our take: pick by the queries your team runs every day.

Elasticsearch for "find this request" and full-text search if you can pay for the memory, Loki for cheap storage and label-scoped queries, OpenObserve for fast ingest and a middle ground on everything else.

## Key numbers

|                                       | Elasticsearch 9.6.0 | Loki 3.7.11     | OpenObserve v1.2.0 |
| ------------------------------------- | ------------------- | --------------- | ------------------ |
| Ingest rate                           | 32,863 lines/s      | 111,732 lines/s | 219,307 lines/s    |
| Disk for 12.25 GB of raw logs         | 4.74 GB             | 2.00 GB         | 2.64 GB            |
| Idle memory                           | 4,579 MiB           | 575 MiB         | 499 MiB            |
| Lowest warm median (of 8 queries)     | 6                   | 1               | 1                  |
| Lowest cold median (of 8 queries)     | 3                   | 1               | 4                  |
| Cold reset (stop, drop caches, start) | 55 s                | 19 s            | 6 s                |

All 984 timed query runs returned the correct answer, checked against what the data generator computed. A fast wrong answer would have counted as a failure.

The code, configs, raw results and report script are in the companion repo:

```github
https://github.com/The-DevOps-Daily/log-engine-benchmark
```

## The setup

Three equal engine droplets and one load generator ran in the same DigitalOcean region and VPC. The load generator wrote the dataset, sent it to one engine at a time and ran every query, so network distance and client code were the same for all three.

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

Each engine ran its vendor's single-node Docker setup with the current stable release on the day of the test. We changed defaults only where a default was a rate limit or a guard for this dataset. Every change is in the repo's `engines/` folder, and the ones in config files are marked `bench:`.

|                         | Elasticsearch                                                                     | Loki                                                                                                                                                                    | OpenObserve                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Version                 | 9.6.0 (Lucene 10.5.2), basic license                                              | 3.7.11                                                                                                                                                                  | v1.2.0                                                                                        |
| Layout                  | single node, 1 shard, 0 replicas                                                  | single binary, filesystem store, TSDB v13                                                                                                                               | single node, local disk                                                                       |
| How the logs are stored | data stream `logs-nginx-default`, ES picked `logsdb` mode with `best_compression` | 48 streams from 4 labels (`env`, `app`, `instance`, `kind`), gzip chunks                                                                                                | Parquet files plus a Tantivy index                                                            |
| Indexed fields          | explicit mapping: keywords, `status` as `short`, `message` as `match_only_text`   | labels only                                                                                                                                                             | full-text on `message` (default), secondary index on `request_id`                             |
| Changes from defaults   | 0 replicas, explicit mapping                                                      | ingestion and per-stream rate limits raised, `reject_old_samples: false`, gRPC message limit 100 MiB, query timeout 10 min, `max_query_series: 1000`, results cache off | `ZO_INGEST_ALLOWED_UPTO` raised, `ZO_FEATURE_INDEX_EXTRA_FIELDS=request_id`, result cache off |
| Memory                  | default heap: 3.9 GiB of 8 GB                                                     | no limit                                                                                                                                                                | no limit                                                                                      |
| Auth on the HTTP API    | security off (no auth, no TLS)                                                    | off (`auth_enabled: false`)                                                                                                                                             | basic auth, no TLS                                                                            |

### Two choices that affect the numbers

Elasticsearch 9.6 put our data stream in `logsdb` mode by default. That mode uses synthetic `_source` where the license allows it, and synthetic `_source` is an Enterprise feature. On the free basic license our index settings read `"source":"STORED"`, so the disk number below is what you get for free.

We also turned off the whole-result cache in all three engines (`request_cache=false`, `cache_results: false`, `ZO_RESULT_CACHE_ENABLED=false`). With those on, a repeated query returns a stored answer, and a warm test would measure a cache lookup instead of the engine.

Lower-level caches stayed on, because they are part of what "warm" means: the OS page cache for all three and Elasticsearch's filter cache. OpenObserve's in-memory file cache is off by default in v1.2.0, so its warm runs rely on the page cache.

### The dataset

The data is generated, not copied from any real system. A Go program with a seeded generator writes 24 hours of JSON lines for 2026-12-17 UTC, from four apps on six instances, with a daily traffic curve that peaks at 15:00 UTC.

- 30,000,000 lines, 12,254,127,416 bytes of NDJSON, about 408 bytes per line.
- 85% nginx access lines (25,501,590), with 330 distinct URIs, 15 status codes and a 32-hex `request_id`.
- 15% app lines (4,498,410), with a level and a templated message such as `upstream timeout calling payments after 3120 ms`.

```json
{"@timestamp":"2026-12-17T00:00:00.257Z","app":"api","instance":"web-03","kind":"access","remote_addr":"64.174.135.153","request_method":"GET","uri":"/api/v2/search","status":401,"body_bytes_sent":28270,"request_time":0.036,"http_referer":"-","http_user_agent":"Mozilla/5.0 (Linux; Android 14; Pixel 8) ...","request_id":"a08d64117c68d102e29537efe9c3d59a","user_id":"u-61706"}
{"@timestamp":"2026-12-17T00:00:02.377Z","app":"shop","instance":"web-03","kind":"app","level":"info","message":"job expire-carts finished in 1944 ms","request_id":"3e833b149b1f81972b2a4f7b539642fa","user_id":"u-117903"}
```

While it writes the file, the generator also computes the correct answer to every query and stores it in `expected.json`. The query runner compares every response with that file. This was the most useful part of the harness, because it catches a misconfigured engine before it shows up as a fast result.

## Ingest: OpenObserve was 6.7 times faster than Elasticsearch

OpenObserve took all 30 million lines in 137 seconds. Every engine got the same client: 10,000 lines per request, 8 requests in flight, through its native bulk API (Elasticsearch `_bulk`, Loki protobuf with snappy, OpenObserve `_json`). None of the three runs had a retry or a rejected document.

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

Elasticsearch and OpenObserve ran close to the 4-core ceiling, so CPU was likely their limit. Loki averaged 3.3 of 4 cores while our client used about half of its 2, so part of Loki's limit may have been the client. We did not test that.

Elasticsearch's memory is flat because the JVM reserves its 3.9 GiB heap at startup and keeps it. One Elasticsearch request took 116 seconds against a p95 of 3.5 seconds, and nothing in its log explains it.

## Disk: Elasticsearch came in under the raw size

Loki stored the 12.25 GB of logs in 2.00 GB, and even Elasticsearch needed only 4.74 GB. These are allocated bytes, measured more than three hours after the last write.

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

Against the raw logs, that is 2.6 times smaller for Elasticsearch, 6.1 times for Loki and 4.6 times for OpenObserve. Elasticsearch held one index in 39 segments. Loki held gzip chunks plus about 120 KB of TSDB index and its cached copy. OpenObserve held 1.43 GB of Parquet, a 1.14 GB Tantivy index and a 59 MB GeoIP database.

When the settle loop ended, the apparent size was the same as the final size for Elasticsearch and Loki, but 4.62 GB for OpenObserve.

### Loki is small because it indexes almost nothing

Loki stores compressed log lines and an index of 48 streams, about 120 KB. That is the whole design, and it is why its queries scan.

### Elasticsearch beat the old rule of thumb

A common rule of thumb says Elasticsearch needs 1.5 to 3 times the raw log size, and our own [ELK stack vs Loki comparison](/comparisons/elk-stack-vs-loki-grafana) repeated it until this test. Here it needed 0.39 times, with stored `_source` on the free license.

That rule fits older defaults, where dynamic mapping indexed every string twice, and clusters with a replica. The `logsdb` mode, `best_compression` and our explicit mappings made the difference. A replica would still double the number.

### OpenObserve's disk keeps changing for hours

When our settle loop stopped, OpenObserve's data directory reported 4.62 GB. It shrank to 2.64 GB for two reasons: its 520 MB WAL file is sparse, and it deletes files replaced by compaction only 120 minutes later.

Its own stream stats count 2.14 GB, while the Parquet directory held 1.43 GB, and we did not find where the extra 0.43 GB came from. If you size disks for OpenObserve, size them for the peak after a burst.

### Memory at idle

Elasticsearch holds its heap whether it works or not: 4,579 MiB at idle. Loki averaged 575 MiB over a 3-minute sample, falling from 898 to 246 MiB, and OpenObserve stayed at about 499 MiB. Page cache, which the OS can take back, is not in these numbers.

## Queries: each engine wins a different kind

Elasticsearch led on anything an index can answer, Loki only where its labels did the work, and OpenObserve sat in between. We ran eight queries, each written the way that engine's docs recommend: Query DSL for Elasticsearch, a label selector plus line filter for Loki, SQL for OpenObserve.

- Warm: 2 untimed passes, then 30 rounds of all 8 queries, in a new random order every round.
- Cold: 10 rounds. Before every query, the engine is stopped, the page cache is dropped, the engine is started, and the cache is dropped again once it reports ready.

Times are measured by the client and include the network round trip. For Q2 and Q7, Loki searches the whole line for a substring while the others match one field; the generator checks that the answers are the same on this dataset.

```chart
{
  "type": "facets",
  "chart": "bar",
  "title": "Warm query latency, p50 of 30 rounds",
  "unit": "ms",
  "log": true,
  "caption": "Client-side time including the network round trip. One panel per query, all on the same log scale. Loki took 7 to 41 s on every query except Q8.",
  "method": "2 untimed passes, then 30 rounds of all 8 queries in a new random order every round, on s-4vcpu-8gb engine droplets.",
  "source": { "label": "Benchmark repository", "url": "https://github.com/The-DevOps-Daily/log-engine-benchmark" },
  "panels": [
    { "title": "Q1 exact match", "rows": [{ "label": "Elasticsearch", "value": 11.8 }, { "label": "Loki", "value": 20121 }, { "label": "OpenObserve", "value": 201.4 }] },
    { "title": "Q2 full text", "rows": [{ "label": "Elasticsearch", "value": 9.4 }, { "label": "Loki", "value": 20799 }, { "label": "OpenObserve", "value": 23.5 }] },
    { "title": "Q3 count of one hour", "rows": [{ "label": "Elasticsearch", "value": 8.8 }, { "label": "Loki", "value": 7283 }, { "label": "OpenObserve", "value": 12.0 }] },
    { "title": "Q4 top-N by status", "rows": [{ "label": "Elasticsearch", "value": 1576 }, { "label": "Loki", "value": 38909 }, { "label": "OpenObserve", "value": 663.0 }] },
    { "title": "Q5 top 10 URIs", "rows": [{ "label": "Elasticsearch", "value": 174.6 }, { "label": "Loki", "value": 40855 }, { "label": "OpenObserve", "value": 854.6 }] },
    { "title": "Q6 regex on uri", "rows": [{ "label": "Elasticsearch", "value": 16.2 }, { "label": "Loki", "value": 20796 }, { "label": "OpenObserve", "value": 981.7 }] },
    { "title": "Q7 one request_id", "rows": [{ "label": "Elasticsearch", "value": 11.6 }, { "label": "Loki", "value": 18822 }, { "label": "OpenObserve", "value": 65.5 }] },
    { "title": "Q8 newest 100 lines of checkout", "rows": [{ "label": "Elasticsearch", "value": 47.9 }, { "label": "Loki", "value": 35.5 }, { "label": "OpenObserve", "value": 41.3 }] }
  ],
  "colors": [
    { "name": "OpenObserve", "color": "#8b5cf6" },
    { "name": "Loki", "color": "#10b981" },
    { "name": "Elasticsearch", "color": "#f59e0b" }
  ]
}
```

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

### Warm: Elasticsearch answers indexed questions in about 10 ms

Exact match, full text, the hour count, the regex and the `request_id` lookup all came back in 9 to 16 ms. Lucene indexes every mapped field, so these queries read a small part of the index, and the filter cache helps repeated filters.

### OpenObserve is close on some queries and far on others

It was within 1.4 times of Elasticsearch on the hour count and won the status breakdown outright (663 against 1,576 ms). Queries that read a whole column for the day without an index took longest: 855 ms for the top URIs and 982 ms for the regex.

### Loki is fast only where its labels do the work

Q8 asks for the newest lines of one app, so Loki reads only the newest `checkout` chunks: 35.5 ms, the fastest of the three. Every other query scans chunks, from 7.3 s for the hour count to 41 s for the full-day scans.

### Cold, the order changes

After a restart and a cache drop, OpenObserve had the lowest median on four queries and Elasticsearch on three, two of them too close to call. Elasticsearch's cold answers took 400 ms to 2.1 s, likely because it has to read index files again and its JVM starts cold.

Most of Loki's cold medians were within 9% of its warm ones, which fits a scan limited by CPU rather than disk.

Restart time matters too: a full reset took a median of 55 s for Elasticsearch, 19 s for Loki and 6 s for OpenObserve. If you restart nodes during upgrades, that counts as much as query time.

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

## Why each engine lost where it did

Every engine's slow queries follow from its storage design, and a different query or setting would have helped.

### Loki: full text, single IDs and aggregations

Loki indexes only labels, so a query its labels cannot narrow has to decompress and scan every chunk in the time range. Q2 and Q7 scan all 30 million lines, and Q4 and Q5 also run the `json` parser on 25.5 million access lines.

The fix in Loki is a narrower label selector or time range. Scoped to `{kind="app"}`, which a Loki user would write if they knew the word only appears in app logs, Q2 read 15% of the lines and dropped from 20,799 ms to 3,153 ms warm.

Loki 3 also has bloom filters for single-ID lookups. The [Loki 3.7 bloom filter docs](https://github.com/grafana/loki/blob/v3.7.11/docs/sources/operations/bloom-filters.md) mark them experimental and not supported in single binary deployment, so they were not part of this test.

### Elasticsearch: the numeric status breakdown

Q4 groups 25.5 million documents by `status`, which we mapped as `short`, as ECS does for status codes. It took 1,576 ms warm against 175 ms for `uri` in Q5, which has 22 times as many distinct values.

Our best guess is that a `terms` aggregation on a numeric field cannot use the global ordinals that make keyword aggregations fast. Mapping `status` as a `keyword` would likely help, but we did not profile it or measure that change.

### OpenObserve: point lookups and regex

OpenObserve scans Parquet columns, with a Tantivy index for full text and for fields you choose. Q7 used the secondary index we turned on for `request_id` and still took 65.5 ms against Elasticsearch's 11.6 ms.

Q6 is a regex over a column with no index: 982 ms against 16.2 ms. Our reading, not profiled, is that OpenObserve reads the `uri` column for the whole day, while Lucene can match the regex against the 330 distinct values in its term dictionary.

## How we checked the method

Most benchmark mistakes are in the harness, not the engines, so we tested the harness as hard as the engines.

### Every answer is checked

The runner compares each response with the generator's answer and marks a mismatch as a failure, and the report script refuses to build a table if any timed run is wrong. A spot check also confirmed that each engine holds exactly 30,000,000 lines and that Q7 and Q8 return the right lines, not just the right count.

### The checks caught three problems before any timing

A 300,000-line smoke run found them. Loki rejected every push because a 10,000-line batch was over its 4 MiB internal gRPC limit, and it rejected lines more than about an hour out of order per stream. OpenObserve v1.2.0 refused to start with a weak root password, with a panic instead of a warning.

### Our first "settled" check was wrong for OpenObserve

We first waited until each data directory stopped changing for 5 minutes. For OpenObserve that was too early: part of the data was still in its WAL. We ran its warm and cold phases again more than 2 hours after its last write.

The first runs are in the repo as `oo-warm-early` and `oo-cold-early`. They were slower on every warm query, by 7% to 4 times. This fix made OpenObserve look better, so you should know it happened.

### Repeats likely help Elasticsearch most

Running the same query 30 times lets Elasticsearch's filter cache keep the result of a filter. So we also looked up 30 `request_id` values that had never been queried, using curl instead of the Go client.

With new IDs, the Q7 median went from 11.6 to 30.1 ms on Elasticsearch, from 18,822 to 19,770 ms on Loki, and from 65.5 to 63.1 ms on OpenObserve.

For the "find this request" case, Elasticsearch's lead over OpenObserve shrinks from 5.6 times to about 2 times when every lookup is new, which is how people use that query.

### A longer warm-up helped Elasticsearch further

Elasticsearch got faster as the warm run went on, so we ran it and OpenObserve again with 10 untimed passes instead of 2. Elasticsearch's medians dropped on seven of eight queries, by up to 45%, and OpenObserve's second run was 2% to 16% slower.

We cannot separate the longer warm-up from run-to-run variation. The tables keep 2 passes for all three engines, and the 10-pass numbers are in `results/summary.md`.

## What we would do

If your team mostly searches for one request or a word across all services, and you can give it the memory, run Elasticsearch. It answered those in about 10 ms warm and 30 ms for a never-seen ID. The cost is the slowest ingest here, a 4 GB heap held all the time and about a minute to restart.

If volume is high, disk is tight and your queries start from a service or host, run Loki. It stored the logs in the least disk and answered the label-scoped tail query fastest. Anything that reads every line takes tens of seconds on 4 cores, so add labels and narrow time ranges where you can.

If you want fast ingest, SQL and no surprises on any query, run OpenObserve. It ingested fastest by a wide margin and kept every warm median between 12 ms and about 1 s. Plan disk for the peak after a burst, and expect it to refuse a weak root password.

## What we did not check

- One run of each engine on shared-vCPU droplets. A noisy neighbour can move numbers by more than the gaps between close results, and 8 or 16 cores or object storage could change the order.
- A production layout. Every engine was a single node with no replicas.
- Real logs. The dataset is regular: templated messages, 330 URIs and fixed field order. Free-form messages and stack traces compress worse and index differently.
- Tuning. Elasticsearch with `status` as keyword or synthetic `_source`, Loki with more querier concurrency, and OpenObserve with its memory cache on might all do better on some rows.
- Loki's top ingest rate. Our client may have held it back.
- Why Loki slowed down during its warm run. Its Q3 median rose from 3.8 s in the first 10 rounds to 8.1 s in the last 10, and its own execution time rose with it. The tables use all 30 rounds.
- Concurrency and result caches. Each engine got one query at a time with result caches off, so a busy dashboard would see different numbers.
- Profiles. Our explanations for Elasticsearch's slow status breakdown and OpenObserve's slow regex are educated guesses.

## Run it yourself

The repo has one script per stage, and each stage writes a file the next one reads. You can rerun any stage without starting over. The four droplets cost about $0.25 an hour together, and a full run takes 5 to 6 hours, most of it Loki's full scans and the cold runs.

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

For the UI side of the same choice, see [Grafana vs Kibana](/comparisons/grafana-vs-kibana). For what log storage means on your bill, [your logs cost more than the service that emits them](/posts/your-logs-cost-more-than-the-service) works through it, and [Datadog alternatives with real prices](/posts/datadog-alternatives-2026-real-prices) prices the hosted versions of all three. To see how a shipping pipeline in front of these engines behaves under load, try the [log aggregation pipeline simulator](/games/log-aggregation-pipeline-simulator).
