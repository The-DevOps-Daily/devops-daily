import type { Metadata } from 'next';
import { ListOrdered } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { CVE_LIST_CLASS, CveRow } from '@/components/security/cve-row';
import { formatDate } from '@/lib/security/format';
import { SECURITY_COVER, withSecurityFeed } from '@/lib/security/links';
import { PATCH_FIRST_PATH, patchUntil, patchWhy } from '@/lib/security/patch-first';
import { loadSnapshot, staticCveIds } from '@/lib/security/snapshot';

const TITLE = 'Patch This First: the Most Urgent CVEs This Week';
const DESCRIPTION =
  "This week's CVEs to fix first: new entries in CISA's Known Exploited Vulnerabilities catalog, then the ones most likely to be exploited and the critical ones anyone on the network can reach without a login.";

export function generateMetadata(): Metadata {
  const pf = loadSnapshot().patchFirst;
  return withSecurityFeed({
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: PATCH_FIRST_PATH },
    ...(pf?.items.length ? {} : { robots: { index: false, follow: true } }),
    openGraph: {
      title: `${TITLE} | DevOps Daily`,
      description: DESCRIPTION,
      url: PATCH_FIRST_PATH,
      type: 'website',
      images: [{ url: SECURITY_COVER, width: 1200, height: 630, alt: 'Patch this first' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${TITLE} | DevOps Daily`,
      description: DESCRIPTION,
      images: [SECURITY_COVER],
    },
  });
}

export default function PatchThisFirstPage() {
  const snap = loadSnapshot();
  const pf = snap.patchFirst;
  const ids = staticCveIds();
  const names = Object.fromEntries(snap.products.map((p) => [p.slug, p.name]));

  return (
    <div>
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Security', url: '/security' },
          { name: 'Patch this first', url: PATCH_FIRST_PATH },
        ]}
      />
      <PageHero
        title="Patch This First"
        accentWord="First"
        description={DESCRIPTION}
        icon={ListOrdered}
        breadcrumbs={[{ label: 'Security', href: '/security' }, { label: 'Patch this first' }]}
      >
        {pf && (
          <p className="ml-16 text-sm text-muted-foreground">
            <time dateTime={pf.since}>{formatDate(pf.since)}</time> to{' '}
            <time dateTime={patchUntil(pf)}>{formatDate(patchUntil(pf))}</time>
          </p>
        )}
      </PageHero>

      <div className="container mx-auto my-8 grid grid-cols-1 gap-8 px-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-9">
          {pf?.items.length ? (
            <>
              <ol className={CVE_LIST_CLASS}>
                {pf.items.map((item, i) => (
                  <CveRow
                    key={item.id}
                    item={item}
                    built={ids.has(item.id)}
                    names={names}
                    kevDate={item.group === 'kev'}
                    rank={i + 1}
                    note={patchWhy(item)}
                  />
                ))}
              </ol>
              {pf.source === 'kev' && (
                <p className="mt-4 text-sm text-muted-foreground">
                  Only this week&apos;s KEV entries: the full ranking was not available when this
                  page was built.
                </p>
              )}
            </>
          ) : (
            <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              {pf?.source === 'api'
                ? 'Nothing new this week: no KEV entries, and no new CVE with a high EPSS score or a critical score reachable without a login.'
                : pf
                  ? 'CISA added no CVEs to KEV this week. The full ranking was not available when this page was built. '
                  : 'This list could not be loaded when the page was built. '}
              {pf?.source !== 'api' && (
                <a href="/security?kev=1#search" className="text-primary hover:underline">
                  See the exploited CVEs
                </a>
              )}
            </p>
          )}
        </div>

        <aside className="lg:col-span-3">
          <SponsorSidebar />
        </aside>
      </div>
    </div>
  );
}
