import Link from 'next/link';
import { ArrowRight, Terminal } from 'lucide-react';
import { SectionHeader } from '@/components/section-header';
import { getFeaturedExercises } from '@/lib/exercises';

export default async function FeaturedExercises() {
  const exercises = await getFeaturedExercises(6);
  if (!exercises.length) return null;

  return (
    <section className="min-w-0">
      <SectionHeader
        label="practice"
        title="Guided exercises"
        viewAllHref="/exercises"
        viewAllLabel="All exercises"
        className="mb-0"
      />
      <ul className="divide-y">
        {exercises.map((exercise) => (
          <li key={exercise.id}>
            <Link href={`/exercises/${exercise.id}`} className="group flex items-start gap-3 py-4">
              <Terminal
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-muted-foreground group-hover:text-primary"
              />
              <div>
                <h3 className="font-semibold underline-offset-4 group-hover:underline">
                  {exercise.title}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  <span className="capitalize">{exercise.difficulty}</span> ·{' '}
                  {exercise.estimatedTime} · {exercise.steps.length} steps
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href="/exercises"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium sm:hidden"
      >
        All exercises
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
