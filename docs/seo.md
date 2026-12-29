# SEO and Canonical URLs

This document describes the canonical URL conventions enforced by
[`tests/canonical-urls.test.ts`](../tests/canonical-urls.test.ts).

## Canonical URL rules

Every indexable page should declare a canonical URL through Next.js metadata:

```tsx
export const metadata: Metadata = {
  alternates: {
    canonical: '/posts/example-post',
  },
};
```

For dynamic routes, return `alternates.canonical` from `generateMetadata` using
the route parameters. The root layout supplies the production `metadataBase`,
so Next.js resolves the path to an absolute URL.

A canonical URL must:

- use the `https://devops-daily.com` origin;
- point to the page itself, except for an explicitly listed intended target;
- not contain a query string, fragment, or duplicate slashes;
- omit a trailing slash from every path except the homepage; and
- not point to a source path in `public/_redirects`.

Do not use a canonical to merge distinct paginated or filtered pages without a
separate, reviewed strategy. Query parameters are removed from canonical URLs,
so adding such a route requires an explicit decision about its indexable target.

## Intentional exceptions

The test's `INTENDED_TARGETS` map records pages that intentionally canonicalize
somewhere other than their own URL:

- `/interview-questions/practice` targets `/interview-questions`;
- `/games/[slug]/embed` targets the game's canonical detail page; and
- `/roadmaps/[slug]` targets `/roadmap/[slug]`.

Add an exception only when the target is the appropriate indexable page, and
update the test so the exception remains explicit. The target must itself have a
self-canonical URL.

## Sitemaps and redirects

Sitemap entries must match the corresponding page's canonical URL. A page that
is redirected should not be the canonical target of another page. When a route
moves, update its canonical, sitemap entry, and redirects together.

## Local verification

Run the focused metadata audit from the repository root:

```bash
pnpm exec vitest run tests/canonical-urls.test.ts
```

The test imports each route's metadata generators, merges layouts and page
metadata as Next.js does, and checks all static parameter sets. It also checks
redirect targets and sitemap consistency without requiring a production build.

After deploying a route change, inspect the rendered page source in production
and confirm that the absolute canonical URL appears once in the `<head>` and
points to the intended page. Include representative desktop and dynamic routes
in that release check.
