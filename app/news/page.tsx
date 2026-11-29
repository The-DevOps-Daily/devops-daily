import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { StickySidebar } from '@/components/sticky-sidebar';
import { countDigestUpdates, getAllNews, getDigestHeadlines } from '@/lib/news';
import { DigestHeadlines } from '@/components/hero-asides/digest-headlines';
import Link from 'next/link';
import Image from 'next/image';
import { CalendarDays, Newspaper } from 'lucide-react';
import { PageHero } from '@/components/page-hero';

export const metadata = {
  title: 'DevOps Weekly Digest',
  description:
    'Weekly curated DevOps news digests featuring updates from Kubernetes, cloud native tooling, CI/CD, IaC, observability, and security.',
  alternates: {
    canonical: '/news',
  },
  // The digests are link lists with excerpts from other sites. Google does not
  // index them, and a large block of copied excerpts weighs on the whole site.
  robots: { index: false, follow: true },
  openGraph: {
    title: 'DevOps Weekly Digest',
    description:
      'Weekly curated DevOps news digests featuring updates from Kubernetes, cloud native tooling, CI/CD, IaC, observability, and security.',
    type: 'website',
    url: '/news',
    images: [
      {
        url: '/images/pages/news.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Weekly Digest',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Weekly Digest',
    description:
      'Weekly curated DevOps news digests featuring updates from Kubernetes, cloud native tooling, CI/CD, IaC, observability, and security.',
    images: ['/images/pages/news.jpg'],
  },
};

export default async function NewsPage() {
  const news = await getAllNews();
  const latest = news[0];
  const headlines = latest ? getDigestHeadlines(latest.content, 3) : [];

  return (
    <div className="min-h-screen">
      <PageHero
        icon={Newspaper}
        title="DevOps Weekly Digest"
        accentWord="Weekly"
        description="Every week we read 70+ DevOps sources and keep what is worth your time: releases, security fixes and changes you may need to act on."
        breadcrumbs={[{ label: 'News' }]}
        stats={[
          { label: 'sources', value: '70+' },
          { label: news.length === 1 ? 'digest' : 'digests', value: news.length },
          ...(latest
            ? [{ label: 'updates this week', value: countDigestUpdates(latest.content) }]
            : []),
        ]}
        aside={
          latest &&
          headlines.length > 0 && (
            <DigestHeadlines
              digestSlug={latest.slug}
              week={latest.week}
              date={latest.date}
              headlines={headlines}
              updateCount={countDigestUpdates(latest.content)}
            />
          )
        }
      />

      <div className="container mx-auto px-4 py-8 max-w-7xl">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* News List */}
          <div className="lg:col-span-9">
            {news.length === 0 ? (
              <div className="text-center py-20 px-4">
                <div className="inline-flex items-center justify-center w-16 h-16 bg-muted rounded-full mb-4">
                  <Newspaper className="w-8 h-8 text-muted-foreground" />
                </div>
                <h2 className="text-2xl font-semibold mb-2">No Digests Yet</h2>
                <p className="text-muted-foreground max-w-md mx-auto">
                  The first DevOps Weekly Digest will be published soon. Check back next week for
                  curated updates from across the DevOps ecosystem!
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {news.map((digest, index) => {
                  return (
                    <article
                      key={digest.slug}
                      className="group relative border rounded-lg overflow-hidden transition-all hover:shadow-lg hover:border-primary/30 bg-card"
                    >
                      <Link href={`/news/${digest.slug}`} className="block">
                        <div className="grid gap-0 lg:grid-cols-5">
                          {/* Image */}
                          <div className="relative aspect-[40/21] overflow-hidden border-b border-border bg-muted/20 lg:col-span-2 lg:aspect-auto lg:border-r lg:border-b-0">
                            <Image
                              src={digest.image || '/images/placeholder.svg'}
                              alt={digest.title}
                              fill
                              priority={index === 0}
                              sizes="(min-width: 1280px) 30vw, (min-width: 1024px) 38vw, 100vw"
                              className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                            />
                          </div>

                          {/* Content */}
                          <div className="p-5 md:p-6 lg:col-span-3">
                            {/* Meta */}
                            <div className="flex flex-wrap items-center gap-2.5 text-sm mb-3">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-primary/10 text-primary">
                                <CalendarDays className="w-3 h-3" />
                                Week {digest.week}, {digest.year}
                              </span>
                              {digest.date && (
                                <time
                                  dateTime={digest.date}
                                  className="text-xs text-muted-foreground"
                                >
                                  {new Date(digest.date).toLocaleDateString('en-US', {
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric',
                                  })}
                                </time>
                              )}
                            </div>

                            {/* Title */}
                            <h2 className="text-xl md:text-2xl font-bold mb-2.5 group-hover:text-primary transition-colors line-clamp-2">
                              {digest.title}
                            </h2>

                            {/* Excerpt */}
                            {digest.excerpt && (
                              <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2 mb-3">
                                {digest.excerpt}
                              </p>
                            )}

                            {/* Read More CTA */}
                            <div className="flex items-center gap-2 text-sm text-primary font-medium group-hover:gap-3 transition-all">
                              <span>Read digest</span>
                              <svg
                                className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M9 5l7 7-7 7"
                                />
                              </svg>
                            </div>
                          </div>
                        </div>
                      </Link>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-3">
            <StickySidebar className="space-y-5">
              {/* About Section */}
              <div className="bg-card border rounded-lg p-5">
                <h3 className="font-semibold text-base mb-2.5">About the Digest</h3>
                <p className="text-sm text-muted-foreground leading-relaxed mb-3">
                  Weekly DevOps news from 70+ trusted sources.
                </p>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-start gap-2">
                    <div className="w-1 h-1 rounded-full bg-primary mt-1.5 shrink-0" />
                    <span className="text-muted-foreground text-xs">Kubernetes & Cloud Native</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="w-1 h-1 rounded-full bg-primary mt-1.5 shrink-0" />
                    <span className="text-muted-foreground text-xs">CI/CD & GitOps</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="w-1 h-1 rounded-full bg-primary mt-1.5 shrink-0" />
                    <span className="text-muted-foreground text-xs">Security & Compliance</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="w-1 h-1 rounded-full bg-primary mt-1.5 shrink-0" />
                    <span className="text-muted-foreground text-xs">Infrastructure as Code</span>
                  </div>
                </div>
              </div>

              {/* Subscribe Section */}
              <div className="bg-linear-to-br from-primary/10 to-primary/5 border border-primary/20 rounded-lg p-5">
                <h3 className="font-semibold text-base mb-2">Stay Updated</h3>
                <p className="text-xs text-muted-foreground mb-3.5">
                  Get weekly digests delivered to your feed reader.
                </p>
                <a
                  href="/feed.xml"
                  className="inline-flex items-center gap-2 px-3.5 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors text-sm font-medium w-full justify-center"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M5 3a1 1 0 000 2c5.523 0 10 4.477 10 10a1 1 0 102 0C17 8.373 11.627 3 5 3z" />
                    <path d="M4 9a1 1 0 011-1 7 7 0 017 7 1 1 0 11-2 0 5 5 0 00-5-5 1 1 0 01-1-1zM3 15a2 2 0 114 0 2 2 0 01-4 0z" />
                  </svg>
                  Subscribe via RSS
                </a>
              </div>

              {/* Sponsor */}
              <SponsorSidebar stickFrom={null} />
            </StickySidebar>
          </aside>
        </div>
      </div>
    </div>
  );
}
