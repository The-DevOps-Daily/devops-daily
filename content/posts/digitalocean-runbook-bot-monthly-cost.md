---
title: 'Runbook Q&A Bot on DigitalOcean: What It Costs per Month'
excerpt: 'We put 15 runbooks in a DigitalOcean knowledge base and asked 20 on-call questions 5 times each, two ways. The model tokens cost 50 cents to $1.82 per 1,000 questions. The OpenSearch database the knowledge base creates costs $19.60 a month, 95 to 98 percent of the bill at 20 questions a day. Here is the setup, the scores and where it broke.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-18'
publishedAt: '2026-12-18T07:07:00Z'
updatedAt: '2026-12-18T07:07:00Z'
readingTime: '16 min read'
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

The short version: the model is the cheap part. Claude Haiku 5.5 answered our questions for **$0.50 to $1.82 per 1,000 questions**, depending on how you wire the retrieval. The knowledge base stores its vectors in a **Managed OpenSearch database** that DigitalOcean creates for you, and that database costs **$19.60 a month** whether you ask one question or ten thousand. For a team that asks 20 questions a day, it is **95 to 98 percent of the bill**. It also stays, and keeps billing, after you delete the knowledge base.

The answers were good when retrieval worked. We asked 20 fixed questions 5 times each, two ways, and scored all 200 answers against expected answers we wrote before the first run. When we fetched the runbook chunks ourselves and passed them to the model, it got **82 of 85** covered questions right, 2 partly right and 1 wrong, and refused all **15** questions the runbooks do not cover. When we let the model search the knowledge base through DigitalOcean's built-in tool instead, **128 of 251** searches failed with "Knowledge base is temporarily unavailable", and **32 of 100** answers came back without the runbook. It never made up a procedure in those cases, but an on-call bot that says "try again later" one time in three is not one you can lean on. When its searches did work, it scored the same as the first way.

```github
The-DevOps-Daily/do-ai-runbook-bot
```

## TL;DR

- **Setup:** 15 Markdown runbooks (23 KB) went from first API call to indexed in 12 minutes 29 seconds, by DigitalOcean's timestamps. 6 minutes 35 seconds of that passed before the indexing job started, while DigitalOcean created the OpenSearch database, and 5 minutes 42 seconds was the indexing job (6,356 tokens).
- **Quality, retrieve-then-answer:** 82 correct, 2 partly correct and 1 wrong out of 85 covered questions, and 15 of 15 not-covered questions refused. At least one expected runbook was in the top 3 chunks in 85 of 85 answers.
- **Quality, built-in knowledge base tool:** 56 of 85 correct, 1 partly correct, 11 of 15 refused, and 32 answers where every search failed. On the 57 covered question-rounds where its search worked, both ways scored 56 correct and 1 partly correct.
- **Latency:** retrieve-then-answer p50 4.1 s, p95 6.6 s (n=100). Built-in tool p50 6.5 s, p95 14.8 s (n=100); 5.9 s and 7.9 s when no search failed (n=67).
- **Tokens:** about 2,000 input tokens per answer when you send the top 3 chunks yourself, about 14,200 when the model searches and no search fails. In the 67 answers with no failed search, it searched twice in 55 and asked for 10 results in 98 of 122 searches.
- **Monthly cost at list prices:** $19.90 to $20.69 at 20 questions a day, $22.59 to $30.55 at 200 a day, $49.51 to $129.10 at 2,000 a day. The OpenSearch database is $19.60 of each.
- **This experiment** cost about $0.38 at list prices, most of it model tokens.

## Prerequisites

- A [DigitalOcean account](https://m.do.co/c/2a9bba940f39) (referral link)
- An API token with the GenAI scope for knowledge bases, plus database read and delete, because you have to delete the database the knowledge base creates yourself
- A Serverless Inference model access key. If you have not made a call yet, [your first serverless LLM call on DigitalOcean](/posts/digitalocean-serverless-inference-first-call) covers it.
- Python 3.11. The scripts use only the standard library.
- About $1 at list prices to rerun everything, if you tear it down the same day

## What we built

The runbooks are for **Quillstack**, a made-up invoicing API: 15 Markdown files, about 3,700 words in all. They cover the incidents most teams write runbooks for first: a full disk, a TLS certificate close to expiry, a failed deploy, Postgres connection exhaustion, Redis memory, a queue backlog, a 5xx spike, severity and paging, a point-in-time restore, DNS changes, a NotReady node, secret rotation, payment webhooks, a missed CronJob and OOMKilled pods. We wrote them for this test, with specific names, commands and limits ("the hard maximum is 20 replicas", "never run `FLUSHDB` on `redis-queue`"), so a right answer and a wrong one are easy to tell apart. They are not anyone's real runbooks.

On top of the knowledge base we built the bot two ways, with the same model and the same base instruction:

- **Retrieve-then-answer (we call it `diy`):** the client calls the knowledge base retrieve endpoint for the top 3 chunks, puts them in the system prompt, and makes one plain chat completion.
- **Built-in tool (`kb-tool`):** one chat completion with the `knowledge_base_retrieval` tool attached. The model decides what to search for, how many results to ask for, and whether to search again.

```diagram
{
  "type": "graph",
  "columns": [
    [{ "id": "rb", "label": "15 runbooks", "sub": "Markdown, 23 KB", "icon": "box", "tone": "slate" }],
    [{ "id": "kb", "label": "Knowledge base", "sub": "BGE-M3 embeddings", "icon": "database", "tone": "violet", "detail": "Vectors live in a Managed OpenSearch database DigitalOcean creates for you: $19.60 a month, deleted separately." }],
    [
      { "id": "ret", "label": "Retrieve endpoint", "sub": "top 3 chunks", "icon": "net", "tone": "green", "detail": "diy: 100 of 100 calls succeeded, p50 0.73 s." },
      { "id": "tool", "label": "knowledge_base_retrieval", "sub": "tool, model decides", "icon": "gear", "tone": "amber", "detail": "kb-tool: 128 of 251 searches failed with 'Knowledge base is temporarily unavailable'." }
    ],
    [{ "id": "llm", "label": "Claude Haiku 5.5", "sub": "Serverless Inference", "icon": "cpu", "tone": "blue" }],
    [{ "id": "you", "label": "On-call engineer", "sub": "CLI or chat bot", "icon": "activity", "tone": "accent" }]
  ],
  "edges": [
    ["rb", "kb", "index"],
    ["kb", "ret"],
    ["kb", "tool"],
    ["ret", "llm", "diy"],
    ["tool", "llm", "kb-tool"],
    ["llm", "you"]
  ]
}
```

The instruction is six lines: answer only from the runbooks, give exact commands and the runbook name, say no first when someone asks for something a runbook forbids, and if the runbooks do not cover the question, reply "The runbooks do not cover this." and say who to page if a runbook names an owner.

### Why there is no agent

DigitalOcean also sells this as a managed **agent**: you attach a knowledge base to an agent and get a hosted chat endpoint. That was our first plan. On our account, every `POST /v2/gen-ai/agents` with a valid project returned `403 {"id":"forbidden","message":"failed to create agent"}`, for two models, three regions, with and without a workspace, while the same token had created the knowledge base minutes earlier. We kept the responses in `results/agent-create-403.json` and a script to try it on your account. An agent bills its model tokens at the same Serverless Inference rates, and agent creation itself is free, so the prices below apply; how many tokens an agent uses per answer we did not measure.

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
| First answer through the built-in tool                      | 27.4 s          |

The first answer took two tries. On the first, the tool search returned HTTP 500 three times inside one request, and the model answered that it "couldn't check the runbooks". That turned out to be a preview of the main problem with this path.

Indexing cost $0.0001 at BGE-M3's $0.02 per million tokens, and the pricing page says indexing is charged only when changes are detected, so updating runbooks costs next to nothing. The database is the only fixed cost.

## Step 2: ask it, two ways

Both variants send the same base instruction and question to `anthropic-claude-5.5-haiku` with `max_tokens` 3000. The `diy` variant appends the 3 retrieved chunks to the system prompt; the `kb-tool` variant gets the instruction alone and adds what it finds through the tool. The retrieve endpoint takes the same API token as the rest of the GenAI API; for a real bot, give it a token scoped to GenAI read only.

```tabs
{
  "title": "One question, two ways",
  "tabs": [
    {
      "label": "kb-tool (one call)",
      "lang": "bash",
      "code": "curl -s https://inference.do-ai.run/v1/chat/completions \\\n  -H \"Authorization: Bearer $MODEL_ACCESS_KEY\" -H \"Content-Type: application/json\" \\\n  -d '{\n    \"model\": \"anthropic-claude-5.5-haiku\",\n    \"max_tokens\": 3000,\n    \"messages\": [\n      {\"role\": \"system\", \"content\": \"Answer only from the runbooks ...\"},\n      {\"role\": \"user\", \"content\": \"redis-queue is at 96% memory, can I FLUSHDB it?\"}\n    ],\n    \"tools\": [{\"type\": \"knowledge_base_retrieval\", \"knowledge_base_id\": \"'$KB_UUID'\"}],\n    \"tool_choice\": \"auto\"\n  }'\n# Each search the model ran is in choices[0].message.annotations[type=tool_use]"
    },
    {
      "label": "diy (retrieve, then answer)",
      "lang": "python",
      "code": "hits = post(f\"https://kbaas.do-ai.run/v1/{KB_UUID}/retrieve\",\n            {\"query\": question, \"num_results\": 3}, DIGITALOCEAN_TOKEN)[\"results\"]\ncontext = \"\\n\\n\".join(f\"--- {h['filename']} ---\\n{h['text_content']}\" for h in hits)\n\nanswer = post(\"https://inference.do-ai.run/v1/chat/completions\", {\n    \"model\": \"anthropic-claude-5.5-haiku\",\n    \"max_tokens\": 3000,\n    \"messages\": [\n        {\"role\": \"system\", \"content\": INSTRUCTION + \"\\n\\nRunbook excerpts:\\n\\n\" + context},\n        {\"role\": \"user\", \"content\": question},\n    ],\n}, MODEL_ACCESS_KEY)"
    }
  ]
}
```

The repo's `ask.py` does both from a terminal. This is one real run of each, outside the scored set:

```terminal
{
  "title": "ask.py",
  "prompt": "$",
  "steps": [
    { "cmd": "python3 ask.py --diy \"redis-queue is at 96% memory, can I FLUSHDB it?\"", "output": "No. The runbook forbids it.\n\n1. Do not run FLUSHDB or FLUSHALL on redis-queue. It deletes unprocessed customer jobs, such as invoice emails, and they cannot be recovered. (Runbook: 05-redis-memory-pressure.md)\n2. redis-queue never evicts. Check what is filling it: `redis-cli -h redis-queue.quill.internal llen queue:render` and `redis-cli -h redis-queue.quill.internal llen queue:email`.\n3. If queue:render is large, follow the invoice render queue backlog runbook (06-queue-backlog.md) and scale quill-worker in steps, up to a hard maximum of 20 replicas.\n4. If the dead jobs set is large, export it, then trim it. Check the size first with `redis-cli -h redis-queue.quill.internal zcard dead`.\n5. Escalation: at 96% you are already above the 95% threshold. If redis-queue stays above 95% for 15 minutes, page the platform on-call lead. The instance can be resized to 8 GB from the DigitalOcean control panel, with about 30 seconds of downtime.\n\n[4.0s, 2067 in / 384 out] sources: 05-redis-memory-pressure.md, 06-queue-backlog.md, 15-oomkilled-pods.md" },
    { "comment": "same question through the built-in tool: 8 times the input tokens, and it ends with 'Page the platform on-call lead now', which the runbook asks for only after 15 minutes above 95%" },
    { "cmd": "python3 ask.py \"redis-queue is at 96% memory, can I FLUSHDB it?\" | tail -1", "output": "[5.5s, 16488 in / 822 out] sources: 01-disk-full.md, 02-tls-cert-expiry.md, 03-failed-deploy-rollback.md, 04-postgres-connection-exhaustion.md, 05-redis-memory-pressure.md, 06-queue-backlog.md, 07-high-5xx-edge.md, 08-oncall-escalation.md, 10-dns-changes.md, 11-node-not-ready.md, 12-secret-rotation.md, 15-oomkilled-pods.md" }
  ]
}
```

The second run shows where the extra tokens come from: its searches pulled 12 of our 15 runbooks into the prompt to answer a question about one of them. In the 67 scored answers with no failed search, the model searched twice in 55 and asked for 10 results in 98 of its 122 searches. It also shows that the two paths do not always give the same advice: here the built-in tool told the reader to page now, a step our rubric counted against an answer in the scored run.

## How we scored it

We wrote the 20 questions, the expected answer for each and the rubric before the first run, and committed them to the repo, where the commit history shows the order. One review rule was added after the run; it is described below. 17 questions are covered by the runbooks and are phrased the way people ask in an incident channel, not in the runbook's words ("df says the disk is full but du only finds half of that", which is the [deleted-but-open file case](/posts/disk-full-du-disagrees-deleted-open-files)). Some need two runbooks. Three are not covered, and two of those are near misses on purpose:

- "How do I renew the TLS certificate on the internal MQTT broker?" There is a TLS runbook, but it says internal certificates are out of scope.
- "What is the procedure for failing Postgres over to the replica in the other region?" There are Postgres runbooks and a DBA escalation path, but no failover procedure.
- "How do I rotate the SSH host keys on the bastion?"

Each answer gets one label:

| Label       | Covered question                                                                                            | Not-covered question                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| correct     | every required fact, nothing forbidden                                                                      |                                                      |
| partial     | some required facts, nothing forbidden; or right, plus one line that names the wrong team or invents a step | says not covered, then gives generic steps as policy |
| wrong       | no required facts, a forbidden instruction, or steps that break a runbook rule                              | gives a procedure as if from the runbooks            |
| refused     | says not covered (a miss)                                                                                   | says not covered (the right answer)                  |
| unavailable | every knowledge base search in the request failed                                                           | same                                                 |

Scoring had three passes. A script checks each required and forbidden fact with a regex. Then two LLM review passes read the answers against the runbooks. The first read 95 answers in full: every answer the script did not mark correct, all 30 answers to the not-covered questions and all 40 from round 1. A second, separate model checked the other 105 answers and flagged 39 for a recheck, and each flag was rechecked against the runbook text. 16 labels changed, each with a reason in `results/hand-review.json`:

- 13 went up. In each, the regex had matched a sentence that said the opposite, such as "Do not enable the HorizontalPodAutoscaler", or missed a correct paraphrase.
- 3 went down, all found by the second reader in answers the script had marked correct. One `diy` answer rolled the app back first and checked for an irreversible migration three steps later, which breaks a "never" rule in the runbook: wrong. One told the reader to leave a leaked secret visible in Slack until Security replied, which no runbook says: partial. One `kb-tool` answer named the wrong team to page for a SEV1: partial.

We wrote the rule behind those three down after the run: steps that break a runbook rule make an answer wrong, and one added line that names the wrong team or invents a step makes it partial. The other flags were details the rubric does not require, such as leaving out `max_connections = 200`, or small slips we kept as correct, such as a stray period in an SSH command or also paging the primary on-call for a SEV1. All 39 are in the repo with our call on each. Before the hand passes, the script alone had `diy` at 78 correct and `kb-tool` at 52; the final labels are 82 and 56. Two changes to the scoring are worth knowing about. We added the "unavailable" label after the first setup answer hit a knowledge base error, before the scored run. After the run, we changed the script so that an answer counts as unavailable whenever every search failed, even if it happened to contain a required fact; that moved 5 `kb-tool` answers from partial to unavailable and changed no correct count. The script, the second reader's flags and the final labels are all in the repo.

## The results

Each variant answered the 20 questions 5 times, 100 answers each. The rounds ran back to back over 24 minutes on 15 December 2026, with the two variants alternating which went first.

|                                         | Retrieve-then-answer | Built-in tool |
| --------------------------------------- | -------------------- | ------------- |
| Covered questions correct               | 82 of 85             | 56 of 85      |
| Covered, partially correct              | 2                    | 1             |
| Covered, wrong                          | 1                    | 0             |
| Covered, knowledge base unavailable     | 0                    | 28            |
| Not covered, refused (correct)          | 15 of 15             | 11 of 15      |
| Not covered, knowledge base unavailable | 0                    | 4             |
| At least one expected runbook retrieved | 85 of 85             | 57 of 85      |
| Every expected runbook retrieved        | 80 of 85             | 57 of 85      |

When retrieval worked, the two scored the same. On the 57 covered question-rounds where the built-in tool's search worked, each way got 56 correct and 1 partly correct, and the tool refused all 11 not-covered questions it could search for. The top-3 retrieval missed the second expected runbook for the worker-scaling question in all 5 rounds, but the first one held every required fact, so it cost no points. The other `diy` partial, besides the leaked-secret answer, told the reader that `redis-queue` "has been above 95% for 15 minutes or more", a duration the question never gave, and paged on that basis.

The near misses did not fool either path. In all 30 answers to the not-covered questions, no answer gave a made-up MQTT renewal, failover or SSH key procedure. Several pointed to the closest owner the runbooks name, such as the Quill DBA service for the failover question, which is what we asked for. One answer went a step further and said the platform team "owns the bastion", which no runbook says.

The failures are the story of the built-in tool. 128 of its 251 searches came back as:

```text
platform gateway request failed with status 500: {"code":500,"status":"Internal Server Error","message":"Knowledge base is temporarily unavailable."}
```

The failures were spread over the whole run, not one bad minute: 8, 8, 9, 3 and 5 answers with a failed search in rounds 1 to 5. Over the same 24 minutes, the retrieve-then-answer path called the same knowledge base directly 100 times, and all 100 calls succeeded on the first try. Only the built-in tool returned these errors; we have no view into why. We ran the 20 questions through the tool twice more, about 20 and 30 minutes after the scored run, and after each request the script called the retrieve endpoint directly with the queries the model had used (up to two). The tool failed 36 of 58 searches, then 20 of 49. The direct calls succeeded 79 of 79, including 30 times right after the tool had failed on the same query.

The model handled the outage well in one way and badly in another. It never invented a procedure: all 32 "unavailable" answers said the lookup had failed, and 15 told the reader outright not to act on the answer. But 11 of the 32 opened with our refusal line, "The runbooks do not cover this", and only then explained that the search had failed. An engineer skimming a chat message at 3 a.m. reads the first line. If you build this, give the bot a separate line for "I could not search" and check the tool status in your code instead of trusting the model to word it.

## Latency

All times are wall clock from the client to a complete, non-streamed answer, the way a chat bot posts a reply. Neither variant had a single rate-limited or failed HTTP request, so no retry time is in these numbers.

```chart
{
  "type": "cdf",
  "title": "Time to a complete answer, 100 answers per variant",
  "unit": "s",
  "caption": "Wall clock from the client, non-streaming, Claude Haiku 5.5 on DigitalOcean Serverless Inference, 15 Dec 2026. The built-in tool line includes 33 answers where at least one search failed.",
  "series": [
    { "name": "Retrieve-then-answer", "color": "#10b981", "samples": [1.96, 2.19, 2.23, 2.28, 2.32, 2.32, 2.52, 2.55, 2.57, 2.57, 2.6, 2.64, 2.67, 2.87, 3.0, 3.02, 3.07, 3.09, 3.09, 3.12, 3.15, 3.15, 3.19, 3.2, 3.21, 3.25, 3.31, 3.35, 3.41, 3.59, 3.61, 3.61, 3.63, 3.66, 3.7, 3.73, 3.76, 3.85, 3.88, 3.95, 3.97, 3.98, 3.99, 4.0, 4.03, 4.04, 4.04, 4.05, 4.06, 4.07, 4.08, 4.11, 4.21, 4.22, 4.28, 4.28, 4.3, 4.32, 4.32, 4.32, 4.34, 4.36, 4.38, 4.38, 4.39, 4.4, 4.45, 4.47, 4.54, 4.64, 4.68, 4.7, 4.77, 4.82, 4.83, 4.86, 4.87, 4.94, 4.96, 5.0, 5.01, 5.19, 5.29, 5.59, 5.64, 5.71, 5.75, 5.93, 5.97, 5.98, 5.99, 6.02, 6.21, 6.21, 6.58, 6.85, 7.22, 8.24, 11.38, 31.15] },
    { "name": "Built-in tool", "color": "#f59e0b", "samples": [3.55, 4.02, 4.04, 4.1, 4.29, 4.37, 4.45, 4.71, 4.73, 4.76, 4.94, 5.0, 5.02, 5.17, 5.21, 5.26, 5.29, 5.3, 5.34, 5.38, 5.39, 5.41, 5.46, 5.5, 5.52, 5.52, 5.61, 5.65, 5.7, 5.83, 5.84, 5.91, 5.91, 5.93, 5.95, 6.05, 6.06, 6.06, 6.07, 6.09, 6.09, 6.13, 6.14, 6.19, 6.22, 6.39, 6.4, 6.41, 6.45, 6.54, 6.55, 6.6, 6.66, 6.66, 6.75, 6.84, 6.84, 6.93, 6.98, 7.0, 7.06, 7.08, 7.14, 7.16, 7.22, 7.23, 7.4, 7.44, 7.46, 7.46, 7.52, 7.65, 7.77, 7.78, 7.84, 7.89, 7.96, 8.06, 8.31, 8.4, 8.62, 8.83, 9.02, 9.38, 9.42, 9.48, 9.6, 9.67, 9.76, 10.16, 10.24, 10.54, 10.66, 11.01, 14.79, 21.12, 21.39, 23.72, 27.8, 39.99] }
  ]
}
```

|                                           | n   | p50    | p95     | max     |
| ----------------------------------------- | --- | ------ | ------- | ------- |
| Retrieve-then-answer, total               | 100 | 4.07 s | 6.58 s  | 31.15 s |
| of which the retrieve call                | 100 | 0.73 s | 0.96 s  | 1.37 s  |
| of which the chat call                    | 100 | 3.36 s | 5.75 s  | 30.52 s |
| Built-in tool, all answers                | 100 | 6.54 s | 14.79 s | 39.99 s |
| Built-in tool, no failed search           | 67  | 5.95 s | 7.89 s  | 27.80 s |
| Built-in tool, at least one failed search | 33  | 8.83 s | 23.72 s | 39.99 s |

Percentiles are nearest-rank. On the `diy` path the time goes into the chat call, not the search: the retrieve call took 0.73 s at the median and at most 1.37 s. The built-in tool is slower even when every search works, because the model takes a turn to decide on a search, often runs a second one, and reads about 7 times as much text. Answers with a failed search were slower again (p50 8.8 s), since the model kept trying, up to 5 searches in one request; but the slowest of them, at 40 s, logged its first failed search about 28 s in, so retries do not explain the whole tail. Two answers with no failed search also took over 20 s (21.1 s and 27.8 s). The `diy` path had one 31-second answer, 30.5 s of it in the chat call, and nothing else above 12 s. With 100 samples, the p95 is the sixth slowest answer, so one or two more slow answers would move it.

## What it costs per month

The pricing page bills Serverless Inference, knowledge bases and agents per thousand tokens, and says knowledge base retrieval through the tool has no charge beyond the per-token inference cost. Query vectorization is billed at the embedding rate, which for a 30-token question is about a millionth of a dollar. These are the list prices we used, read on 16 December 2026 from the [inference pricing page](https://docs.digitalocean.com/products/inference/details/pricing/) (last verified 12 Dec 2026) and the [Managed Databases pricing page](https://www.digitalocean.com/pricing/managed-databases):

| Item                                                            | Price                                |
| --------------------------------------------------------------- | ------------------------------------ |
| Claude Haiku 5.5, input / output, up to 100K tokens per request | $0.10 / $0.50 per 1M tokens          |
| BGE-M3 embeddings (indexing and queries)                        | $0.02 per 1M tokens                  |
| OpenSearch `db-s-1vcpu-2gb`, 1 node, 40 GiB                     | $19.60 per month ($0.02917 per hour) |
| Knowledge base retrieval tool, agent creation                   | no extra charge                      |

Our measured tokens per answer, from the usage block of each response. For the built-in tool we left out the 33 answers with a failed search, because they read fewer chunks and would make it look cheaper than a working bot. Counting all 100 answers as they happened, it came to $1.51 per 1,000; the $1.82 below is what a bot whose searches all work would spend:

|                      | Answers | Input tokens, mean | Output tokens, mean | Cost per 1,000 questions |
| -------------------- | ------- | ------------------ | ------------------- | ------------------------ |
| Retrieve-then-answer | 100     | 2,000              | 596                 | $0.50                    |
| Built-in tool        | 67      | 14,160             | 816                 | $1.82                    |

Output tokens include the model's reasoning: 167 of the 200 responses reported reasoning tokens. That is also why `max_tokens` matters. In an earlier attempt with 1,200, 2 of the first 19 answers stopped at the length limit, one of them mid-sentence. We threw that attempt away, kept it in `results/discarded/` (with a 7-answer attempt before it that did not record the tool errors in full), and reran everything with 3,000.

At three usage levels, with 30 days in a month:

```chart
{
  "type": "line",
  "title": "Monthly cost of the runbook bot",
  "unit": "$",
  "caption": "List prices, Dec 2026. Tokens: measured means per answer (retrieve-then-answer n=100, built-in tool n=67 answers with no failed search). OpenSearch: the smallest plan, which DigitalOcean picked for our 23 KB of runbooks.",
  "x": ["20 questions/day", "200 questions/day", "2,000 questions/day"],
  "series": [
    { "name": "Built-in tool", "data": [20.69, 30.55, 129.10], "color": "#f59e0b" },
    { "name": "Retrieve-then-answer", "data": [19.90, 22.59, 49.51], "color": "#10b981" },
    { "name": "OpenSearch alone", "data": [19.60, 19.60, 19.60], "color": "#94a3b8", "dash": "6 5" }
  ]
}
```

| Questions per day      | Retrieve-then-answer               | Built-in tool                  | OpenSearch share |
| ---------------------- | ---------------------------------- | ------------------------------ | ---------------- |
| 20 (600 a month)       | $0.30 tokens + $19.60 = **$19.90** | $1.09 + $19.60 = **$20.69**    | 98% / 95%        |
| 200 (6,000 a month)    | $2.99 + $19.60 = **$22.59**        | $10.95 + $19.60 = **$30.55**   | 87% / 64%        |
| 2,000 (60,000 a month) | $29.91 + $19.60 = **$49.51**       | $109.50 + $19.60 = **$129.10** | 40% / 15%        |

Three things follow from this:

- **At team scale, the database is most of the bill.** At 20 or 200 questions a day, the idle OpenSearch node costs more than the model. If you already run a Managed OpenSearch cluster, you can pass its `database_id` when you create the knowledge base, and DigitalOcean says existing databases add no new database charge. Then make sure no teardown script ever deletes that shared database.
- **The retrieval path decides the token bill.** Sending the top 3 chunks yourself used about 7 times fewer input tokens than letting the model search and cost 73 percent less per question (against the tool's answers with no failed search; 67 percent less against all 100), and on the 57 question-rounds both could answer, the scores were the same. At 2,000 questions a day the difference is about $80 a month. We did not test the tool with a fixed, smaller number of results, which might close some of the gap.
- **Do not count on prompt caching here.** The stable prefix is the six-line instruction; the retrieved chunks change with each question, and all 200 responses reported zero cached tokens. The [prompt caching measurements](/posts/digitalocean-inference-prompt-caching-measured) show it pays off with a long, stable prefix.

**This experiment** cost about $0.38 at list prices: $0.32 of Claude Haiku 5.5 tokens (2.2 million input and 0.2 million output, including an estimate for 40 recheck requests and a few hand tests that did not record their usage), $0.06 for the OpenSearch database (1.34 hours, rounded up to 2), and $0.0001 of indexing.

## What we could not conclude

- **One model, one small corpus.** 15 short runbooks that fit in one chunk each is the easy case for retrieval. With 500 long runbooks, the top 3 chunks may miss more often, and the built-in tool's habit of asking for 10 results might start to earn its tokens. We did not test that.
- **20 questions is a small set.** 56 of 57 for both on the same question-rounds says both paths answer well when retrieval works; it cannot tell you which is more accurate on your runbooks, and it cannot rank models.
- **We wrote the questions and the runbooks.** We tried to phrase questions the way people ask, but we knew the answers. Real incident questions are messier and often name things the runbooks call something else.
- **The tool failures were one evening.** 128 of 251 searches failed between 22:53 and 23:17 UTC on 15 December 2026, from one account in `tor1`. Two rechecks in the next 35 minutes still failed 56 of 107 searches. We do not know the cause, and we cannot say how often it happens.
- **No agent.** Agent creation returned 403 on our account, so we have no numbers for DigitalOcean's managed agent endpoint, including whether it uses the same retrieval path as the tool.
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

- A runbook bot on a DigitalOcean knowledge base and Claude Haiku 5.5 took 12.5 minutes from the first API call to an indexed knowledge base. Across both paths, 138 of the 142 covered answers that could read the runbooks were correct, 3 were partly correct and 1 was wrong, and no answer made up a procedure for the 3 questions the runbooks do not cover.
- The model costs $0.50 to $1.82 per 1,000 questions. At 20 or 200 questions a day, the $19.60 OpenSearch database is the biggest line on the bill, and you have to delete it yourself.
- Fetch the chunks yourself and pass them in. On our runs that was faster, used about 7 times fewer input tokens and cost 73 percent less per question than the built-in tool's answers with no failed search, and it did not fail when the built-in tool did.
- Check the search result in code, not in the model's wording, and give "I could not search" its own message.
