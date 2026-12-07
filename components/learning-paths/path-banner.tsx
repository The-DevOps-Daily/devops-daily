import Link from 'next/link';
import { ArrowRight, Route } from 'lucide-react';
import { getPathPlacements } from '@/lib/learning-paths';
import type { StepType } from '@/lib/learning-path-types';
import { cn } from '@/lib/utils';

/**
 * "Part of the Docker learning path · step 7 of 25 · Next: ..." on a content
 * page that a path uses. Renders nothing on pages no path includes.
 */
export async function PathBanner({
  type,
  slug,
  part,
  className,
  wrapClassName,
  simChrome = false,
}: {
  type: StepType;
  slug: string;
  /** Guide chapter slug, for guide pages. */
  part?: string;
  className?: string;
  /** Put the banner in a div with these classes, so pages outside a path get no empty spacing. */
  wrapClassName?: string;
  /** Hide it in simulator play mode (components/games/sim-focus.tsx). */
  simChrome?: boolean;
}) {
  const [placement, ...others] = await getPathPlacements(type, slug, part);
  if (!placement) return null;
  const { path, index, total, next } = placement;
  const pathHref = `/learning-paths/${path.slug}`;
  const chrome = simChrome ? { 'data-sim-chrome': '' } : {};

  const banner = (
    <aside
      aria-label="Learning path"
      className={cn(
        'not-prose rounded-md border border-border bg-card px-4 py-3 text-sm',
        className
      )}
      {...(wrapClassName ? {} : chrome)}
    >
      <div className="flex flex-col gap-x-6 gap-y-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 sm:shrink-0">
          <Route aria-hidden className="h-4 w-4 shrink-0 text-primary" />
          <span>
            Part of the{' '}
            <Link href={pathHref} className="font-semibold text-foreground hover:text-primary">
              {path.shortTitle} learning path
            </Link>
            <span className="whitespace-nowrap text-muted-foreground">
              {' '}
              · step {index + 1} of {total}
            </span>
          </span>
        </p>
        {next ? (
          <Link
            href={next.href}
            className="group inline-flex min-w-0 items-center gap-1.5 font-medium text-primary"
          >
            <span className="shrink-0 font-normal text-muted-foreground">Next:</span>
            <span className="truncate group-hover:underline">{next.title}</span>
            <ArrowRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
          </Link>
        ) : (
          <Link
            href={pathHref}
            className="inline-flex items-center gap-1.5 font-medium text-primary"
          >
            Last step: see the whole path
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
      <div aria-hidden className="mt-2.5 flex gap-0.5">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={cn(
              'h-1 flex-1 rounded-full',
              i < index ? 'bg-primary/40' : i === index ? 'bg-primary' : 'bg-muted'
            )}
          />
        ))}
      </div>
      {others.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Also in{' '}
          {others.map((other, i) => (
            <span key={other.path.slug}>
              {i > 0 && ', '}
              <Link
                href={`/learning-paths/${other.path.slug}`}
                className="underline underline-offset-4 hover:text-foreground"
              >
                {other.path.shortTitle}
              </Link>
            </span>
          ))}
        </p>
      )}
    </aside>
  );
  return wrapClassName ? (
    <div className={wrapClassName} {...chrome}>
      {banner}
    </div>
  ) : (
    banner
  );
}
