import type { CveListItem } from './types';

const CVE_PATH = /^\/security\/cve\/(cve-\d{4}-\d{4,8})\/?$/i;
const PRODUCT_PATH = /^\/security\/products\/([a-z0-9-]{1,60})\/?$/;

/**
 * Where a CVE row links in the browser. Written Tier A CVEs have a static
 * page unless they are newer than the build or past the page cap; those land
 * on the 404 page, which sends them on to the client view (securityFallback).
 */
export function cveHref(item: Pick<CveListItem, 'id' | 'tier' | 'written'>): string {
  return item.written && item.tier === 'A'
    ? `/security/cve/${item.id}`
    : `/security/cve?id=${item.id}`;
}

/** For the 404 page: a CVE or product page this build does not have, served from the API instead. */
export function securityFallback(pathname: string): string | null {
  const cve = CVE_PATH.exec(pathname);
  if (cve) return `/security/cve?id=${cve[1]!.toUpperCase()}`;
  const product = PRODUCT_PATH.exec(pathname);
  if (product) return `/security?product=${product[1]}`;
  return null;
}
