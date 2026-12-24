import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  apiGet,
  cveQuery,
  isCveDetail,
  normalizeCveId,
  safeUrl,
  SecurityApiError,
} from '@/lib/security/api';
import {
  advisoryLinks,
  cveIdFromLocation,
  hasStaticPage,
  securityFallback,
  withSecurityFeed,
} from '@/lib/security/links';
import { productFeedEvents, renderProductFeed } from '@/lib/security/feeds';
import {
  parsePatchFirst,
  patchFirstJson,
  patchFromKev,
  patchWhy,
} from '@/lib/security/patch-first';
import { daysBetween, timelineEvents } from '@/components/security/cve-article';
import { KevSparkline } from '@/components/security/kev-sparkline';
import {
  EMPTY_PARAM,
  getProductPages,
  getStaticRule,
  isIndexedCve,
  isIndexedProduct,
  loadSnapshot,
  KEV_DAYS,
  MAX_STATIC_CVE_PAGES,
  parseSnapshot,
  withPlaceholder,
} from '@/lib/security/snapshot';
import {
  fetchAll,
  fetchSnapshot,
  kevDaily,
  productFeeds,
  rateLimiter,
  renderSecurityFeed,
} from '@/scripts/fetch-security-data';
import { cvssChips, daysBefore, formatEpss, shortTitle } from '@/lib/security/format';
import type {
  CveDetail,
  CveListItem,
  PatchFirst,
  PatchItem,
  SecuritySnapshot,
} from '@/lib/security/types';
import {
  stateFromQuery,
  stateToFilters,
  stateToQuery,
} from '@/components/security/security-search';
import { dropdownNavigation } from '@/components/header/nav-items';
import { contentSection } from '@/components/footer/footer-data';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push() {}, replace() {}, prefetch() {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/security',
}));

function cve(id: string, over: Partial<CveDetail> = {}): CveDetail {
  return {
    id,
    published: '2026-12-01T10:00:00.000Z',
    modified: '2026-12-02T10:00:00.000Z',
    status: 'Analyzed',
    title: `Command injection in GlobalProtect (${id})`,
    description: 'A command injection flaw lets an unauthenticated attacker run code as root.',
    cvss: 10,
    cvss_version: '3.1',
    cvss_vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    severity: 'critical',
    cwes: ['CWE-77'],
    kev: {
      added: '2026-12-15',
      due: '2027-01-05',
      action: 'Apply mitigations per vendor instructions.',
      name: 'PAN-OS',
      ransomware: false,
    },
    epss: { score: 0.94, percentile: 0.99, date: '2026-12-19' },
    tier: 'A',
    products: ['pan-os'],
    refs: [
      { url: 'https://security.paloaltonetworks.com/CVE-2024-3400', tags: ['Vendor Advisory'] },
    ],
    advisories: [],
    writeup: {
      tldr: {
        text: 'Unauthenticated attackers can run code as root on PAN-OS firewalls with GlobalProtect.',
        sources: [1],
      },
      how_scary: {
        level: 'act-now',
        reason: { text: 'It is in the CISA KEV catalog.', sources: [2] },
        adjusted: false,
      },
      affected: [{ text: 'PAN-OS 10.2.0 before 10.2.9-h1', sources: [1] }],
      how_to_check: [
        {
          command: 'show system info | match sw-version',
          note: 'Compare the version with the ranges above.',
          sources: [1],
        },
      ],
      fix: [{ text: 'Upgrade PAN-OS to 10.2.9-h1 or later.', sources: [1] }],
      sources: [
        { n: 1, label: 'NVD record', url: 'https://nvd.nist.gov/vuln/detail/CVE-2024-3400' },
        { n: 2, label: 'CISA KEV entry', url: 'javascript:alert(1)' },
      ],
    },
    written: '2026-12-16T08:00:00.000Z',
    ...over,
  };
}

/** A 2019 KEV write-up with nothing that keeps it in the index. */
function oldCve(id: string, over: Partial<CveDetail> = {}): CveDetail {
  return cve(id, {
    published: '2019-03-01T00:00:00.000Z',
    cvss: 9.8,
    kev: { ...cve(id).kev!, added: '2021-11-03' },
    epss: { score: 0.97, percentile: 0.998, date: '2026-12-19' },
    ...over,
  });
}

function listItem(id: string, over: Partial<CveListItem> = {}): CveListItem {
  return {
    id,
    published: '2026-12-10T00:00:00.000Z',
    title: `Title ${id}`,
    cvss: 9.8,
    severity: 'critical',
    kev: '2026-12-18',
    epss: 0.5,
    tier: 'A',
    products: ['pan-os'],
    tldr: null,
    written: null,
    ...over,
  };
}

const SNAPSHOT: SecuritySnapshot = {
  fetchedAt: '2026-12-20T05:00:00.000Z',
  cves: [
    cve('CVE-2024-3400'),
    cve('CVE-2024-0012', { kev: null }),
    cve('CVE-2026-1111', { products: ['nginx'] }),
  ],
  products: [
    {
      slug: 'pan-os',
      name: 'PAN-OS',
      category: 'vpn-edge',
      category_name: 'VPN, firewall and edge appliances',
      count: 42,
    },
    {
      slug: 'nginx',
      name: 'NGINX',
      category: 'web-server',
      category_name: 'Web servers and proxies',
      count: 7,
    },
  ],
  recentKev: [listItem('CVE-2024-3400'), listItem('CVE-2026-9999')],
  latestCritical: [listItem('CVE-2026-1111', { kev: null })],
  stats: { cves: 1000, tier_a: 100, written: 3, kev: 20, synced: null, kev_synced: null },
  kevDaily: Array.from({ length: 30 }, (_, i) => ({
    date: daysBefore('2026-12-20T00:00:00Z', 29 - i),
    count: i % 3,
  })),
  patchFirst: null,
};

const NET = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H';

function patchItem(id: string, over: Partial<PatchItem> = {}): PatchItem {
  return {
    ...listItem(id),
    cvss_vector: null,
    kev_due: null,
    ransomware: false,
    epss_pct: null,
    group: 'kev',
    ...over,
  };
}

const PATCH: PatchFirst = {
  since: '2026-12-14',
  generated: '2026-12-20T05:00:00.000Z',
  source: 'api',
  items: [
    patchItem('CVE-2024-3400', {
      kev: '2026-12-18',
      kev_due: '2027-01-08',
      ransomware: true,
      cvss_vector: NET,
    }),
    patchItem('CVE-2026-7777', {
      kev: null,
      epss: 0.42,
      epss_pct: 0.995,
      group: 'epss',
      products: [],
    }),
    patchItem('CVE-2026-8888', {
      kev: null,
      epss: null,
      cvss: 9.8,
      cvss_vector: NET,
      group: 'critical',
      products: ['nginx'],
    }),
  ],
};

function writeSnapshot(data: unknown): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'dd-security-')), 'snapshot.json');
  writeFileSync(file, JSON.stringify(data));
  return file;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('API client', () => {
  it('normalizes CVE ids and builds only valid queries', () => {
    expect(normalizeCveId(' cve-2024-3400 ')).toBe('CVE-2024-3400');
    expect(normalizeCveId('CVE-24-1')).toBeNull();
    expect(
      cveQuery({
        q: ' ssh ',
        severity: 'high',
        product: 'openssh',
        kev: true,
        from: '2026-12-01',
        tierA: true,
        limit: 500,
      })
    ).toBe('q=ssh&severity=high&product=openssh&kev=1&from=2026-12-01&tier=a&limit=50');
    expect(cveQuery({ severity: 'bogus' as never, product: '../x', from: 'yesterday' })).toBe('');
  });

  it('keeps only http(s) links', () => {
    expect(safeUrl('https://nvd.nist.gov/x')).toBe('https://nvd.nist.gov/x');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('not a url')).toBeNull();
  });

  it('checks the detail shape', () => {
    expect(isCveDetail(cve('CVE-2024-3400'))).toBe(true);
    expect(isCveDetail(cve('CVE-2024-3400', { writeup: null }))).toBe(true);
    expect(isCveDetail({ ...cve('CVE-2024-3400'), writeup: { tldr: 'x' } })).toBe(false);
    expect(isCveDetail({ id: '<script>' })).toBe(false);
    const noCwes: Partial<CveDetail> = cve('CVE-2024-3400');
    delete noCwes.cwes;
    expect(isCveDetail(noCwes)).toBe(false);
    expect(isCveDetail(cve('CVE-2024-3400', { kev: { added: 1 } as never }))).toBe(false);
    const w = cve('CVE-2024-3400').writeup!;
    expect(
      isCveDetail(
        cve('CVE-2024-3400', {
          writeup: { ...w, how_scary: { ...w.how_scary, level: 'meh' as never } },
        })
      )
    ).toBe(false);
    expect(
      isCveDetail(cve('CVE-2024-3400', { writeup: { ...w, sources: [{ n: '1' } as never] } }))
    ).toBe(false);
  });

  it('reports the API error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ error: 'Unknown severity' }), { status: 400 })
      )
    );
    await expect(apiGet('/cves?severity=x')).rejects.toMatchObject({
      status: 400,
      message: 'Unknown severity',
    });
    await expect(apiGet('/cves')).rejects.toBeInstanceOf(SecurityApiError);
  });
});

describe('format', () => {
  it('shortens KEV-style titles to the product and the weakness people search for', () => {
    expect(
      shortTitle(
        'Microsoft Exchange Server Improper Neutralization of Input During Web Page Generation (Cross-site Scripting) Vulnerability'
      )
    ).toBe('Microsoft Exchange Server Cross-site Scripting');
    expect(
      shortTitle(
        "F5 BIG-IP APM Improper Neutralization of Directives in Dynamically Evaluated Code ('Eval Injection') Vulnerability"
      )
    ).toBe('F5 BIG-IP APM Eval Injection');
    expect(shortTitle('Mitel MiCollab Use of Hard-coded Credentials Vulnerability')).toBe(
      'Mitel MiCollab Hard-coded Credentials'
    );
    const long = shortTitle('word '.repeat(30), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith('…')).toBe(true);
  });

  it('turns a CVSS vector into plain chips and ignores unknown vectors', () => {
    expect(cvssChips('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H').map((c) => c.label)).toEqual([
      'Network',
      'No login needed',
      'No user action',
      'High impact',
      'Reaches other systems',
    ]);
    expect(cvssChips('CVSS:3.0/AV:L/AC:H/PR:L/UI:R/S:U/C:L/I:N/A:N').map((c) => c.label)).toEqual([
      'Local access',
      'Hard to pull off',
      'Needs a login',
      'Needs a user action',
      'Low impact',
    ]);
    expect(
      cvssChips('CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:L/VA:N/SC:N/SI:N/SA:N').map(
        (c) => c.label
      )
    ).toEqual(['Network', 'No login needed', 'No user action', 'High impact']);
    expect(cvssChips('AV:N/AC:L/Au:N/C:P/I:P/A:P')).toEqual([]);
    expect(cvssChips(null)).toEqual([]);
  });
});

describe('search filters', () => {
  it('reads only known filter values from the address and maps them to the API', () => {
    const products = new Set(['nginx']);
    const s = stateFromQuery('q=ssh&severity=high&product=nginx&kev=1&period=30&x=1', products);
    expect(s).toEqual({ q: 'ssh', severity: 'high', product: 'nginx', kev: true, period: '30' });
    expect(stateToQuery(s)).toBe('q=ssh&severity=high&product=nginx&kev=1&period=30');
    expect(stateToFilters(s, '2026-12-20T12:00:00Z')).toEqual({
      q: 'ssh',
      severity: 'high',
      product: 'nginx',
      kev: true,
      from: '2026-11-21',
    });
    expect(stateFromQuery('severity=nope&product=evil&period=2', products)).toEqual({
      q: '',
      severity: '',
      product: '',
      kev: false,
      period: '',
    });
  });

  it('puts Security in the header dropdown and the footer', () => {
    const dropdownHrefs = Object.values(dropdownNavigation)
      .flat()
      .flatMap((section) => section.items.map((item) => item.href));
    expect(dropdownHrefs).toContain('/security');
    expect(contentSection.links.map((l) => l.href)).toContain('/security');
  });
});

describe('links', () => {
  it('knows which CVE rows from the API have a static page in this build', () => {
    const rule = { builtAt: '2026-12-20T05:00:00.000Z', minWritten: null };
    const written = { tier: 'A' as const, written: '2026-12-16T08:00:00.000Z', kev: null };
    expect(hasStaticPage(written, rule)).toBe(true);
    expect(hasStaticPage({ ...written, written: null }, rule)).toBe(false);
    expect(hasStaticPage({ ...written, tier: 'B' }, rule)).toBe(false);
    // Written after the build, a build without write-up pages, or past the cap.
    expect(hasStaticPage({ ...written, written: '2026-12-20T06:00:00.000Z' }, rule)).toBe(false);
    expect(hasStaticPage(written, { builtAt: null, minWritten: null })).toBe(false);
    const capped = { ...rule, minWritten: '2026-12-17T00:00:00.000Z' };
    expect(hasStaticPage(written, capped)).toBe(false);
    expect(hasStaticPage({ ...written, kev: '2026-12-01' }, capped)).toBe(true);
  });

  it('reads the CVE from the path, or from ?id= on old links', () => {
    expect(cveIdFromLocation('/security/cve/CVE-2026-12345', '')).toBe('CVE-2026-12345');
    expect(cveIdFromLocation('/security/cve/cve-2026-12345/', '')).toBe('CVE-2026-12345');
    expect(cveIdFromLocation('/security/cve', '?id=cve-2024-3400')).toBe('CVE-2024-3400');
    expect(cveIdFromLocation('/security/cve', '')).toBeNull();
    expect(cveIdFromLocation('/security/cve/404', '')).toBeNull();
    expect(cveIdFromLocation('/security/cve/../../etc', '')).toBeNull();
  });

  it('lets the 404 page hand missing product pages to the search', () => {
    expect(securityFallback('/security/products/nginx')).toBe('/security?product=nginx');
    expect(securityFallback('/security/cve/CVE-2026-12345')).toBeNull();
    expect(securityFallback('/posts/missing')).toBeNull();
  });

  it('adds the write-ups feed and keeps the canonical', () => {
    const meta = withSecurityFeed({ title: 'x', alternates: { canonical: '/security' } });
    expect(meta.alternates?.canonical).toBe('/security');
    expect(meta.alternates?.types?.['application/rss+xml']).toEqual([
      { url: '/security/feed.xml', title: 'DevOps Daily: Security' },
    ]);
  });
});

describe('snapshot', () => {
  it('drops malformed, duplicate and unwritten CVEs and caps the static pages', () => {
    const many = Array.from({ length: MAX_STATIC_CVE_PAGES + 50 }, (_, i) =>
      cve(`CVE-2026-${10000 + i}`)
    );
    const parsed = parseSnapshot({
      ...SNAPSHOT,
      cves: [
        cve('CVE-2024-3400'),
        cve('CVE-2024-3400'),
        cve('CVE-2024-0001', { writeup: null }),
        { id: 'bad' },
        ...many,
      ],
    });
    expect(parsed.cves[0]!.id).toBe('CVE-2024-3400');
    expect(parsed.cves.filter((c) => c.id === 'CVE-2024-3400')).toHaveLength(1);
    expect(parsed.cves.some((c) => c.writeup === null)).toBe(false);
    expect(parsed.cves).toHaveLength(MAX_STATIC_CVE_PAGES);
    expect(parseSnapshot(null).cves).toEqual([]);
    const partial = parseSnapshot({
      ...SNAPSHOT,
      stats: { cves: 5 },
      recentKev: undefined,
      products: [{ slug: 'x', name: 'X' }],
    });
    expect(partial.stats).toBeNull();
    expect(partial.recentKev).toBeNull();
    expect(partial.products).toEqual([]);
    expect(parseSnapshot(SNAPSHOT).kevDaily).toHaveLength(KEV_DAYS);
    expect(
      parseSnapshot({ ...SNAPSHOT, kevDaily: SNAPSHOT.kevDaily!.slice(1) }).kevDaily
    ).toBeNull();
    expect(
      parseSnapshot({ ...SNAPSHOT, kevDaily: SNAPSHOT.kevDaily!.map((d) => ({ ...d, count: -1 })) })
        .kevDaily
    ).toBeNull();
    // The count time is kept only when it falls on the last counted day.
    expect(parseSnapshot({ ...SNAPSHOT, kevDailyAt: '2026-12-20T05:12:00Z' }).kevDailyAt).toBe(
      '2026-12-20T05:12:00.000Z'
    );
    expect(
      parseSnapshot({ ...SNAPSHOT, kevDailyAt: '2026-12-19T05:12:00Z' }).kevDailyAt
    ).toBeNull();
    // 00:15 at UTC+2 is still the 19th in UTC.
    expect(
      parseSnapshot({ ...SNAPSHOT, kevDailyAt: '2026-12-20T00:15:00+02:00' }).kevDailyAt
    ).toBeNull();
    expect(parseSnapshot({ ...SNAPSHOT, kevDailyAt: 'soon' }).kevDailyAt).toBeNull();
    expect(parseSnapshot(SNAPSHOT).kevDailyAt).toBeNull();
  });

  it('shows the KEV days with a readable table, a tooltip and the partial current day', () => {
    const days = SNAPSHOT.kevDaily!;
    const html = renderToStaticMarkup(
      createElement(KevSparkline, { days, asOf: '2026-12-20T05:12:00Z' })
    );
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="img"');
    expect(html).toContain('<span>20 Dec 2026 (to 05:12 UTC)</span>');
    expect(html).toContain('<summary');
    expect(html).toContain('Daily numbers');
    expect(html.match(/<tr class="border-b border-border\/60">/g)).toHaveLength(30);
    expect(html).toContain('<time dateTime="2026-12-20">20 Dec 2026 (to 05:12 UTC)</time>');
    expect(html).toContain('aria-live="polite"');
    const plain = renderToStaticMarkup(createElement(KevSparkline, { days }));
    expect(plain).not.toContain('(to ');
    expect(plain).toContain('>20 Dec 2026</span>');
  });

  it('indexes only recent, critical, top-EPSS and patch-first write-ups', () => {
    const snap = { fetchedAt: SNAPSHOT.fetchedAt, patchFirst: null };
    expect(isIndexedCve(cve('CVE-2026-1111'), snap)).toBe(true);
    expect(isIndexedCve(oldCve('CVE-2019-0001'), snap)).toBe(false);
    // Added to KEV within 90 days.
    expect(
      isIndexedCve(
        oldCve('CVE-2019-0001', { kev: { ...cve('x').kev!, added: '2026-09-22' } }),
        snap
      )
    ).toBe(true);
    expect(
      isIndexedCve(
        oldCve('CVE-2019-0001', { kev: { ...cve('x').kev!, added: '2026-09-20' } }),
        snap
      )
    ).toBe(false);
    // Published within 90 days, any score.
    expect(
      isIndexedCve(oldCve('CVE-2026-0002', { published: '2026-10-01T00:00:00Z', cvss: 4 }), snap)
    ).toBe(true);
    // CVSS 9+ published within a year.
    expect(isIndexedCve(oldCve('CVE-2026-0003', { published: '2026-03-01T00:00:00Z' }), snap)).toBe(
      true
    );
    expect(
      isIndexedCve(oldCve('CVE-2026-0003', { published: '2026-03-01T00:00:00Z', cvss: 8.8 }), snap)
    ).toBe(false);
    expect(isIndexedCve(oldCve('CVE-2025-0004', { published: '2025-12-01T00:00:00Z' }), snap)).toBe(
      false
    );
    // Top 0.1% EPSS, any age.
    expect(
      isIndexedCve(
        oldCve('CVE-2019-0005', { epss: { score: 0.99, percentile: 0.999, date: null } }),
        snap
      )
    ).toBe(true);
    // On the patch-this-first list.
    expect(isIndexedCve(oldCve('CVE-2024-3400'), { ...snap, patchFirst: PATCH })).toBe(true);
    // No fetch time: ages count as unknown, never as recent.
    expect(
      isIndexedCve(cve('CVE-2026-1111', { epss: null }), { fetchedAt: '', patchFirst: null })
    ).toBe(false);
  });

  it('indexes a product page only when it lists an indexed write-up', () => {
    const snap = { fetchedAt: SNAPSHOT.fetchedAt, patchFirst: null };
    const page = {
      slug: 'pan-os',
      name: 'PAN-OS',
      category: 'vpn-edge',
      categoryName: 'VPN',
      total: 42,
      cves: ['CVE-2019-0001', 'CVE-2019-0002', 'CVE-2019-0003'].map((id) => oldCve(id)),
    };
    expect(isIndexedProduct(page, snap)).toBe(false);
    expect(isIndexedProduct({ ...page, cves: [...page.cves, cve('CVE-2026-1111')] }, snap)).toBe(
      true
    );
    expect(isIndexedProduct({ ...page, cves: [cve('CVE-2026-1111')] }, snap)).toBe(false);
  });

  it('falls back to no pages when the snapshot is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const snap = loadSnapshot('/nonexistent/snapshot.json');
    expect(snap.cves).toEqual([]);
    expect(warn).toHaveBeenCalled();
    expect(withPlaceholder('id', [])).toEqual([{ id: EMPTY_PARAM }]);
    expect(withPlaceholder('id', ['CVE-1'])).toEqual([{ id: 'CVE-1' }]);
  });
});

describe('build-time fetch', () => {
  const page = (items: unknown[], next: string | null = null) => ({ items, next });

  it('takes KEV write-ups first, then the newest others, up to the cap', async () => {
    const calls: string[] = [];
    const get = async <T>(p: string): Promise<T> => {
      calls.push(p);
      if (p.startsWith('/tier-a?kev=1')) {
        return (
          p.includes('cursor')
            ? page([cve('CVE-2024-0002')])
            : page([cve('CVE-2024-0001')], '2026-12-16T08:00:00.000Z~1')
        ) as T;
      }
      if (p.startsWith('/tier-a?kev=0'))
        return page([cve('CVE-2026-0005', { kev: null }), { id: 'broken' }]) as T;
      if (p === '/products') return { items: SNAPSHOT.products } as T;
      if (p.startsWith('/kev')) return { items: [listItem('CVE-2024-0001')] } as T;
      if (p.startsWith('/cves')) return { items: [listItem('CVE-2026-0005')] } as T;
      return SNAPSHOT.stats as T;
    };
    const snap = await fetchSnapshot(get, new Date('2026-12-20T05:00:00Z'));
    expect(snap.cves.map((c) => c.id)).toEqual(['CVE-2024-0001', 'CVE-2024-0002', 'CVE-2026-0005']);
    expect(calls).toContain('/kev?since=2026-12-14&limit=20');
    expect(snap.products).toHaveLength(2);
    expect(snap.recentKev).toHaveLength(1);
  });

  it('counts KEV additions per day over every page, or gives up', async () => {
    const get = async <T>(p: string): Promise<T> =>
      (p.includes('cursor')
        ? page([
            listItem('CVE-2026-0003', { kev: '2026-11-21' }),
            listItem('CVE-2026-0004', { kev: '2026-11-20' }),
          ])
        : page(
            [
              listItem('CVE-2026-0001', { kev: '2026-12-20' }),
              listItem('CVE-2026-0002', { kev: '2026-12-20' }),
            ],
            'c1'
          )) as T;
    const days = (await kevDaily(get, new Date('2026-12-20T05:00:00Z')))!;
    expect(days).toHaveLength(KEV_DAYS);
    expect(days[0]).toEqual({ date: '2026-11-21', count: 1 });
    expect(days.at(-1)).toEqual({ date: '2026-12-20', count: 2 });
    expect(days.reduce((n, d) => n + d.count, 0)).toBe(3);

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const endless = async <T>(): Promise<T> => page([], 'again') as T;
    expect(await kevDaily(endless, new Date())).toBeNull();
  });

  it('never throws when the API is down', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const get = async () => {
      throw new Error('ECONNREFUSED');
    };
    const snap = await fetchSnapshot(get as never);
    expect(snap).toMatchObject({
      cves: [],
      products: [],
      recentKev: null,
      latestCritical: null,
      stats: null,
      kevDaily: null,
      kevDailyAt: null,
    });
  });

  it('keeps the live write-ups when the API is down or answers in part', async () => {
    const now = new Date('2026-12-20T05:00:00Z');
    const old: SecuritySnapshot = {
      ...SNAPSHOT,
      fetchedAt: '2026-12-19T05:00:00.000Z',
      cves: [
        cve('CVE-2026-0101'),
        cve('CVE-2026-0102', { kev: null }),
        cve('CVE-2026-0103', { kev: null }),
      ],
    };
    const down = async () => {
      throw new Error('down');
    };
    const snap = await fetchSnapshot(down as never, now, async () => old);
    expect(snap.cves).toEqual(old.cves);
    expect(snap.products).toEqual(old.products);
    expect(snap.fetchedAt).toBe(old.fetchedAt);
    expect((await fetchSnapshot(down as never, now, async () => null)).cves).toEqual([]);

    // Page 2 of the non-KEV list fails: the fresh copy wins, nothing is lost.
    const fresh = cve('CVE-2026-0102', { kev: null, title: 'Fresh' });
    const partial = async <T>(p: string): Promise<T> => {
      if (p.startsWith('/tier-a?kev=1')) return page([]) as T;
      if (p.startsWith('/tier-a') && !p.includes('cursor')) return page([fresh], 'c1') as T;
      throw new Error('limit');
    };
    const merged = await fetchSnapshot(partial, now, async () => old);
    expect(merged.cves.map((c) => c.id)).toEqual([
      'CVE-2026-0101',
      'CVE-2026-0102',
      'CVE-2026-0103',
    ]);
    expect(merged.cves[1]!.title).toBe('Fresh');
  });

  it('writes an escaped RSS feed of the newest write-ups', () => {
    const feed = renderSecurityFeed(
      [cve('CVE-2024-3400', { title: 'A <b> & "c"' })],
      new Date('2026-12-20T00:00:00Z')
    );
    expect(feed).toContain('<title>CVE-2024-3400: A &lt;b&gt; &amp; &quot;c&quot;</title>');
    expect(feed).toContain('<link>https://devops-daily.com/security/cve/CVE-2024-3400</link>');
    expect(renderSecurityFeed([])).toContain('<channel>');
  });
});

describe('pages', () => {
  beforeAll(() => {
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot(SNAPSHOT);
  });

  it('builds a static page per write-up with the article sections, badges and JSON-LD', async () => {
    const mod = await import('@/app/security/cve/[id]/page');
    expect((await mod.generateStaticParams()).map((p) => p.id)).toEqual([
      'CVE-2024-3400',
      'CVE-2024-0012',
      'CVE-2026-1111',
    ]);
    const params = Promise.resolve({ id: 'CVE-2024-3400' });
    const meta = await mod.generateMetadata({ params });
    expect(meta.alternates?.canonical).toBe('/security/cve/CVE-2024-3400');
    expect((meta.title as { absolute: string }).absolute).toBe(
      'CVE-2024-3400: Command injection in GlobalProtect (CVE-2024-3400) | DevOps Daily'
    );
    expect(meta.description).toMatch(/^Critical \(CVSS 10\.0\), exploited in the wild\. /);
    expect(JSON.stringify(meta.openGraph)).toContain('/images/security/cve.jpg');
    const html = renderToStaticMarkup(await mod.default({ params }));
    for (const text of [
      'TL;DR',
      'How scary is it?',
      'Act now',
      'Are you affected?',
      'How to check',
      'What to do',
      'Sources',
      'Exploited (KEV)',
      'CVSS 10.0',
      'EPSS 94%',
    ]) {
      expect(html, text).toContain(text);
    }
    expect(html).toContain('show system info | match sw-version');
    expect(html).toContain('id="src-1"');
    expect(html).not.toContain('javascript:alert');
    expect(html).toContain('"@type":"TechArticle"');
    expect(html).toContain('"identifier":"CVE-2024-3400"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    for (const chip of ['Network', 'No login needed', 'No user action', 'High impact']) {
      expect(html, chip).toContain(`>${chip}</li>`);
    }
    for (const step of [
      'Published (NVD)',
      'Added to CISA KEV',
      'CISA due date',
      'Write-up',
      'EPSS now',
    ]) {
      expect(html, step).toContain(`>${step}</p>`);
    }
    expect(html).toContain('14 days after publication');
    expect(html).toContain('aria-label="Timeline"');
    expect(html).toContain('aria-label="Copy command"');
    expect(html).toContain('Higher than 99% of CVEs');
    // Each meter segment keeps its own level colour.
    expect(html).toMatch(
      /bg-slate-400[^"]*"[^>]*><\/span><span class="h-2.5 rounded-full bg-yellow-400/
    );
    expect(html).toContain('https://devops-daily.com/security/cve/CVE-2024-3400');
  });

  it('links every index row to its /security/cve/<id> path', async () => {
    const { default: SecurityPage, metadata } = await import('@/app/security/page');
    const html = renderToStaticMarkup(createElement(SecurityPage));
    expect(html).toContain('Actively exploited this week');
    expect(html).toContain('href="/security/cve/CVE-2024-3400"');
    expect(html).toContain('href="/security/cve/CVE-2026-9999"');
    expect(html).not.toContain('/security/cve?id=');
    expect(html).toContain('href="/security/feed.xml"');
    expect(html).toContain('Browse by product');
    expect(html).toContain('id="search"');
    expect(html).toContain('/images/hero/security.webp');
    expect(html).toContain('added to KEV in 30 days');
    expect(JSON.stringify(metadata.openGraph)).toContain('/images/security/index.jpg');
  }, 60_000);

  it('tells the browser which write-ups have static pages', () => {
    expect(getStaticRule()).toEqual({ builtAt: SNAPSHOT.fetchedAt, minWritten: null });
  });

  it('makes product pages only for products with enough write-ups', async () => {
    expect(getProductPages().map((p) => p.slug)).toEqual(['pan-os']);
    const mod = await import('@/app/security/products/[slug]/page');
    expect(await mod.generateStaticParams()).toEqual([{ slug: 'pan-os' }]);
    // Two write-ups: built for the links, kept out of the index.
    const meta = await mod.generateMetadata({ params: Promise.resolve({ slug: 'pan-os' }) });
    expect(meta.robots).toEqual({ index: false, follow: true });
    const html = renderToStaticMarkup(
      await mod.default({ params: Promise.resolve({ slug: 'pan-os' }) })
    );
    expect(html).toContain('PAN-OS write-ups');
    expect(html).toContain('href="/security/cve/CVE-2024-0012"');
  });

  it('adds the section, write-ups and product pages with 3+ write-ups to the sitemap', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain('https://devops-daily.com/security');
    expect(urls).toContain('https://devops-daily.com/security/cve/CVE-2024-3400');
    expect(urls).not.toContain('https://devops-daily.com/security/products/pan-os');
    expect(urls).not.toContain(`https://devops-daily.com/security/cve/${EMPTY_PARAM}`);

    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({
      ...SNAPSHOT,
      cves: [...SNAPSHOT.cves, cve('CVE-2026-2222'), oldCve('CVE-2019-0001')],
    });
    const more = (await sitemap()).map((e) => e.url);
    // Old write-ups stay online with noindex,follow and out of the sitemap.
    expect(more).not.toContain('https://devops-daily.com/security/cve/CVE-2019-0001');
    expect(more).toContain('https://devops-daily.com/security/cve/CVE-2026-2222');
    const cvePage = await import('@/app/security/cve/[id]/page');
    expect((await cvePage.generateStaticParams()).map((p) => p.id)).toContain('CVE-2019-0001');
    const oldMeta = await cvePage.generateMetadata({
      params: Promise.resolve({ id: 'CVE-2019-0001' }),
    });
    expect(oldMeta.robots).toEqual({ index: false, follow: true });
    const newMeta = await cvePage.generateMetadata({
      params: Promise.resolve({ id: 'CVE-2026-2222' }),
    });
    expect(newMeta.robots).toBeUndefined();
    expect(more).toContain('https://devops-daily.com/security/products/pan-os');
    const mod = await import('@/app/security/products/[slug]/page');
    const meta = await mod.generateMetadata({ params: Promise.resolve({ slug: 'pan-os' }) });
    expect(meta.robots).toBeUndefined();
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot(SNAPSHOT);
  }, 60_000);

  it('says so when a list could not be loaded, instead of showing it empty', async () => {
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({ ...SNAPSHOT, recentKev: null });
    const { default: SecurityPage } = await import('@/app/security/page');
    const html = renderToStaticMarkup(createElement(SecurityPage));
    expect(html).toContain('could not be loaded when the page was built');
    expect(html).not.toContain('CISA added no CVEs');
  });

  it("shows CISA's required action when the write-up has no fix", async () => {
    const noFix = cve('CVE-2024-3400');
    noFix.writeup = { ...noFix.writeup!, fix: [] };
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({ ...SNAPSHOT, cves: [noFix] });
    const mod = await import('@/app/security/cve/[id]/page');
    const html = renderToStaticMarkup(
      await mod.default({ params: Promise.resolve({ id: 'CVE-2024-3400' }) })
    );
    expect(html).toContain('required action: Apply mitigations per vendor instructions.');
  });

  it('builds a noindex placeholder when there is no data', async () => {
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({});
    const mod = await import('@/app/security/cve/[id]/page');
    expect(await mod.generateStaticParams()).toEqual([{ id: EMPTY_PARAM }]);
    const params = Promise.resolve({ id: EMPTY_PARAM });
    expect((await mod.generateMetadata({ params })).robots).toEqual({ index: false, follow: true });
    expect(renderToStaticMarkup(await mod.default({ params }))).toContain(
      'No CVE write-ups in this build'
    );
  });
});

describe('EPSS format', () => {
  it('never rounds a score below 1 up to 100%', () => {
    expect(formatEpss(0.996)).toBe('99%');
    expect(formatEpss(1)).toBe('100%');
    expect(formatEpss(0.94)).toBe('94%');
    expect(formatEpss(0.0123)).toBe('1.2%');
  });
});

describe('exploit timeline', () => {
  it('lists published, KEV, write-up, EPSS now and the CISA due date in date order', () => {
    const events = timelineEvents(cve('CVE-2024-3400'));
    expect(events.map((e) => e.id)).toEqual(['published', 'kev', 'writeup', 'epss', 'due']);
    expect(events.find((e) => e.id === 'epss')).toMatchObject({
      value: '94%',
      note: 'on 19 Dec 2026',
    });
    expect(events.find((e) => e.id === 'kev')!.note).toBe('14 days after publication');
    const plain = timelineEvents(cve('CVE-2024-1', { kev: null, epss: null, written: null }));
    expect(plain.map((e) => e.id)).toEqual(['published']);
    const undated = timelineEvents(
      cve('CVE-2024-2', { epss: { score: 0.2, percentile: null, date: null } })
    );
    expect(undated.at(-1)!.id).toBe('epss');
  });

  it('counts calendar days between dates and times', () => {
    expect(daysBetween('2026-12-01T23:59:00Z', '2026-12-02')).toBe(1);
    expect(daysBetween('2026-12-05T00:00:00Z', '2026-12-01')).toBe(-4);
    expect(
      timelineEvents(cve('CVE-2024-3', { published: '2026-12-16T10:00:00Z' })).find(
        (e) => e.id === 'kev'
      )!.note
    ).toBe('1 day before publication');
  });
});

describe('advisory links', () => {
  it('links GitHub and OSV for API advisories, and GHSA or OSV references', () => {
    const links = advisoryLinks({
      advisories: [
        {
          ghsa_id: 'GHSA-v778-237x-gjrc',
          summary: '',
          severity: 'critical',
          url: 'https://github.com/advisories/GHSA-v778-237x-gjrc',
          packages: [
            { ecosystem: 'Go', name: 'golang.org/x/crypto', vulnerable: null, patched: '0.31.0' },
          ],
        },
        {
          ghsa_id: 'GHSA-v4mr-pqhx-vpm2',
          summary: 'Unreviewed',
          severity: 'critical',
          url: 'https://github.com/advisories/GHSA-v4mr-pqhx-vpm2',
          packages: [],
        },
        { ghsa_id: 'not-a-ghsa', summary: '', severity: null, url: 'x', packages: [] },
      ],
      refs: [
        { url: 'https://github.com/advisories/GHSA-v778-237x-gjrc', tags: [] },
        { url: 'https://osv.dev/vulnerability/GHSA-aaaa-bbbb-cccc', tags: [] },
        {
          url: 'https://github.com/acme/app/security/advisories/GHSA-aaaa-bbbb-cccc',
          tags: [],
        },
        { url: 'https://osv.dev/vulnerability/PYSEC-2024-12', tags: [] },
        { url: 'javascript:alert(1)', tags: [] },
      ],
    });
    expect(links).toEqual([
      {
        id: 'GHSA-v778-237x-gjrc',
        github: 'https://github.com/advisories/GHSA-v778-237x-gjrc',
        osv: 'https://osv.dev/vulnerability/GHSA-v778-237x-gjrc',
      },
      {
        id: 'GHSA-v4mr-pqhx-vpm2',
        github: 'https://github.com/advisories/GHSA-v4mr-pqhx-vpm2',
        osv: null,
      },
      {
        id: 'GHSA-aaaa-bbbb-cccc',
        github: 'https://github.com/acme/app/security/advisories/GHSA-aaaa-bbbb-cccc',
        osv: 'https://osv.dev/vulnerability/GHSA-aaaa-bbbb-cccc',
      },
      { id: 'PYSEC-2024-12', github: null, osv: 'https://osv.dev/vulnerability/PYSEC-2024-12' },
    ]);
    expect(advisoryLinks({ advisories: [], refs: [] })).toEqual([]);
    expect(
      isCveDetail(
        cve('CVE-2024-3400', { epss: { score: 0.1, percentile: null, date: 5 as never } })
      )
    ).toBe(false);
  });

  it('shows the box on the CVE page only when there is something to link', async () => {
    const { CveAdvisories } = await import('@/components/security/cve-article');
    expect(renderToStaticMarkup(createElement(CveAdvisories, { cve: cve('CVE-2024-3400') }))).toBe(
      ''
    );
    const html = renderToStaticMarkup(
      createElement(CveAdvisories, {
        cve: cve('CVE-2024-3400', {
          advisories: [
            {
              ghsa_id: 'GHSA-v778-237x-gjrc',
              summary: 's',
              severity: null,
              url: 'https://github.com/advisories/GHSA-v778-237x-gjrc',
              packages: [{ ecosystem: 'Go', name: 'x', vulnerable: null, patched: null }],
            },
          ],
        }),
      })
    );
    expect(html).toContain('href="https://osv.dev/vulnerability/GHSA-v778-237x-gjrc"');
    expect(html).toContain('href="https://github.com/advisories/GHSA-v778-237x-gjrc"');
  });
});

describe('patch this first', () => {
  it('parses the API answer and drops malformed rows', () => {
    const parsed = parsePatchFirst({
      since: '2026-12-14',
      generated: '2026-12-20T05:00:00.000Z',
      items: [
        ...PATCH.items,
        { id: 'bad' },
        patchItem('CVE-2026-6666', { kev: null, epss: null, cvss: null, group: 'epss' }),
      ],
    })!;
    expect(parsed.source).toBe('api');
    expect(parsed.items.map((i) => i.id)).toEqual(PATCH.items.map((i) => i.id));
    const ok = { since: '2026-12-14', generated: '2026-12-20T05:00:00Z', items: [] };
    expect(parsePatchFirst(ok)).not.toBeNull();
    expect(parsePatchFirst({ ...ok, since: 'last week' })).toBeNull();
    expect(parsePatchFirst({ ...ok, since: '2026-99-99' })).toBeNull();
    expect(parsePatchFirst({ ...ok, since: '2026-02-31' })).toBeNull();
    expect(parsePatchFirst({ ...ok, generated: 'x' })).toBeNull();
    expect(parsePatchFirst(null)).toBeNull();
  });

  it('gives a one-line reason from the facts', () => {
    expect(patchWhy(PATCH.items[0]!)).toBe(
      'Exploited in the wild: added to CISA KEV on 18 Dec 2026, with known ransomware use. EPSS 50% chance of exploitation in the next 30 days. CVSS 9.8, reachable over the network with no login or user action. CISA deadline 8 Jan 2027.'
    );
    expect(patchWhy(PATCH.items[1]!)).toBe(
      'EPSS 42% chance of exploitation in the next 30 days, higher than 99% of CVEs.'
    );
    expect(patchWhy(PATCH.items[2]!)).toBe(
      'CVSS 9.8, reachable over the network with no login or user action.'
    );
  });

  it("falls back to the week's KEV entries, likeliest first", () => {
    const pf = patchFromKev(
      [
        listItem('CVE-1', { kev: '2026-12-15', epss: 0.1 }),
        listItem('CVE-2', { kev: '2026-12-19', epss: 0.9 }),
        listItem('CVE-3', { kev: '2026-12-01', epss: 0.99 }),
      ],
      '2026-12-14',
      'now'
    );
    expect(pf.source).toBe('kev');
    expect(pf.items.map((i) => i.id)).toEqual(['CVE-2', 'CVE-1']);
    expect(pf.items.every((i) => i.group === 'kev')).toBe(true);
  });

  it('writes the newsletter JSON with ranks, links and product names', () => {
    const json = patchFirstJson(PATCH, { nginx: 'NGINX', 'pan-os': 'PAN-OS' }, 'https://x.test');
    expect(json).toMatchObject({
      url: 'https://x.test/security/patch-this-first',
      since: '2026-12-14',
      until: '2026-12-20',
    });
    expect(json.items.map((i) => i.rank)).toEqual([1, 2, 3]);
    expect(json.items[0]).toMatchObject({
      id: 'CVE-2024-3400',
      url: 'https://x.test/security/cve/CVE-2024-3400',
      exploited: true,
      products: ['PAN-OS'],
    });
    expect(json.items[2]!.why).toContain('no login');
  });

  it('reads the API list at build time, or the KEV list without it', async () => {
    const answer =
      (patch: unknown) =>
      async <T>(p: string): Promise<T> => {
        if (p === '/patch-first') {
          if (patch instanceof Error) throw patch;
          return patch as T;
        }
        if (p.startsWith('/tier-a')) return { items: [], next: null } as T;
        if (p === '/products') return { items: SNAPSHOT.products } as T;
        if (p.startsWith('/kev'))
          return { items: [listItem('CVE-2024-0001', { kev: '2026-12-19' })] } as T;
        if (p.startsWith('/cves')) return { items: [], next: null } as T;
        return SNAPSHOT.stats as T;
      };
    const now = new Date('2026-12-20T05:00:00Z');
    const api = await fetchSnapshot(answer({ ...PATCH, source: undefined }), now);
    expect(api.patchFirst!.source).toBe('api');
    expect(api.patchFirst!.items).toHaveLength(3);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = await fetchSnapshot(answer(new Error('Unknown endpoint')), now);
    expect(fallback.patchFirst).toMatchObject({ source: 'kev', since: '2026-12-14' });
    expect(fallback.patchFirst!.items.map((i) => i.id)).toEqual(['CVE-2024-0001']);
    const down = async () => {
      throw new Error('down');
    };
    expect((await fetchSnapshot(down as never, now)).patchFirst).toBeNull();
    // /patch-first and /kev fail, the full KEV scan works.
    const scanOnly = async <T>(p: string): Promise<T> => {
      if (p.startsWith('/cves?kev=1'))
        return {
          items: [
            listItem('CVE-2026-0010', { kev: '2026-12-18' }),
            listItem('CVE-2026-0011', { kev: '2026-11-01' }),
          ],
          next: null,
        } as T;
      if (p.startsWith('/tier-a')) return { items: [], next: null } as T;
      throw new Error('down');
    };
    expect((await fetchSnapshot(scanOnly, now)).patchFirst!.items.map((i) => i.id)).toEqual([
      'CVE-2026-0010',
    ]);
  });
});

describe('product feeds', () => {
  it('turns new CVEs, KEV additions and write-ups into feed items, newest first', () => {
    const events = productFeedEvents(
      'pan-os',
      [listItem('CVE-2026-0001', { published: '2026-12-19T10:00:00Z', kev: null })],
      [
        listItem('CVE-2024-3400', { published: '2024-04-12T00:00:00Z', kev: '2026-12-18' }),
        listItem('CVE-2024-9999', { products: ['nginx'] }),
      ],
      [cve('CVE-2024-3400'), cve('CVE-2026-1111', { products: ['nginx'] })]
    );
    expect(events.map((e) => `${e.kind}:${e.id}`)).toEqual([
      'new:CVE-2026-0001',
      'kev:CVE-2024-3400',
      'writeup:CVE-2024-3400',
      'new:CVE-2024-3400',
    ]);
    const written = productFeedEvents('pan-os', [], [], [cve('CVE-2024-3400')]);
    expect(written.map((e) => e.kind)).toEqual(['writeup', 'kev', 'new']);
    expect(productFeedEvents('pan-os', [], [], [cve('CVE-2024-3400')], 1)).toHaveLength(1);
  });

  it('renders escaped RSS with one guid per event', () => {
    const feed = renderProductFeed(
      { slug: 'pan-os', name: 'PAN-OS <&>' },
      productFeedEvents('pan-os', [], [], [cve('CVE-2024-3400')]),
      'https://x.test',
      new Date('2026-12-20T00:00:00Z')
    );
    expect(feed).toContain('<title>PAN-OS &lt;&amp;&gt; CVEs: DevOps Daily</title>');
    expect(
      renderProductFeed({ slug: 'x', name: 'A\u000B\u0000B' }, [], 'https://x.test')
    ).toContain('<title>AB CVEs: DevOps Daily</title>');
    expect(feed).toContain('href="https://x.test/security/feeds/pan-os.xml" rel="self"');
    expect(feed).toContain('https://x.test/security/cve/CVE-2024-3400#kev</guid>');
    expect(feed).toContain('https://x.test/security/cve/CVE-2024-3400#write-up</guid>');
    expect(feed).toContain('https://x.test/security/cve/CVE-2024-3400</guid>');
  });

  it('writes one feed per product page and survives a failing product call', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const calls: string[] = [];
    const get = async <T>(p: string): Promise<T> => {
      calls.push(p);
      throw new Error('limit');
    };
    const feeds = await productFeeds(get, SNAPSHOT, null);
    expect(feeds.map((f) => f.file)).toEqual(['/security/feeds/pan-os.xml']);
    expect(calls).toEqual(['/products/pan-os?limit=30']);
    expect(feeds[0]!.body).toContain('CVE-2024-3400');
  });

  it('returns the KEV list with the snapshot', async () => {
    const get = async <T>(p: string): Promise<T> => {
      if (p.startsWith('/cves?kev=1'))
        return { items: [listItem('CVE-2024-3400')], next: null } as T;
      if (p.startsWith('/tier-a')) return { items: [], next: null } as T;
      throw new Error('x');
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { kev } = await fetchAll(get, new Date('2026-12-20T05:00:00Z'));
    expect(kev!.map((i) => i.id)).toEqual(['CVE-2024-3400']);
  });
});

describe('rate limiter', () => {
  it('waits for the window once the limit is reached', async () => {
    let t = 0;
    const waits: number[] = [];
    const slot = rateLimiter(
      2,
      1000,
      () => t,
      async (ms) => {
        waits.push(ms);
        t += ms;
      }
    );
    await slot();
    t = 10;
    await slot();
    await slot();
    expect(waits).toEqual([1040]);
    expect(t).toBe(1050);
  });
});

describe('patch this first page and product RSS', () => {
  beforeAll(() => {
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({
      ...SNAPSHOT,
      cves: [...SNAPSHOT.cves, cve('CVE-2026-2222')],
      patchFirst: PATCH,
    });
  });

  it('ranks the week with a reason per CVE', async () => {
    const mod = await import('@/app/security/patch-this-first/page');
    const html = renderToStaticMarkup(createElement(mod.default));
    expect(html).toContain('Patch This');
    expect(html).toContain('14 Dec 2026');
    expect(html).toContain('20 Dec 2026');
    expect(html).toContain('href="/security/cve/CVE-2024-3400"');
    expect(html).toContain('href="/security/cve/CVE-2026-8888"');
    expect(html).toContain('with known ransomware use');
    expect(html.indexOf('CVE-2024-3400')).toBeLessThan(html.indexOf('CVE-2026-7777'));
    expect(html).not.toContain('full ranking was not available');
    expect(mod.generateMetadata().robots).toBeUndefined();
    const { default: sitemap } = await import('@/app/sitemap');
    expect((await sitemap()).map((e) => e.url)).toContain(
      'https://devops-daily.com/security/patch-this-first'
    );
  }, 60_000);

  it('says when it is the KEV list only, and stays out of the index when empty', async () => {
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({
      ...SNAPSHOT,
      patchFirst: { ...PATCH, source: 'kev' },
    });
    const mod = await import('@/app/security/patch-this-first/page');
    expect(renderToStaticMarkup(createElement(mod.default))).toContain(
      'full ranking was not available'
    );
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({
      ...SNAPSHOT,
      patchFirst: { ...PATCH, source: 'kev', items: [] },
    });
    const emptyKev = renderToStaticMarkup(createElement(mod.default));
    expect(emptyKev).toContain('CISA added no CVEs to KEV this week');
    expect(emptyKev).not.toContain('Nothing new this week');
    process.env.SECURITY_SNAPSHOT_FILE = writeSnapshot({ ...SNAPSHOT, patchFirst: null });
    expect(mod.generateMetadata().robots).toEqual({ index: false, follow: true });
    expect(renderToStaticMarkup(createElement(mod.default))).toContain(
      'could not be loaded when the page was built'
    );
    const { default: sitemap } = await import('@/app/sitemap');
    expect((await sitemap()).map((e) => e.url)).not.toContain(
      'https://devops-daily.com/security/patch-this-first'
    );
  }, 60_000);

  it('links the product feed from the product page', async () => {
    const mod = await import('@/app/security/products/[slug]/page');
    const params = Promise.resolve({ slug: 'pan-os' });
    const html = renderToStaticMarkup(await mod.default({ params }));
    expect(html).toContain('href="/security/feeds/pan-os.xml"');
    expect(html).toContain('Watch via RSS');
    const meta = await mod.generateMetadata({ params });
    expect(JSON.stringify(meta.alternates?.types)).toContain('/security/feeds/pan-os.xml');
    expect(JSON.stringify(meta.alternates?.types)).toContain('/security/feed.xml');
  });
});
