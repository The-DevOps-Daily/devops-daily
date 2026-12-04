import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Check, Route } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { BreadcrumbSchema, LearningResourceSchema } from '@/components/schema-markup';
import { PathStageList } from '@/components/learning-paths/path-stage-list';
import { PathProgressCard } from '@/components/learning-paths/path-progress-card';
import { PathProCard } from '@/components/learning-paths/path-pro-card';
import { getAllLearningPaths, getLearningPath } from '@/lib/learning-paths';
import { roundHours, STEP_TYPE_LABELS, type StepType } from '@/lib/learning-path-types';
import { detailPageMetadata } from '@/lib/metadata-utils';
import { getSocialImagePath } from '@/lib/image-utils';
import { toJsonLd } from '@/lib/json-ld';

export const dynamicParams = false;

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://devops-daily.com';

export async function generateStaticParams() {
  return (await getAllLearningPaths()).map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const learningPath = await getLearningPath(slug);
  if (!learningPath) return { title: 'Learning Path Not Found' };
  return detailPageMetadata({
    path: `/learning-paths/${slug}`,
    title: `${learningPath.seoTitle} | DevOps Daily`,
    socialTitle: learningPath.seoTitle,
    description: learningPath.description,
    image: getSocialImagePath(slug, 'learning-paths'),
    ogType: 'website',
    siteName: 'The DevOps Daily',
    locale: 'en_US',
    twitterHandle: '@TheDevOpsDaily',
  });
}

function SideHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="font-mono text-xs font-normal text-muted-foreground">{children}</h2>;
}

export default async function LearningPathPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const learningPath = await getLearningPath(slug);
  if (!learningPath) notFound();

  const steps = learningPath.stages.flatMap((stage) => stage.steps);
  const url = `/learning-paths/${slug}`;
  const typeCounts = (Object.entries(learningPath.totals.byType) as [StepType, number][])
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => `${count} ${STEP_TYPE_LABELS[type][count === 1 ? 'one' : 'many']}`);
  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${learningPath.title} learning path`,
    numberOfItems: steps.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: steps.map((step, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: step.title,
      url: `${SITE_URL}${step.href}`,
    })),
  };

  return (
    <>
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Learning Paths', url: '/learning-paths' },
          { name: learningPath.title, url },
        ]}
      />
      <LearningResourceSchema
        title={`${learningPath.title} learning path`}
        description={learningPath.description}
        difficulty={learningPath.level}
        estimatedTime={`${learningPath.totals.minutes} minutes`}
        learningObjectives={learningPath.outcomes}
        url={url}
        learningResourceType="learning path"
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(itemList) }} />

      <PageHero
        title={`${learningPath.title} Learning Path`}
        accentWord="Learning Path"
        description={learningPath.description}
        icon={Route}
        badge={`${learningPath.level} learning path`}
        breadcrumbs={[
          { label: 'Learning Paths', href: '/learning-paths' },
          { label: learningPath.title },
        ]}
        stats={[
          { label: 'steps', value: learningPath.totals.steps },
          { label: 'stages', value: learningPath.stages.length },
          { label: 'hours', value: `~${roundHours(learningPath.totals.minutes)}` },
        ]}
      />

      <div className="container mx-auto max-w-6xl px-4 py-10 md:py-14">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            <section aria-labelledby="outcomes" className="mb-12">
              <h2 id="outcomes" className="text-2xl font-bold tracking-tight">
                What you will be able to do
              </h2>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {learningPath.outcomes.map((outcome) => (
                  <li key={outcome} className="flex items-start gap-2 text-sm">
                    <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>{outcome}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-sm text-muted-foreground">
                {typeCounts.join(', ')}. Every step is free. Tick a step when you finish it, or let
                the guide, exercise and checklist pages tick it for you.
              </p>
            </section>

            {/* On phones the progress card comes before the steps. */}
            <div className="mb-12 lg:hidden">
              <PathProgressCard steps={steps} nextPath={learningPath.next} />
            </div>

            <PathStageList stages={learningPath.stages} />

            {learningPath.next && (
              <Link
                href={`/learning-paths/${learningPath.next.slug}`}
                className="group mt-14 flex items-center justify-between gap-4 rounded-md border border-border bg-card p-5 transition-colors hover:border-primary/50"
              >
                <span>
                  <span className="block font-mono text-xs text-muted-foreground">
                    {'// next path'}
                  </span>
                  <span className="mt-1 block text-lg font-bold group-hover:text-primary">
                    {learningPath.next.title}
                  </span>
                </span>
                <ArrowRight
                  aria-hidden
                  className="h-5 w-5 shrink-0 text-primary motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
                />
              </Link>
            )}
          </div>

          <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
            <div className="hidden lg:block">
              <PathProgressCard steps={steps} nextPath={learningPath.next} />
            </div>
            {learningPath.prerequisites.length > 0 && (
              <section className="rounded-md border border-border p-5">
                <SideHeading>{'// before you start'}</SideHeading>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {learningPath.prerequisites.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            )}
            <PathProCard links={learningPath.pro} />
          </aside>
        </div>
      </div>
    </>
  );
}
