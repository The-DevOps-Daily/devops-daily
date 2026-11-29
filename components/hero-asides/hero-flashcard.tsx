'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, RotateCw } from 'lucide-react';
import type { HeroFlashcardSample } from '@/lib/hero-samples';

/**
 * One real flashcard that turns over on click, Enter or Space. With reduced
 * motion the faces swap without the turn (see .hero-flip in globals.css).
 */
export function HeroFlashcard({ sample }: { sample: HeroFlashcardSample }) {
  const [flipped, setFlipped] = useState(false);
  const face =
    'hero-flip-face absolute inset-0 flex flex-col rounded-md border bg-card p-5 text-left shadow-md';

  return (
    <div className="w-full max-w-md lg:w-[360px] xl:w-[380px]">
      <button
        type="button"
        aria-pressed={flipped}
        onClick={() => setFlipped((value) => !value)}
        className="hero-flip group block h-[220px] w-full rounded-md [perspective:1200px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <span className="sr-only">Show answer: </span>
        <span className="hero-flip-inner relative block h-full w-full">
          <span aria-hidden={flipped} className={`hero-flip-front border-border ${face}`}>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              Question · {sample.setTitle}
            </span>
            <span className="my-auto text-xl font-semibold leading-snug text-foreground">
              {sample.front}
            </span>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground group-hover:text-foreground">
              <RotateCw aria-hidden className="h-3.5 w-3.5" />
              Flip to see the answer
            </span>
          </span>
          <span aria-hidden={!flipped} className={`hero-flip-back border-primary/40 ${face}`}>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              Answer
            </span>
            <span className="my-auto text-sm leading-relaxed text-foreground">{sample.back}</span>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground group-hover:text-foreground">
              <RotateCw aria-hidden className="h-3.5 w-3.5" />
              Flip back to the question
            </span>
          </span>
        </span>
      </button>
      <p aria-live="polite" className="sr-only">
        {flipped ? `Answer: ${sample.back}` : ''}
      </p>
      <Link
        href={`/flashcards/${sample.setId}`}
        className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        Study all {sample.cardCount} {sample.setTitle} cards
        <ArrowRight aria-hidden className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
