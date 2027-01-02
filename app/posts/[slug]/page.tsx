import { PostContent } from '@/components/post-content';
import { PostHeader } from '@/components/post-header';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { NewsletterNudge } from '@/components/newsletter/newsletter-nudge';
import { InlineSponsors } from '@/components/inline-sponsors';
import { OptimizedImage } from '@/components/optimized-image';
import { getPostBySlug, getAllPosts, getRelatedPosts } from '@/lib/posts';
import { getLinkableTagSlugs } from '@/lib/tags';
import { tagToSlug } from '@/lib/tag-utils';
import { notFound } from 'next/navigation';
import { ArticleSchema, BreadcrumbSchema } from '@/components/schema-markup';
import { RelatedPosts } from '@/components/related-posts';
import { RelatedAcrossTypes } from '@/components/related-across-types';
import { getRelatedAcrossTypes } from '@/lib/related-cross-type';
import { RelatedSimulators } from '@/components/related-simulators';
import { getRelatedSimulators } from '@/lib/related-simulators';
import { ReadingProgressBar } from '@/components/reading-progress-bar';
import { ReportIssue } from '@/components/report-issue';
import { GiscusComments } from '@/components/giscus-comments';
import { getSocialImagePath } from '@/lib/image-utils';
import { truncateMetaDescription } from '@/lib/meta-description';
import { detailPageMetadata } from '@/lib/metadata-utils';

import type { Metadata } from 'next';
import { showsAffiliateDisclosure } from '@/lib/affiliate-links';
import { PathBanner } from '@/components/learning-paths/path-banner';
import { PracticeCard } from '@/components/pro/practice-card';
import { practiceForPost } from '@/lib/pro/practice';

// Disable dynamic params for static export
export const dynamicParams = false;

export async function generateStaticParams() {
  const posts = await getAllPosts();
  return posts.map((post) => ({
    slug: post.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPostBySlug(slug);

  if (!post) {
    return {};
  }

  const socialImage = getSocialImagePath(slug, 'posts');

  // post.excerpt is shown in full on the page itself, but Google clips
  // descriptions over ~160 chars. Trim at the last sentence boundary so
  // the meta tag stays in range without dropping keywords.
  const metadata = detailPageMetadata({
    path: `/posts/${post.slug}`,
    title: post.title,
    description: truncateMetaDescription(post.excerpt),
    image: socialImage || post.image || '/og-image.jpg',
    article: {
      publishedTime: post.publishedAt || post.date,
      modifiedTime: post.updatedAt || post.date,
      section: post.category?.name,
      tags: post.tags,
    },
  });
  return post.noindex ? { ...metadata, robots: { index: false, follow: true } } : metadata;
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  const post = await getPostBySlug(slug);

  if (!post) {
    notFound();
  }

  const relatedPosts = await getRelatedPosts(post.slug, post.category?.slug || '', 6);

  const hasAffiliateLinks = showsAffiliateDisclosure(post);
  const sponsored = Boolean(post.sponsorCampaign && post.sponsorCampaign !== 'house');
  const practice = sponsored ? [] : practiceForPost(post);

  // Split related posts for main section and sidebar
  const mainRelatedPosts = relatedPosts.slice(0, 3);
  const sidebarRelatedPosts = relatedPosts.slice(3, 6);

  // Cross-content-type matches: shows up to 3 items from quizzes, checklists,
  // exercises, flashcards, or interview questions on the same topic. The
  // within-type "Related Posts" section above stays; this is the "also worth
  // your time" mix that nudges readers between content kinds.
  // Hands-on simulators matching this post's topic. Kept separate from the
  // cross-type mix above because that section caps each type at one of three
  // slots, so a simulator regularly lost to a quiz or checklist.
  const relatedSimulators = await getRelatedSimulators({
    tags: post.tags ?? [],
    categorySlug: post.category?.slug,
  });

  const crossTypeRelated = await getRelatedAcrossTypes({
    current: {
      type: 'post',
      id: post.slug,
      category: post.category?.slug,
      tags: post.tags || [],
    },
    limit: 3,
  });

  // Breadcrumb items for schema
  const breadcrumbItems = [
    { name: 'Home', url: '/' },
    { name: 'Posts', url: '/posts' },
    ...(post.category
      ? [{ name: post.category.name, url: `/categories/${post.category.slug}` }]
      : []),
    { name: post.title, url: `/posts/${post.slug}` },
  ];

  const linkableTags = await getLinkableTagSlugs();

  return (
    <>
      <ArticleSchema post={post} />
      <BreadcrumbSchema items={breadcrumbItems} />
      <ReadingProgressBar />

      <div className="container px-4 py-8 mx-auto">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-9">
            <article
              className="prose dark:prose-invert max-w-none"
              data-sponsor-campaign={post.sponsorCampaign ?? post.trackCampaign}
            >
              <PostHeader
                post={{
                  ...post,
                  date: post.date || '',
                  readingTime: post.readingTime || '5 min read',
                  category: post.category || { name: '', slug: '' },
                }}
                hasAffiliateLinks={hasAffiliateLinks}
              />
              {/* Post image */}
              {post.image && (
                <div className="relative">
                  <OptimizedImage
                    src={post.image}
                    alt={post.title}
                    width={1200}
                    height={630}
                    priority
                    className="w-full h-auto"
                  />
                </div>
              )}
              <PostContent
                content={post.content}
                links={post.disclosure === false ? 'unpaid' : sponsored ? 'sponsored' : 'default'}
                afterIntro={
                  practice.length > 0 ? (
                    <PracticeCard cards={practice} placement="intro" className="my-8" />
                  ) : undefined
                }
              />

              <PracticeCard cards={practice} placement="end" className="mt-10" />

              <PathBanner type="post" slug={post.slug} className="mt-10" />

              <NewsletterNudge
                location="post_end"
                title="Enjoyed this post?"
                text="Get the week's best DevOps posts, new simulators and tools in one email every Monday. Free, and you can unsubscribe anytime."
                className="mt-10"
              />

              {relatedSimulators.length > 0 && (
                <RelatedSimulators
                  simulators={relatedSimulators}
                  className="mt-12 pt-8 border-t border-border"
                />
              )}

              {/* Inline Sponsors */}
              <InlineSponsors variant="full" />

              {/* Add structured data for article */}
              <div className="pt-8 mt-8 border-t border-border" id="article-end">
                <div className="flex items-center text-sm text-muted-foreground">
                  <span>Published: {post.date}</span>
                  {post.updatedAt && (
                    <>
                      <span className="mx-2">|</span>
                      <span>Last updated: {post.updatedAt}</span>
                    </>
                  )}
                </div>

                {post.tags && post.tags.length > 0 && (
                  <div className="mt-4">
                    <h3 className="mb-2 text-lg font-semibold">Tags</h3>
                    <div className="flex flex-wrap gap-2">
                      {post.tags.map((tag) => {
                        const tagSlug = tagToSlug(tag);
                        const base =
                          'px-3 py-1 text-sm rounded-full bg-secondary text-secondary-foreground';
                        return linkableTags.has(tagSlug) ? (
                          <a
                            key={tag}
                            href={`/tags/${tagSlug}`}
                            className={`${base} transition-colors hover:bg-primary/40 hover:text-primary-foreground`}
                          >
                            {tag}
                          </a>
                        ) : (
                          <span key={tag} className={base}>
                            {tag}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Report Issue Component */}
              <div className="mt-8">
                <ReportIssue title={post.title} type="post" slug={post.slug} variant="compact" />
              </div>

              {/* Giscus Discussions */}
              <GiscusComments className="mt-12" title={post.title} />

              {mainRelatedPosts.length > 0 && (
                <RelatedPosts
                  posts={mainRelatedPosts.map((p) => ({
                    ...p,
                    date: p.date || '',
                    readingTime: p.readingTime || '5 min read',
                    category: p.category || { name: '', slug: '' },
                  }))}
                  className="mt-12"
                />
              )}

              {crossTypeRelated.length > 0 && (
                <RelatedAcrossTypes items={crossTypeRelated} className="mt-12" />
              )}
            </article>
          </div>
          <aside className="lg:col-span-3">
            <SponsorSidebar relatedPosts={sidebarRelatedPosts} />
          </aside>
        </div>
      </div>
    </>
  );
}
