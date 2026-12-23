# Write a DevOps Daily Post

Write a new blog post for DevOps Daily on the topic: $ARGUMENTS

## Content Location & Format

- Save as: `content/posts/<slug>.md` (kebab-case, no date prefix)
- Format: Markdown with YAML frontmatter

## Required Frontmatter

```yaml
---
title: '<Post Title>'
excerpt: '<1-2 sentence summary that hooks the reader and describes what they will learn>'
category:
  name: '<Category Name>'
  slug: '<category-slug>'
date: '<YYYY-MM-DD>'
publishedAt: '<YYYY-MM-DDT09:00:00Z>'
updatedAt: '<YYYY-MM-DDT09:00:00Z>'
readingTime: '<N min read>'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Tag1
  - Tag2
  - Tag3
  - Tag4
---
```

### Valid Categories (use only these)

- Docker (docker), Kubernetes (kubernetes), Terraform (terraform), AWS (aws)
- Linux (linux), Git (git), CI/CD (ci-cd), DevOps (devops)
- Cloud (cloud), Python (python), Bash (bash), Networking (networking), FinOps (finops)

### Frontmatter Rules

- `date` and `publishedAt` use today's date
- `readingTime` — estimate generously (posts tend toward higher read times than raw word count suggests)
- Use 3-8 relevant tags, including the category name
- `excerpt` should be compelling and describe what the reader will learn — avoid generic fluff
- `featured` is optional (defaults to false) — set to true for cornerstone/flagship content

## Writing Style

### Opening Paragraph

- Start with a strong, practical opening that frames the problem or opportunity
- Explain WHY this topic matters in real-world DevOps scenarios
- Mention what the reader will learn or be able to do after reading
- No fluff — get to the point quickly

### Structure Pattern

Fit the structure to the topic. A typical post has:

1. **Opening** (2-3 short paragraphs): what we did or what changed, the main result, and our opinion.
2. **Key numbers** (measured and comparison posts): a small table right after the opening with the 4-6 numbers a reader came for. News and tutorials can use 3-4 plain sentences instead.
3. **Prerequisites** only for tutorials the reader will follow step by step.
4. **Core sections**: `##` sections with `###` subheadings so the post can be skimmed. Start each `##` section with a sentence that answers its question directly.
5. **What we would do**: our recommendation, in prose.
6. **What we did not check** (measured posts): one short list, once.

### Technical Content Rules

- Use fenced code blocks with language identifiers: `dockerfile, `yaml, `bash, `python, ```hcl, etc.
- For non-code blocks (ASCII diagrams, directory trees, plain text examples), use ```text as the language identifier
- Include ASCII diagrams where architecture or flow visualization helps understanding
- Show both "wrong" and "right" approaches when teaching best practices
- Add inline comments in code to explain non-obvious lines
- Include realistic, production-quality examples (not toy examples)
- When showing commands, include expected output where helpful

### Tone

- Practical and direct — write like you're explaining to a skilled colleague
- Avoid buzzwords and marketing speak
- Use "you" to address the reader directly
- Present tense: "Docker uses namespaces" not "Docker will use namespaces"
- Confident but not dogmatic — acknowledge tradeoffs

### Voice

Check every draft against these rules before the PR.

- **Short paragraphs.** 2-3 sentences, about 50 words at most. One idea per paragraph.
- **A visual every 300-400 words.** A diagram, chart, table or terminal block. Use a `flow` diagram to explain a mechanism, a table for any comparison of 3 or more numbers.
- **At most 4-5 tables per post**, counting Key numbers. Keep tables for the main results. A table with 2-3 rows usually reads better as one or two sentences; a setup or object count reads better as prose. Do not let a post turn into a spreadsheet.
- **Length.** 1,800-3,000 words of prose for most posts. Put the full method, confidence intervals and run-by-run detail in the companion repo (README, `results/summary.md`) and link to it.
- **Have an opinion.** Say what we would pick or do, and why, in the opening and again in "What we would do".
- **Bullets.** A few are fine for real lists (how we measured, what we did not check, memory and network notes). Do not turn results or reasoning into bullet lists. No bold-led bullets (`- **Claim.** detail`), and no paragraphs that open with a bold sentence.
- **Bold.** At most about 5 bold phrases in the whole post, for terms on first use.
- **Numbers.** One or two numbers per sentence, with units. Ranges, intervals and per-run figures go in a table or the repo. Round where precision adds nothing.
- **Caveats once.** Each limitation appears once, in "What we did not check" or next to the number it affects.
- **Cadence to avoid.** Triplets like "X tells you A. Y tells you B. Neither tells you C."; one-line drama ("The bug is a classic."); "That is X, or Y%" restatements; "Here's the thing"; "not X, but Y" framing; closing summaries that repeat the post as bullets.
- **Plain voice.** Write the way a colleague explains a result over chat: plain words, first person plural ("we measured", "we would"), varied sentence length.
- **Headings** say what the section finds or does ("Why Beyla costs so much more"), not generic labels ("Analysis", "Results").

### Formatting Rules

- ATX-style headers only (`#`, `##`, `###`)
- One blank line between sections
- Use bullet lists for prerequisites, requirements, and quick tips
- Use numbered lists for sequential steps
- Bold key terms on first use, sparingly (see Voice)
- No emojis in post content

## Charts

Posts can embed charts with a ` ```chart ` fenced code block whose body is JSON. Use them for comparisons, before/after numbers, distributions, or anything quantitative. A spec the renderer cannot draw falls back to a plain code block on the site. Run `pnpm validate:blocks` before the PR: it checks every chart and diagram in `content/` and prints `file:line`, the property path and the problem (series length vs `x`, unknown fields, non-finite numbers, log scale with values at or below 0, a median outside its samples, a p95 tick below its bar). CI fails on any of them. To check one post: `npx tsx scripts/validate-post-blocks.ts content/posts/<slug>.md`.

### Which chart to use

Pick the chart from the shape of the data:

- Repeated independent measurements: `dots`.
- Paired repetitions (the same run before and after a change): `slope`.
- Published percentiles (p50, p95, p99, max): `interval`.
- Raw latency distribution: `cdf`.
- Additive costs or other parts of a total: `stacked-bar`.
- Alternative scenarios compared across the same options: `bar` with `"grouped": true`.
- Several workloads or queries measured on the same systems: `facets`.
- Measurements over time or another ordered axis: `line`, with `annotations` for the moments the text talks about (a deploy, an outage).
- One number per category: `bar`.
- Dated events (report, disclosure, fix, release): `timeline` diagram.
- Requests and responses between services, with retries and errors: `sequence` diagram.
- Infrastructure boundaries: `infra` diagram.
- Service dependencies: `graph` diagram, with `"layout": "auto"` unless you need exact columns.

### Chart fields

Every type takes `type`, `title`, `caption`, `summary`, `method`, `source`, `unit`, `precision` and `displayUnit`. Any other field fails validation.

| Type          | Required                                                                        | Optional                                          |
| ------------- | ------------------------------------------------------------------------------- | ------------------------------------------------- |
| `bar`         | `rows: [{ label, value, tick?, series? }]`                                      | `tickLabel`, `refs`, `series: [{ name, color }]`  |
| `line`        | `series: [{ name, data, color?, dash? }]`                                       | `x`, `log`, `refs`, `annotations`                 |
| `dots`        | `series: [{ name, samples, median?, color? }]`                                  | `log`, `showCount`, `showMedian`, `layout`        |
| `cdf`         | `series: [{ name, samples, color?, dash? }]`                                    | `log`                                             |
| `interval`    | `rows: [{ label, n, p50, p95, p99?, min?, max? }]`                              | `log`                                             |
| `slope`       | `x` (2 or more labels), `series: [{ name, data, color? }]`                      | `showDelta`, `summaryStatistic`, `log`            |
| `stacked-bar` | `x`, `series: [{ name, data, color? }]`                                         | `normalized`, `showTotals`, `showPercentages`     |
| `facets`      | `chart` (`bar` or `dots`), `panels: [{ title, rows }]` or `[{ title, series }]` | `sharedScale`, `log`, `colors: [{ name, color }]` |

`bar` also takes `grouped`.

- `caption`: editorial commentary under the chart: what to notice, assumptions, caveats.
- `method`: how the numbers were measured, in one or two sentences (`"30M lines, 10,000 per request, 8 concurrent requests, 1 run"`). Readers open it from the Method link under the chart. Set it on every chart of measured results.
- `source`: `{ "label": "Benchmark repository", "url": "https://github.com/..." }`, the repo, results file or page the numbers come from. `url` must be http(s). It becomes the Source link under the chart.
- `summary`: one sentence for screen readers that states the finding (`"Beyla added more latency than Coroot in all five runs."`). Leave it out and the chart describes its data (highest and lowest bar, medians, p95).
- Every chart gets a footer with View data (a table of the exact values, units, sample counts, medians and p95) and Download CSV (raw values; every sample for `dots`, `cdf` and `dots` facets), plus Method and Source when set. The same table is in the page HTML, so the numbers are readable without JavaScript.
- `unit`: `$` or `USD` print as a prefix (`$19.90`), `%` as a suffix, and the time units `us`, `ms`, `s`, `min` and `h` are converted as one unit for the whole chart. Anything else is a suffix written as given; start it with a space for a gap (`" MiB"`, `" cores"`).
- `precision`: decimals for the displayed values (0 to 6). Leave it out and the chart uses as many decimals as the data has, up to 3, so 0.12 stays 0.12. Currency gets 2 decimals ($2.45), or up to 4 when a value is below one cent. Set `precision` when the post quotes more decimals (`"precision": 4` for $0.0407). Tooltips always show the value as written in the JSON.
- `displayUnit` (time units only): `auto` (default) moves values from us to ms to s only when every value stays at 1 or more. Axis ticks pick their own unit, so a 0 to 150,000 ms axis reads 0 s to 150 s. Set `"s"` or `"min"` to force one unit everywhere.
- `log: true` (line, dots, cdf, interval, slope, facets): a log10 axis, labelled "log scale". Every value and ref must be above 0.
- `refs` (bar and line): reference lines, e.g. `"refs": [{ "value": 200, "label": "SLO" }]`, with optional `color` and `dash`. Horizontal on line charts, vertical on bar charts.
- `annotations` (line): labelled moments on the x axis, e.g. `"annotations": [{ "x": "2026-05-07", "label": "Public disclosure" }]`. `x` must be an entry of `x` (or the 1-based point number when the chart has no `x`), one annotation per point. Each draws a dotted vertical line with its label above the plot, and the label also appears in the tooltip, the data table notes and the Markdown copy.
- Line `data` has one value per `x` label. Use `null` where a series has no value, for example a line that stops when a model runs out of context.
- `dash` on a line or cdf series (e.g. `"6 5"`) marks projected or experimental series; the legend shows the pattern.
- `series` names must be unique. Bar `series` colors must match a `rows[].series` name. Colors are CSS colors; leave them out to use the palette, which has light and dark theme values. A hex color you set is darkened or lightened until it keeps 3:1 contrast on both themes. Compared series also get distinct marker shapes (and dashes on `cdf`), so the chart still reads without color.
- Bar rows accept negative values (cost deltas, regressions); bars extend left of a zero baseline.
- `dots` mark each median (computed from the samples, or `median`, which must lie within them). Dots are laid out as a beeswarm: no two overlap, and dense series get smaller dots and a taller row. `"showCount": true` prints `n = 30` after each series name; `"showMedian": false` hides the marker. `cdf` draws the empirical step curve and marks p95 with the nearest-rank definition, the same one the tables in our repos use.
- `interval`: one row per measurement with its sample count `n`, `p50` and `p95`, and `p99`, `min` and `max` when the results have them. Values must be in order (`min <= p50 <= p95 <= p99 <= max`). The chart draws the p50 to p95 range, a p99 tick, min/max whiskers and a strong p50 marker, and prints every value under its row. Use it for percentiles from a results file; it is not a box plot, so do not call it one, and use `dots` or `cdf` when you have the raw samples.
- `slope`: one line per pair, from the first `x` to the last. Use it only when each pair is verified in the results: the same repetition, seed or host measured before and after, as the repo's summary pairs them (for example `rep` in each run file). Independent samples that happen to have the same count are not pairs; use `dots`. Every series needs a value at every `x`, no `null`. `"showDelta": true` prints each line's change at its end; `"summaryStatistic": "mean"` or `"median"` adds a bold line through the mean or median of all pairs. Use enough decimals that the printed changes match the numbers in the text (set `precision` for display).
- `stacked-bar`: one bar per `x` label, one segment per series, values 0 or more. Totals are computed from the segments, never typed in. `"normalized": true` draws each bar as 100%; `"showPercentages": true` prints each segment's value and share under its bar; `"showTotals": false` hides the totals. Tooltips, the data table and the CSV include every segment's value and percent.
- Grouped bars: a `bar` with `"grouped": true`. Rows with the same `label` form one group, one bar per `series` (every row needs a `series`, at most one row per label and series, and at least 2 series). No `tick` on grouped bars.
- `facets`: small multiples, one panel per workload, with one legend and the same color per row label (or series name) in every panel. `sharedScale` defaults to true, so panels compare directly; set it to false only when the panels measure different things. With `"log": true`, `bar` panels draw a dot at each value instead of a bar, so no zero baseline is implied; use it when values span more than about two decades. `colors` sets a color per row label (`bar`) or series name (`dots`).

Example, a bar comparison:

```chart
{
  "type": "bar",
  "title": "Monthly price for a ~2 vCPU / 8 GB instance",
  "unit": "$",
  "caption": "List on-demand prices, USD, June 2026. State assumptions here.",
  "method": "Cheapest on-demand instance with at least 2 vCPU and 8 GB in each provider's EU region.",
  "source": { "label": "Provider pricing pages", "url": "https://github.com/The-DevOps-Daily" },
  "rows": [
    { "label": "Provider A", "value": 46, "series": "A" },
    { "label": "Provider B", "value": 63, "series": "B" },
    { "label": "Provider C", "value": 74, "series": "C" }
  ],
  "series": [
    { "name": "A", "color": "#f59e0b" },
    { "name": "B", "color": "#0080ff" },
    { "name": "C", "color": "#ff9900" }
  ]
}
```

Example, a trend line:

```chart
{
  "type": "line",
  "title": "Cost as the app grows",
  "unit": "$",
  "x": ["launch", "growth", "scale"],
  "series": [
    { "name": "Option 1", "data": [5, 48, 278], "color": "#10b981" },
    { "name": "Option 2", "data": [26, 33, 1213], "color": "#38bdf8" }
  ]
}
```

Example, published percentiles:

```chart
{
  "type": "interval",
  "title": "Per-client lag by polling interval",
  "unit": "s",
  "source": { "label": "Benchmark repository", "url": "https://github.com/The-DevOps-Daily" },
  "rows": [
    { "label": "15 s (default)", "n": 3000, "p50": 7.94, "p95": 14.84, "p99": 15.43, "max": 16.02 },
    { "label": "1 s", "n": 6000, "p50": 1.05, "p95": 1.69, "p99": 1.89, "max": 2.01 }
  ]
}
```

Example, a cost breakdown:

```chart
{
  "type": "stacked-bar",
  "title": "Monthly cost by usage",
  "unit": "$",
  "x": ["20/day", "2,000/day"],
  "series": [
    { "name": "Database", "data": [19.60, 19.60] },
    { "name": "Tokens", "data": [0.30, 29.91] }
  ],
  "showPercentages": true
}
```

Use real, cited numbers, and keep charts to a handful of bars or series so they stay readable. Only chart numbers that are in the post or in the repo's committed results.

## Interactive blocks

Beyond charts, posts can embed three more interactive elements. All use the same fence/directive mechanism as charts, and all fall back gracefully (a bad spec renders as a plain code block, so a typo never breaks the build). Reach for them to make technical posts feel alive instead of a wall of text. Validate every fence's JSON before finishing.

**Animated terminal** — ` ```terminal ` replays a command sequence with a typewriter effect, traffic-light window chrome, and a replay button. It animates when scrolled into view and respects `prefers-reduced-motion`. Ideal for build-logs and any "run these commands" walkthrough.

```terminal
{
  "title": "deploy",
  "prompt": "$",
  "steps": [
    { "comment": "create the project and deploy" },
    { "cmd": "neonctl deploy", "output": "Applied changes\nFunction URL: https://...neon.tech/" },
    { "cmd": "curl $URL/todos", "output": "[{\"id\":1,\"text\":\"hello\"}]" }
  ]
}
```

Each step takes `cmd` (typed after the prompt), `output` (revealed after), and/or `comment` (a dimmed `# ...` line). Optional top-level `title`, `prompt` (default `$`), and `autoplay` (default true; set false to show it all immediately with a replay control).

**Tabbed code** — ` ```tabs ` shows the same thing several ways (e.g. one API call as curl / OpenAI SDK / Anthropic SDK), switchable. Great for "one endpoint, any SDK" style points.

```tabs
{
  "title": "Call the gateway",
  "tabs": [
    { "label": "curl", "lang": "bash", "code": "curl $URL/v1/chat/completions -d '{...}'" },
    { "label": "OpenAI SDK", "lang": "python", "code": "client.chat.completions.create(...)" }
  ]
}
```

Each tab needs `label` and `code`; `lang` is an optional caption. (Tabs render monospace without token coloring.)

**Callouts** — admonition blocks via a `:::` directive (not a code fence). Inner content is full markdown (links, lists, bold, inline code all work). Variants: `note`, `tip`, `warning`, `important`.

```text
:::warning
This is a private preview: **us-east-2 only**, new projects only. See the [docs](https://example.com).
:::
```

Use callouts for caveats, gotchas, and prerequisites you want to stand out. Don't overuse them; one or two per post keeps them meaningful.

**GitHub repo card** — ` ```github ` with a repo URL (or `owner/repo`) renders a live repo card: avatar, name, description, topics, language, stars, forks, and license, fetched client-side from the GitHub API. Great for linking the companion repo of a build-log.

```github
https://github.com/The-DevOps-Daily/devops-daily
```

The body can be a full `https://github.com/owner/repo` URL or just `owner/repo`. Data is fetched at view time (the site is statically exported), cached per session, and degrades to a simple link card if the GitHub API is unreachable or rate-limited. Use it once where the repo matters rather than after every mention.

**Diagram**: ` ```diagram ` renders a clean, theme-aware diagram from JSON: step flows, loops, branches, infrastructure groups, node/edge graphs, sequence diagrams and timelines. Connectors stay still, nodes lift on hover, and flow, branch and graph diagrams get a Trace button that animates the path, or highlights it without motion under `prefers-reduced-motion`. A bad spec falls back to a code block. Use it for architecture, request paths, and process loops instead of an ASCII diagram or a screenshot.

Pick a `type`:

- **`flow`**: a row of steps with flowing arrows. `nodes: [{ label, sub?, icon?, tone? }]`. Trace button on by default.
- **`loop`**: a flow with a labelled loop-back arc and an optional `goal` bar. Adds `goal?`, `loopTop?`, `loopBack?`. Nodes usually use a `variant` fill (`soft` / `solid` / `accent`) instead of an icon.
- **`branch`**: a flow that splits into outcomes. Adds `branch: [{ label, variant }]` (use `good` / `bad` variants).
- **`infra`**: host/cluster diagrams. `groups: [{ label, sub?, icon?, tone?, nodes?: [...], groups?: [...] }]` (groups nest), plus an optional top `flow: [...]` request path.
- **`graph`**: a non-linear graph. `edges: [[fromId, toId]]` (or `[fromId, toId, "label"]` to put a port or verb on the edge); hover or tap a node to isolate its path, Trace shows the requests.
  - With `"layout": "auto"`, list the nodes in `nodes: [{ id, label, sub?, icon?, tone?, status?, detail? }]` and the layout does the rest: layers in edge order, orthogonal edges, labels placed off the nodes and wrapped, long names wrapped. `"direction": "LR"` (default) or `"TB"`. On a phone a left-to-right graph turns top to bottom when that fits, and a Full screen button opens it with zoom, fit and reset. Cycles are fine; an edge from a node to itself is not.
  - Without `layout`, you place the nodes yourself in `columns: [[{ id, label, ... }]]`, left to right. Use it when the exact arrangement matters.
  - Every graph lists its edges as text under a Connections toggle, for readers who cannot follow lines.
- **`sequence`**: who calls whom, in order. `actors: [{ id, label, sub?, tone? }]` (2 or more) and `messages: [{ from, to, label, kind?, duration? }]`. `kind` is `request` (default, solid arrow), `return` (dashed), `error` (red with a cross) or `retry` (dotted). `duration` is short text shown beside the message (`"0.73 s"`, `"after 2 s"`); use measured numbers from the post. A message with `from` equal to `to` is a step inside one actor (a backoff, a cache write). On narrow screens it becomes a numbered list; Previous and Next step through the messages in both layouts.
- **`timeline`**: dated events in order. `events: [{ date, label, note?, tone? }]`, `date` as `YYYY-MM-DD` (or `YYYY-MM`, `YYYY`, `YYYY-MM-DDTHH:MMZ`), oldest first. `tone` colors the dot (`red` for the exploit or outage, `green` for the fix); the label must say what happened without the color. Up to 5 events sit in a row on wide screens; more, or a narrow screen, makes a vertical list.

Nodes take an `icon` (a name from the built-in set or any emoji) and a `tone` (`slate` / `blue` / `green` / `violet` / `red` / `amber` / `accent`). Built-in icons: `globe`, `box`, `database`, `queue`, `cpu`, `server`, `net`, `branch`, `gear`, `check`, `rocket`, `activity`, `pod`, `k8s`, `cloud`, `shield`, `lock`. A node can also carry a `status` (`ok` / `warn` / `down`, drawn as a small coloured dot, handy for incident diagrams) and, in a `graph`, a `detail` string that is revealed in a strip below the diagram when you hover or tap the node.

Example, a Docker-on-a-Pi infra diagram:

```diagram
{
  "type": "infra",
  "flow": [
    { "label": "Internet", "icon": "globe", "tone": "slate" },
    { "label": "nginx :443", "icon": "globe", "tone": "green" },
    { "label": "app :3000", "icon": "box", "tone": "blue" }
  ],
  "groups": [
    {
      "label": "Raspberry Pi 5",
      "sub": "Docker Compose",
      "icon": "cpu",
      "tone": "red",
      "nodes": [
        { "label": "nginx", "sub": "reverse proxy", "icon": "globe", "tone": "green" },
        { "label": "app", "sub": "Node.js", "icon": "box", "tone": "blue" },
        { "label": "Postgres", "sub": "pgdata", "icon": "database", "tone": "violet" }
      ]
    }
  ]
}
```

Diagram fields are strict too, and `pnpm validate:blocks` fails on anything the renderer would drop or ignore:

- `trace` works on `flow`, `branch` and `graph`; `goal`, `loopTop` and `loopBack` only on `loop`.
- Node fields: `label` (required), `sub`, `icon`, `tone`, `variant`, `status`, `id`, and `detail` in a `graph` only. Put short visible text in `sub`.
- `icon` is a built-in name or an emoji. `tone`, `variant` and `status` must be one of the values above.
- An `infra` group has either `nodes` or child `groups`, not both.
- A `branch` needs at least one outcome in `branch`.
- In a `graph`, every node needs a unique `id`, and every edge must name existing ids. `nodes` and `direction` need `"layout": "auto"`; `columns` cannot be used with it.
- In a `sequence`, every `from` and `to` must be an actor `id`, every message needs a `label`, and actor ids are unique.
- In a `timeline`, dates must be real dates in order, oldest first.
- `legend` (flow, branch, infra, graph, sequence): `[{ "tone": "red", "label": "Fails open" }]` says what a node color means. Each tone must be used by a node. Status dots get their legend (OK, Warning, Down) automatically.

Keep diagrams to about a dozen nodes so they stay readable. For anything larger, split it into two diagrams.

## Internal links

Google finds and ranks pages through links from other pages on the site. A page that no other page links to is often never crawled. In November 2026, 44 of our 57 comparisons had no link from any post, and Google did not know some of them. So every post links to the related pages we already have, and at least one existing page links to the new post.

Before finishing a post:

1. **Find the related pages.** Search for the tools, vendors and topic of the post:

   ```bash
   grep -ril '<tool>' content/comparisons content/guides content/quizzes content/checklists \
     content/exercises content/flashcards content/interview-questions lib/games.ts | head -20
   grep -ril '<tool>' content/posts | head -20
   ```

   Look at comparisons (`/comparisons/<slug>`), guides and their chapters, simulators and games (`/games/<slug>`), quizzes, checklists, exercises, flashcards, interview topic pages (`/interview-questions/topic/<topic>`) and other posts about the same tool.

2. **Link 3 to 6 of them inline**, where each one helps the reader at that point in the text. For example, in a section about choosing a webhook service: "see the [Svix vs Hookdeck comparison](/comparisons/svix-vs-hookdeck)". Use anchor text that says what the page is, not "click here" or "this post". Do not add a list of links at the end; the page already shows related content.

3. **Always link the comparison** when the post is about one of its tools, and the simulator when the post teaches commands that the simulator lets the reader practice.

4. **Link back to the new post** from the strongest related existing page, where it fits naturally: a post, a guide chapter, or the `relatedLinks` array of a comparison JSON (`{ "label", "href" }` items). Prefer pages without a paid `sponsorCampaign`.

5. **Check the links.** `npx tsx scripts/check-internal-links.ts` must report 0 broken links.

## Cover image

Generate the cover with `scripts/generate-content-og.ts`, the only cover generator (see "Cover images" in `AGENTS.md`):

```bash
npx tsx scripts/generate-content-og.ts --only=post/<slug>
```

It writes `public/images/posts/<slug>.jpg` (1200x630 JPEG) from the post title, category and tags. The background illustration follows the rule documented at `selectCoverBackground` in `scripts/og-utils.ts`. Add `--force` to replace it. Never hand-make a cover, write a one-off generator, or add a PNG cover; CI fails on PNG covers.

### Cover art: 3D or blueprint

The default 3D illustration fits most posts, so leave `coverArt` out. Set the optional `coverArt` frontmatter field when another background tells the story better:

- `coverArt: blueprint` uses the topic's blueprint line drawing. Use it when the post is about a mechanism, internals or how something is built.
- `coverArt: <slug>` uses a unique blueprint made for this post (`scripts/assets/og-backgrounds/custom/<slug>.jpg`). Make one only for flagship posts. The steps and the prompt are in `scripts/og-art/README.md`.

Unknown values fail the cover run. The cover still comes only from `generate-content-og.ts`. Regenerate only the new post with `--only=post/<slug> --force`, and never re-run `--force` on existing posts to switch them.

## Writing about Neon

Neon publishes its own terminology reference at [neondatabase/website](https://github.com/neondatabase/website/blob/main/.claude/neon-terminology.md). That document is scoped to Neon's own docs and changelog, so do not apply it wholesale to our editorial. The rules below are the parts that transfer.

**Naming.** Since Neon joined Databricks, the database product is **Lakebase Postgres**; "Neon" is the brand and the access path. Neon-owned names keep "Neon": Neon Console, Neon CLI, Neon MCP Server, Neon Serverless Driver, Data API. The auth product is **Managed Better Auth** (formerly Neon Auth). Neon describes itself as "a complete backend from Databricks, built on Lakebase Postgres", so do not call it a "serverless Postgres platform". Avoid "Neon Postgres", "the Neon platform" (Neon is part of the Databricks platform), and "the Neon architecture" (the category term is lowercase "lakebase architecture").

**Do not mass-rename.** Readers search for "Neon", and our comparison content ranks on it. Keep titles, slugs, and the "Neon vs Supabase" framing as they are. Use "Lakebase Postgres" where the database itself is being named, and plain "on Neon" in procedural text ("create a project on Neon"), which reads better than the full product name.

**Never rewrite recorded output.** CLI transcripts and model responses are evidence. `Utilized services: Postgres, Functions` is what the CLI prints, and a model answer that says "Neon Postgres" is what the model said. Changing either makes the post a false record. This is the main reason terminology passes here have to be done by reading, not by search and replace.

**Terms worth getting right:** compute (not instance or server), branch, project, endpoint, read replica (lowercase, two words), connection string (not DSN or connection URL), CU after first use of compute unit. Use `postgresql://` in connection strings, not `postgres://`. Prefer Postgres over PostgreSQL except when citing the project or a version such as PostgreSQL 18.

## Validation Checklist

Before finishing, verify:

- [ ] Frontmatter has all required fields
- [ ] Category slug matches an existing category in `content/categories/`
- [ ] Code blocks have language identifiers
- [ ] `pnpm validate:blocks` reports no problems
- [ ] Post has a Prerequisites section
- [ ] Content is practical with real examples
- [ ] Reading time estimate is reasonable
- [ ] Slug is kebab-case and descriptive
- [ ] 3 to 6 inline links to related pages (comparisons, simulators, guides, quizzes, posts), at least one existing page links back, and the link checker reports 0 broken links
