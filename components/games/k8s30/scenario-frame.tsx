'use client';

import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import { CalendarDays } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  LAB_SHELL_HEIGHT,
  SimFrame,
  SimLabCardButton,
  SimLabSplit,
  useSimBarHeight,
} from '@/components/games/sim';
import { K8S30_DAYS, K8S30_HUB } from '@/lib/k8s30/schedule';
import { cn } from '@/lib/utils';

/** The row above a day's lab: which day, and the way back to the list. */
export function ScenarioTop({
  day,
  title,
  solved,
  tools,
}: {
  day: number;
  title?: string;
  solved?: boolean;
  tools?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useSimBarHeight(ref);
  return (
    <div
      ref={ref}
      className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-card px-3 py-1.5 shadow-sm"
    >
      <p className="min-w-0 text-sm">
        <span className="font-semibold tabular-nums">
          Day {day} of {K8S30_DAYS}
        </span>
        {title && <span className="hidden text-muted-foreground md:inline"> · {title}</span>}
      </p>
      {solved && <Badge variant="secondary">Solved</Badge>}
      <div className="ml-auto flex items-center gap-1">
        {tools}
        <SimLabCardButton asChild variant="ghost">
          <Link href={K8S30_HUB}>
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">All days</span>
            <span className="sr-only sm:hidden">All 30 days</span>
          </Link>
        </SimLabCardButton>
      </div>
    </div>
  );
}

/** The lab's shape with no content, while the day loads, so nothing moves when it arrives. */
export function ScenarioSkeleton({ day, head }: { day: number; head?: ReactNode }) {
  return (
    <SimFrame>
      <ScenarioTop day={day} />
      <SimLabSplit
        head={
          head ?? (
            <div className="h-44 rounded-xl border-2 border-dashed" aria-busy="true">
              <span className="sr-only">Loading day {day}</span>
            </div>
          )
        }
        terminal={
          <div
            className={cn(
              'min-h-[11rem] rounded-lg border border-terminal-border bg-terminal lg:min-h-0',
              LAB_SHELL_HEIGHT
            )}
            aria-hidden="true"
          />
        }
      />
    </SimFrame>
  );
}
