# Repository agent instructions

## DevOps Daily posts

Before creating or substantially editing a file in `content/posts/`, read
`.claude/commands/write-post.md` completely and follow it as the authoritative
content guide. The command is agent-neutral even though it lives under
`.claude/`; do not maintain a duplicated Codex copy that can drift from it.

Keep custom inline visuals when they improve the article. Store post-specific
assets under `public/images/posts/<slug>/` and reference them from files in
`content/posts/` with `../../public/images/posts/<slug>/<file>`. This keeps the
images visible in local Markdown previews; the site renderer converts that
authoring path to the public `/images/...` URL. The generated OG image complements
these assets; it does not replace useful diagrams, screenshots, or illustrations
in the post.

Before finishing a post, validate its frontmatter and Markdown, validate every
JSON-backed interactive block, and run the narrowest relevant content tests plus
formatting checks.

## Cover images (OG images)

Every cover comes from `scripts/generate-content-og.ts`, which writes the light
1200x630 JPEG card. This applies to posts, guides, exercises, news, advent days,
quizzes, games and simulators, checklists, comparisons, flashcards, tools,
challenges, learning paths, /data datasets and /security (one section cover
and one cover shared by all CVE pages). Interview questions have no
covers: they are sections on their topic page. Generate one cover with:

```bash
npx tsx scripts/generate-content-og.ts --only=<type>/<slug>
```

`<type>` is singular: `post`, `guide`, `exercise`, `news`, `advent`, `quiz`,
`game`, `checklist`, `comparison`, `flashcard`, `tool`, `challenge`, `path`,
`data` or `security`. Add `--force` to replace an existing cover. Commit the new `.jpg`; if it
replaced a PNG, also commit the PNG removal and the new `public/_redirects`
line.

The background is the default 3D illustration for the item's topic. The
optional `coverArt` frontmatter field selects another one: `blueprint` (the
topic's blueprint line drawing, for posts about a mechanism, internals or how
something is built) or the name of a background file, including a unique one
for a flagship post in `scripts/assets/og-backgrounds/custom/`. To make a
unique background, follow `scripts/og-art/README.md`. Custom art still goes
through `generate-content-og.ts`; regenerate only that new item with
`--force`.

Never hand-make a cover, never write a one-off cover generator, and never add a
PNG cover. The old dark PNG template was removed in Nov 2026.
`tests/content-covers.test.ts` fails CI on any PNG cover, and
`pnpm validate:games` fails on a game without its JPG cover.

## Data pages (/data)

Each page under `/data/<slug>` shows the results of one measured demo repo.
Its numbers come only from `content/data/<slug>/`, byte-for-byte copies of the
repo's committed result files that `scripts/sync-dataset-snapshot.ts` writes
together with their SHA-256 in `source.json`. Never edit those copies by hand.
A dataset module in `lib/datasets/` turns them into tables, charts and
CSV/JSON downloads; register it in `lib/datasets/index.ts` only in a PR that
merges on or after its post's publish day (`tests/datasets.test.ts` fails
until the post is in `content/posts/`). Publish aggregates only: no hostnames,
IPs, droplet IDs or our own production numbers.

## Content catalog ids

`public/catalog.json` (built by `scripts/generate-catalog.ts`) lists every
learnable page with the ids that saved progress uses. After adding a guide,
exercise, checklist, quiz, flashcard deck, simulator, challenge, interview
question, roadmap topic or learning path, run `pnpm catalog:ids` and commit
`tests/fixtures/catalog-ids.json`. Never rename or delete a slug, guide
chapter, exercise step or checklist item id without an entry in
`content/catalog-aliases.json` (`"old": "new"`, or `"old": null` for a removal
on purpose); `tests/catalog.test.ts` fails otherwise.
