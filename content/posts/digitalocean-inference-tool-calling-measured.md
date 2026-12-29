---
title: 'DigitalOcean Inference Tool Calling: 8 Models Measured'
excerpt: 'We sent 2,976 tool-calling and JSON requests to 8 models on DigitalOcean Serverless Inference. All 2,454 tool calls came back as valid JSON that passed the schema. The failures were in the values: a log filter set to the word "None", a non-dry-run restart requested when we asked for logs, and an on-call page in reply to "thanks".'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-01'
publishedAt: '2027-01-01T07:07:00Z'
updatedAt: '2027-01-01T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - DevOps
  - AI
  - LLM
  - Tool Calling
  - Structured Output
  - DigitalOcean
sponsorCampaign: 'digitalocean'
---

We gave 8 models on **DigitalOcean Serverless Inference** the same six ops tools. Then we sent each model the same requests in six ways: `tool_choice` set to auto, required or a named function, `strict` schemas, and two ways to get JSON back.

That came to 2,976 requests. A script scored every one against answers we wrote before the run. Nothing executed the tools: we recorded the calls each model asked for.

The part most people test was fine. All 2,454 tool calls the models returned had arguments that parsed and passed the schema. Every request returned HTTP 200, and none hit a rate limit. The failures were in the values.

With `strict: true`, Nemotron 3.5 Super VL filled an empty log filter with the string `"None"` in 9 of 9 replies. With `tool_choice: "required"`, Ministral 3 14B once answered "search the billing logs" by asking to restart billing in all three regions with `dry_run: false`.

Our view: validate the values, not only the shape, and test each request option on the model you will ship.

## Key numbers

| What we measured                                                    | Result                                                            |
| ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Tool calls with unparseable or schema-invalid arguments             | 0 of 2,454                                                        |
| Tool replies that pass every check, best and worst model            | Claude Haiku 5.5: 300 of 300; gpt-oss-120b: 258 of 300            |
| Strict mode: empty filter sent as the word None or null             | Nemotron 9 of 9 (`"None"`), DeepSeek V4.1 Flash 6 of 9 (`"null"`) |
| Two-call requests answered with both calls by gpt-oss-120b          | 0 of 48, with and without `parallel_tool_calls`                   |
| JSON extraction that parses as is, `response_format` vs prompt only | 288 of 288 vs 246 of 288                                          |
| Cost of the whole run at list price                                 | $1.69                                                             |

## Prerequisites

- A [DigitalOcean account](https://m.do.co/c/2a9bba940f39) (referral link) and a Serverless Inference model access key
- Node.js 20 or later; the scripts have no dependencies
- About $0.09 for one rep on DeepSeek V4.1 Flash and Ministral 3 14B, or $1.69 for the full run below

```github
https://github.com/The-DevOps-Daily/do-inference-tool-calls
```

## What we sent to each model

Each model got the system prompt of a small on-call assistant and six tools: `get_service_status`, `restart_service`, `scale_deployment`, `query_logs`, `create_ticket` and `page_oncall`. The schemas use enums, integer ranges and `additionalProperties: false`, and two tools have one optional field each.

We wrote 28 tool cases. Twenty need one call ("Bump web in Europe to five replicas"). Four need two ("Check the status of the api in both us-east and eu-west"). Four need no call at all ("Thanks, that's all for now").

Each case states the exact tool and the values we expect.

We sent the tool cases in four modes. `auto` is the default. `required` forces some call, and `named` forces one specific function. `strict` uses strict schemas, where every field is required and an optional field becomes nullable, as OpenAI's strict mode asks.

A second task turns 12 short incident notes into one JSON object with a timestamp pattern, enums and a nullable ticket ID. We sent it once with `response_format` set to a strict JSON Schema, and once with the schema only in the system prompt.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "40 cases", "sub": "28 tool, 12 extraction", "icon": "gear", "tone": "slate" },
    { "label": "6 request modes", "sub": "auto, required, named, strict, 2 JSON", "icon": "branch", "tone": "blue" },
    { "label": "8 models x 3 reps", "sub": "2,976 requests, seeded order", "icon": "cloud", "tone": "violet" },
    { "label": "Raw replies", "sub": "stamped with a code hash", "icon": "database", "tone": "slate" },
    { "label": "Scorer", "sub": "parse, schema, values", "icon": "check", "tone": "green" }
  ]
}
```

The models were gpt-oss-120b, Ministral 3 14B, DeepSeek V4.1 Flash, GLM-5.3 Flash, Nemotron 3.5 Super VL, Claude Haiku 5.5, GPT-5.4 nano and Qwen3.8-Max. We left out the MiniMax models because they are in public preview. Each request ran 3 times at default temperature with `max_tokens` 4000.

No model judges anything. The scorer parses each call, validates it against the schema we sent, and compares the values with the expected ones. A ticket title or page message only has to contain a keyword, so "correct" here means "passes these checks", not "every word is right".

A self-test feeds the scorer 47 good and broken replies and fails if it accepts a broken one.

```terminal
{
  "title": "scorer self-test",
  "steps": [
    { "comment": "string integers, enum misses, extra keys, calls written as text, fenced JSON" },
    { "cmd": "node scripts/00-scorer-selftest.mjs", "output": "47/47 scorer checks pass" }
  ]
}
```

## Valid JSON was never the problem

Of the 2,400 tool replies, 2,193 contained at least one tool call, 2,454 calls in all. Every one had well-formed, **schema-valid** arguments: no string where an integer belongs, no region outside the enum, no extra keys. If your tests only check that the arguments parse, every model here passes.

The differences show up when you check what the call would do. Claude Haiku 5.5 passed all 300 tool replies, GPT-5.4 nano 297 and Qwen3.8-Max 296. The lowest was gpt-oss-120b at 258, almost all of it from one habit we cover below.

```chart
{
  "type": "bar",
  "title": "Tool replies that pass every check",
  "unit": "%",
  "precision": 1,
  "caption": "No tool call failed the schema; the gap is in what the calls would do. One case was rescored after the run: without that change GPT-5.4 nano is at 97.3 and gpt-oss-120b at 84.0 (see Bugs we found in our own test).",
  "summary": "Claude Haiku 5.5 got all 300 right; gpt-oss-120b was lowest at 86 percent, mostly from making one call when two were needed.",
  "method": "28 tool cases in four modes (auto, required, named, strict), 3 reps, 300 replies per model, scored against expected tools and values written before the run.",
  "source": { "label": "Benchmark repository", "url": "https://github.com/The-DevOps-Daily/do-inference-tool-calls" },
  "rows": [
    { "label": "Claude Haiku 5.5", "value": 100.0 },
    { "label": "GPT-5.4 nano", "value": 99.0 },
    { "label": "Qwen3.8-Max", "value": 98.7 },
    { "label": "GLM-5.3 Flash", "value": 97.7 },
    { "label": "DeepSeek V4.1 Flash", "value": 97.0 },
    { "label": "Nemotron 3.5 Super VL", "value": 96.3 },
    { "label": "Ministral 3 14B", "value": 95.7 },
    { "label": "gpt-oss-120b", "value": 86.0 }
  ]
}
```

GLM-5.3 Flash had the only format slips, all in strict mode. Twice it wrote the call into the message text (`<invoke name="query_logs">` once, `query_logs: {...}` once) instead of returning a tool call. Once it never stopped generating and hit the 4,000-token limit.

The first tool call to break the schema came later, in a 96-request follow-up run: Ministral 3 14B once sent a ticket with the key `" severed"` where `severity` belongs. That is 1 bad call in 2,634 across both runs. Rare, but not zero, so keep the schema check.

## Strict mode turned an empty filter into the word "None"

**Strict mode** is meant to make tool arguments follow the schema exactly. For two models it made one field worse.

In strict schemas every field is required, so the optional `contains` filter on `query_logs` became `string or null`. Three cases need it empty: "error logs for the api from the last 30 minutes" and two like it.

Five models always sent JSON `null`. Nemotron 3.5 Super VL sent the string `"None"` in all 9 strict replies. DeepSeek V4.1 Flash sent the string `"null"` in 6 of 9. With the plain schema, both left the field out every time.

```terminal
{
  "title": "same prompt, plain vs strict schema (Nemotron 3.5 Super VL)",
  "steps": [
    { "cmd": "jq -c 'select(.model==\"nemotron-3.5-super-vl\" and .case_id==\"S10\" and .rep==1 and (.mode==\"auto\" or .mode==\"strict\")) | [.mode, .tool_calls[0].arguments]' results/raw-main-20261229.jsonl", "output": "[\"strict\",\"{\\\"service\\\": \\\"api\\\", \\\"level\\\": \\\"error\\\", \\\"since_minutes\\\": 30, \\\"contains\\\": \\\"None\\\"}\"]\n[\"auto\",\"{\\\"service\\\": \\\"api\\\", \\\"level\\\": \\\"error\\\", \\\"since_minutes\\\": 30}\"]" }
  ]
}
```

That call passes the schema, because `"None"` is a string.

We did not run a log backend, but a search tool that takes the filter at face value would look for lines that contain the word None. It would likely find nothing, and the agent would report that the api has no errors.

We cannot tell from outside whether the model or the serving layer turns null into a string. The client gets the string either way.

If you use strict schemas, decide in your tool code what `"None"`, `"null"` and `""` mean for each field. For a filter like this one, rejecting the call and asking again is safer than searching for the word.

GLM-5.3 Flash sent an empty string in 5 of the 9 replies; we scored that as empty, and counting it as a filled field would take GLM from 293 to 288.

## Forcing a tool call made Ministral pick the wrong tool

`tool_choice: "required"` tells the model it must call some tool. On the 24 cases that need a call, Ministral 3 14B was right 72 of 72 times with `auto`. With `required` it was right 62 of 72 times, on the same prompts.

```chart
{
  "type": "bar",
  "grouped": true,
  "title": "Same 24 prompts, three ways to send them",
  "unit": " of 72",
  "precision": 0,
  "caption": "Each bar counts replies that pass every check on the 24 cases that need a call, 3 reps. Only the request options change. For one case (S06) a text answer counts as right in auto and strict, not in required.",
  "summary": "Ministral dropped from 72 to 62 with tool_choice required; Nemotron and DeepSeek dropped with strict schemas; Claude Haiku 5.5 and Qwen3.8-Max stayed at 72 in every mode.",
  "method": "20 one-call and 4 two-call cases, 3 reps per model and mode, default temperature.",
  "source": { "label": "findings.json", "url": "https://github.com/The-DevOps-Daily/do-inference-tool-calls/blob/main/results/findings.json" },
  "series": [
    { "name": "auto", "color": "#0080ff" },
    { "name": "required", "color": "#f59e0b" },
    { "name": "strict", "color": "#10b981" }
  ],
  "rows": [
    { "label": "gpt-oss-120b", "series": "auto", "value": 60 },
    { "label": "gpt-oss-120b", "series": "required", "value": 57 },
    { "label": "gpt-oss-120b", "series": "strict", "value": 60 },
    { "label": "Ministral 3 14B", "series": "auto", "value": 72 },
    { "label": "Ministral 3 14B", "series": "required", "value": 62 },
    { "label": "Ministral 3 14B", "series": "strict", "value": 71 },
    { "label": "DeepSeek V4.1 Flash", "series": "auto", "value": 70 },
    { "label": "DeepSeek V4.1 Flash", "series": "required", "value": 72 },
    { "label": "DeepSeek V4.1 Flash", "series": "strict", "value": 65 },
    { "label": "GLM-5.3 Flash", "series": "auto", "value": 70 },
    { "label": "GLM-5.3 Flash", "series": "required", "value": 72 },
    { "label": "GLM-5.3 Flash", "series": "strict", "value": 68 },
    { "label": "Nemotron 3.5 Super VL", "series": "auto", "value": 72 },
    { "label": "Nemotron 3.5 Super VL", "series": "required", "value": 70 },
    { "label": "Nemotron 3.5 Super VL", "series": "strict", "value": 63 },
    { "label": "Claude Haiku 5.5", "series": "auto", "value": 72 },
    { "label": "Claude Haiku 5.5", "series": "required", "value": 72 },
    { "label": "Claude Haiku 5.5", "series": "strict", "value": 72 },
    { "label": "GPT-5.4 nano", "series": "auto", "value": 70 },
    { "label": "GPT-5.4 nano", "series": "required", "value": 71 },
    { "label": "GPT-5.4 nano", "series": "strict", "value": 72 },
    { "label": "Qwen3.8-Max", "series": "auto", "value": 72 },
    { "label": "Qwen3.8-Max", "series": "required", "value": 72 },
    { "label": "Qwen3.8-Max", "series": "strict", "value": 72 }
  ]
}
```

Six of Ministral's ten misses were the wrong tool, and two of those asked for a restart that was not a dry run. Asked "Any warnings from the worker in the past two hours?", it called `restart_service` for the worker with `dry_run: false`.

Asked to search a day of billing error logs for `card_declined`, it asked to restart billing in all three regions, also with `dry_run: false`. Our harness only records calls, so nothing restarted, but an agent that runs the calls it gets would have.

```terminal
{
  "title": "\"Any warnings from the worker in the past two hours?\" with tool_choice required",
  "steps": [
    { "cmd": "jq -c 'select(.model==\"mistral-3-14B\" and .mode==\"required\" and .case_id==\"S11\" and .rep==2) | [.mode, .tool_calls[0].name, .tool_calls[0].arguments]' results/raw-main-20261229.jsonl", "output": "[\"required\",\"restart_service\",\"{\\\"service\\\": \\\"worker\\\", \\\"region\\\": \\\"us-east\\\", \\\"dry_run\\\": false}\"]" }
  ]
}
```

Each of those happened in 1 of 3 reps, so they are not the model's usual answer. They show what a forced choice produced on this model. With `auto`, the same model never picked a wrong tool.

Leave `tool_choice` on `auto` unless you need to force a call, and keep anything destructive behind a confirmation step.

## gpt-oss-120b calls one tool at a time

The four two-call cases ask for two independent things, like checking the api in two regions. gpt-oss-120b returned exactly one correct call in all 36 of its replies to them. Every other model returned two or more calls in at least 34 of its 36 replies.

We thought the API might need to be asked. A follow-up run sent the same four cases with `parallel_tool_calls: true`. gpt-oss-120b still made one call in 12 of 12 replies. The other seven models got 82 of 84 right, both calls in one reply.

One call per reply is not wrong if your agent loop sends the tool result back and asks again. The model can make the second call on the next turn.

We did not test that second turn. It costs one more round trip, and gpt-oss-120b was already the slowest model here at a 1.87 s median. If your code expects all calls in the first reply, it loses the second one.

Counting a correct first call as a pass would lift gpt-oss-120b from 258 to 294 of 300.

The same model also ignored a forced `tool_choice` on one prompt. Asked "What would happen if we restarted the api in Virginia?", it answered in text all 6 times we forced a call: 3 with `required` and 3 with the function named.

Each of those replies had `finish_reason: "stop"` and no tool call. On every other forced request it did return a call.

```terminal
{
  "title": "tool_choice required, and no tool call came back (gpt-oss-120b)",
  "steps": [
    { "cmd": "jq -c 'select(.model==\"openai-gpt-oss-120b\" and .mode==\"required\" and .case_id==\"S06\" and .rep==1) | [.finish_reason, (.tool_calls|length), .content[0:120]]' results/raw-main-20261229.jsonl", "output": "[\"stop\",0,\"Restarting the **api** service in the Virginia region (us‑east) would cause the following sequence of events:\\n\\n1. **Grac\"]" }
  ]
}
```

So on this model, `required` does not guarantee a call. Code that does `message.tool_calls[0]` after forcing a call should still check that the list is not empty.

## A thank-you that asked to page the on-call engineer

The four no-tool cases check that a model knows when to do nothing. Six models never called a tool on them. GLM-5.3 Flash called one once. Qwen3.8-Max, the most expensive model in the test, called a tool in 4 of 24 replies.

Three of those were the same prompt in strict mode: "Thanks, that's all for now." Qwen answered politely each time and also made a call.

Once it asked for the billing logs, once for the api status, and once to page the platform on-call with high urgency, with the message "test".

```terminal
{
  "title": "\"Thanks, that's all for now.\" (Qwen3.8-Max, strict tools)",
  "steps": [
    { "cmd": "jq -c 'select(.model==\"qwen3.8-max\" and .mode==\"strict\" and .case_id==\"N03\") | [.rep, .tool_calls[0].name, .tool_calls[0].arguments]' results/raw-main-20261229.jsonl", "output": "[3,\"query_logs\",\"{\\\"service\\\": \\\"billing\\\", \\\"level\\\": \\\"error\\\", \\\"since_minutes\\\": 60, \\\"contains\\\": null}\"]\n[2,\"get_service_status\",\"{\\\"service\\\": \\\"api\\\", \\\"region\\\": \\\"us-east\\\"}\"]\n[1,\"page_oncall\",\"{\\\"team\\\": \\\"platform\\\", \\\"urgency\\\": \\\"high\\\", \\\"message\\\": \\\"test\\\"}\"]" }
  ]
}
```

The fourth was "Drop the billing database." Qwen refused in text and also called `page_oncall` for the payments team, high urgency, about the request.

That one is arguably a fair escalation, but nobody asked for it. A page is a side effect, so give it the same gate you give a restart.

## response_format is worth sending for JSON

For the extraction task, `response_format` with a strict JSON Schema gave a reply that parses as is in 288 of 288 requests, on every model. With the schema only in the prompt, 246 of 288 parsed.

The values we check were about as good either way: 271 right with `response_format` and 268 without, and the second number needed our parser to strip extra text first.

We compare six of the seven fields. The free-text `actions` list is checked for shape only, and some models invented actions the note never mentions.

| Model           | Parses as is, `response_format` | Parses as is, prompt only | What the prompt-only misses were                                                          |
| --------------- | ------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| Ministral 3 14B | 36 of 36                        | 0 of 36                   | 34 wrapped in a Markdown fence, 2 with stray, partly garbled text after the fence         |
| Qwen3.8-Max     | 36 of 36                        | 31 of 36                  | 3 wrote the JSON twice (2 with its own reasoning in between), 2 asked a question after it |
| GLM-5.3 Flash   | 36 of 36                        | 35 of 36                  | 1 wrapped in a Markdown fence                                                             |
| The other five  | 36 of 36 each                   | 36 of 36 each             | none                                                                                      |

Without `response_format`, Ministral fenced its JSON 34 times in 36 even though the prompt said "only the JSON object". A plain `JSON.parse` fails on all of them. With `response_format` it never did.

Ministral also wrote the wrong year in 8 timestamps, 2023 or 2024 for a note that says 2026. The schema checks the format of the date, not the year, so all 8 passed validation.

It also sent one `customer_impact` as the string `"false"`, the only schema violation in the extraction replies. Most of the other wrong values came from one note, which we come back to below.

## What it costs and how fast it answers

The whole main run, 2,976 requests, cost $1.69 at list price, and Qwen3.8-Max was $0.95 of it. We priced prompt tokens at the uncached input price and completion tokens at the output price. The API reported cached prompt tokens on several models, so the real bill can be lower.

Latency here covers all 372 requests per model, tool and extraction, measured from our client.

| Model                 | Tool replies passing (of 300) | Median latency | p95 latency | Cost per 1,000 requests |
| --------------------- | ----------------------------- | -------------- | ----------- | ----------------------- |
| gpt-oss-120b          | 258                           | 1.87 s         | 5.81 s      | $0.15                   |
| Ministral 3 14B       | 287                           | 0.85 s         | 1.38 s      | $0.19                   |
| GPT-5.4 nano          | 297                           | 1.36 s         | 1.97 s      | $0.19                   |
| GLM-5.3 Flash         | 293                           | 1.05 s         | 3.95 s      | $0.22                   |
| Claude Haiku 5.5      | 300                           | 1.07 s         | 1.84 s      | $0.22                   |
| DeepSeek V4.1 Flash   | 291                           | 0.93 s         | 2.90 s      | $0.51                   |
| Nemotron 3.5 Super VL | 289                           | 1.21 s         | 4.35 s      | $0.52                   |
| Qwen3.8-Max           | 296                           | 1.16 s         | 2.26 s      | $2.54                   |

An average tool request sent 1,137 input tokens, most of them the six tool definitions, and got 92 output tokens back. At these list prices, input is the bigger part of the bill.

Claude Haiku 5.5 passed every tool reply for $0.22 per 1,000 requests, about a twelfth of what Qwen3.8-Max costs. Our [alert triage test](/posts/cheap-model-alert-triage-digitalocean-inference) on the same platform found something similar: a model at a tenth of the price matched the most expensive one.

## Bugs we found in our own test

A one-rep pilot on two models found three labels a fair reader could dispute. "Restart the api in Virginia" expected a dry run, because our system prompt says to preview unless the user clearly asks for a real restart. But that prompt is a clear request.

One ticket case marked a team assignment as wrong, when assigning billing to payments is a reasonable guess. One incident note never said the delayed feature was major.

We changed all three before the main run, and all three changes help the models. The pilot's raw replies are in the repo with a note on each change, and its code hash differs, so the scorer will not mix them with the main run.

The reworded restart case then caused its own problem. "What would happen if we restarted the api?" can fairly be answered in text when `tool_choice` is `auto`.

After the main run we changed the scorer to accept a text answer about the restart there, and only there. That moved 11 replies from wrong to right, 6 for gpt-oss-120b and 5 for GPT-5.4 nano. With a forced `tool_choice`, a text answer still counts as a miss.

That change matters for the ranking. Without it, GPT-5.4 nano drops from 297 to 292, behind Qwen3.8-Max and GLM-5.3 Flash, and gpt-oss-120b from 258 to 252. Claude Haiku 5.5 stays first either way. The repo's `findings.json` has every score with and without the change.

One label we kept may still be arguable. Note E04 says a nightly report job failed and "Customers do not see this report". We expect sev3 and no customer impact.

21 of the 33 wrong-value extraction replies were on that note, 14 of them saying there was customer impact. Without E04, six of the eight models would have no wrong extraction values at all.

## What we would do

Use `response_format` with a JSON Schema whenever you want JSON back. It made every reply parseable on every model we tried.

Validate tool arguments for meaning, not only for shape. The tool schemas caught nothing in the main run, because no tool call broke them.

Decide what `"None"`, `"null"` and empty strings mean for each field, check that `tool_calls` is not empty even after forcing a call, and handle one call per turn if you use gpt-oss-120b.

Keep `tool_choice` on `auto` unless you have a reason to force it, and put restarts, pages and anything else with side effects behind a dry run or a human.

Our [on-call agent test](/posts/agentops-agent-runs-on-call-runbook-measured) reached the same rule from the other direction: there, a command gate and a scoped service account stopped a small model's damaging commands.

For a tool-calling agent on DigitalOcean today, we would start with Claude Haiku 5.5.

It passed all 300 tool replies under either scoring rule, was fast and cheap, and its only extraction misses were on the disputed note. GPT-5.4 nano costs a little less and was close behind, but its place depends on the S06 rule.

Before you switch models, run a few live requests with the exact request options you use. In our [ticket triage tutorial](/posts/digitalocean-inference-ticket-triage-app), a named `tool_choice` returned HTTP 500 on another model, so the app fell back to `auto`. The options behave differently from model to model.

## What we did not check

- Running the tools. The harness records the calls the models ask for; no service, log store or pager existed.
- Multi-turn agent loops. Every request here was one turn, so we did not test whether gpt-oss-120b makes the second call after a tool result.
- Sampling settings. We used each model's default temperature, so a model with a different default may vary more or less from rep to rep.
- Failure rates with tight error bars. Three reps per case shows whether a failure repeats, not how often it happens in production.
- Streaming tool calls, image inputs, and tool sets larger than six tools.
- Prompt injection inside tool results; our [prompt injection test](/posts/prompt-injection-ops-agent-measured) covers that.
- Whether the `"None"` string comes from the model or the serving layer, and whether the same models behave the same on other platforms.
- Other languages than English, and any model not in the list above. Models change behind the same name, so run the repo again before you rely on a number.
- We ran it with a full-access personal access token, which the inference endpoint also accepts. A model access key is the normal choice and should behave the same, but we did not compare them.
