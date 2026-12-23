#!/usr/bin/env tsx
// Reads the CVE data for the /security pages from the devops-daily-security
// Worker's JSON API and writes .cache/security/snapshot.json (read by the
// pages at build time), public/security/feed.xml, one feed per product page
// in public/security/feeds/ and public/security/patch-this-first.json (for the
// newsletter). Runs before `next build`.
// The snapshot is also published as /security/snapshot.json. When the API is
// down or answers in part, the build takes the missing write-ups from the live
// copy, so pages that are online stay online. With no copy the build goes on
// with no static CVE pages.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  apiGet,
  isCveDetail,
  isListItem,
  isProduct,
  isStats,
  SECURITY_API_URL,
} from '../lib/security/api';
import {
  KEV_DAYS,
  MAX_STATIC_CVE_PAGES,
  parseSnapshot,
  productPagesOf,
  SNAPSHOT_FILE,
} from '../lib/security/snapshot';
import { daysBefore } from '../lib/security/format';
import { productFeedEvents, productFeedPath, renderProductFeed, xml } from '../lib/security/feeds';
import {
  PATCH_FIRST_DAYS,
  PATCH_FIRST_JSON_PATH,
  parsePatchFirst,
  patchFirstJson,
  patchFromKev,
} from '../lib/security/patch-first';
import type {
  CveDetail,
  CveListItem,
  KevDay,
  PatchFirst,
  SecuritySnapshot,
} from '../lib/security/types';

const FEED_FILE = path.join(process.cwd(), 'public', 'security', 'feed.xml');
const PUBLIC_DIR = path.join(process.cwd(), 'public');
const FEEDS_DIR = path.join(PUBLIC_DIR, 'security', 'feeds');
const PUBLIC_SNAPSHOT_FILE = path.join(process.cwd(), 'public', 'security', 'snapshot.json');
const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://devops-daily.com';
const API = (process.env.SECURITY_API_URL || SECURITY_API_URL).replace(/\/$/, '');
const FEED_ITEMS = 50;
/** Bulk pages per build, as a stop for a cursor that never ends. */
const MAX_BULK_PAGES = Math.ceil(MAX_STATIC_CVE_PAGES / 100) * 2 + 2;

/** Newest CVEs per product feed, from the API's product list. */
const FEED_LATEST = 30;

type Get = <T>(p: string) => Promise<T>;

/**
 * Waits so that no more than `max` calls start in any `windowMs`. The API
 * allows 120 requests a minute per IP on cache misses.
 */
export function rateLimiter(
  max: number,
  windowMs: number,
  now = () => Date.now(),
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
): () => Promise<void> {
  const starts: number[] = [];
  return async () => {
    for (;;) {
      const t = now();
      while (starts.length && t - starts[0]! >= windowMs) starts.shift();
      if (starts.length < max) {
        starts.push(t);
        return;
      }
      await sleep(windowMs - (t - starts[0]!) + 50);
    }
  };
}

const slot = rateLimiter(100, 60_000);

const defaultGet: Get = async (p) => {
  await slot();
  return apiGet(p, { base: API, timeoutMs: 20_000 });
};

/** The snapshot of the live site, or null. */
async function livePrevious(): Promise<SecuritySnapshot | null> {
  try {
    const res = await fetch(`${SITE}/security/snapshot.json`, {
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok ? parseSnapshot(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Written Tier A CVEs, newest write-up first, until `max` or the end.
 * `complete` is false when a page could not be read.
 */
async function bulk(
  get: Get,
  kev: '1' | '0',
  max: number
): Promise<{ cves: CveDetail[]; complete: boolean }> {
  const out: CveDetail[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_BULK_PAGES && out.length < max; page++) {
    const qs = new URLSearchParams({ kev, limit: '100' });
    if (cursor) qs.set('cursor', cursor);
    let r: { items?: unknown[]; next?: unknown };
    try {
      r = await get(`/tier-a?${qs}`);
    } catch (error) {
      console.warn(
        `Security: /tier-a?${qs} failed (${String(error)}); keeping ${out.length} write-ups.`
      );
      return { cves: out, complete: false };
    }
    if (!Array.isArray(r?.items)) return { cves: out, complete: false };
    for (const item of r.items) {
      if (isCveDetail(item) && item.writeup && out.length < max) out.push(item);
    }
    cursor = typeof r?.next === 'string' ? r.next : null;
    if (!cursor) break;
  }
  return { cves: out, complete: true };
}

/** Pages of 50 for the KEV scan; the catalog had about 1,900 CVEs in Dec 2026. */
const MAX_KEV_PAGES = 80;

/**
 * Every CVE in the KEV catalog. The API has no per-day count and /kev stops
 * at 50, so this reads them all (sorted by publish date, so an old CVE added
 * today can be on any page). null when the scan fails or does not finish.
 */
export async function scanKev(get: Get): Promise<CveListItem[] | null> {
  const out: CveListItem[] = [];
  let cursor: string | null = null;
  try {
    for (let page = 0; page < MAX_KEV_PAGES; page++) {
      const qs = new URLSearchParams({ kev: '1', limit: '50' });
      if (cursor) qs.set('cursor', cursor);
      const r = await get<{ items?: unknown[]; next?: unknown }>(`/cves?${qs}`);
      for (const item of Array.isArray(r?.items) ? r.items : []) {
        if (isListItem(item) && item.kev) out.push(item);
      }
      cursor = typeof r?.next === 'string' ? r.next : null;
      if (!cursor) return out;
    }
    console.warn(`Security: KEV scan stopped after ${MAX_KEV_PAGES} pages; no KEV chart.`);
  } catch (error) {
    console.warn(`Security: KEV scan failed (${String(error)}); no KEV chart.`);
  }
  return null;
}

/** CVEs added to KEV per day for the last KEV_DAYS days, today included. */
export function kevDays(items: CveListItem[], now: Date): KevDay[] {
  const days = Array.from({ length: KEV_DAYS }, (_, i) =>
    daysBefore(now.toISOString(), KEV_DAYS - 1 - i)
  );
  const counts = new Map(days.map((d) => [d, 0]));
  for (const item of items) {
    const day = item.kev!.slice(0, 10);
    if (counts.has(day)) counts.set(day, counts.get(day)! + 1);
  }
  return days.map((date) => ({ date, count: counts.get(date)! }));
}

/** null when the scan fails or does not finish: no chart beats a wrong one. */
export async function kevDaily(get: Get, now: Date): Promise<KevDay[] | null> {
  const items = await scanKev(get);
  return items ? kevDays(items, now) : null;
}

/** The API's ranked list, or this week's KEV entries when it has none. */
async function patchFirst(
  get: Get,
  recentKev: CveListItem[] | null,
  since: string,
  now: Date
): Promise<PatchFirst | null> {
  try {
    const pf = parsePatchFirst(await get<unknown>('/patch-first'));
    if (pf) return pf;
  } catch (error) {
    console.warn(`Security: /patch-first failed (${String(error)}).`);
  }
  return recentKev ? patchFromKev(recentKev, since, now.toISOString()) : null;
}

/** KEV write-ups first (they matter most and stay), then the newest others. */
export async function fetchSnapshot(
  get: Get = defaultGet,
  now = new Date(),
  previous: () => Promise<SecuritySnapshot | null> = async () => null
): Promise<SecuritySnapshot> {
  return (await fetchAll(get, now, previous)).snapshot;
}

/** The snapshot, plus the full KEV list for the product feeds. */
export async function fetchAll(
  get: Get = defaultGet,
  now = new Date(),
  previous: () => Promise<SecuritySnapshot | null> = async () => null
): Promise<{ snapshot: SecuritySnapshot; kev: CveListItem[] | null }> {
  const kev = await bulk(get, '1', MAX_STATIC_CVE_PAGES);
  const others = await bulk(get, '0', MAX_STATIC_CVE_PAGES - kev.cves.length);
  // null, not [], when a list could not be read: the page then says so
  // instead of claiming there was nothing.
  const items = async (p: string): Promise<unknown[] | null> => {
    try {
      const r = await get<{ items?: unknown[] }>(p);
      return Array.isArray(r?.items) ? r.items : null;
    } catch (error) {
      console.warn(`Security: ${p} failed (${String(error)}).`);
      return null;
    }
  };
  // The last 7 calendar days, today included.
  const since = daysBefore(now.toISOString(), PATCH_FIRST_DAYS - 1);
  const [products, recentKev, latestCritical, stats, allKev] = await Promise.all([
    items('/products').then((l) => (l ?? []).filter(isProduct)),
    items(`/kev?since=${since}&limit=20`).then((l) => l?.filter(isListItem) ?? null),
    items('/cves?severity=critical&limit=12').then((l) => l?.filter(isListItem) ?? null),
    get<unknown>('/stats')
      .then((s) => (isStats(s) ? s : null))
      .catch(() => null),
    scanKev(get),
  ]);
  const weekKev = recentKev || allKev ? [...(recentKev ?? []), ...(allKev ?? [])] : null;
  let patch = await patchFirst(get, weekKev, since, now);
  let cves = [...kev.cves, ...others.cves];
  let fetchedAt = now.toISOString();
  if (!kev.complete || !others.complete || !cves.length || !products.length) {
    const old = await previous();
    if (old?.cves.length) {
      const read = new Set(cves.map((c) => c.id));
      const all = [...cves, ...old.cves.filter((c) => !read.has(c.id))];
      cves = [...all.filter((c) => c.kev), ...all.filter((c) => !c.kev)].slice(
        0,
        MAX_STATIC_CVE_PAGES
      );
      // Write-ups newer than the old copy may have no page: rows must not link to one.
      fetchedAt = old.fetchedAt;
      if (!products.length) products.push(...old.products);
      patch ??= old.patchFirst;
      console.warn(`Security: API answer incomplete; ${cves.length} write-ups with the live copy.`);
    }
  }
  return {
    snapshot: {
      fetchedAt,
      cves,
      products,
      recentKev,
      latestCritical,
      stats,
      kevDaily: allKev ? kevDays(allKev, now) : null,
      kevDailyAt: allKev ? now.toISOString() : null,
      patchFirst: patch,
    },
    kev: allKev,
  };
}

/** One RSS file per product page: path under public/ and its XML. */
export async function productFeeds(
  get: Get,
  snapshot: SecuritySnapshot,
  kev: CveListItem[] | null,
  built = new Date()
): Promise<{ file: string; body: string }[]> {
  const out: { file: string; body: string }[] = [];
  for (const page of productPagesOf(snapshot)) {
    let latest: CveListItem[] = [];
    try {
      const r = await get<{ items?: unknown[] }>(`/products/${page.slug}?limit=${FEED_LATEST}`);
      latest = (Array.isArray(r?.items) ? r.items : []).filter(isListItem);
    } catch (error) {
      console.warn(`Security: /products/${page.slug} failed (${String(error)}).`);
    }
    const events = productFeedEvents(page.slug, latest, kev ?? [], snapshot.cves);
    out.push({
      file: productFeedPath(page.slug),
      body: renderProductFeed(page, events, SITE, built),
    });
  }
  return out;
}

/** RSS of the newest write-ups, like /feed.xml for posts. */
export function renderSecurityFeed(cves: CveDetail[], built = new Date()): string {
  const items = [...cves]
    .filter((c) => c.written)
    .sort((a, b) => (b.written ?? '').localeCompare(a.written ?? ''))
    .slice(0, FEED_ITEMS)
    .map((c) => {
      const url = `${SITE}/security/cve/${c.id}`;
      const date = new Date(c.written ?? c.published);
      return `
    <item>
      <title>${xml(`${c.id}: ${c.title}`)}</title>
      <link>${xml(url)}</link>
      <guid isPermaLink="true">${xml(url)}</guid>
      <pubDate>${Number.isNaN(date.getTime()) ? built.toUTCString() : date.toUTCString()}</pubDate>
      <description>${xml(c.writeup?.tldr.text ?? c.description)}</description>
    </item>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>DevOps Daily: Security</title>
    <link>${SITE}/security</link>
    <description>CVE write-ups: actively exploited, likely to be exploited and critical vulnerabilities, with sources.</description>
    <language>en</language>
    <lastBuildDate>${built.toUTCString()}</lastBuildDate>
    <atom:link href="${SITE}/security/feed.xml" rel="self" type="application/rss+xml"/>${items}
  </channel>
</rss>
`;
}

function write(file: string, body: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, body);
}

async function main() {
  let snapshot: SecuritySnapshot;
  let kev: CveListItem[] | null = null;
  try {
    ({ snapshot, kev } = await fetchAll(defaultGet, new Date(), livePrevious));
    // What the pages will read, so the feeds match the pages.
    snapshot = parseSnapshot(snapshot);
  } catch (error) {
    console.warn(`Security: could not read ${API} (${String(error)}); building no CVE pages.`);
    snapshot = {
      fetchedAt: new Date().toISOString(),
      cves: [],
      products: [],
      recentKev: null,
      latestCritical: null,
      stats: null,
      kevDaily: null,
      kevDailyAt: null,
      patchFirst: null,
    };
  }
  write(SNAPSHOT_FILE, JSON.stringify(snapshot));
  write(PUBLIC_SNAPSHOT_FILE, JSON.stringify(snapshot));
  write(FEED_FILE, renderSecurityFeed(snapshot.cves));
  rmSync(FEEDS_DIR, { recursive: true, force: true });
  let feeds: { file: string; body: string }[] = [];
  try {
    feeds = await productFeeds(defaultGet, snapshot, kev);
  } catch (error) {
    console.warn(`Security: product feeds failed (${String(error)}).`);
  }
  for (const f of feeds) write(path.join(PUBLIC_DIR, f.file), f.body);
  const patchFile = path.join(PUBLIC_DIR, PATCH_FIRST_JSON_PATH);
  if (snapshot.patchFirst) {
    const names = Object.fromEntries(snapshot.products.map((p) => [p.slug, p.name]));
    write(patchFile, JSON.stringify(patchFirstJson(snapshot.patchFirst, names, SITE), null, 2));
  } else {
    rmSync(patchFile, { force: true });
  }
  const kevPages = snapshot.cves.filter((c) => c.kev).length;
  console.log(
    `Security: ${snapshot.cves.length} write-up pages (${kevPages} KEV, cap ${MAX_STATIC_CVE_PAGES}), ${snapshot.products.length} products, ${snapshot.recentKev?.length ?? 'no'} KEV this week, ${feeds.length} product feeds, ${snapshot.patchFirst ? `${snapshot.patchFirst.items.length} to patch first (${snapshot.patchFirst.source})` : 'no patch list'}.`
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)
) {
  void main();
}
