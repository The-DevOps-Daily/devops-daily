import Link from 'next/link';
import { ArrowRight, Newspaper } from 'lucide-react';
import type { DigestHeadline } from '@/lib/news';

interface DigestHeadlinesProps {
  digestSlug: string;
  week: number;
  date?: string;
  headlines: DigestHeadline[];
  updateCount: number;
}

/** The lead stories of the newest weekly digest. */
export function DigestHeadlines({
  digestSlug,
  week,
  date,
  headlines,
  updateCount,
}: DigestHeadlinesProps) {
  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card shadow-md lg:w-[360px] xl:w-[380px]">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
          <Newspaper aria-hidden className="h-3.5 w-3.5" />
          This week · Week {week}
        </p>
        {date && (
          <time dateTime={date} className="text-xs text-muted-foreground">
            {new Date(date).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            })}
          </time>
        )}
      </div>
      <ol aria-label={`Top stories of week ${week}`} className="divide-y divide-border">
        {headlines.map((headline, index) => (
          <li key={headline.url} className="flex gap-3 px-4 py-3">
            <span aria-hidden className="pt-px text-sm font-bold tabular-nums text-primary">
              {index + 1}
            </span>
            <div className="min-w-0">
              <a
                href={headline.url}
                className="line-clamp-2 text-sm font-semibold leading-snug text-foreground hover:text-primary"
              >
                {headline.title}
              </a>
              {headline.source && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{headline.source}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <Link
        href={`/news/${digestSlug}`}
        className="flex items-center gap-1 border-t border-border px-4 py-2.5 text-sm font-medium text-primary hover:underline"
      >
        Read all {updateCount} updates
        <ArrowRight aria-hidden className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
