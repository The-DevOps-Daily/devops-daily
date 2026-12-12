import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SectionHeader } from '@/components/section-header';
import { getLatestPosts } from '@/lib/posts';

export default async function LatestPosts() {
  const posts = await getLatestPosts(6);
  if (!posts.length) return null;

  return (
    <section>
      <SectionHeader
        label="from the blog"
        title="Latest posts"
        viewAllHref="/posts"
        viewAllLabel="All posts"
        className="mb-5"
      />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {posts.map((post) => {
          const date = post.date ?? post.publishedAt;
          return (
            <Link
              key={post.slug}
              href={`/posts/${post.slug}`}
              className="group rounded-lg border bg-card p-5 transition-colors hover:border-primary/50"
            >
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {post.category && (
                  <span className="font-medium text-foreground">{post.category.name}</span>
                )}
                {date && <time dateTime={date}>{date}</time>}
                {post.readingTime && <span>{post.readingTime}</span>}
              </div>
              <h3 className="mt-2 text-lg font-semibold leading-snug underline-offset-4 group-hover:underline">
                {post.title}
              </h3>
              {post.excerpt && (
                <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                  {post.excerpt}
                </p>
              )}
            </Link>
          );
        })}
      </div>
      <Link
        href="/posts"
        className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium sm:hidden"
      >
        All posts
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
