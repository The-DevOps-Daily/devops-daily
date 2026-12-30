'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMinutes, type PathStage, type PathStep } from '@/lib/learning-path-types';
import { STEP_ICONS } from './step-icons';
import { quizBestLabel, type StepProgress } from '@/lib/learning-path-progress';
import { usePathProgress } from './use-path-progress';

const pad = (n: number) => String(n).padStart(2, '0');

function StepRow({
  step,
  number,
  last,
  progress,
  isNext,
  onToggle,
}: {
  step: PathStep;
  number: number;
  last: boolean;
  progress?: StepProgress;
  isNext: boolean;
  onToggle: (done: boolean) => void;
}) {
  const Icon = STEP_ICONS[step.type];
  const complete = progress?.complete ?? false;
  // Finished on its page: there is no mark to take back.
  const finished = progress?.finished ?? false;
  const partial = !!progress && !complete && progress.done > 0 && progress.total > 1;

  return (
    <li className="relative flex gap-3 pb-3 last:pb-0 sm:gap-4">
      {!last && (
        <span
          aria-hidden
          className="absolute bottom-0 left-4 top-11 w-px -translate-x-1/2 bg-border"
        />
      )}
      <button
        type="button"
        onClick={() => onToggle(!complete)}
        disabled={finished}
        aria-pressed={complete}
        aria-label={`Step ${number}, ${step.title}: ${finished ? 'done' : complete ? 'done. Mark as not done' : 'mark as done'}`}
        title={finished ? undefined : complete ? 'Mark as not done' : 'Mark as done'}
        className={cn(
          'relative mt-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums transition-colors disabled:pointer-events-none',
          complete
            ? 'border-transparent bg-green-600/15 text-green-700 hover:bg-green-600/25 dark:bg-green-500/20 dark:text-green-400'
            : isNext
              ? 'border-primary bg-primary/10 text-primary hover:bg-primary/20'
              : 'border-border bg-background text-muted-foreground hover:border-primary/60 hover:text-foreground'
        )}
      >
        {complete ? <Check aria-hidden className="h-4 w-4" strokeWidth={3} /> : number}
      </button>
      <div
        className={cn(
          'min-w-0 flex-1 rounded-md border bg-card px-4 py-3 transition-colors',
          isNext ? 'border-primary/50' : 'border-border'
        )}
      >
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Icon aria-hidden className="h-3.5 w-3.5" />
            {step.label}
          </span>
          <span>{formatMinutes(step.minutes)}</span>
          {partial && (
            <span className="text-foreground">
              {progress.done}/{progress.total} done
            </span>
          )}
          {!complete && progress?.best != null && (
            <span className="text-foreground">{quizBestLabel(progress.best)}</span>
          )}
          {isNext && (
            <span className="rounded-full bg-primary/15 px-2 py-0.5 font-sans font-medium text-primary">
              Up next
            </span>
          )}
        </p>
        <h3 className="mt-1.5 text-base font-semibold leading-snug">
          <Link
            href={step.href}
            className={cn(
              'transition-colors hover:text-primary',
              complete && 'text-muted-foreground'
            )}
          >
            {step.title}
          </Link>
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.why}</p>
      </div>
    </li>
  );
}

/** The stages and their steps, with a tick per step and the next one marked. */
export function PathStageList({ stages }: { stages: PathStage[] }) {
  const steps = useMemo(() => stages.flatMap((stage) => stage.steps), [stages]);
  const { progress, setDone } = usePathProgress(steps);
  const nextId = progress ? steps.find((step) => !progress[step.id]?.complete)?.id : undefined;
  const firstNumber = stages.map((_, i) =>
    stages.slice(0, i).reduce((sum, stage) => sum + stage.steps.length, 1)
  );

  return (
    <ol className="space-y-12">
      {stages.map((stage, stageIndex) => {
        const headingId = `stage-${stageIndex + 1}`;
        const done = progress
          ? stage.steps.filter((step) => progress[step.id]?.complete).length
          : 0;
        const minutes = stage.steps.reduce((sum, step) => sum + step.minutes, 0);
        return (
          <li key={stage.title} aria-labelledby={headingId}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-4 font-mono text-xs text-muted-foreground">
              <span>{`// stage ${pad(stageIndex + 1)}`}</span>
              <span>
                {progress
                  ? `${done}/${stage.steps.length} done · `
                  : `${stage.steps.length} steps · `}
                {formatMinutes(minutes)}
              </span>
            </p>
            <h2 id={headingId} className="mt-1 scroll-mt-24 text-2xl font-bold tracking-tight">
              {stage.title}
            </h2>
            <p className="mt-1 text-muted-foreground">{stage.summary}</p>
            <ol className="mt-5">
              {stage.steps.map((step, i) => (
                <StepRow
                  key={step.id}
                  step={step}
                  number={firstNumber[stageIndex] + i}
                  last={i === stage.steps.length - 1}
                  progress={progress?.[step.id]}
                  isNext={step.id === nextId}
                  onToggle={(value) => setDone(step, value)}
                />
              ))}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}
