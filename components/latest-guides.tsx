import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { OptimizedImage } from '@/components/optimized-image';
import { SectionHeader } from '@/components/section-header';
import { getLatestGuides } from '@/lib/guides';

export default async function LatestGuides({ limit = 6 }: { limit?: number }) {
  const guides = await getLatestGuides(limit);
  if (!guides.length) return null;

  return (
    <section>
      <SectionHeader
        label="step by step"
        title="Latest guides"
        viewAllHref="/guides"
        viewAllLabel="All guides"
        className="mb-5"
      />
      <div className="grid gap-4 md:grid-cols-3">
        {guides.map((guide) => (
          <Link
            key={guide.slug}
            href={`/guides/${guide.slug}`}
            className="group overflow-hidden rounded-lg border bg-card transition-colors hover:border-primary/50 focus-visible:-outline-offset-2"
          >
            <div className="relative aspect-[40/21] overflow-hidden bg-muted/30">
              <OptimizedImage src={guide.image || '/placeholder.svg'} alt={guide.title} fill />
            </div>
            <div className="p-5">
              <h3 className="text-lg font-semibold leading-snug underline-offset-4 group-hover:underline">
                {guide.title}
              </h3>
              {guide.description && (
                <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                  {guide.description}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span>
                  {guide.parts.length} {guide.parts.length === 1 ? 'part' : 'parts'}
                </span>
                {guide.readingTime && <span>{guide.readingTime}</span>}
              </div>
            </div>
          </Link>
        ))}
      </div>
      <Link
        href="/guides"
        className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium sm:hidden"
      >
        All guides
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
