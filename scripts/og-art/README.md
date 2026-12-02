# Cover art

Covers are always made by `scripts/generate-content-og.ts`. This folder only
makes the background art it draws the title on.

There are two styles:

- **3D illustrations** (the default). `selectCoverBackground` in
  `scripts/og-utils.ts` picks one from the category and tags. Use these for most
  items.
- **Blueprint line drawings.** An exploded technical drawing of one object, with
  grey lines and a few parts in brand green (#00C27A). They are never picked
  automatically. An item asks for one with the `coverArt` field.

## Choosing a background with `coverArt`

Add `coverArt` to a post or guide's frontmatter. Exercises, advent days,
checklists, challenges and flashcards can use it too, as a frontmatter or JSON
field.

| Value                | Background                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| not set              | The default 3D pick.                                                                                        |
| `blueprint`          | The blueprint of the item's topic. If the topic or type has no blueprint, the default pick is used instead. |
| `git-blueprint` etc. | Any file in `scripts/assets/og-backgrounds/`, named without `.jpg`.                                         |
| `<name>`             | A one-off background, `scripts/assets/og-backgrounds/custom/<name>.jpg`.                                    |

An unknown value stops `generate-content-og.ts` with an error. There is no
silent fallback.

These topics have a blueprint: ai, ci-cd, cloud, containers, general, git,
infrastructure-as-code, kubernetes, linux-terminal, observability, postgres,
security. Their prompts are in `prompts/topics/`.

When to use it:

- Leave it unset for most posts.
- Use `coverArt: blueprint` when the post is about a mechanism, the internals
  of something, or how something is built.
- Make a unique blueprint for flagship posts, such as scale stories and long
  measured deep dives.

After you set `coverArt`, regenerate the cover of **that one new item** only:

```bash
npx tsx scripts/generate-content-og.ts --only=post/<slug> --force
```

Do not run `--force` on existing items to switch them to blueprints. Old covers
stay as they are.

## Making a unique background for one post

1. Write the object prompt. Copy `prompts/object-template.txt` to a scratch
   file and fill it in. Follow these rules:
   - One concrete physical object that stands for the post's idea, such as a
     railway junction for git branches or a telescope for observability.
   - Pick an object that is not already used in `prompts/topics/` and is not a
     product logo.
   - Name the parts that are lifted apart along dashed lines.
   - Say which part is traced green and which small part is filled green.
   - No text, no logos, no animals or mascots.
2. Run one Codex image job:

   ```bash
   scripts/og-art/make-background.sh <slug> /path/to/object.txt
   ```

   It sends `prompts/head.txt`, `prompts/accent-green.txt` and your object
   prompt to `codex exec` with `reference.jpg` attached, under `flock` so only
   one image job runs at a time. Then it composes and encodes the result into
   `scripts/assets/og-backgrounds/custom/<slug>.jpg`. The variables
   `CODEX_LOCK`, `CODEX_MODEL`, `CODEX_HOME` and `OG_ART_WORK` are documented at
   the top of the script. Image generation needs a ChatGPT Plus or higher plan
   in Codex. Without it, Codex may try to draw the image with code, and the head
   prompt tells it to stop instead.

3. Look at the result. If it has text, a haze, a cut-off part, or the wrong
   colour, adjust the object prompt and run it again. Try at most two more
   times.
4. Set `coverArt: <slug>` in the frontmatter and run
   `generate-content-og.ts --only=post/<slug> --force`.
5. Commit `custom/<slug>.jpg` together with the post and its cover.

## The pieces

- `reference.jpg` is the approved style reference (Nov 2026). Codex is told to
  keep its style and change only the object and the accent colour.
- `prompts/head.txt` holds the style, canvas and composition rules.
  `prompts/accent-green.txt` sets the brand green.
- `compose-bg.py raw.png out.png [grey_gain]` maps the raw image's background
  to the cover canvas colour #FBFBFA, crops the art and fits it into the art box
  x 610-1172, y 36-594, right of the title column (text ends at x 560). It
  darkens the grey line work by 1.45 so it reads at feed size, and leaves the
  green unchanged.
- `encode-bg.cjs in.png out.jpg` writes a 1200x630 mozjpeg at the highest
  quality that fits 45 KB. The other backgrounds are 30-45 KB.
- `recolor.py in.png out.png` turns an amber (#f5a524) raw green while keeping
  the grey lines and shading. The ci-cd and security blueprints were made this
  way from amber drafts.
