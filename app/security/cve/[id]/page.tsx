import Link from 'next/link';
import type { Metadata } from 'next';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { Breadcrumb } from '@/components/breadcrumb';
import { CveAdvisories, CveFacts, CveHeader, CveWriteup } from '@/components/security/cve-article';
import { NewsletterNudge } from '@/components/newsletter/newsletter-nudge';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { detailPageMetadata } from '@/lib/metadata-utils';
import { truncateMetaDescription } from '@/lib/meta-description';
import { toJsonLd } from '@/lib/json-ld';
import { safeUrl } from '@/lib/security/api';
import { CVE_COVER, cvePath, withSecurityFeed } from '@/lib/security/links';
import { formatDate, shortTitle } from '@/lib/security/format';
import {
  EMPTY_PARAM,
  getProductPages,
  getStaticCve,
  getStaticCves,
  isIndexedCve,
  loadSnapshot,
  withPlaceholder,
} from '@/lib/security/snapshot';
import type { CveDetail } from '@/lib/security/types';

const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://devops-daily.com';

export const dynamicParams = false;

export async function generateStaticParams() {
  return withPlaceholder(
    'id',
    getStaticCves().map((c) => c.id)
  );
}

/** "CVE-2026-1234: Microsoft Exchange Server Cross-site Scripting" */
function headline(cve: CveDetail, max = 55): string {
  return `${cve.id}: ${shortTitle(cve.title, max)}`;
}

/** Severity first, then the TL;DR: what a search result can show. */
function summary(cve: CveDetail, max = 160): string {
  const sev = cve.severity ? cve.severity[0]!.toUpperCase() + cve.severity.slice(1) : '';
  const facts = [
    sev && cve.cvss !== null ? `${sev} (CVSS ${cve.cvss.toFixed(1)})` : sev,
    cve.kev ? 'exploited in the wild' : '',
  ]
    .filter(Boolean)
    .join(', ');
  const text = cve.writeup?.tldr.text ?? cve.description;
  return truncateMetaDescription(facts ? `${facts}. ${text}` : text, max);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const cve = getStaticCve(id);
  if (!cve) {
    return {
      title: 'CVE write-ups',
      alternates: { canonical: `/security/cve/${id}` },
      robots: { index: false, follow: true },
    };
  }
  const meta = withSecurityFeed(
    detailPageMetadata({
      path: cvePath(cve.id),
      title: `${headline(cve)} | DevOps Daily`,
      socialTitle: headline(cve),
      description: summary(cve),
      image: CVE_COVER,
      imageAlt: `${cve.id} write-up on DevOps Daily`,
      article: {
        publishedTime: cve.published,
        modifiedTime: cve.written ?? cve.modified,
        section: 'Security',
        tags: [cve.id, ...cve.products],
      },
    })
  );
  return isIndexedCve(cve, loadSnapshot())
    ? meta
    : { ...meta, robots: { index: false, follow: true } };
}

function techArticle(cve: CveDetail) {
  const url = `${SITE}/security/cve/${cve.id}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: headline(cve, 95),
    description: summary(cve, 300),
    url,
    identifier: cve.id,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    image: `${SITE}${CVE_COVER}`,
    datePublished: cve.written ?? cve.published,
    dateModified: cve.written ?? cve.modified,
    author: { '@id': `${SITE}/#organization` },
    publisher: { '@id': `${SITE}/#organization` },
    about: {
      '@type': 'Thing',
      name: cve.id,
      identifier: cve.id,
      description: cve.title,
      sameAs: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
    },
    keywords: [cve.id, ...cve.products, ...cve.cwes].join(', '),
    citation: (cve.writeup?.sources ?? []).map((s) => safeUrl(s.url)).filter(Boolean),
    articleSection: 'Security',
    isAccessibleForFree: true,
    inLanguage: 'en',
  };
}

export default async function CvePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cve = getStaticCve(id);

  if (!cve || id === EMPTY_PARAM) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">No CVE write-ups in this build</h1>
        <p className="mt-2 text-muted-foreground">
          <Link href="/security" className="text-primary hover:underline">
            Search all CVEs
          </Link>
        </p>
      </div>
    );
  }

  const snap = loadSnapshot();
  const names = Object.fromEntries(snap.products.map((p) => [p.slug, p.name]));
  const pages = new Set(getProductPages().map((p) => p.slug));
  const related = getStaticCves()
    .filter((c) => c.id !== cve.id && c.products.some((p) => cve.products.includes(p)))
    .slice(0, 5);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: toJsonLd(techArticle(cve)) }}
      />
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Security', url: '/security' },
          { name: cve.id, url: `/security/cve/${cve.id}` },
        ]}
      />
      <div className="container mx-auto px-4 py-8">
        <Breadcrumb
          items={[
            { label: 'Security', href: '/security' },
            { label: cve.id, isCurrent: true },
          ]}
        />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <article className="prose min-w-0 max-w-none dark:prose-invert lg:col-span-9">
            <CveHeader cve={cve} names={names} pages={pages} />
            <CveWriteup cve={cve} />
            <NewsletterNudge
              location="post_end"
              title="Get the DevOps Daily newsletter"
              text="The week's best DevOps posts, new simulators and tools in one email every Monday. Free, and you can unsubscribe anytime."
              className="mt-10"
            />
          </article>
          <aside className="flex flex-col gap-6 lg:col-span-3">
            <CveFacts cve={cve} />
            <CveAdvisories cve={cve} />
            {related.length > 0 && (
              <div className="rounded-lg border bg-card p-4 text-sm">
                <h2 className="mb-3 font-semibold">Related CVEs</h2>
                <ul className="space-y-3">
                  {related.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={cvePath(r.id)}
                        className="font-mono font-medium hover:text-primary"
                      >
                        {r.id}
                      </Link>
                      <p className="line-clamp-2 text-muted-foreground">{r.title}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(r.published)}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {/* The sticky column measures its parent, so it gets one of its own
                that runs to the bottom of the aside. */}
            <div className="flex-1">
              <SponsorSidebar />
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
