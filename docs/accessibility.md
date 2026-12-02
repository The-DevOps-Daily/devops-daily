# Accessibility Testing

This document describes how automated WCAG accessibility checks run across DevOps Daily and how to diagnose and fix violations locally.

## Overview

Automated accessibility checks use [`@axe-core/playwright`](https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright) inside [`tests/e2e/site-smoke.spec.ts`](../tests/e2e/site-smoke.spec.ts) and run on every pull request in [`.github/workflows/tests.yml`](../.github/workflows/tests.yml).

Each audited route is evaluated against **WCAG 2.0, 2.1, and 2.2 Level A and AA** rules (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22a`, `wcag22aa`) in both:

- **Themes:** `light` and `dark`
- **Viewports:** `desktop-chromium` (Desktop Chrome) and `mobile-chromium` (Pixel 7)

## Audited Routes

| Surface                  | Example Path                                                      |
| ------------------------ | ----------------------------------------------------------------- |
| Homepage                 | `/`                                                               |
| Blog post                | `/posts/reliable-webhook-delivery-retries-signatures-idempotency` |
| Multi-part guide         | `/guides/introduction-to-kubernetes/06-configmaps-and-secrets`    |
| Comparison page          | `/comparisons/argocd-vs-flux`                                     |
| Games & simulators index | `/games`                                                          |
| Interactive simulator    | `/games/webhook-delivery-simulator`                               |
| Challenges listing       | `/challenges`                                                     |
| Quizzes listing          | `/quizzes`                                                        |
| Quiz detail page         | `/quizzes/aws-quiz`                                               |

When adding a new top-level layout or interactive template, add a representative route to `A11Y_PAGES` in [`tests/e2e/site-smoke.spec.ts`](../tests/e2e/site-smoke.spec.ts).

## Running Checks Locally

Install the Chromium browser once if you have not run Playwright before:

```bash
pnpm exec playwright install chromium
```

Run the full accessibility suite across desktop and mobile projects:

```bash
pnpm test:e2e -g accessibility
```

Run a single route or desktop-only check while iterating:

```bash
pnpm exec playwright test tests/e2e/site-smoke.spec.ts --project=desktop-chromium -g "quiz detail"
```

When a violation occurs, the test prints a structured JSON summary grouping failing selectors by rule ID and contrast pair so you can locate the offending component directly.

## Exclusions and Known Exceptions

1. **Dev-only & third-party containers:** `nextjs-portal` (present only during `next dev`) and `#carbon-ads-container` (third-party ad markup) are excluded from scans.
2. **Light-mode brand amber (`#db7706`):** Tracked in `#539`, the light-mode `--primary` amber token has a ~3.2:1 contrast ratio on white surfaces. Until the brand palette is adjusted, light-mode `color-contrast` checks exempt `--primary` text on light surfaces (`>= 2.8:1`) and `#ffffff` text on `#db7706` buttons. All other color pairs and all dark-mode surfaces are strictly enforced.

## Fixing Common Violations

### Color Contrast (`color-contrast`)

- Prefer semantic foreground tokens (`text-foreground`, `text-muted-foreground`) rather than hardcoded low-opacity grays like `text-slate-400` on light backgrounds or `text-slate-500` on dark backgrounds.
- Verify badges, pills, and code annotations in **both** `light` and `dark` themes before opening a pull request.

### Icon-Only Buttons and Links (`button-name`, `link-name`)

- Every `<button>` and `<a href>` without visible text (such as copy, close, theme toggle, or social share controls) must provide an explicit `aria-label` or screen-reader-only `<span className="sr-only">` label.
- Mark purely decorative SVG icons with `aria-hidden="true"`.

### Form Controls (`label`)

- Pair every `<input>`, `<select>`, and `<textarea>` with a `<label htmlFor="...">` or `aria-label`. Placeholder text alone does not count as an accessible name.

### Heading Hierarchy (`heading-order`)

- Each page should render a single `<h1>` for the page title and step down sequentially (`<h2>`, `<h3>`) without skipping levels for visual sizing. Use Tailwind typography utilities to style smaller headings instead of jumping from `<h2>` to `<h4>`.

### Motion and Animations

- Tests emulate `prefers-reduced-motion: reduce` and wait for finite entry animations to settle before scanning so mid-transition opacity does not trigger false contrast failures. Respect `motion-reduce:` utilities when adding new CSS transitions.
