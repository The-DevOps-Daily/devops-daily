---
title: 'pgvector at 1M Vectors on Neon: Sizing HNSW and lakebase_ann'
excerpt: "One million 1,536-dimension embeddings take about 8 GB on disk, and an HNSW index over them is about as big again and needs over 6 GB of memory to build fast. How to size the compute for the build and for serving on Neon, what halfvec and binary quantization save, how to check recall yourself, and when Neon's lakebase_ann index is the better fit, with prices from Neon on 30 December 2026."
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2027-01-22'
publishedAt: '2027-01-22T07:07:00Z'
updatedAt: '2027-01-22T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
coverArt: blueprint
tags:
  - Cloud
  - Postgres
  - pgvector
  - Neon
  - Vector Search
  - AI
trackCampaign: 'neon'
---

A million embeddings is where pgvector stops being free to get wrong. At 1,536 dimensions, the size of OpenAI's `text-embedding-3-small` output, one million vectors take about 8 GB on disk, and an HNSW index over them is about 8 GB more. At Neon's default `maintenance_work_mem`, a graph that size spills to disk during the build, which makes the build much slower. Serve it from a compute whose cache holds only part of it, and searches pay for extra storage reads.

Our advice for 1M vectors on Neon: build the index on a branch with a fixed 8 CU compute, then size the production compute by the index, not by the table. If you want HNSW, store the embeddings as `halfvec`, which halves the index and cuts the compute you keep on to serve it by about a third. If you want the compute to stay small or scale to zero, try Neon's `lakebase_ann` index instead, which is built to be read from storage and needs no change to your queries.

This is a sizing guide from the pgvector and Neon docs, pgvector's source and arithmetic. We did not build a 1M-vector index for it, so check the numbers on your own data with the queries below, on a branch, before you size production.

## Key numbers

Our estimates for 1M vectors of 1,536 dimensions, with default HNSW settings and mostly distinct vectors. Neon gives each CU about 4 GB of RAM, and up to 75% of it can cache data:

| Setup, 1M x 1,536 dims        | Table on disk | Index                      | Build on          | Compute to cache the index          | Serving compute, Launch 24/7 |
| ----------------------------- | ------------: | -------------------------- | ----------------- | ----------------------------------- | ---------------------------: |
| `vector` + HNSW               |        8.3 GB | about 8.2 GB               | 8 CU, 10 GB m_w_m | 3 CU                                |                 $232 a month |
| `halfvec` + HNSW              |        4.2 GB | about 4.1 GB               | 4 CU, 5 GB m_w_m  | 2 CU                                |                 $155 a month |
| Binary quantization + re-rank |        8.3 GB | about 0.5 GB               | 1 CU, 1 GB m_w_m  | 0.25 CU, plus re-rank reads         |    $19 a month, plus re-rank |
| `lakebase_ann` (IVF + RaBitQ) |        8.3 GB | Depends on the index setup | A fixed size      | Not required: built to read storage |            Can scale to zero |

Here m_w_m is `maintenance_work_mem`. Compute prices are Neon's Launch rate of $0.106 per CU-hour for 730 hours, read on 30 December 2026; Scale is $0.222. Storage is $0.35 per GB-month on both, so the `vector` setup's table and index, about 16.5 GB, add about $5.80 a month, and the `halfvec` setup about $2.90.

## Prerequisites

- A Neon project on Launch or Scale. One million 1,536-dimension vectors do not fit the Free plan's 1 GB per project.
- Postgres 16 or later if you want `lakebase_ann` (Postgres 18 is Neon's default).
- `psql` and the direct (unpooled) connection string for the build and the recall check. Both use session settings, which the pooler does not keep.

## How big 1M vectors are

pgvector's [README](https://github.com/pgvector/pgvector) gives the size of each value: a `vector` takes `4 * dimensions + 8` bytes and a `halfvec` takes `2 * dimensions + 8`. With Postgres's 8 KB pages on top, that gives the sizes in this post:

| Type, per row  |  1,536 dims | Raw, 1M rows | Indexable with HNSW up to |
| -------------- | ----------: | -----------: | ------------------------: |
| `vector`       | 6,152 bytes |       6.2 GB |                2,000 dims |
| `halfvec`      | 3,080 bytes |       3.1 GB |                4,000 dims |
| `bit` (binary) |   200 bytes |       0.2 GB |               64,000 dims |

Both vector types are declared with `EXTERNAL` storage, so Postgres moves these large values out of line into the TOAST table, in chunks of about 2 KB, without trying to compress them. The chunks do not pack perfectly into pages: a 6 KB vector ends up using about one 8 KB page, and a 3 KB `halfvec` about half of one. That is where the 8.3 GB and 4.2 GB tables come from.

The HNSW index stores each vector again, next to a tuple with its graph neighbors. In pgvector 0.8.7's [page layout](https://github.com/pgvector/pgvector/blob/v0.8.7/src/hnsw.h), a `vector(1536)` element and its neighbors take about 6.4 KB, so only one fits on a page and the index comes to about 8.2 GB. A `halfvec` element is about 3.4 KB, two to a page, for about 4.1 GB. A binary element is under 500 bytes, about 17 to a page, so roughly 0.5 GB. After a build, `SELECT pg_size_pretty(pg_relation_size('items_embedding_idx'))` gives you the real number.

The build needs memory of its own. pgvector builds the graph in `maintenance_work_mem` and switches to a much slower on-disk path when it no longer fits. From pgvector's in-memory structures, we estimate the graph at about 6.4 GiB for `vector`, 3.5 GiB for `halfvec` and 0.8 GiB for binary, before any headroom. Neon's docs keep this setting under 50 to 60% of the compute's RAM, and cite one test point: `maintenance_work_mem = '10 GB'` built an index on a 7 CU compute with 28 GB of RAM.

## Build the index on a branch

The build is the step that needs a big compute, and only for a while, so do it on a branch first. A [Neon branch](https://neon.com/docs/introduction/branching) starts as a copy-on-write copy of your table that shares the parent's storage; you pay for its compute while it runs and for the pages it writes, such as the new index. It is the same approach as [rehearsing a migration on a branch](/posts/rehearse-migrations-on-a-neon-branch): you learn the build time, the index size and the recall on real data before production sees any of it.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Branch", "sub": "copy of items, fixed 8 CU", "icon": "branch", "tone": "violet" },
    { "label": "Build", "sub": "10 GB m_w_m, up to 7 workers", "icon": "cpu", "tone": "blue" },
    { "label": "Measure", "sub": "size, recall, latency", "icon": "activity", "tone": "amber" },
    { "label": "Production", "sub": "CREATE INDEX CONCURRENTLY", "icon": "database", "tone": "green" },
    { "label": "Size compute", "sub": "cache holds the index", "icon": "gear", "tone": "slate" }
  ]
}
```

Create the branch with a fixed-size compute and an expiry through the API:

```bash
EXPIRES=$(date -u -d '+24 hours' +%Y-%m-%dT%H:%M:%SZ)
curl --request POST \
  --url "https://console.neon.tech/api/v2/projects/$PROJECT_ID/branches" \
  --header "Authorization: Bearer $NEON_API_KEY" \
  --header 'Content-Type: application/json' \
  --data '{
    "branch": { "name": "vector-index-test", "expires_at": "'"$EXPIRES"'" },
    "endpoints": [{ "type": "read_write", "autoscaling_limit_min_cu": 8, "autoscaling_limit_max_cu": 8 }]
  }'
```

The fixed size matters for two reasons. Neon sets the default `maintenance_work_mem` from the minimum compute size: 64 MB at 0.25 CU and 537 MB at 8 CU, per the [compatibility docs](https://neon.com/docs/reference/compatibility). And a parallel HNSW build reserves its shared memory at the start, so the RAM has to be there before you run `CREATE INDEX`, not after the autoscaler reacts. In our [autoscaler measurements](/posts/neon-autoscaler-measured), a compute took about 14 seconds to go from 0.25 to 4 CU under CPU load.

On the branch, over the direct connection, raise the memory and the parallel workers for the session and build:

```sql
SET maintenance_work_mem = '10GB';
SET max_parallel_maintenance_workers = 7;  -- a ceiling: up to 7 workers plus the leader

-- Assumes embedding vector(1536); for a halfvec column use halfvec_cosine_ops
CREATE INDEX items_embedding_idx ON items
  USING hnsw (embedding vector_cosine_ops);  -- m = 16, ef_construction = 64 by default

-- In a second session: how far along it is
SELECT phase, blocks_done, blocks_total, tuples_done, tuples_total
FROM pg_stat_progress_create_index;
```

If you see `NOTICE: hnsw graph no longer fits into maintenance_work_mem after N tuples`, the build has moved to its slower on-disk path and keeps going. When that happens early in the build, it is usually faster to cancel and start again with more `maintenance_work_mem` on a compute with the RAM for it.

Each hour on a fixed 8 CU compute is 8 CU-hours: $0.85 on Launch and $1.78 on Scale. For an occasional build followed by serving around the clock, the build is a small part of the bill. When you are done, delete the branch, or let `expires_at` do it.

On production, build with `CREATE INDEX CONCURRENTLY` so writes continue. A concurrent build takes longer, and a failed one leaves an invalid index that you drop before trying again. If you raise the production compute's minimum size for the build, Neon restarts the compute when you change it and again when you change it back, so plan for two short disconnects and make sure your app reconnects.

## Check recall before you trust the index

HNSW is approximate, so measure how many of the true nearest neighbors it returns. On the branch, compare the index's top 10 with an exact search for a sample of query vectors:

```sql
-- 100 query vectors. Real query embeddings are better if you log them;
-- with stored rows, skip the row itself so it cannot inflate recall.
CREATE TEMP TABLE probe AS
  SELECT id, embedding FROM items
  WHERE embedding IS NOT NULL
  ORDER BY random() LIMIT 100;

SET enable_indexscan = off;  -- exact search: a full scan per query
CREATE TEMP TABLE exact AS
  SELECT p.id AS qid, n.id
  FROM probe p
  CROSS JOIN LATERAL (
    SELECT id FROM items
    WHERE id <> p.id
    ORDER BY embedding <=> p.embedding LIMIT 10
  ) n;
RESET enable_indexscan;

SET hnsw.ef_search = 40;  -- the default; try 80, 100, 200
CREATE TEMP TABLE approx AS
  SELECT p.id AS qid, n.id
  FROM probe p
  CROSS JOIN LATERAL (
    SELECT id FROM items
    WHERE id <> p.id
    ORDER BY embedding <=> p.embedding LIMIT 10
  ) n;

SELECT round(count(*)::numeric / (SELECT count(*) FROM exact), 3) AS recall_at_10
FROM exact JOIN approx USING (qid, id);
```

Before you trust the number, run the approximate query for one probe with `EXPLAIN ANALYZE` and check that the plan uses the index you are testing. With more than one vector index on the table, the planner picks one, and a sequential scan would give a perfect and meaningless score. To test the `halfvec` index below, write the approximate pass with the same `::halfvec(1536)` expression as the index, and keep the exact pass on the full-precision column.

Drop `approx` and repeat for each `ef_search` value while timing the queries. A higher `ef_search` raises recall and costs latency, and it should be at least your `LIMIT`. Pick the lowest value that meets your target. The exact pass reads the whole table for each query, which is why it belongs on the 8 CU branch and not on production.

In the app, set `ef_search` per transaction with `SET LOCAL`. Through Neon's pooled connection string or the serverless driver, a plain `SET` can land on a different backend than your query; our post on [serverless connection pooling](/posts/serverless-killed-your-connection-pool) explains why.

### Filtered queries need iterative scans on Neon today

pgvector 1.0, released on 8 December 2026, turned on iterative index scans for HNSW by default. Neon's [extensions page](https://neon.com/docs/extensions/pg-extensions) listed pgvector 0.8.7 on 30 December, where they are off. Without them, a query such as `WHERE tenant_id = 42 ORDER BY embedding <=> $1 LIMIT 10` filters the 40 approximate candidates the index returns, and can come back with fewer than 10 rows. Turn them on per query:

```sql
-- $1 is the query embedding, bound by your driver
BEGIN;
SET LOCAL hnsw.iterative_scan = relaxed_order;  -- or strict_order if exact distance order matters
SELECT id FROM items
WHERE tenant_id = 42
ORDER BY embedding <=> $1
LIMIT 10;
COMMIT;
```

The scan then keeps fetching candidates until enough rows pass the filter or it reaches `hnsw.max_scan_tuples` (20,000 by default). When Neon ships 1.0, read its [upgrade notes](https://github.com/pgvector/pgvector#10) first: queries with a distance filter in `WHERE` can get slower with iterative scans on.

## Size the serving compute by the index

An HNSW search hops around the graph, so it is fastest when the parts of the index it visits are in the compute's cache and slower when hops turn into storage reads. The whole index does not have to fit, but at 1M vectors you cannot predict which parts queries visit, so we size the cache for all of it. On Neon, the compute cache can use up to 75% of the compute's RAM, per the [compute sizing docs](https://neon.com/docs/manage/computes).

For the `vector` index of about 8.2 GB, that is 3 CU (9 GB of cache). For the `halfvec` index of about 4.1 GB, 2 CU (6 GB) leaves room for the table rows you read back. Neon's docs make the same point about autoscaling: it works best when the working set fits the minimum compute size, so set the minimum, not only the maximum.

```chart
{
  "type": "bar",
  "title": "Compute kept on to hold a 1M-vector index in cache, per month",
  "unit": "$",
  "precision": 2,
  "caption": "Neon Launch at $0.106 per CU-hour for 730 hours, read on 30 December 2026. Sizes come from our index estimates and Neon's 75% cache rule; storage is extra. The binary index fits 0.25 CU, but its re-rank reads full vectors from an 8.3 GB table that this size cannot cache. lakebase_ann is not shown because it does not need its index in cache.",
  "method": "Smallest compute whose cache (75% of RAM) holds the estimated index: 3 CU for vector (8.2 GB), 2 CU for halfvec (4.1 GB), 0.25 CU for binary (0.5 GB). 730 hours x CU x $0.106.",
  "source": { "label": "Neon pricing", "url": "https://neon.com/pricing" },
  "rows": [
    { "label": "vector + HNSW, 3 CU", "value": 232.14 },
    { "label": "halfvec + HNSW, 2 CU", "value": 154.76 },
    { "label": "Binary index only, 0.25 CU", "value": 19.35 }
  ]
}
```

On Scale the same three are $486.18, $324.12 and $40.52. Scale to zero also works for an HNSW workload, but after a wake the parts of the index that are not cached come from storage until the cache warms up. We have not measured that for an HNSW index. In our autoscaler post, a 2.4 GB working set took 59 to 72 seconds to pass a 90% cache hit ratio after a load spike, which gives a sense of the warm-up. Time your first queries after a wake before you turn scale to zero on for a search endpoint.

### halfvec: half the size, almost the same answers

Storing the embeddings as `halfvec` halves the table and the index, and in our sizing takes the serving compute from 3 CU to 2 CU. The Neon docs say OpenAI's high-dimensional embeddings "can be effectively stored with half-precision vectors, with high accuracy", and the recall check tells you whether that holds for your data, as long as the exact pass still runs on full-precision vectors. You can index a cast without changing the column, which keeps those full-precision vectors around but leaves the table at 8.3 GB:

```sql
-- Index half-precision copies of the existing vector column
CREATE INDEX items_embedding_half_idx ON items
  USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops);

-- Queries must use the same expression to hit the index ($1 is the query embedding)
SELECT id FROM items
ORDER BY embedding::halfvec(1536) <=> $1::halfvec(1536)
LIMIT 10;
```

### Binary quantization: a tiny index, plus a re-rank

Binary quantization keeps one bit per dimension, so the index over 1M vectors is about 0.5 GB and fits the smallest compute's cache. Recall drops, and pgvector's fix is to fetch more candidates by Hamming distance and re-rank them by the full vectors:

```sql
-- Build with about 1 GB of maintenance_work_mem
CREATE INDEX items_embedding_bq_idx ON items
  USING hnsw ((binary_quantize(embedding)::bit(1536)) bit_hamming_ops);

SET hnsw.ef_search = 100;  -- at least the candidate count below
SELECT id FROM (
  SELECT id, embedding FROM items
  ORDER BY binary_quantize(embedding)::bit(1536) <~> binary_quantize($1)
  LIMIT 100
) candidates
ORDER BY embedding <=> $1
LIMIT 10;
```

Every query reads the full vectors of its 100 candidates from the 8.3 GB table, so latency depends on how many of those rows are cached. It has the smallest index of the three, but the re-rank can eat into the compute savings, and it is the setup that most needs the recall check.

## lakebase_ann: an index built to be read from storage

Neon's [`lakebase_vector`](https://neon.com/docs/extensions/lakebase-vector) extension adds an index type, `lakebase_ann`, that takes a different approach. It partitions the vectors into lists (IVF) and compresses them with RaBitQ, which Neon says shrinks vectors 4 to 8 times and builds the index 50 to 100 times faster than HNSW. A query reads only the closest lists, so the index can stay in Neon's storage and the compute reads the parts it needs. It works on your existing pgvector columns, operators and queries:

```sql
CREATE EXTENSION IF NOT EXISTS lakebase_vector CASCADE;  -- installs pgvector too
SELECT installed_version FROM pg_available_extensions WHERE name = 'lakebase_vector';
-- the advisor below needs 1.1.2 or later: ALTER EXTENSION lakebase_vector UPDATE;

-- Assumes embedding vector(1536); for a halfvec column use halfvec_cosine_ops
CREATE INDEX items_embedding_ann ON items
  USING lakebase_ann (embedding vector_cosine_ops);  -- build_mode = 'standard'

SELECT lakebase_ann_index_info('items_embedding_ann');  -- lists, default probes

-- Estimated recall at 10 and measured latency for a range of probes values
SELECT probes, recall, p50_ms, p95_ms
FROM lakebase_ann_advise(
  'items_embedding_ann'::regclass,
  ARRAY(SELECT embedding FROM lakebase_ann_sample(NULL::items, 512) WHERE embedding IS NOT NULL)
);

SET lakebase_ann.probes TO '10';  -- an example: use the advisor's row, in the shape of lists
```

`lakebase_ann_advise` is the quick version of a recall check: it estimates recall at 10 and measures warm latency for each `probes` value. It needs table-level `SELECT` and does not run when row-level security applies to your role, and Neon warns it can take more than 20 minutes on a large index, so run it on a branch too. Then confirm the value you pick with the exact comparison above. After a compute wakes, `SELECT lakebase_ann_prewarm('items_embedding_ann')` loads the hot part of the index before traffic arrives. As with `ef_search`, set `lakebase_ann.probes` with `SET LOCAL` in a transaction when you go through the pooler.

At 1M vectors, the case for `lakebase_ann` is cost and build time: the compute does not have to be sized to hold the index, so a small compute, or one that scales to zero, can serve it. Whether it matches HNSW's latency at your recall target is something to measure; the [Lakebase Search docs](https://neon.com/docs/ai/lakebase-search) point to a Databricks benchmark at 100 million vectors that Neon itself says to "treat as a reference point". If you also need keyword search, the companion `lakebase_text` extension adds BM25; our [incident search backend on Neon](/posts/build-branch-local-incident-search-neon) uses it, and our [full-text vs pgvector benchmark](/posts/fulltext-vs-pgvector-vs-hybrid-measured) shows when hybrid search is worth it.

## What we would do

For 1M vectors on Neon, we would load the data, branch it, and build on the branch at a fixed 8 CU with 10 GB of `maintenance_work_mem`. There we would build a `halfvec` HNSW index and a `lakebase_ann` index and compare them at the same recall target, on real query embeddings: index size, build time, warm latency and latency right after a wake. Then we would delete the branch.

If the search runs all day and needs steady low latency, we would start from `halfvec` HNSW on a compute with a 2 CU minimum, about $155 a month on Launch before any autoscaling above it. If traffic comes and goes, or the collection will keep growing past a few million, we would start from `lakebase_ann` on a small autoscaling compute that can scale to zero, and prewarm the index after each wake. Either way, we would not size the compute by the table: the index decides it.

## What we did not check

- We did not build any of these indexes for this post. Table and index sizes and build memory are estimates from pgvector's formulas, its source and Postgres's page layout.
- We did not measure HNSW or `lakebase_ann` recall or latency at 1M vectors, warm or after a wake; the recall SQL and `lakebase_ann_advise` are how you would.
- We did not test how a build behaves when `maintenance_work_mem` is set above what an autoscaling compute has at that moment.
- We did not price IVFFlat, the other pgvector index, which builds faster than HNSW with a worse speed-recall tradeoff.
