import Link from 'next/link';
import { ArrowRight, CircleHelp } from 'lucide-react';
import { SectionHeader } from '@/components/section-header';
import { getAllQuizzes } from '@/lib/quiz-loader';

export default async function FeaturedQuizzes() {
  const quizzes = await getAllQuizzes();
  if (!quizzes.length) return null;

  return (
    <section className="min-w-0">
      <SectionHeader
        label="review"
        title="Quizzes"
        viewAllHref="/quizzes"
        viewAllLabel="All quizzes"
        className="mb-0"
      />
      <ul className="divide-y">
        {quizzes.slice(0, 6).map((quiz) => (
          <li key={quiz.id}>
            <Link href={`/quizzes/${quiz.id}`} className="group flex items-start gap-3 py-4">
              <CircleHelp
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-muted-foreground group-hover:text-primary"
              />
              <div>
                <h3 className="font-semibold underline-offset-4 group-hover:underline">
                  {quiz.title}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {quiz.category} · {quiz.metadata.estimatedTime} · {quiz.questions.length}{' '}
                  questions
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href="/quizzes"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium sm:hidden"
      >
        All quizzes
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
