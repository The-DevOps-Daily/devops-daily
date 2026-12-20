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
 * Where a CVE row links in the browser: the static page when this build has
 * one, else the client view. A wrong guess still works: the 404 page sends
 * /security/cve/<id> on to the client view (securityFallback).
 */
export function cveHref(
  item: Pick<CveListItem, 'id' | 'tier' | 'written' | 'kev'>,
  rule: StaticRule
): string {
  const built =
    !!rule.builtAt &&
    item.tier === 'A' &&
    !!item.written &&
    item.written <= rule.builtAt &&
    (rule.minWritten === null || !!item.kev || item.written >= rule.minWritten);
  return built ? `/security/cve/${item.id}` : `/security/cve?id=${item.id}`;
}

/** For the 404 page: a CVE or product page this build does not have, served from the API instead. */
export function securityFallback(pathname: string): string | null {
  const cve = CVE_PATH.exec(pathname);
  if (cve) return `/security/cve?id=${cve[1]!.toUpperCase()}`;
  const product = PRODUCT_PATH.exec(pathname);
  if (product) return `/security?product=${product[1]}`;
  return null;
}
