// Client for the devops-daily-security Worker's read-only JSON API. Used by
// the browser (search, filters, detail view) and by
// scripts/fetch-security-data.ts at build time.

import type {
  CveDetail,
  CveList,
  CveListItem,
  SecurityProduct,
  SecurityStats,
  Severity,
} from './types';
import { SEVERITIES } from './types';

export const SECURITY_API_URL = (
  process.env.NEXT_PUBLIC_SECURITY_API_URL || 'https://devops-daily-security.bobbyiliev.workers.dev'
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

export function getStats(signal?: AbortSignal): Promise<SecurityStats> {
  return apiGet<SecurityStats>('/stats', { signal });
}

export function isListItem(v: unknown): v is CveListItem {
  const o = v as CveListItem;
  return (
    !!o &&
    typeof o === 'object' &&
    isCveId(o.id) &&
    typeof o.title === 'string' &&
    typeof o.published === 'string' &&
    Array.isArray(o.products)
  );
}

export function isProduct(v: unknown): v is SecurityProduct {
  const o = v as SecurityProduct;
  return (
    !!o &&
    typeof o === 'object' &&
    typeof o.slug === 'string' &&
    SLUG_RE.test(o.slug) &&
    typeof o.name === 'string'
  );
}

function isClaim(v: unknown): boolean {
  const o = v as { text?: unknown; sources?: unknown };
  return !!o && typeof o.text === 'string' && Array.isArray(o.sources);
}

/** Enough structure to render a page without crashing; React escapes the text. */
export function isCveDetail(v: unknown): v is CveDetail {
  const o = v as CveDetail;
  if (!o || typeof o !== 'object' || !isCveId(o.id) || typeof o.title !== 'string') return false;
  if (typeof o.description !== 'string' || typeof o.published !== 'string') return false;
  if (!Array.isArray(o.products) || !Array.isArray(o.refs) || !Array.isArray(o.advisories))
    return false;
  if (o.writeup !== null) {
    const w = o.writeup;
    if (!w || typeof w !== 'object' || !isClaim(w.tldr)) return false;
    if (!w.how_scary || typeof w.how_scary.level !== 'string') return false;
    for (const k of ['affected', 'how_to_check', 'fix', 'sources'] as const) {
      if (!Array.isArray(w[k])) return false;
    }
  }
  return true;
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
