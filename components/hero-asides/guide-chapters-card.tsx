'use client';

import Link from 'next/link';
import { useMemo, useSyncExternalStore } from 'react';
import { BookOpen, Check } from 'lucide-react';
import { completedKey } from '@/components/guide-chapter-list';
import { cn } from '@/lib/utils';

export type GuideChaptersCardProps = {
  slug: string;
  title: string;
  totalMinutes: number;
  /** Every chapter slug, to count what the reader has finished. */
  partSlugs: string[];
  /** The first chapters, shown as rows. */
  parts: Array<{ slug: string; title: string; minutes: number }>;
};

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

function readSaved(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Storage blocked: show the guide as not started
    return null;
  }
}

function parseDone(saved: string | null, partSlugs: string[]) {
  try {
    const parts: unknown = JSON.parse(saved ?? '[]');
    return Array.isArray(parts) ? partSlugs.filter((slug) => parts.includes(slug)) : [];
  } catch {
    return [];
  }
}

function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * The chapter list of one guide. Progress comes from the chapters the reader
 * already finished (saved by the guide pages); this card only reads it.
 */
export function GuideChaptersCard({
  slug,
  title,
  totalMinutes,
  partSlugs,
  parts,
}: GuideChaptersCardProps) {
  const saved = useSyncExternalStore(
    subscribe,
    () => readSaved(completedKey(slug)),
    () => null
  );
  const done = useMemo(() => parseDone(saved, partSlugs), [saved, partSlugs]);

  const total = partSlugs.length;
  const percent = total ? Math.round((done.length / total) * 100) : 0;
  const next = parts.find((part) => !done.includes(part.slug)) ?? parts[0];
  const hidden = total - parts.length;

  return (
    <div className="w-[340px] rounded-md border border-border bg-card shadow-md xl:w-[372px]">
      <div className="border-b border-border p-4">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
          <BookOpen aria-hidden className="h-3.5 w-3.5" />
          Newest guide
        </p>
        <Link
          href={`/guides/${slug}`}
          className="mt-1 block truncate text-base font-semibold text-foreground hover:text-primary"
        >
          {title}
        </Link>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {total} chapters · {formatMinutes(totalMinutes)} of reading
        </p>
        <div className="mt-3 flex items-center gap-3">
          <div
            role="progressbar"
            aria-label={`Your progress in ${title}`}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done.length}
            aria-valuetext={`${done.length} of ${total} chapters read`}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="w-[76px] text-right text-xs tabular-nums text-muted-foreground">
            {done.length} of {total} read
          </span>
        </div>
      </div>
      <ol aria-label="Chapters" className="py-1.5">
        {parts.map((part, index) => {
          const isDone = done.includes(part.slug);
          const isNext = part.slug === next?.slug;
          return (
            <li key={part.slug}>
              <Link
                href={`/guides/${slug}/${part.slug}`}
                className={cn(
                  'flex items-center gap-3 px-4 py-1.5 text-sm transition-colors hover:bg-muted motion-reduce:transition-none',
                  isNext ? 'font-medium text-foreground' : 'text-muted-foreground'
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium tabular-nums',
                    isDone
                      ? 'bg-green-600/15 text-green-700 dark:bg-green-500/20 dark:text-green-400'
                      : isNext
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-secondary text-secondary-foreground'
                  )}
                >
                  {isDone ? <Check className="h-3 w-3" strokeWidth={3} /> : index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="sr-only">Chapter {index + 1}: </span>
                  {part.title}
                  {isDone && <span className="sr-only"> (done)</span>}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {part.minutes} min
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      {hidden > 0 && (
        <Link
          href={`/guides/${slug}`}
          className="block border-t border-border px-4 py-2.5 text-xs font-medium text-primary hover:underline"
        >
          + {hidden} more chapters
        </Link>
      )}
    </div>
  );
}
