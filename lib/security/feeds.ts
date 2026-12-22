// Per-product RSS: one feed per product page, written to public/ at build
// time by scripts/fetch-security-data.ts. Each CVE can add up to three items:
// published, added to CISA KEV, and written up.

import { formatEpss, shortTitle } from './format';
import type { CveDetail, CveListItem } from './types';

export const PRODUCT_FEED_ITEMS = 40;

export function productFeedPath(slug: string): string {
  return `/security/feeds/${slug}.xml`;
}

const NOT_XML = /[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/** Escaped XML text, without the control characters XML 1.0 does not allow. */
export function xml(s: string): string {
  return s
    .replace(NOT_XML, '')
    .replace(
      /[<>&'"]/g,
      (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!
    );
}

export interface FeedEvent {
  kind: 'new' | 'kev' | 'writeup';
  id: string;
  date: string;
  title: string;
  text: string;
}

type Fact = Pick<
  CveListItem,
  'id' | 'published' | 'title' | 'cvss' | 'severity' | 'kev' | 'epss' | 'tldr' | 'written'
>;

function factLine(c: Fact): string {
  const sev = c.severity ? c.severity[0]!.toUpperCase() + c.severity.slice(1) : '';
  return [
    sev && c.cvss !== null ? `${sev} (CVSS ${c.cvss.toFixed(1)})` : sev,
    c.epss !== null ? `EPSS ${formatEpss(c.epss)}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * The product's newest events, newest first: CVEs from the API's product list,
 * KEV additions from the full KEV list, and the build's write-ups.
 */
export function productFeedEvents(
  slug: string,
  latest: CveListItem[],
  kev: CveListItem[],
  writeups: CveDetail[],
  max = PRODUCT_FEED_ITEMS
): FeedEvent[] {
  const facts = new Map<string, Fact>();
  // One record per CVE; a later source fills what an earlier one lacks.
  const add = (c: Fact) => {
    const had = facts.get(c.id);
    facts.set(
      c.id,
      had
        ? {
            ...had,
            kev: had.kev ?? c.kev,
            epss: had.epss ?? c.epss,
            written: had.written ?? c.written,
            tldr: had.written ? had.tldr : c.tldr,
          }
        : c
    );
  };
  for (const c of latest) add(c);
  for (const c of kev) if (c.products.includes(slug)) add(c);
  for (const c of writeups) {
    if (!c.products.includes(slug)) continue;
    add({
      id: c.id,
      published: c.published,
      title: c.title,
      cvss: c.cvss,
      severity: c.severity,
      kev: c.kev?.added ?? null,
      epss: c.epss?.score ?? null,
      tldr: c.writeup?.tldr.text ?? null,
      written: c.written,
    });
  }
  const events: FeedEvent[] = [];
  for (const c of facts.values()) {
    const name = shortTitle(c.title, 100);
    const line = factLine(c);
    events.push({
      kind: 'new',
      id: c.id,
      date: c.published,
      title: `${c.id}: ${name}`,
      text: line ? `${line}. ${c.title}` : c.title,
    });
    if (c.kev) {
      events.push({
        kind: 'kev',
        id: c.id,
        date: c.kev,
        title: `Exploited: ${c.id} added to CISA KEV`,
        text: `CISA added ${c.id} (${name}) to its Known Exploited Vulnerabilities catalog.`,
      });
    }
    if (c.written && c.tldr) {
      events.push({
        kind: 'writeup',
        id: c.id,
        date: c.written,
        title: `Write-up: ${c.id}: ${name}`,
        text: c.tldr,
      });
    }
  }
  return events
    .filter((e) => !Number.isNaN(Date.parse(e.date)))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id))
    .slice(0, max);
}

const ANCHOR: Record<FeedEvent['kind'], string> = { new: '', kev: '#kev', writeup: '#write-up' };

export function renderProductFeed(
  product: { slug: string; name: string },
  events: FeedEvent[],
  site: string,
  built = new Date()
): string {
  const items = events
    .map((e) => {
      const url = `${site}/security/cve/${e.id}`;
      return `
    <item>
      <title>${xml(e.title)}</title>
      <link>${xml(url)}</link>
      <guid isPermaLink="false">${xml(`${url}${ANCHOR[e.kind]}`)}</guid>
      <pubDate>${new Date(e.date).toUTCString()}</pubDate>
      <description>${xml(e.text)}</description>
    </item>`;
    })
    .join('');
  const self = `${site}${productFeedPath(product.slug)}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(`${product.name} CVEs: DevOps Daily`)}</title>
    <link>${xml(`${site}/security/products/${product.slug}`)}</link>
    <description>${xml(`New ${product.name} CVEs, CISA KEV additions and write-ups.`)}</description>
    <language>en</language>
    <lastBuildDate>${built.toUTCString()}</lastBuildDate>
    <atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/>${items}
  </channel>
</rss>
`;
}
