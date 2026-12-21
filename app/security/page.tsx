import { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { Rss, ShieldAlert } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { KevSparkline } from '@/components/security/kev-sparkline';
import { SecurityLists } from '@/components/security/security-lists';
import { SecuritySearch, SecuritySearchFallback } from '@/components/security/security-search';
import {
  getProductPages,
  getStaticRule,
  loadSnapshot,
  staticCveIds,
} from '@/lib/security/snapshot';
import { SECURITY_COVER, SECURITY_FEED_PATH, withSecurityFeed } from '@/lib/security/links';

const DESCRIPTION =
  'New CVEs from NVD, CISA KEV and EPSS, with plain-English write-ups for the ones that matter: are you affected, how to check, and what to do.';

export const metadata: Metadata = withSecurityFeed({
  title: 'CVE Tracker: Exploited and Critical Vulnerabilities',
  description: DESCRIPTION,
  alternates: { canonical: '/security' },
  openGraph: {
    title: 'CVE Tracker: Exploited and Critical Vulnerabilities | DevOps Daily',
    description: DESCRIPTION,
    url: '/security',
    type: 'website',
    images: [{ url: SECURITY_COVER, width: 1200, height: 630, alt: 'DevOps Daily CVE tracker' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CVE Tracker: Exploited and Critical Vulnerabilities | DevOps Daily',
    description: DESCRIPTION,
    images: [SECURITY_COVER],
  },
});

export default function SecurityPage() {
  const snap = loadSnapshot();
  const ids = staticCveIds();
  const names = Object.fromEntries(snap.products.map((p) => [p.slug, p.name]));
  const productPages = new Set(getProductPages().map((p) => p.slug));
  const topProducts = [...snap.products]
    .filter((p) => p.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 30);
  const stats = snap.stats;

  return (
    <div>
      <PageHero
        title="Security: the CVEs That Matter"
        accentWord="CVEs"
        description={DESCRIPTION}
        icon={ShieldAlert}
        breadcrumbs={[{ label: 'Security' }]}
        aside={snap.kevDaily ? <KevSparkline days={snap.kevDaily} /> : undefined}
        asideOnPhones
        stats={
          stats && stats.cves > 0
            ? [
                { label: 'CVEs tracked', value: stats.cves.toLocaleString('en-US') },
                { label: 'exploited (KEV)', value: stats.kev.toLocaleString('en-US') },
                { label: 'write-ups', value: stats.written.toLocaleString('en-US') },
              ]
            : undefined
        }
      >
        {/* Lines up with the title, right of the 3rem icon. */}
        <a
          href={SECURITY_FEED_PATH}
          className="ml-16 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-primary"
        >
          <Rss className="h-4 w-4" aria-hidden="true" />
          RSS feed
        </a>
      </PageHero>

      <div className="container mx-auto my-8 grid grid-cols-1 gap-8 px-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-12 lg:col-span-9">
          <SecurityLists
            // Only the rows shown: the full list would ship in the page payload.
            ids={[...(snap.recentKev ?? []), ...(snap.latestCritical ?? [])]
              .map((i) => i.id)
              .filter((id) => ids.has(id))}
            names={names}
            sections={[
              {
                id: 'kev-week',
                title: 'Actively exploited this week',
                more: { href: '/security?kev=1#search', label: 'All exploited CVEs' },
                items: snap.recentKev,
                kevDate: true,
                empty:
                  'CISA added no CVEs to its Known Exploited Vulnerabilities catalog in the last 7 days.',
              },
              {
                id: 'latest-critical',
                title: 'Latest critical CVEs',
                more: { href: '/security?severity=critical#search', label: 'All critical CVEs' },
                items: snap.latestCritical,
                empty: 'No critical CVEs to show right now.',
              },
            ]}
          />

          {topProducts.length > 0 && (
            <section aria-labelledby="by-product">
              <h2 id="by-product" className="mb-4 text-2xl font-bold">
                Browse by product
              </h2>
              <ul className="flex flex-wrap gap-2">
                {topProducts.map((p) => {
                  const chip =
                    'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors hover:border-primary/40 hover:bg-muted/50';
                  const body = (
                    <>
                      {p.name}
                      <span className="text-xs text-muted-foreground">
                        {p.count.toLocaleString('en-US')}
                      </span>
                    </>
                  );
                  return (
                    <li key={p.slug}>
                      {productPages.has(p.slug) ? (
                        <Link href={`/security/products/${p.slug}`} className={chip}>
                          {body}
                        </Link>
                      ) : (
                        // A full load, so the search below reads the filter from the address.
                        <a href={`/security?product=${p.slug}#search`} className={chip}>
                          {body}
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section aria-labelledby="search-heading" id="search" className="scroll-mt-24">
            <h2 id="search-heading" className="mb-4 text-2xl font-bold">
              Search all CVEs
            </h2>
            <Suspense fallback={<SecuritySearchFallback />}>
              <SecuritySearch products={snap.products} rule={getStaticRule()} />
            </Suspense>
          </section>
        </div>

        <aside className="lg:col-span-3">
          <SponsorSidebar />
        </aside>
      </div>
    </div>
  );
}
