'use client';

import type { StepTrack } from '@/lib/learning-path-types';
import { usePathProgress } from './use-path-progress';

/** "8/25 done" on a path card, once the reader has started it. */
export function PathCardProgress({ steps }: { steps: { id: string; track: StepTrack }[] }) {
  const { progress } = usePathProgress(steps);
  if (!progress) return null;
  const done = steps.filter((step) => progress[step.id]?.complete).length;
  if (done === 0) return null;
  const pct = Math.round((done / steps.length) * 100);
  return (
    <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
      <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </span>
      {done === steps.length ? 'done' : `${done}/${steps.length} done`}
    </span>
  );
}
