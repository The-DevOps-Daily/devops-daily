import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Route } from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { PathCardProgress } from '@/components/learning-paths/path-card-progress';
import { STEP_ICONS } from '@/components/learning-paths/step-icons';
import { getAllLearningPaths } from '@/lib/learning-paths';
import {
  formatHours,
  LEVELS,
  roundHours,
  STEP_TYPE_LABELS,
  type LearningPath,
  type StepType,
} from '@/lib/learning-path-types';

const TITLE = 'DevOps Learning Paths: Linux, Docker, Kubernetes and More';
const DESCRIPTION =
  'Free, ordered learning paths that take you step by step through our guides, simulators, exercises and quizzes, with your progress saved as you go.';

// Made by scripts/generate-content-og.ts (--only=path/learning-paths).
const IMAGE = '/images/pages/learning-paths.jpg';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | DevOps Daily` },
  description: DESCRIPTION,
  alternates: { canonical: '/learning-paths' },
  openGraph: {
    type: 'website',
    title: TITLE,
    description: DESCRIPTION,
    url: '/learning-paths',
    images: [{ url: IMAGE, width: 1200, height: 630, alt: TITLE }],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [IMAGE] },
};

const pad = (n: number) => String(n).padStart(2, '0');

const LEVEL_HEADINGS = {
  beginner: 'start here: beginner paths',
  intermediate: 'next: intermediate paths',
  advanced: 'advanced paths',
} as const;

function PathCard({ learningPath, index }: { learningPath: LearningPath; index: number }) {
  const { totals } = learningPath;
  const steps = learningPath.stages.flatMap((stage) => stage.steps);
  const types = (Object.entries(totals.byType) as [StepType, number][]).sort((a, b) => b[1] - a[1]);

  return (
    <Link
      href={`/learning-paths/${learningPath.slug}`}
      className="group flex h-full flex-col rounded-md border border-border bg-card p-6 transition-colors hover:border-primary/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-xs text-muted-foreground">
          {`// ${pad(index + 1)} · ${learningPath.level}`}
        </p>
        <PathCardProgress steps={steps.map(({ id, track }) => ({ id, track }))} />
      </div>
      <h2 className="mt-1 text-xl font-bold tracking-tight transition-colors group-hover:text-primary">
        {learningPath.title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {learningPath.description}
      </p>

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-xs text-muted-foreground">
        <li>
          <span className="font-semibold text-foreground">{totals.steps}</span> steps
        </li>
        <li>
          <span className="font-semibold text-foreground">{learningPath.stages.length}</span> stages
        </li>
        <li>
          about <span className="font-semibold text-foreground">{formatHours(totals.minutes)}</span>
        </li>
      </ul>

      <ul aria-label="Steps by type" className="mt-4 flex flex-wrap gap-1.5">
        {types.map(([type, count]) => {
          const Icon = STEP_ICONS[type];
          const label = STEP_TYPE_LABELS[type][count === 1 ? 'one' : 'many'];
          return (
            <li
              key={type}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs"
            >
              <Icon aria-hidden className="h-3.5 w-3.5 text-primary" />
              <span className="font-semibold tabular-nums">{count}</span>
              <span className="text-muted-foreground">{label}</span>
            </li>
          );
        })}
      </ul>

      <ol
        aria-label={`${learningPath.title} stages`}
        className="mt-5 space-y-1 border-t border-border pt-4 text-sm"
      >
        {learningPath.stages.map((stage, i) => (
          <li key={stage.title} className="flex gap-3">
            <span className="w-5 shrink-0 font-mono text-xs leading-5 text-muted-foreground">
              {pad(i + 1)}
            </span>
            <span className="leading-5">{stage.title}</span>
          </li>
        ))}
      </ol>

      <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-sm font-medium text-primary">
        Open the path
        <ArrowRight
          aria-hidden
          className="h-4 w-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
        />
      </span>
    </Link>
  );
}

const HOW = [
  {
    title: 'Real pages, in order',
    text: 'Each step is a guide chapter, article, simulator, exercise, quiz or challenge that is already on the site. The path tells you which one comes next.',
  },
  {
    title: 'Progress that sticks',
    text: 'Tick steps as you go. Guide, exercise, checklist and interview progress counts too, and a free account keeps it on every device.',
  },
  {
    title: 'Labs when you want more',
    text: 'Every path ends with guided labs in our learning app, free with an account. Pro adds real machines and the full exam prep.',
  },
];

export default async function LearningPathsPage() {
  const paths = await getAllLearningPaths();
  const steps = paths.reduce((sum, p) => sum + p.totals.steps, 0);
  const minutes = paths.reduce((sum, p) => sum + p.totals.minutes, 0);

  return (
    <div className="min-h-screen">
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Learning Paths', url: '/learning-paths' },
        ]}
      />
      <PageHero
        icon={Route}
        title="DevOps Learning Paths"
        accentWord="Learning Paths"
        description="Pick a topic and follow the steps. Each path puts our free guides, simulators, exercises and quizzes in the order that makes sense, and remembers where you stopped."
        stats={[
          { label: 'paths', value: paths.length },
          { label: 'steps', value: steps },
          { label: 'hours of learning', value: roundHours(minutes) },
        ]}
        breadcrumbs={[{ label: 'Learning Paths' }]}
        aside={<HeroArt name="learning-paths" />}
      />

      <section className="py-10 md:py-14">
        <div className="container mx-auto max-w-6xl px-4">
          {LEVELS.map((level) => {
            const group = paths.filter((p) => p.level === level);
            if (group.length === 0) return null;
            return (
              <section key={level} aria-labelledby={`level-${level}`} className="mb-12 last:mb-0">
                <h2
                  id={`level-${level}`}
                  className="mb-4 font-mono text-xs font-normal text-muted-foreground"
                >
                  {`// ${LEVEL_HEADINGS[level]}`}
                </h2>
                <div className="grid gap-6 md:grid-cols-2">
                  {group.map((learningPath) => (
                    <PathCard
                      key={learningPath.slug}
                      learningPath={learningPath}
                      index={paths.indexOf(learningPath)}
                    />
                  ))}
                </div>
              </section>
            );
          })}

          <h2 className="mt-16 font-mono text-xs font-normal text-muted-foreground">
            {'// how paths work'}
          </h2>
          <ul className="mt-4 grid gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-3">
            {HOW.map((item) => (
              <li key={item.title} className="bg-background p-5">
                <h3 className="font-semibold">{item.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.text}</p>
              </li>
            ))}
          </ul>

          <p className="mt-8 text-sm text-muted-foreground">
            Want the wider view first? The{' '}
            <Link
              href="/roadmaps"
              className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
            >
              DevOps roadmaps
            </Link>{' '}
            list every topic from Linux to security, and the paths here walk you through the content
            for one topic at a time.
          </p>
        </div>
      </section>
    </div>
  );
}
