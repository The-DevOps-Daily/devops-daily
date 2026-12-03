'use client';

import Link from 'next/link';
import { ArrowRight, PartyPopper } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { SyncStatus } from '@/components/pro-sync-status';
import { useAccount } from '@/hooks/use-account';
import { learnUrl, signUpUrl } from '@/lib/pro-sync/account';
import { cn } from '@/lib/utils';
import type { PathStep } from '@/lib/learning-path-types';
import { usePathProgress } from './use-path-progress';

const comeBack = (event: React.SyntheticEvent<HTMLAnchorElement>) => {
  event.currentTarget.href = signUpUrl();
};

function AccountLine() {
  const account = useAccount();
  if (account.status === 'loading') return null;
  if (account.status === 'in') {
    return account.account.sync ? <SyncStatus className="mt-4" /> : null;
  }
  return (
    <p className="mt-4 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
      Your progress is saved in this browser.{' '}
      <a
        href={learnUrl('/auth/sign-up')}
        // The static HTML has no page address; point the link back here just before use.
        onMouseDown={comeBack}
        onFocus={comeBack}
        onClick={comeBack}
        className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
      >
        Create a free account
      </a>{' '}
      to keep guide, exercise, checklist and interview progress on every device.
    </p>
  );
}

/** "4 / 25 steps", a bar and a button to the first step not done yet. */
export function PathProgressCard({
  steps,
  nextPath,
}: {
  steps: PathStep[];
  nextPath?: { slug: string; title: string };
}) {
  const { progress } = usePathProgress(steps);
  const done = progress ? steps.filter((step) => progress[step.id]?.complete).length : 0;
  const nextIndex = progress ? steps.findIndex((step) => !progress[step.id]?.complete) : 0;
  const next = nextIndex >= 0 ? steps[nextIndex] : undefined;
  const pct = Math.round((done / steps.length) * 100);

  return (
    <div className="rounded-md border border-border bg-card p-5">
      <p className="font-mono text-xs text-muted-foreground">{'// your progress'}</p>
      <p className="mt-2 text-2xl font-bold tabular-nums">
        {done}
        <span className="text-base font-medium text-muted-foreground"> / {steps.length} steps</span>
      </p>
      <div
        role="progressbar"
        aria-label="Steps done"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={done}
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>

      {next ? (
        <>
          <Link href={next.href} className={cn(buttonVariants(), 'mt-5 w-full')}>
            {done === 0 ? 'Start the path' : 'Continue'}
            <ArrowRight aria-hidden />
          </Link>
          <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
            Step {nextIndex + 1}: {next.title}
          </p>
        </>
      ) : (
        <div className="mt-5 rounded-md bg-primary/10 p-3 text-sm">
          <p className="flex items-center gap-2 font-semibold">
            <PartyPopper aria-hidden className="h-4 w-4 text-primary" />
            You finished every step.
          </p>
          {nextPath && (
            <Link
              href={`/learning-paths/${nextPath.slug}`}
              className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Next: {nextPath.title}
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      )}

      <AccountLine />
    </div>
  );
}
