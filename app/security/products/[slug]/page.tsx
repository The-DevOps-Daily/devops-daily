import { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { Package, Rss } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { CVE_LIST_CLASS, CveRow } from '@/components/security/cve-row';
import { SecuritySearch, SecuritySearchFallback } from '@/components/security/security-search';
import { detailPageMetadata } from '@/lib/metadata-utils';
import { SECURITY_COVER, SECURITY_FEED_PATH } from '@/lib/security/links';
import { productFeedPath } from '@/lib/security/feeds';
import {
  EMPTY_PARAM,
  getProductPage,
  getProductPages,
  getStaticRule,
  isIndexedProduct,
  loadSnapshot,
  toListItem,
  withPlaceholder,
} from '@/lib/security/snapshot';

export const dynamicParams = false;

export async function generateStaticParams() {
  return withPlaceholder(
    'slug',
    getProductPages().map((p) => p.slug)
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = getProductPage(slug);
  if (!page) {
    return {
      title: 'Products',
      alternates: { canonical: `/security/products/${slug}` },
      robots: { index: false, follow: true },
    };
  }
  const base = detailPageMetadata({
    path: `/security/products/${page.slug}`,
    title: `${page.name} CVEs and Security Vulnerabilities | DevOps Daily`,
    socialTitle: `${page.name} CVEs and Security Vulnerabilities`,
    description: `Exploited and critical ${page.name} vulnerabilities with write-ups: who is affected, how to check your version, and how to fix it.`,
    image: SECURITY_COVER,
    imageAlt: `${page.name} CVEs`,
    ogType: 'website',
  });
  const meta: Metadata = {
    ...base,
    alternates: {
      ...base.alternates,
      types: {
        'application/rss+xml': [
          { url: productFeedPath(page.slug), title: `${page.name} CVEs: DevOps Daily` },
          { url: SECURITY_FEED_PATH, title: 'DevOps Daily: Security' },
        ],
      },
    },
  };
  // Built for the product links, indexed once there is enough to read.
  return isIndexedProduct(page) ? meta : { ...meta, robots: { index: false, follow: true } };
}

export default async function SecurityProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getProductPage(slug);
  if (!page || slug === EMPTY_PARAM) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">No product pages in this build</h1>
        <p className="mt-2 text-muted-foreground">
          <Link href="/security" className="text-primary hover:underline">
            Browse all CVEs
          </Link>
        </p>
      </div>
    );
  }

  const snap = loadSnapshot();
  const names = Object.fromEntries(snap.products.map((p) => [p.slug, p.name]));
  const cves = [...page.cves].sort((a, b) => b.published.localeCompare(a.published));
  const exploited = cves.filter((c) => c.kev).length;

  return (
    <div>
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Security', url: '/security' },
          { name: page.name, url: `/security/products/${page.slug}` },
        ]}
      />
      <PageHero
        title={`${page.name} CVEs`}
        accentWord="CVEs"
        description={`Vulnerabilities in ${page.name} (${page.categoryName.toLowerCase()}), newest first. The ones below have a full write-up with how to check and how to fix.`}
        icon={Package}
        breadcrumbs={[{ label: 'Security', href: '/security' }, { label: page.name }]}
        stats={[
          { label: 'CVEs tracked', value: page.total.toLocaleString('en-US') },
          { label: 'write-ups', value: cves.length },
          ...(exploited ? [{ label: 'exploited (KEV)', value: exploited }] : []),
        ]}
      >
        {/* Lines up with the title, right of the 3rem icon. */}
        <a
          href={productFeedPath(page.slug)}
          className="ml-16 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-primary"
        >
          <Rss className="h-4 w-4" aria-hidden="true" />
          Watch via RSS
        </a>
      </PageHero>

      <div className="container mx-auto my-8 grid grid-cols-1 gap-8 px-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-12 lg:col-span-9">
          <section aria-labelledby="writeups">
            <h2 id="writeups" className="mb-4 text-2xl font-bold">
              {page.name} write-ups
            </h2>
            <ul className={CVE_LIST_CLASS}>
              {cves.map((c) => (
                <CveRow key={c.id} item={toListItem(c)} built names={names} />
              ))}
            </ul>
          </section>

          <section aria-labelledby="all-cves">
            <h2 id="all-cves" className="mb-4 text-2xl font-bold">
              All {page.name} CVEs
            </h2>
            <Suspense fallback={<SecuritySearchFallback />}>
              <SecuritySearch
                products={snap.products}
                rule={getStaticRule()}
                fixedProduct={page.slug}
              />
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
