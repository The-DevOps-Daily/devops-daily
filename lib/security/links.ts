import type { Metadata } from 'next';
import { normalizeCveId } from './api';
import type { CveListItem } from './types';

const CVE_PATH = /^\/security\/cve\/(cve-\d{4}-\d{4,8})\/?$/i;
const PRODUCT_PATH = /^\/security\/products\/([a-z0-9-]{1,60})\/?$/;

/** What the browser needs to know about this build's static write-up pages. */
export interface StaticRule {
  /** When the build read the API; null when it built no write-up pages. */
  builtAt: string | null;
  /** Oldest non-KEV write-up built when the page cap was reached, else null. */
  minWritten: string | null;
}

/**
 * Every CVE lives at /security/cve/<id>. Tier A write-ups are static pages
 * there; for any other id Cloudflare Pages serves security/cve/404.html,
 * which renders the CVE from the API.
 */
export function cvePath(id: string): string {
  return `/security/cve/${id}`;
}

/** Whether this build has a static page for a CVE row the browser got from the API. */
export function hasStaticPage(
  item: Pick<CveListItem, 'tier' | 'written' | 'kev'>,
  rule: StaticRule
): boolean {
  return (
    !!rule.builtAt &&
    item.tier === 'A' &&
    !!item.written &&
    item.written <= rule.builtAt &&
    (rule.minWritten === null || !!item.kev || item.written >= rule.minWritten)
  );
}

/** The CVE in /security/cve/<id>, or in ?id= on old /security/cve links. */
export function cveIdFromLocation(pathname: string, search: string): string | null {
  const m = CVE_PATH.exec(pathname);
  if (m) return normalizeCveId(m[1]);
  return normalizeCveId(new URLSearchParams(search).get('id'));
}

/**
 * For the root 404 page: a product page this build does not have, served
 * from the search instead. (Missing CVE pages get security/cve/404.html.)
 */
export function securityFallback(pathname: string): string | null {
  const product = PRODUCT_PATH.exec(pathname);
  return product ? `/security?product=${product[1]}` : null;
}

export const SECURITY_FEED_PATH = '/security/feed.xml';

/** Covers from scripts/generate-content-og.ts: the section, and one shared by all CVE pages. */
export const SECURITY_COVER = '/images/security/index.jpg';
export const CVE_COVER = '/images/security/cve.jpg';

/** Adds the write-ups feed to a /security page's metadata, as `<link rel="alternate">`. */
export function withSecurityFeed(meta: Metadata): Metadata {
  return {
    ...meta,
    alternates: {
      ...meta.alternates,
      types: {
        'application/rss+xml': [{ url: SECURITY_FEED_PATH, title: 'DevOps Daily: Security' }],
      },
    },
  };
}
