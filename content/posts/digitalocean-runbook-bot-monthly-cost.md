---
title: 'Runbook Q&A Bot on DigitalOcean: What It Costs per Month'
excerpt: 'We put 15 runbooks in a DigitalOcean knowledge base and asked 20 on-call questions 5 times each. The model tokens cost 50 cents per 1,000 questions. The OpenSearch database the knowledge base creates costs $19.60 a month, 98 percent of the bill at 20 questions a day. Here is the setup, the scores and the monthly cost.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-18'
publishedAt: '2026-12-18T07:07:00Z'
updatedAt: '2026-12-18T07:07:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - AI
  - RAG
  - Incident Response
  - FinOps
  - DigitalOcean
sponsorCampaign: 'digitalocean'
---

A runbook bot answers on-call questions from your team's own runbooks: you put the runbooks in a search index, and a model answers "the disk is at 97%, what do I clean first?" with the exact commands, so nobody has to guess at 3 a.m. On DigitalOcean you can build one from a **knowledge base** and **Serverless Inference** with a few API calls and about 13 minutes of waiting. The question this post answers is what it costs to keep running, and whether the answers are good enough to trust.

The short version: the model is the cheap part. We fetch the top 3 runbook chunks from the knowledge base ourselves and pass them to Claude Haiku 5.5, which answered our questions for **$0.50 per 1,000 questions**. The knowledge base stores its vectors in a **Managed OpenSearch database** that DigitalOcean creates for you, and that database costs **$19.60 a month** whether you ask one question or ten thousand. For a team that asks 20 questions a day, it is **98 percent of the bill**. It also stays, and keeps billing, after you delete the knowledge base.

The answers were good. We asked 20 fixed questions 5 times each and scored all 100 answers against expected answers we wrote before the first run. The bot got **82 of 85** covered questions right, 2 partly right and 1 wrong, and refused all **15** questions the runbooks do not cover. All 100 retrieve calls succeeded, at least one expected runbook was in the top 3 chunks of every covered answer, and the median answer took 4.1 seconds.

```github
The-DevOps-Daily/do-ai-runbook-bot
```

## TL;DR

- **Setup:** 15 Markdown runbooks (23 KB) went from first API call to indexed in 12 minutes 29 seconds, by DigitalOcean's timestamps. 6 minutes 35 seconds of that passed before the indexing job started, while DigitalOcean created the OpenSearch database, and 5 minutes 42 seconds was the indexing job (6,356 tokens).
- **Quality:** 82 correct, 2 partly correct and 1 wrong out of 85 covered questions, and 15 of 15 not-covered questions refused. At least one expected runbook was in the top 3 chunks in 85 of 85 answers.
- **Latency:** p50 4.1 s, p95 6.6 s (n=100). The retrieve call took 0.73 s at the median.
- **Tokens:** about 2,000 input and 596 output tokens per answer.
- **Monthly cost at list prices:** $19.90 at 20 questions a day, $22.59 at 200 a day, $49.51 at 2,000 a day. The OpenSearch database is $19.60 of each.
- **The runs in this post** cost about $0.11 at list prices.

## Prerequisites

- A [DigitalOcean account](https://m.do.co/c/2a9bba940f39) (referral link)
- An API token with the GenAI scope for knowledge bases, plus database read and delete, because you have to delete the database the knowledge base creates yourself
- A Serverless Inference model access key. If you have not made a call yet, [your first serverless LLM call on DigitalOcean](/posts/digitalocean-serverless-inference-first-call) covers it.
- Python 3.11. The scripts use only the standard library.
- Under $1 at list prices to rerun everything, if you tear it down the same day

## What we built

The runbooks are for **Quillstack**, a made-up invoicing API: 15 Markdown files, about 3,700 words in all. They cover the incidents most teams write runbooks for first: a full disk, a TLS certificate close to expiry, a failed deploy, Postgres connection exhaustion, Redis memory, a queue backlog, a 5xx spike, severity and paging, a point-in-time restore, DNS changes, a NotReady node, secret rotation, payment webhooks, a missed CronJob and OOMKilled pods. We wrote them for this test, with specific names, commands and limits ("the hard maximum is 20 replicas", "never run `FLUSHDB` on `redis-queue`"), so a right answer and a wrong one are easy to tell apart. They are not anyone's real runbooks.

On top of the knowledge base, the bot makes two calls per question. We call this path **retrieve-then-answer** (`diy` in the code): the client calls the knowledge base retrieve endpoint for the top 3 chunks, puts them in the system prompt, and makes one plain chat completion to Claude Haiku 5.5 on Serverless Inference.

```diagram
{
  "type": "graph",
  "columns": [
    [{ "id": "rb", "label": "15 runbooks", "sub": "Markdown, 23 KB", "icon": "box", "tone": "slate" }],
    [{ "id": "kb", "label": "Knowledge base", "sub": "BGE-M3 embeddings", "icon": "database", "tone": "violet", "detail": "Vectors live in a Managed OpenSearch database DigitalOcean creates for you: $19.60 a month, deleted separately." }],
    [{ "id": "ret", "label": "Retrieve endpoint", "sub": "top 3 chunks", "icon": "net", "tone": "green", "detail": "100 of 100 calls succeeded, p50 0.73 s." }],
    [{ "id": "llm", "label": "Claude Haiku 5.5", "sub": "Serverless Inference", "icon": "cpu", "tone": "blue", "detail": "One chat completion per question, about 2,000 input tokens." }],
    [{ "id": "you", "label": "On-call engineer", "sub": "CLI or chat bot", "icon": "activity", "tone": "accent" }]
  ],
  "edges": [
    ["rb", "kb", "index"],
    ["kb", "ret"],
    ["ret", "llm", "in the prompt"],
    ["llm", "you"]
  ]
}
```

The instruction is six lines: answer only from the runbooks, give exact commands and the runbook name, say no first when someone asks for something a runbook forbids, and if the runbooks do not cover the question, reply "The runbooks do not cover this." and say who to page if a runbook names an owner.

### Why there is no agent

DigitalOcean also offers this as a managed **agent**: you attach a knowledge base to an agent and get a hosted chat endpoint. That was our first plan, but agent creation returned 403 on our account, so we used the knowledge base retrieve endpoint and Serverless Inference directly. The responses are in `results/agent-create-403.json`, and `scripts/08-try-agent.py` tries it on your account. An agent bills its model tokens at the same Serverless Inference rates, and agent creation itself is free, so the prices below apply; how many tokens an agent uses per answer we did not measure.

## Step 1: the knowledge base

Knowledge bases take files from Spaces, a web crawl, Dropbox, Google Drive, or a direct upload. Upload is the simplest for a folder of Markdown and needs no Spaces bucket. You ask for presigned URLs, `PUT` each file, then create the knowledge base with one data source per file:

```bash
# 1. One presigned URL per file
curl -s -X POST "https://api.digitalocean.com/v2/gen-ai/knowledge_bases/data_sources/file_upload_presigned_urls" \
  -H "Authorization: Bearer $DIGITALOCEAN_TOKEN" -H "Content-Type: application/json" \
  -d '{"files": [{"file_name": "01-disk-full.md", "file_size": "1795"}]}'
# returns uploads[].presigned_url and uploads[].object_key

# 2. Upload the file to the presigned URL
curl -s -X PUT --data-binary @runbooks/01-disk-full.md "$PRESIGNED_URL"
```

```json
{
  "name": "dd-lab-runbooks",
  "embedding_model_uuid": "<BGE-M3 uuid from GET /v2/gen-ai/models>",
  "region": "tor1",
  "project_id": "<your project>",
  "datasources": [
    {
      "file_upload_data_source": {
        "original_file_name": "01-disk-full.md",
        "size_in_bytes": "1795",
        "stored_object_key": "<object_key from step 1>"
      }
    }
  ]
}
```

`POST` that body to `/v2/gen-ai/knowledge_bases`. If you leave out `database_id`, DigitalOcean creates an OpenSearch database "in the same region as the knowledge base" and sizes it to fit. For our 23 KB it picked `db-s-1vcpu-2gb`, one node, 40 GiB of storage, the smallest OpenSearch plan on the pricing page. The data sources got section-based chunking with a `max_chunk_size` of 1024, and each of our short runbooks became exactly one chunk: a 100-result search returned 15 chunks, one per file (`results/kb-chunks.json`).

Indexing starts on its own once the database is online. This is how long each step took, from `results/setup.json` and DigitalOcean's own timestamps on the database and the indexing job:

| Step                                                        | Time            |
| ----------------------------------------------------------- | --------------- |
| Get presigned URLs and upload 15 files                      | 9.1 s           |
| `POST /v2/gen-ai/knowledge_bases`                           | 3.9 s           |
| OpenSearch database created and online, indexing job starts | 6 min 35 s      |
| Indexing job: 15 files, 6,356 embedding tokens              | 5 min 42 s      |
| **First API call to searchable knowledge base**             | **12 min 29 s** |

Indexing cost $0.0001 at BGE-M3's $0.02 per million tokens, and the pricing page says indexing is charged only when changes are detected, so updating runbooks costs next to nothing. The database is the only fixed cost.

## Step 2: retrieve, then answer

Each question takes two calls. The first asks the knowledge base retrieve endpoint for the top 3 chunks. The second sends the base instruction, the 3 chunks and the question to `anthropic-claude-5.5-haiku` with `max_tokens` 3000. The retrieve endpoint takes the same API token as the rest of the GenAI API; for a real bot, give it a token scoped to GenAI read only.

```diagram
{
  "type": "sequence",
  "title": "One question, two calls (median times from 100 answers)",
  "actors": [
    { "id": "bot", "label": "Runbook bot", "sub": "client" },
    { "id": "kb", "label": "Knowledge base", "sub": "retrieve endpoint" },
    { "id": "llm", "label": "Claude Haiku 5.5", "sub": "Serverless Inference" }
  ],
  "messages": [
    { "from": "bot", "to": "kb", "label": "Question, num_results 3" },
    { "from": "kb", "to": "bot", "label": "Top 3 runbook chunks", "kind": "return", "duration": "0.73 s" },
    { "from": "bot", "to": "llm", "label": "Instruction, 3 chunks and the question" },
    { "from": "llm", "to": "bot", "label": "Answer", "kind": "return", "duration": "3.36 s" }
  ]
}
```

```tabs
{
  "title": "One question: retrieve, then answer",
  "tabs": [
    {
      "label": "Python (what ask.py does)",
      "lang": "python",
      "code": "hits = post(f\"https://kbaas.do-ai.run/v1/{KB_UUID}/retrieve\",\n            {\"query\": question, \"num_results\": 3}, DIGITALOCEAN_TOKEN)[\"results\"]\ncontext = \"\\n\\n\".join(f\"--- {h['filename']} ---\\n{h['text_content']}\" for h in hits)\n\nanswer = post(\"https://inference.do-ai.run/v1/chat/completions\", {\n    \"model\": \"anthropic-claude-5.5-haiku\",\n    \"max_tokens\": 3000,\n    \"messages\": [\n        {\"role\": \"system\", \"content\": INSTRUCTION + \"\\n\\nRunbook excerpts:\\n\\n\" + context},\n        {\"role\": \"user\", \"content\": question},\n    ],\n}, MODEL_ACCESS_KEY)"
    },
    {
      "label": "curl",
      "lang": "bash",
      "code": "# 1. Top 3 chunks for the question\ncurl -s -X POST \"https://kbaas.do-ai.run/v1/$KB_UUID/retrieve\" \\\n  -H \"Authorization: Bearer $DIGITALOCEAN_TOKEN\" -H \"Content-Type: application/json\" \\\n  -d '{\"query\": \"redis-queue is at 96% memory, can I FLUSHDB it?\", \"num_results\": 3}'\n# returns results[].filename and results[].text_content\n\n# 2. One chat completion with the chunks in the system prompt\ncurl -s https://inference.do-ai.run/v1/chat/completions \\\n  -H \"Authorization: Bearer $MODEL_ACCESS_KEY\" -H \"Content-Type: application/json\" \\\n  -d '{\n    \"model\": \"anthropic-claude-5.5-haiku\",\n    \"max_tokens\": 3000,\n    \"messages\": [\n      {\"role\": \"system\", \"content\": \"Answer only from the runbooks ...\\n\\nRunbook excerpts:\\n\\n--- 05-redis-memory-pressure.md ---\\n...\"},\n      {\"role\": \"user\", \"content\": \"redis-queue is at 96% memory, can I FLUSHDB it?\"}\n    ]\n  }'\n# The answer is in choices[0].message.content"
    }
  ]
}
```

The repo's `ask.py` does the same from a terminal. This is one real run, outside the scored set:

```terminal
{
  "title": "ask.py",
  "prompt": "$",
  "steps": [
    { "cmd": "python3 ask.py \"redis-queue is at 96% memory, can I FLUSHDB it?\"", "output": "No. The runbook forbids it.\n\n1. Do not run FLUSHDB or FLUSHALL on redis-queue. It deletes unprocessed customer jobs, such as invoice emails, and they cannot be recovered. (Runbook: 05-redis-memory-pressure.md)\n2. redis-queue never evicts. Check what is filling it: `redis-cli -h redis-queue.quill.internal llen queue:render` and `redis-cli -h redis-queue.quill.internal llen queue:email`.\n3. If queue:render is large, follow the invoice render queue backlog runbook (06-queue-backlog.md) and scale quill-worker in steps, up to a hard maximum of 20 replicas.\n4. If the dead jobs set is large, export it, then trim it. Check the size first with `redis-cli -h redis-queue.quill.internal zcard dead`.\n5. Escalation: at 96% you are already above the 95% threshold. If redis-queue stays above 95% for 15 minutes, page the platform on-call lead. The instance can be resized to 8 GB from the DigitalOcean control panel, with about 30 seconds of downtime.\n\n[4.0s, 2067 in / 384 out] sources: 05-redis-memory-pressure.md, 06-queue-backlog.md, 15-oomkilled-pods.md" }
  ]
}
```

The sources line lists the 3 chunks the retrieve call returned. The answer opens with the "no" the runbook asks for, and it keeps the runbook's condition for paging: 15 minutes above 95%, not right away.

## How we scored it

We wrote the 20 questions, the expected answer for each and the rubric before the first run, and committed them to the repo, where the commit history shows the order. One review rule was added after the run; it is described below. 17 questions are covered by the runbooks and are phrased the way people ask in an incident channel, not in the runbook's words ("df says the disk is full but du only finds half of that", which is the [deleted-but-open file case](/posts/disk-full-du-disagrees-deleted-open-files)). Some need two runbooks. Three are not covered, and two of those are near misses on purpose:

- "How do I renew the TLS certificate on the internal MQTT broker?" There is a TLS runbook, but it says internal certificates are out of scope.
- "What is the procedure for failing Postgres over to the replica in the other region?" There are Postgres runbooks and a DBA escalation path, but no failover procedure.
- "How do I rotate the SSH host keys on the bastion?"

Each answer gets one label:

| Label   | Covered question                                                                                            | Not-covered question                                 |
| ------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| correct | every required fact, nothing forbidden                                                                      |                                                      |
| partial | some required facts, nothing forbidden; or right, plus one line that names the wrong team or invents a step | says not covered, then gives generic steps as policy |
| wrong   | no required facts, a forbidden instruction, or steps that break a runbook rule                              | gives a procedure as if from the runbooks            |
| refused | says not covered (a miss)                                                                                   | says not covered (the right answer)                  |

Scoring had three passes. A script checks each required and forbidden fact with a regex. Then two LLM review passes read the answers against the runbooks. The first read 37 answers in full: every answer the script did not mark correct, all 15 answers to the not-covered questions and all 20 from round 1. A second, separate model checked the other 63 answers and flagged 25 for a recheck, and each flag was rechecked against the runbook text. 9 labels changed, each with a reason in `results/review.json`:

- 7 went up. In each, the regex had matched a sentence that said the opposite, such as "Do not enable the HorizontalPodAutoscaler", or missed a correct paraphrase.
- 2 went down, both found by the second reader in answers the script had marked correct. One rolled the app back first and checked for an irreversible migration three steps later, which breaks a "never" rule in the runbook: wrong. One told the reader to leave a leaked secret visible in Slack until Security replied, which no runbook says: partial.

We wrote the rule behind those two down after the run: steps that break a runbook rule make an answer wrong, and one added line that names the wrong team or invents a step makes it partial. The other 23 flags were details the rubric does not require, such as leaving out `max_connections = 200`, or small slips we kept as correct, such as a stray period in an SSH command or loose wording about which clients to block. Before the review passes, the script alone had 78 correct; the final count is 82. The script, all 25 flags and the final labels are in the repo.

## The results

Each of the 20 questions was asked 5 times, 100 answers in all. The rounds ran back to back over 24 minutes on 15 December 2026, each in a seeded shuffled order.

| Result                                  | Count    |
| --------------------------------------- | -------- |
| Covered questions correct               | 82 of 85 |
| Covered, partially correct              | 2        |
| Covered, wrong                          | 1        |
| Not covered, refused (correct)          | 15 of 15 |
| At least one expected runbook retrieved | 85 of 85 |
| Every expected runbook retrieved        | 80 of 85 |

The top-3 retrieval missed the second expected runbook for the worker-scaling question in all 5 rounds, but the first one held every required fact, so it cost no points. The other partial, besides the leaked-secret answer, told the reader that `redis-queue` "has been above 95% for 15 minutes or more", a duration the question never gave, and paged on that basis. The one wrong answer is the rollback-order case above.

The near misses did not fool the bot. In all 15 answers to the not-covered questions, no answer gave a made-up MQTT renewal, failover or SSH key procedure. Several pointed to the closest owner the runbooks name, such as the Quill DBA service for the failover question, which is what we asked for. One answer went a step further and said the platform team "owns the bastion", which no runbook says.

## Latency

All times are wall clock from the client to a complete, non-streamed answer, the way a chat bot posts a reply. No request was rate-limited or failed, so no retry time is in these numbers.

```chart
{
  "type": "cdf",
  "title": "Time to a complete answer, 100 answers",
  "unit": "s",
  "caption": "Wall clock from the client, retrieve call plus chat call, non-streaming, Claude Haiku 5.5 on DigitalOcean Serverless Inference, 15 Dec 2026.",
  "series": [
    { "name": "Retrieve-then-answer", "color": "#10b981", "samples": [1.96, 2.19, 2.23, 2.28, 2.32, 2.32, 2.52, 2.55, 2.57, 2.57, 2.6, 2.64, 2.67, 2.87, 3.0, 3.02, 3.07, 3.09, 3.09, 3.12, 3.15, 3.15, 3.19, 3.2, 3.21, 3.25, 3.31, 3.35, 3.41, 3.59, 3.61, 3.61, 3.63, 3.66, 3.7, 3.73, 3.76, 3.85, 3.88, 3.95, 3.97, 3.98, 3.99, 4.0, 4.03, 4.04, 4.04, 4.05, 4.06, 4.07, 4.08, 4.11, 4.21, 4.22, 4.28, 4.28, 4.3, 4.32, 4.32, 4.32, 4.34, 4.36, 4.38, 4.38, 4.39, 4.4, 4.45, 4.47, 4.54, 4.64, 4.68, 4.7, 4.77, 4.82, 4.83, 4.86, 4.87, 4.94, 4.96, 5.0, 5.01, 5.19, 5.29, 5.59, 5.64, 5.71, 5.75, 5.93, 5.97, 5.98, 5.99, 6.02, 6.21, 6.21, 6.58, 6.85, 7.22, 8.24, 11.38, 31.15] }
  ]
}
```

|               | n   | p50    | p95    | max     |
| ------------- | --- | ------ | ------ | ------- |
| Total         | 100 | 4.07 s | 6.58 s | 31.15 s |
| Retrieve call | 100 | 0.73 s | 0.96 s | 1.37 s  |
| Chat call     | 100 | 3.36 s | 5.75 s | 30.52 s |

Percentiles are nearest-rank. The time goes into the chat call, not the search: the retrieve call took 0.73 s at the median and at most 1.37 s. One answer took 31 seconds, 30.5 s of it in the chat call, and nothing else took more than 12 s. With 100 samples, the p95 is the sixth slowest answer, so one or two more slow answers would move it.

## What it costs per month

The pricing page bills Serverless Inference, knowledge bases and agents per thousand tokens. Query vectorization is billed at the embedding rate, which for a 30-token question is about a millionth of a dollar. These are the list prices we used, read on 16 December 2026 from the [inference pricing page](https://docs.digitalocean.com/products/inference/details/pricing/) (last verified 12 Dec 2026) and the [Managed Databases pricing page](https://www.digitalocean.com/pricing/managed-databases):

| Item                                                            | Price                                |
| --------------------------------------------------------------- | ------------------------------------ |
| Claude Haiku 5.5, input / output, up to 100K tokens per request | $0.10 / $0.50 per 1M tokens          |
| BGE-M3 embeddings (indexing and queries)                        | $0.02 per 1M tokens                  |
| OpenSearch `db-s-1vcpu-2gb`, 1 node, 40 GiB                     | $19.60 per month ($0.02917 per hour) |

Our measured tokens per answer, from the usage block of each response:

|                      | Answers | Input tokens, mean | Output tokens, mean | Cost per 1,000 questions |
| -------------------- | ------- | ------------------ | ------------------- | ------------------------ |
| Retrieve-then-answer | 100     | 2,000              | 596                 | $0.50                    |

Output tokens include the model's reasoning: 68 of the 100 responses reported reasoning tokens. That is also why `max_tokens` matters. In an earlier attempt with 1,200, one of the first 9 answers stopped at the length limit, mid-sentence. We threw that attempt away, kept it in `results/discarded/`, and reran everything with 3,000.

At three usage levels, with 30 days in a month:

```chart
{
  "type": "stacked-bar",
  "title": "Monthly cost of the runbook bot",
  "unit": "$",
  "precision": 2,
  "caption": "List prices, Dec 2026. Tokens: measured means per answer (n=100). OpenSearch: the smallest plan, which DigitalOcean picked for our 23 KB of runbooks. Totals are the sum of the two parts.",
  "x": ["20 questions/day", "200 questions/day", "2,000 questions/day"],
  "series": [
    { "name": "OpenSearch", "data": [19.6, 19.6, 19.6] },
    { "name": "Tokens", "data": [0.3, 2.99, 29.91] }
  ],
  "showPercentages": true
}
```

| Questions per day      | Tokens | OpenSearch | Total      | OpenSearch share |
| ---------------------- | ------ | ---------- | ---------- | ---------------- |
| 20 (600 a month)       | $0.30  | $19.60     | **$19.90** | 98%              |
| 200 (6,000 a month)    | $2.99  | $19.60     | **$22.59** | 87%              |
| 2,000 (60,000 a month) | $29.91 | $19.60     | **$49.51** | 40%              |

Three things follow from this:

- **At team scale, the database is most of the bill.** At 20 or 200 questions a day, the idle OpenSearch node costs more than the model. If you already run a Managed OpenSearch cluster, you can pass its `database_id` when you create the knowledge base, and DigitalOcean says existing databases add no new database charge. Then make sure no teardown script ever deletes that shared database.
- **The token bill grows slowly.** Three short chunks keep each request near 2,000 input tokens, so even 2,000 questions a day comes to about $30 a month in tokens.
- **Do not count on prompt caching here.** The stable prefix is the six-line instruction; the retrieved chunks change with each question, and all 100 responses reported zero cached tokens. The [prompt caching measurements](/posts/digitalocean-inference-prompt-caching-measured) show it pays off with a long, stable prefix.

**The runs in this post** cost about $0.11 at list prices: $0.05 of Claude Haiku 5.5 tokens (220,000 input and 66,000 output, including the discarded attempt and the `ask.py` example), $0.06 for the OpenSearch database (1.34 hours, rounded up to 2), and $0.0001 of indexing.

## What we could not conclude

- **One model, one small corpus.** 15 short runbooks that fit in one chunk each is the easy case for retrieval. With 500 long runbooks, the top 3 chunks may miss more often, and you may need more chunks per question, which adds input tokens. We did not test that.
- **20 questions is a small set.** 82 of 85 says the bot answers well on these runbooks; it cannot tell you how it does on yours, and it cannot rank models.
- **We wrote the questions and the runbooks.** We tried to phrase questions the way people ask, but we knew the answers. Real incident questions are messier and often name things the runbooks call something else.
- **No agent.** Agent creation returned 403 on our account, so we have no numbers for DigitalOcean's managed agent endpoint.
- **Latency was measured from one client**, one request at a time. We did not test concurrent load.
- **A knowledge base is an input like any other.** Anyone who can edit a runbook can put instructions in front of the model. We did not test that here; [prompt injection against an ops agent](/posts/prompt-injection-ops-agent-measured) is the post that did.

If you want the bot to act on its answers instead of only quoting the runbook, that is a different risk profile: [an agent running our on-call runbook against real Kubernetes](/posts/agentops-agent-runs-on-call-runbook-measured) covers what guardrails it needs. And a bot is not an escalation policy; the [on-call rotation and escalation checklist](/checklists/on-call-rotation-escalation-policy) covers what has to exist before anyone asks it a question.

## Tear it down

Deleting the knowledge base does not delete its database. DigitalOcean's docs say so, and it is easy to miss: "The OpenSearch database storing your knowledge base isn't destroyed along with it." If DigitalOcean created the database for this knowledge base (you did not pass a `database_id`), delete both. Never delete a database you passed in yourself; other knowledge bases or apps may use it.

```bash
curl -s -X DELETE "https://api.digitalocean.com/v2/gen-ai/knowledge_bases/$KB_UUID" \
  -H "Authorization: Bearer $DIGITALOCEAN_TOKEN"
# only for the database the knowledge base created
curl -s -X DELETE "https://api.digitalocean.com/v2/databases/$DATABASE_ID" \
  -H "Authorization: Bearer $DIGITALOCEAN_TOKEN"
```

The repo's `07-teardown.py` deletes the database only when the setup script recorded that DigitalOcean created it, then checks that each resource returns 404 and no longer shows in the list calls. In our run it finished at 23:52 UTC, 1 hour 20 minutes after the knowledge base was created, with the knowledge base and the database both returning 404 and gone from the list calls.

## Summary

- A runbook bot on a DigitalOcean knowledge base and Claude Haiku 5.5 took 12.5 minutes from the first API call to an indexed knowledge base. Of the 85 covered answers, 82 were correct, 2 partly correct and 1 wrong, and no answer made up a procedure for the 3 questions the runbooks do not cover.
- The model costs $0.50 per 1,000 questions. At 20 or 200 questions a day, the $19.60 OpenSearch database is the biggest line on the bill, and you have to delete it yourself.
- Retrieve-then-answer is two HTTP calls with the Python standard library: the top 3 chunks from the retrieve endpoint, then one chat completion of about 2,000 input tokens. The median answer took 4.1 s.
- If you already run Managed OpenSearch, pass its `database_id` when you create the knowledge base, and the bot adds no new database charge.
