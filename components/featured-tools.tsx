import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SectionHeader } from '@/components/section-header';
import { TOOLS } from '@/lib/tools';

export function FeaturedTools({ limit = 6 }: { limit?: number }) {
  const featured = TOOLS.slice(0, limit);
  if (!featured.length) return null;

  return (
    <section>
      <SectionHeader
        label="utilities"
        title="Tools and calculators"
        viewAllHref="/tools"
        viewAllLabel="All tools"
        className="mb-5"
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {featured.map(({ slug, icon: Icon, shortTitle }) => (
          <Link
            key={slug}
            href={`/tools/${slug}`}
            className="group flex items-center gap-3 rounded-md border bg-card p-4 transition-colors hover:border-primary/50"
          >
            <Icon
              aria-hidden="true"
              className="size-5 shrink-0 text-muted-foreground group-hover:text-primary"
            />
            <h3 className="text-sm font-semibold">{shortTitle}</h3>
            <ArrowRight
              aria-hidden="true"
              className="ml-auto size-4 shrink-0 text-muted-foreground group-hover:text-primary"
            />
          </Link>
        ))}
      </div>
      <Link
        href="/tools"
        className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium sm:hidden"
      >
        All tools
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
