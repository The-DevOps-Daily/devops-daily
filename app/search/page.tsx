import fs from 'node:fs';
import path from 'node:path';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Search } from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { SearchPageClient } from '@/components/search-page-client';

// Counts for the hero, read from the index the build writes before next build.
function getIndexStats(): Array<{ label: string; value: number }> {
  try {
    const file = path.join(process.cwd(), 'public', 'search-index.json');
    const items = JSON.parse(fs.readFileSync(file, 'utf-8')) as Array<{ type: string }>;
    return [
      { label: 'items', value: items.length },
      { label: 'content types', value: new Set(items.map((item) => item.type)).size },
    ];
  } catch {
    return [];
  }
}

export const metadata: Metadata = {
  title: 'Search',
  // The results are client-rendered, so there is nothing here for a crawler to
  // index. follow is kept so the links out of it still pass through.
  robots: { index: false, follow: true },
  description:
    'Search across DevOps Daily posts, guides, quizzes, games, flashcards, comparisons, and tools to find content on Docker, Kubernetes, AWS, CI/CD, and more.',
  alternates: {
    canonical: '/search',
  },
  openGraph: {
    title: 'Search | DevOps Daily',
    description:
      'Search across DevOps Daily posts, guides, quizzes, games, flashcards, comparisons, and tools to find content on Docker, Kubernetes, AWS, CI/CD, and more.',
    type: 'website',
    url: '/search',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Daily Search',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Search | DevOps Daily',
    description:
      'Search across DevOps Daily posts, guides, quizzes, games, flashcards, comparisons, and tools to find content on Docker, Kubernetes, AWS, CI/CD, and more.',
    images: ['/og-image.jpg'],
  },
};

export default function SearchPage() {
  return (
    <div className="min-h-screen">
      <PageHero
        title="Search DevOps Daily"
        accentWord="Search"
        description="Find posts, guides, quizzes, games, flashcards, comparisons and tools."
        icon={Search}
        breadcrumbs={[{ label: 'Search' }]}
        stats={getIndexStats()}
        aside={<HeroArt name="search" />}
      />

      <Suspense
        fallback={
          <div className="container mx-auto px-4 py-8">
            <div className="grid animate-pulse gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
              <div className="hidden h-96 rounded-lg bg-muted lg:block" />
              <div>
                <div className="h-14 bg-muted rounded-md w-full mb-6" />
                <div className="h-9 bg-muted rounded-md w-48 mb-6 lg:hidden" />
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-24 bg-muted rounded-lg" />
                  ))}
                </div>
              </div>
            </div>
          </div>
        }
      >
        <SearchPageClient />
      </Suspense>
    </div>
  );
}
