// Client for the devops-daily-security Worker's read-only JSON API. Used by
// the browser (search, filters, detail view) and by
// scripts/fetch-security-data.ts at build time.

import type {
  CveDetail,
  CveList,
  CveListItem,
  PatchItem,
  SecurityProduct,
  SecurityStats,
  Severity,
} from './types';
import { SCARY_LEVELS, SEVERITIES } from './types';

export const SECURITY_API_URL = (
  process.env.NEXT_PUBLIC_SECURITY_API_URL || 'https://security-api.devops-daily.com'
).replace(/\/$/, '');

const CVE_ID_RE = /^CVE-\d{4}-\d{4,8}$/;
const CVE_INPUT_RE = /^\s*cve-(\d{4})-(\d{4,8})\s*$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_RE = /^[a-z0-9-]{1,60}$/;

/** "cve-2024-3400 " -> "CVE-2024-3400"; anything else -> null. */
export function normalizeCveId(raw: string | null | undefined): string | null {
  const m = CVE_INPUT_RE.exec(raw ?? '');
  return m ? `CVE-${m[1]}-${m[2]}` : null;
}

export function isCveId(id: unknown): id is string {
  return typeof id === 'string' && CVE_ID_RE.test(id);
}

export interface CveFilters {
  q?: string;
  severity?: Severity | '';
  product?: string;
  kev?: boolean;
  /** YYYY-MM-DD, inclusive. */
  from?: string;
  /** Only CVEs with a full write-up tier (A). */
  tierA?: boolean;
  cursor?: string | null;
  limit?: number;
}

/** Filters to the API query string. Invalid values are dropped, never sent. */
export function cveQuery(f: CveFilters): string {
  const p = new URLSearchParams();
  const q = (f.q ?? '').trim().slice(0, 120);
  if (q) p.set('q', q);
  if (f.severity && SEVERITIES.includes(f.severity)) p.set('severity', f.severity);
  if (f.product && SLUG_RE.test(f.product)) p.set('product', f.product);
  if (f.kev) p.set('kev', '1');
  if (f.from && DATE_RE.test(f.from)) p.set('from', f.from);
  if (f.tierA) p.set('tier', 'a');
  if (f.cursor) p.set('cursor', f.cursor);
  if (f.limit) p.set('limit', String(Math.min(Math.max(Math.round(f.limit), 1), 50)));
  return p.toString();
}

export class SecurityApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export async function apiGet<T>(
  path: string,
  {
    signal,
    timeoutMs = 10_000,
    base = SECURITY_API_URL,
  }: { signal?: AbortSignal; timeoutMs?: number; base?: string } = {}
): Promise<T> {
  // AbortSignal.any and AbortSignal.timeout are too new for the browsers the site supports.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  if (signal?.aborted) ctrl.abort();
  try {
    return await request<T>(`${base}/api/v1${path}`, ctrl.signal);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function request<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { accept: 'application/json' } });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: unknown };
      if (typeof body?.error === 'string') message = body.error;
    } catch {
      // Not JSON; keep the status line.
    }
    throw new SecurityApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export function listCves(f: CveFilters, signal?: AbortSignal): Promise<CveList> {
  const qs = cveQuery(f);
  return apiGet<CveList>(`/cves${qs ? `?${qs}` : ''}`, { signal }).then((r) => ({
    items: (Array.isArray(r?.items) ? r.items : []).filter(isListItem),
    next: typeof r?.next === 'string' ? r.next : null,
  }));
}

export function getCve(id: string, signal?: AbortSignal): Promise<CveDetail> {
  if (!isCveId(id)) return Promise.reject(new SecurityApiError(400, 'Invalid CVE id'));
  return apiGet<CveDetail>(`/cves/${id}`, { signal }).then((d) => {
    if (!isCveDetail(d)) throw new SecurityApiError(502, 'Unexpected answer');
    return d;
  });
}

export function getProducts(signal?: AbortSignal): Promise<SecurityProduct[]> {
  return apiGet<{ items: SecurityProduct[] }>('/products', { signal }).then((r) =>
    (Array.isArray(r?.items) ? r.items : []).filter(isProduct)
  );
}

export function getStats(signal?: AbortSignal): Promise<SecurityStats | null> {
  return apiGet<unknown>('/stats', { signal }).then((s) => (isStats(s) ? s : null));
}

// Shape checks for API data. Every field the pages read is checked, so a
// partial or changed answer drops that record instead of failing the build.

const str = (v: unknown): v is string => typeof v === 'string';
const strOrNull = (v: unknown) => v === null || typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v: unknown) => v === null || num(v);
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const arrayOf = (v: unknown, ok: (x: unknown) => boolean) => Array.isArray(v) && v.every(ok);
const tier = (v: unknown) => v === 'A' || v === 'B';

export function isListItem(v: unknown): v is CveListItem {
  return (
    obj(v) &&
    isCveId(v.id) &&
    str(v.title) &&
    str(v.published) &&
    numOrNull(v.cvss) &&
    strOrNull(v.severity) &&
    strOrNull(v.kev) &&
    numOrNull(v.epss) &&
    tier(v.tier) &&
    arrayOf(v.products, str) &&
    strOrNull(v.tldr) &&
    strOrNull(v.written)
  );
}

const GROUPS = new Set(['kev', 'epss', 'critical']);

export function isPatchItem(v: unknown): v is PatchItem {
  if (!isListItem(v)) return false;
  const o = v as unknown as Record<string, unknown>;
  return (
    strOrNull(o.cvss_vector) &&
    strOrNull(o.kev_due) &&
    typeof o.ransomware === 'boolean' &&
    numOrNull(o.epss_pct) &&
    GROUPS.has(o.group as string)
  );
}

export function isProduct(v: unknown): v is SecurityProduct {
  return (
    obj(v) &&
    str(v.slug) &&
    SLUG_RE.test(v.slug) &&
    str(v.name) &&
    str(v.category) &&
    str(v.category_name) &&
    num(v.count)
  );
}

export function isStats(v: unknown): v is SecurityStats {
  return obj(v) && num(v.cves) && num(v.tier_a) && num(v.written) && num(v.kev);
}

function isClaim(v: unknown): boolean {
  return obj(v) && str(v.text) && arrayOf(v.sources, num);
}

const LEVELS = new Set(SCARY_LEVELS.map((l) => l.id));

function isWriteup(v: unknown): boolean {
  if (!obj(v) || !isClaim(v.tldr)) return false;
  const hs = v.how_scary;
  if (!obj(hs) || !LEVELS.has(hs.level as never) || !(hs.reason === null || isClaim(hs.reason)))
    return false;
  return (
    arrayOf(v.affected, isClaim) &&
    arrayOf(v.fix, isClaim) &&
    arrayOf(
      v.how_to_check,
      (c) => obj(c) && str(c.command) && strOrNull(c.note) && arrayOf(c.sources, num)
    ) &&
    arrayOf(v.sources, (s) => obj(s) && num(s.n) && str(s.label) && str(s.url))
  );
}

function isKev(v: unknown): boolean {
  return (
    v === null ||
    (obj(v) &&
      str(v.added) &&
      strOrNull(v.due) &&
      strOrNull(v.action) &&
      typeof v.ransomware === 'boolean')
  );
}

function isEpss(v: unknown): boolean {
  return v === null || (obj(v) && num(v.score) && numOrNull(v.percentile) && strOrNull(v.date));
}

function isAdvisory(v: unknown): boolean {
  return (
    obj(v) &&
    str(v.ghsa_id) &&
    arrayOf(
      v.packages,
      (p) =>
        obj(p) && str(p.ecosystem) && str(p.name) && strOrNull(p.vulnerable) && strOrNull(p.patched)
    )
  );
}

/** Enough structure to render a page without crashing; React escapes the text. */
export function isCveDetail(v: unknown): v is CveDetail {
  return (
    obj(v) &&
    isCveId(v.id) &&
    str(v.title) &&
    str(v.description) &&
    str(v.published) &&
    str(v.modified) &&
    strOrNull(v.status) &&
    numOrNull(v.cvss) &&
    strOrNull(v.cvss_version) &&
    strOrNull(v.cvss_vector) &&
    strOrNull(v.severity) &&
    arrayOf(v.cwes, str) &&
    isKev(v.kev) &&
    isEpss(v.epss) &&
    tier(v.tier) &&
    (v.baseline === undefined || LEVELS.has(v.baseline as never)) &&
    arrayOf(v.products, str) &&
    arrayOf(v.refs, (r) => obj(r) && str(r.url)) &&
    arrayOf(v.advisories, isAdvisory) &&
    (v.writeup === null || isWriteup(v.writeup)) &&
    strOrNull(v.written)
  );
}

/** Only http(s) links leave the page; anything else renders as text. */
export function safeUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}
