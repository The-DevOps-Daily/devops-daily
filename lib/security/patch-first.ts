// "Patch this first": the week's most urgent CVEs, ranked by the security
// API (/api/v1/patch-first). The build renders /security/patch-this-first and
// writes the same list as JSON for the weekly newsletter.

import { isPatchItem } from './api';
import { formatDate, formatEpss, shortTitle } from './format';
import type { CveListItem, PatchFirst, PatchItem } from './types';

export const PATCH_FIRST_PATH = '/security/patch-this-first';
/** Build-time copy for the newsletter: https://devops-daily.com/security/patch-this-first.json */
export const PATCH_FIRST_JSON_PATH = '/security/patch-this-first.json';
export const PATCH_FIRST_DAYS = 7;
export const PATCH_FIRST_MAX = 20;
/** EPSS from which a score counts as high (the API's Tier A line). */
export const HIGH_EPSS = 0.1;

const isDay = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** Rows without a reason to show are dropped. */
export function parsePatchFirst(v: unknown): PatchFirst | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isDay(o.since) || typeof o.generated !== 'string' || Number.isNaN(Date.parse(o.generated)))
    return null;
  if (!Array.isArray(o.items)) return null;
  return {
    since: o.since,
    generated: o.generated,
    source: o.source === 'kev' ? 'kev' : 'api',
    items: o.items.filter((i) => isPatchItem(i) && patchWhy(i) !== '').slice(0, PATCH_FIRST_MAX),
  };
}

/** Without the API's list: this week's KEV entries, likeliest to be exploited first. */
export function patchFromKev(items: CveListItem[], since: string, generated: string): PatchFirst {
  const byId = new Map(items.map((i) => [i.id, i]));
  const sorted = [...byId.values()]
    .filter((i) => i.kev && i.kev >= since)
    .sort(
      (a, b) =>
        (b.epss ?? 0) - (a.epss ?? 0) ||
        (b.cvss ?? 0) - (a.cvss ?? 0) ||
        b.kev!.localeCompare(a.kev!)
    );
  return {
    since,
    generated,
    source: 'kev',
    items: sorted.slice(0, PATCH_FIRST_MAX).map((i) => ({
      ...i,
      cvss_vector: null,
      kev_due: null,
      ransomware: false,
      epss_pct: null,
      group: 'kev' as const,
    })),
  };
}

const metric = (vector: string | null, m: string) =>
  !!vector && new RegExp(`/${m}(/|$)`).test(vector);

/** The one-line reason a CVE is on the list, from its facts. */
export function patchWhy(i: PatchItem): string {
  const parts: string[] = [];
  if (i.kev) {
    parts.push(
      `Exploited in the wild: added to CISA KEV on ${formatDate(i.kev)}${i.ransomware ? ', with known ransomware use' : ''}`
    );
  }
  if (i.epss !== null && i.epss >= HIGH_EPSS) {
    const pct = i.epss_pct !== null ? Math.floor(i.epss_pct * 100 + 1e-9) : null;
    parts.push(
      `EPSS ${formatEpss(i.epss)} chance of exploitation in the next 30 days${pct !== null && pct >= 90 ? `, higher than ${pct}% of CVEs` : ''}`
    );
  }
  if (metric(i.cvss_vector, 'AV:N') && metric(i.cvss_vector, 'PR:N')) {
    const ui = metric(i.cvss_vector, 'UI:N') ? ' or user action' : '';
    parts.push(
      `${i.cvss !== null ? `CVSS ${i.cvss.toFixed(1)}, ` : ''}reachable over the network with no login${ui}`
    );
  }
  if (i.kev_due) parts.push(`CISA deadline ${formatDate(i.kev_due)}`);
  if (!parts.length && i.cvss !== null) parts.push(`CVSS ${i.cvss.toFixed(1)}`);
  return parts.length ? `${parts.join('. ')}.` : '';
}

/** Last day of the window, YYYY-MM-DD. */
export function patchUntil(pf: PatchFirst): string {
  const d = new Date(`${pf.since}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + PATCH_FIRST_DAYS - 1);
  return d.toISOString().slice(0, 10);
}

export interface PatchFirstJson {
  url: string;
  since: string;
  until: string;
  generated: string;
  source: PatchFirst['source'];
  items: {
    rank: number;
    id: string;
    title: string;
    url: string;
    why: string;
    cvss: number | null;
    severity: string | null;
    exploited: boolean;
    epss: number | null;
    products: string[];
  }[];
}

/** The newsletter's "Patch this first" block reads this; null patch list = no file. */
export function patchFirstJson(
  pf: PatchFirst,
  names: Record<string, string>,
  site: string
): PatchFirstJson {
  return {
    url: `${site}${PATCH_FIRST_PATH}`,
    since: pf.since,
    until: patchUntil(pf),
    generated: pf.generated,
    source: pf.source,
    items: pf.items.map((i, n) => ({
      rank: n + 1,
      id: i.id,
      title: shortTitle(i.title, 100),
      url: `${site}/security/cve/${i.id}`,
      why: patchWhy(i),
      cvss: i.cvss,
      severity: i.severity,
      exploited: !!i.kev,
      epss: i.epss,
      products: i.products.map((s) => names[s]).filter((s): s is string => !!s),
    })),
  };
}
