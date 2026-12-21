#!/usr/bin/env tsx
// Reads the CVE data for the /security pages from the devops-daily-security
// Worker's JSON API and writes .cache/security/snapshot.json (read by the
// pages at build time) and public/security/feed.xml. Runs before `next build`.
// The snapshot is also published as /security/snapshot.json. When the API is
// down or answers in part, the build takes the missing write-ups from the live
// copy, so pages that are online stay online. With no copy the build goes on
// with no static CVE pages.

import { mkdirSync, writeFileSync } from 'node:fs';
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
  SNAPSHOT_FILE,
} from '../lib/security/snapshot';
import { daysBefore } from '../lib/security/format';
import type { CveDetail, KevDay, SecuritySnapshot } from '../lib/security/types';

const FEED_FILE = path.join(process.cwd(), 'public', 'security', 'feed.xml');
const PUBLIC_SNAPSHOT_FILE = path.join(process.cwd(), 'public', 'security', 'snapshot.json');
const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://devops-daily.com';
const API = (process.env.SECURITY_API_URL || SECURITY_API_URL).replace(/\/$/, '');
const FEED_ITEMS = 50;
/** Bulk pages per build, as a stop for a cursor that never ends. */
const MAX_BULK_PAGES = Math.ceil(MAX_STATIC_CVE_PAGES / 100) * 2 + 2;

type Get = <T>(p: string) => Promise<T>;

const defaultGet: Get = (p) => apiGet(p, { base: API, timeoutMs: 20_000 });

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
 * CVEs added to KEV per day for the last KEV_DAYS days, today included. The
 * API has no per-day count and /kev stops at 50, so this reads every KEV CVE
 * (sorted by publish date, so an old CVE added today can be on any page).
 * null when the scan fails or does not finish: no chart beats a wrong one.
 */
export async function kevDaily(get: Get, now: Date): Promise<KevDay[] | null> {
  const days = Array.from({ length: KEV_DAYS }, (_, i) =>
    daysBefore(now.toISOString(), KEV_DAYS - 1 - i)
  );
  const counts = new Map(days.map((d) => [d, 0]));
  let cursor: string | null = null;
  try {
    for (let page = 0; page < MAX_KEV_PAGES; page++) {
      const qs = new URLSearchParams({ kev: '1', limit: '50' });
      if (cursor) qs.set('cursor', cursor);
      const r = await get<{ items?: unknown[]; next?: unknown }>(`/cves?${qs}`);
      for (const item of Array.isArray(r?.items) ? r.items : []) {
        if (!isListItem(item) || !item.kev) continue;
        const day = item.kev.slice(0, 10);
        if (counts.has(day)) counts.set(day, counts.get(day)! + 1);
      }
      cursor = typeof r?.next === 'string' ? r.next : null;
      if (!cursor) return days.map((date) => ({ date, count: counts.get(date)! }));
    }
    console.warn(`Security: KEV scan stopped after ${MAX_KEV_PAGES} pages; no KEV chart.`);
  } catch (error) {
    console.warn(`Security: KEV scan failed (${String(error)}); no KEV chart.`);
  }
  return null;
}

/** KEV write-ups first (they matter most and stay), then the newest others. */
export async function fetchSnapshot(
  get: Get = defaultGet,
  now = new Date(),
  previous: () => Promise<SecuritySnapshot | null> = async () => null
): Promise<SecuritySnapshot> {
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
  const [products, recentKev, latestCritical, stats, kevDays] = await Promise.all([
    items('/products').then((l) => (l ?? []).filter(isProduct)),
    // The last 7 calendar days, today included.
    items(`/kev?since=${daysBefore(now.toISOString(), 6)}&limit=20`).then(
      (l) => l?.filter(isListItem) ?? null
    ),
    items('/cves?severity=critical&limit=12').then((l) => l?.filter(isListItem) ?? null),
    get<unknown>('/stats')
      .then((s) => (isStats(s) ? s : null))
      .catch(() => null),
    kevDaily(get, now),
  ]);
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
      console.warn(`Security: API answer incomplete; ${cves.length} write-ups with the live copy.`);
    }
  }
  return {
    fetchedAt,
    cves,
    products,
    recentKev,
    latestCritical,
    stats,
    kevDaily: kevDays,
  };
}

function xml(s: string): string {
  return s.replace(
    /[<>&'"]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!
  );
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
  try {
    snapshot = await fetchSnapshot(defaultGet, new Date(), livePrevious);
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
    };
  }
  write(SNAPSHOT_FILE, JSON.stringify(snapshot));
  write(PUBLIC_SNAPSHOT_FILE, JSON.stringify(snapshot));
  write(FEED_FILE, renderSecurityFeed(snapshot.cves));
  const kev = snapshot.cves.filter((c) => c.kev).length;
  console.log(
    `Security: ${snapshot.cves.length} write-up pages (${kev} KEV, cap ${MAX_STATIC_CVE_PAGES}), ${snapshot.products.length} products, ${snapshot.recentKev?.length ?? 'no'} KEV this week.`
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)
) {
  void main();
}
