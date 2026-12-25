// Build-time data for the /security pages. scripts/fetch-security-data.ts
// writes the snapshot before `next build`; every page reads it from here. A
// missing or broken snapshot means no static CVE or product pages, never a
// failed build.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isCveDetail, isListItem, isProduct, isStats } from './api';
import type { StaticRule } from './links';
import { parsePatchFirst } from './patch-first';
import type { CveDetail, CveListItem, KevDay, SecuritySnapshot } from './types';

export const SNAPSHOT_FILE = path.join(process.cwd(), '.cache', 'security', 'snapshot.json');

/**
 * Static CVE write-up pages per build. Next 16 writes about 8 files per page
 * (HTML, RSC payload and segment prefetch files), the site was at about
 * 9,250 files in Dec 2026 and Cloudflare Pages refuses more than 20,000, so
 * 1,000 pages leave room for the rest of the site to grow. KEV write-ups come
 * first, then the newest write-ups.
 */
export const MAX_STATIC_CVE_PAGES = 1_000;
/** Product pages, for the products with the most static write-ups. */
export const MAX_STATIC_PRODUCT_PAGES = 60;
/** A product gets a page from this many static write-ups. */
export const MIN_PRODUCT_PAGE_CVES = 2;
/** From this many write-ups a product page is indexed and in the sitemap. */
export const MIN_INDEXED_PRODUCT_CVES = 3;
/** Days in the KEV sparkline on /security. */
export const KEV_DAYS = 30;
/**
 * Placeholder param for a build with no data: `output: 'export'` fails on a
 * dynamic route whose generateStaticParams returns nothing. The page renders
 * a short noindex notice and stays out of the sitemap.
 */
export const EMPTY_PARAM = 'none';

const EMPTY: SecuritySnapshot = {
  fetchedAt: '',
  cves: [],
  products: [],
  recentKev: null,
  latestCritical: null,
  stats: null,
  kevDaily: null,
  kevDailyAt: null,
  patchFirst: null,
};

let cached: { file: string; data: SecuritySnapshot } | null = null;

/** Parse and check a snapshot; anything malformed is dropped item by item. */
export function parseSnapshot(raw: unknown): SecuritySnapshot {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const o = raw as Partial<SecuritySnapshot>;
  const list = <T>(v: unknown, ok: (x: unknown) => x is T): T[] =>
    Array.isArray(v) ? v.filter(ok) : [];
  const seen = new Set<string>();
  const cves = list(o.cves, isCveDetail)
    .filter((c) => c.writeup !== null && !seen.has(c.id) && seen.add(c.id))
    .slice(0, MAX_STATIC_CVE_PAGES);
  return {
    fetchedAt: typeof o.fetchedAt === 'string' ? o.fetchedAt : '',
    cves,
    products: list(o.products, isProduct),
    recentKev: Array.isArray(o.recentKev) ? o.recentKev.filter(isListItem) : null,
    latestCritical: Array.isArray(o.latestCritical) ? o.latestCritical.filter(isListItem) : null,
    stats: isStats(o.stats) ? o.stats : null,
    kevDaily: parseKevDaily(o.kevDaily),
    kevDailyAt: parseKevDailyAt(o.kevDailyAt, o.kevDaily),
    patchFirst: parsePatchFirst(o.patchFirst),
  };
}

function parseKevDaily(v: unknown): KevDay[] | null {
  if (!Array.isArray(v) || v.length !== KEV_DAYS) return null;
  const ok = v.every(
    (d) =>
      d &&
      typeof d.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
      Number.isInteger(d.count) &&
      d.count >= 0
  );
  return ok ? v.map((d) => ({ date: d.date, count: d.count })) : null;
}

/** The count time, only when it falls on the last counted day. */
function parseKevDailyAt(at: unknown, daily: unknown): string | null {
  const days = parseKevDaily(daily);
  if (!days || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
  const utc = new Date(Date.parse(at)).toISOString();
  return utc.slice(0, 10) === days.at(-1)!.date ? utc : null;
}

export function loadSnapshot(
  file = process.env.SECURITY_SNAPSHOT_FILE || SNAPSHOT_FILE
): SecuritySnapshot {
  if (cached?.file === file) return cached.data;
  let data = EMPTY;
  try {
    data = parseSnapshot(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    console.warn(`Security: no snapshot at ${file} (${String(error)}); building no CVE pages.`);
  }
  cached = { file, data };
  return data;
}

export function getStaticCves(): CveDetail[] {
  return loadSnapshot().cves;
}

export function getStaticCve(id: string): CveDetail | null {
  return getStaticCves().find((c) => c.id === id) ?? null;
}

/** Lets client-rendered rows link straight to static pages that exist. */
export function getStaticRule(): StaticRule {
  const snap = loadSnapshot();
  if (!snap.cves.length || !snap.fetchedAt) return { builtAt: null, minWritten: null };
  if (snap.cves.length < MAX_STATIC_CVE_PAGES) return { builtAt: snap.fetchedAt, minWritten: null };
  const others = snap.cves.filter((c) => !c.kev && c.written).map((c) => c.written!);
  // Only KEV write-ups fit: no non-KEV write-up has a page.
  return {
    builtAt: snap.fetchedAt,
    minWritten: others.length ? others.sort()[0]! : snap.fetchedAt,
  };
}

export function staticCveIds(): Set<string> {
  return new Set(getStaticCves().map((c) => c.id));
}

export interface ProductPage {
  slug: string;
  name: string;
  category: string;
  categoryName: string;
  /** All CVEs the API links to the product. */
  total: number;
  cves: CveDetail[];
}

/** Products with enough static write-ups for a page of their own. */
export function getProductPages(): ProductPage[] {
  return productPagesOf(loadSnapshot());
}

export function productPagesOf(snap: SecuritySnapshot): ProductPage[] {
  const byProduct = new Map<string, CveDetail[]>();
  for (const c of snap.cves) {
    for (const slug of c.products) byProduct.set(slug, [...(byProduct.get(slug) ?? []), c]);
  }
  return snap.products
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      categoryName: p.category_name,
      total: p.count,
      cves: byProduct.get(p.slug) ?? [],
    }))
    .filter((p) => p.cves.length >= MIN_PRODUCT_PAGE_CVES)
    .sort((a, b) => b.cves.length - a.cves.length || a.name.localeCompare(b.name))
    .slice(0, MAX_STATIC_PRODUCT_PAGES);
}

/** Days after publication or the KEV listing that any write-up is indexed. */
export const INDEX_RECENT_DAYS = 90;
/** Days after publication that a CVSS 9+ write-up is indexed. */
export const INDEX_CRITICAL_DAYS = 365;
export const INDEX_MIN_CVSS = 9;
/**
 * EPSS percentile from which a write-up of any age is indexed: the top 0.1%.
 * A score of 0.5 kept more than half of the KEV write-ups (Dec 2026).
 */
export const INDEX_MIN_EPSS_PERCENTILE = 0.999;

export type IndexContext = Pick<SecuritySnapshot, 'fetchedAt' | 'patchFirst'>;

/**
 * Whether a static write-up is indexed and in the sitemap; the rest are
 * built with noindex,follow. Ages count from the snapshot's fetch time, so a
 * build gives the same answer whenever it runs.
 */
export function isIndexedCve(cve: CveDetail, snap: IndexContext): boolean {
  const now = Date.parse(snap.fetchedAt);
  const within = (date: string | undefined, days: number) =>
    !!date && (now - Date.parse(date)) / 86_400_000 <= days;
  return (
    within(cve.published, INDEX_RECENT_DAYS) ||
    within(cve.kev?.added, INDEX_RECENT_DAYS) ||
    ((cve.cvss ?? 0) >= INDEX_MIN_CVSS && within(cve.published, INDEX_CRITICAL_DAYS)) ||
    (cve.epss?.percentile ?? 0) >= INDEX_MIN_EPSS_PERCENTILE ||
    !!snap.patchFirst?.items.some((item) => item.id === cve.id)
  );
}

/**
 * Thin product pages, and those that list only noindexed write-ups, stay out
 * of search results and the sitemap.
 */
export function isIndexedProduct(page: ProductPage, snap: IndexContext = loadSnapshot()): boolean {
  return (
    page.cves.length >= MIN_INDEXED_PRODUCT_CVES && page.cves.some((c) => isIndexedCve(c, snap))
  );
}

export function getProductPage(slug: string): ProductPage | null {
  return getProductPages().find((p) => p.slug === slug) ?? null;
}

/** Static params with the placeholder when there is nothing to build. */
export function withPlaceholder<K extends string>(key: K, values: string[]): Record<K, string>[] {
  const list = values.length ? values : [EMPTY_PARAM];
  return list.map((v) => ({ [key]: v }) as Record<K, string>);
}

/** A static write-up as a list row. */
export function toListItem(c: CveDetail): CveListItem {
  return {
    id: c.id,
    published: c.published,
    title: c.title,
    cvss: c.cvss,
    severity: c.severity,
    kev: c.kev?.added ?? null,
    epss: c.epss?.score ?? null,
    tier: c.tier,
    products: c.products,
    tldr: c.writeup?.tldr.text ?? null,
    written: c.written,
  };
}
