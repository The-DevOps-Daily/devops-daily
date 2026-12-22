import { cn } from '@/lib/utils';

/** Pages with a drawing in public/images/hero/. */
export const HERO_ART = [
  'posts',
  'guides',
  'quizzes',
  'flashcards',
  'news',
  'comparisons',
  'games',
  'simulators',
  'roadmaps',
  'learning-paths',
  'interview-questions',
  'exercises',
  'checklists',
  'challenges',
  'categories',
  'tags',
  'cli',
  'toolbox',
  'tshirts',
  'tools',
  'search',
  'books',
  'newsletters',
  'experts',
  'advent-of-devops',
  'advent-of-postgres',
  'pro',
  'security',
] as const;

export type HeroArtName = (typeof HERO_ART)[number];

/**
 * Decorative line drawing for an index page hero, from
 * public/images/hero/<name>.webp (dark theme) and <name>-light.webp. Both are
 * lazy, so only the one for the active theme downloads. The box has a fixed
 * size, so the image causes no layout shift; it is hidden from assistive tech.
 */
export function HeroArt({ name, className }: { name: HeroArtName; className?: string }) {
  const img = 'relative h-full w-full select-none object-contain';
  return (
    <div
      aria-hidden="true"
      className={cn(
        'hero-art relative mx-auto h-[300px] w-full max-w-[400px] lg:mx-0 lg:h-[320px] lg:w-[400px] lg:max-w-none xl:h-[380px] xl:w-[480px]',
        className
      )}
    >
      {/* eslint-disable @next/next/no-img-element */}
      <img
        src={`/images/hero/${name}-light.webp`}
        alt=""
        width={480}
        height={380}
        loading="lazy"
        decoding="async"
        fetchPriority="low"
        draggable={false}
        className={cn(img, 'dark:hidden')}
      />
      <img
        src={`/images/hero/${name}.webp`}
        alt=""
        width={480}
        height={380}
        loading="lazy"
        decoding="async"
        fetchPriority="low"
        draggable={false}
        className={cn(img, 'hidden dark:block')}
      />
      {/* eslint-enable @next/next/no-img-element */}
    </div>
  );
}
