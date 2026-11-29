import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Clock } from 'lucide-react';
import type { PostSummary } from '@/lib/posts';
import { cn } from '@/lib/utils';

/** Where each card sits, from the newest (front) to the oldest (back). */
const FAN = [
  { top: 168, left: 0, rotate: '-0.5deg' },
  { top: 84, left: 20, rotate: '1.5deg' },
  { top: 0, left: 40, rotate: '-2deg' },
];

/**
 * The three newest posts as a gently fanned stack of cards. Older cards peek
 * out behind the newest one far enough to show their category and title.
 */
export function LatestPostsFan({ posts }: { posts: PostSummary[] }) {
  const cards = posts.slice(0, FAN.length);
  return (
    <ul aria-label="Latest posts" className="relative h-[304px] w-[340px] xl:w-[372px]">
      {cards
        .map((post, index) => ({ post, index, ...FAN[index] }))
        .reverse()
        .map(({ post, index, top, left, rotate }) => (
          <li
            key={post.slug}
            className="hero-fan-card absolute w-[296px] hover:z-10 focus-within:z-10 xl:w-[328px]"
            style={
              {
                top,
                left,
                rotate,
                '--fan-from': `${FAN[0].top - top}px`,
                animationDelay: `${(FAN.length - 1 - index) * 90}ms`,
              } as CSSProperties
            }
          >
            <Link
              href={`/posts/${post.slug}`}
              className={cn(
                'group flex h-[128px] flex-col rounded-md border border-border bg-card p-4 shadow-md transition-[translate,box-shadow,border-color] duration-200 hover:-translate-y-1.5 hover:border-primary/40 hover:shadow-lg focus-visible:-translate-y-1.5 motion-reduce:transition-none',
                index === 0 && 'shadow-lg'
              )}
            >
              <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-primary">
                {post.categoryName ?? 'Post'}
              </span>
              <span className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-foreground group-hover:text-primary">
                {post.title}
              </span>
              {post.readingTime && (
                <span className="mt-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock aria-hidden className="h-3.5 w-3.5" />
                  {post.readingTime}
                </span>
              )}
            </Link>
          </li>
        ))}
    </ul>
  );
}
