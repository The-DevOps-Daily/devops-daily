import { ArrowRight, Terminal } from 'lucide-react';
import type { PracticeCard as Card, PracticeKind } from '@/lib/pro/practice';
import { cn } from '@/lib/utils';

const HEADINGS: Record<PracticeKind, string> = {
  simulator: 'Practice this in a free simulator',
  mission: 'Practice this in a free simulator',
  'postgres-lab': 'Practice this on a real Postgres',
  'real-lab': 'Practice this in a real terminal',
};

const access = (card: Card) => (card.free ? 'Free' : card.freeSession ? '1 free session' : 'Pro');

/**
 * Labs on the learning app that match the post's topic. `intro` sits before
 * the first section and shows the best match; `end` sits after the article
 * and shows up to three. The data comes from lib/pro/practice.json at build
 * time, so the card is in the static HTML and nothing loads in the browser.
 */
export function PracticeCard({
  cards,
  placement,
  className,
}: {
  cards: Card[];
  placement: 'intro' | 'end';
  className?: string;
}) {
  const shown = cards.slice(0, placement === 'intro' ? 1 : 3);
  if (shown.length === 0) return null;
  const headingId = `practice-${placement}-heading`;
  const heading = HEADINGS[shown[0].kind];
  const Heading = placement === 'intro' ? 'p' : 'h2';

  return (
    <aside
      aria-labelledby={headingId}
      data-practice-card={placement}
      className={cn(
        'not-prose rounded-md border border-border bg-card px-4 py-3 text-sm',
        className
      )}
    >
      <Heading
        id={headingId}
        className={cn(
          'flex items-center gap-2 font-semibold text-foreground',
          placement === 'end' && 'text-base! tracking-normal!'
        )}
      >
        <Terminal aria-hidden className="h-4 w-4 shrink-0 text-primary" />
        {heading}
      </Heading>
      <ul className="mt-1 list-none! divide-y divide-border pl-6!">
        {shown.map((card) => (
          <li
            key={card.id}
            className="flex flex-col gap-x-6 gap-y-1 py-2 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-medium text-foreground">{card.title}</p>
              <p className="text-muted-foreground">{card.summary}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-amber-800 dark:text-primary">
                  {access(card)}
                </span>
                {card.minutes ? (
                  <span className="text-muted-foreground">About {card.minutes} min</span>
                ) : null}
              </p>
            </div>
            <a
              href={card.url}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 font-medium text-amber-700! hover:underline dark:text-primary!"
            >
              {card.kind === 'simulator' || card.kind === 'mission'
                ? 'Open the simulator'
                : 'See the lab'}
              <span className="sr-only">: {card.title}</span>
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </a>
          </li>
        ))}
      </ul>
    </aside>
  );
}
