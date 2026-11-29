import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { getPagedTags } from '@/lib/tags';
import { BreadcrumbSchema } from '@/components/schema-markup';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Tags } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Tags',
  description:
    'Browse all DevOps topics and tags. Discover articles, tutorials, and guides organized by technology and practice.',
  alternates: {
    canonical: '/tags',
  },
  // Tag listings are thin pages that Google crawled and chose not to index.
  // Keep them for readers and for link discovery, but out of the index.
  robots: { index: false, follow: true },
  openGraph: {
    title: 'Tags - DevOps Topics and Technologies',
    description:
      'Browse all DevOps topics and tags. Discover articles, tutorials, and guides organized by technology and practice. Stay updated with the latest trends in DevOps.',
    url: '/tags',
    type: 'website',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Tags - Browse All Topics',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tags - DevOps Topics and Technologies',
    description:
      'Browse all DevOps topics and tags. Discover articles, tutorials, and guides organized by technology and practice. Stay updated with the latest trends in DevOps.',
    images: ['/og-image.jpg'],
  },
};

export default async function TagsPage() {
  const tags = await getPagedTags();
  const topTag = tags.reduce<(typeof tags)[number] | undefined>(
    (top, tag) => (!top || tag.count > top.count ? tag : top),
    undefined
  );

  const schemaItems = [
    { name: 'Home', url: '/' },
    { name: 'Tags', url: '/tags' },
  ];

  return (
    <>
      <BreadcrumbSchema items={schemaItems} />

      <PageHero
        title="DevOps Tags"
        accentWord="Tags"
        description="Narrower than categories: one tag per tool or idea, like Docker, Terraform or Postgres. Each tag lists every post about it."
        icon={Tags}
        breadcrumbs={[{ label: 'Tags' }]}
        stats={[
          { label: 'tags', value: tags.length },
          ...(topTag ? [{ label: `posts tagged ${topTag.name}`, value: topTag.count }] : []),
        ]}
        aside={<HeroArt name="tags" />}
      />

      <div className="container mx-auto px-4 py-8">
        <div className="flex flex-wrap gap-3">
          {tags.map((tag) => (
            <Link
              key={tag.slug}
              href={`/tags/${tag.slug}`}
              className="px-4 py-2 bg-card text-card-foreground rounded-lg border border-border hover:border-primary/50 hover:shadow-sm transition-all"
            >
              <span className="font-medium">{tag.name}</span>
              <span className="ml-2 text-sm text-muted-foreground">({tag.count})</span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
