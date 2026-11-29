'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import type { HeroQuizSample } from '@/lib/hero-samples';
import { cn } from '@/lib/utils';

/** Renders `code` spans in quiz text as inline code. */
function InlineCode({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith('`') && part.endsWith('`') && part.length > 2 ? (
          <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
            {part.slice(1, -1)}
          </code>
        ) : (
          part
        )
      )}
    </>
  );
}

const LETTERS = ['A', 'B', 'C', 'D'];

/** One real quiz question, answerable in the hero, with a link to the full quiz. */
export function HeroQuizQuestion({ sample }: { sample: HeroQuizSample }) {
  const id = useId();
  const [picked, setPicked] = useState<number | null>(null);
  const answered = picked !== null;
  const correct = picked === sample.correctIndex;

  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card p-5 shadow-md lg:w-[360px] xl:w-[380px]">
      <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-primary">
        Try a question · {sample.category}
      </p>
      <p id={`${id}-q`} className="mt-2 font-semibold leading-snug text-foreground">
        <InlineCode text={sample.question} />
      </p>
      <div role="group" aria-labelledby={`${id}-q`} className="mt-3 grid gap-2">
        {sample.options.map((option, index) => {
          const isAnswer = index === sample.correctIndex;
          const isPicked = index === picked;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={isPicked}
              aria-disabled={answered || undefined}
              onClick={() => {
                if (!answered) setPicked(index);
              }}
              className={cn(
                'flex items-center gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                !answered && 'border-border hover:border-primary/50 hover:bg-muted',
                answered && isAnswer && 'border-correct bg-correct/10 text-foreground',
                answered && isPicked && !isAnswer && 'border-wrong bg-wrong/10 text-foreground',
                answered && !isAnswer && !isPicked && 'border-border text-muted-foreground',
                answered && 'cursor-default'
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold',
                  answered && isAnswer
                    ? 'bg-correct text-white'
                    : answered && isPicked
                      ? 'bg-wrong text-white'
                      : 'bg-secondary text-secondary-foreground'
                )}
              >
                {answered && isAnswer ? (
                  <Check className="h-3 w-3" strokeWidth={3} />
                ) : answered && isPicked ? (
                  <X className="h-3 w-3" strokeWidth={3} />
                ) : (
                  LETTERS[index]
                )}
              </span>
              <span className="min-w-0 break-words">
                <InlineCode text={option} />
              </span>
            </button>
          );
        })}
      </div>
      <div aria-live="polite" className="mt-3 flex min-h-[40px] flex-col justify-center text-sm">
        {answered ? (
          <>
            <p
              className={cn(
                'font-semibold',
                correct ? 'text-correct-foreground' : 'text-wrong-foreground'
              )}
            >
              {correct ? 'Correct.' : `Not quite. The answer is ${LETTERS[sample.correctIndex]}.`}
            </p>
            <Link
              href={`/quizzes/${sample.quizId}`}
              className="mt-0.5 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Take the full quiz ({sample.questionCount} questions)
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          </>
        ) : (
          <p className="text-muted-foreground">Pick an answer to check it.</p>
        )}
      </div>
    </div>
  );
}
