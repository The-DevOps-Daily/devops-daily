'use client';

import { useEffect, useState } from 'react';
import { CloudCheck, X } from 'lucide-react';
import { FIRST_SYNC_EVENT } from '@/lib/pro-sync/account';

const NAMES: Record<string, string> = {
  roadmap: 'roadmaps',
  guide: 'guides',
  checklist: 'checklists',
  exercise: 'exercises',
  interview: 'interview questions',
  mark: 'learning path steps',
  sim: 'simulators',
  quiz: 'quizzes',
};

/** "roadmaps, guides and checklists" */
export function listTypes(types: string[]): string {
  const names = types.map((type) => NAMES[type]).filter(Boolean);
  if (names.length <= 1) return names[0] ?? 'this site';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

type First = { count: number; types: string[] };

/**
 * Shown once, after the first sync on this browser saved the progress that was
 * only here (lib/pro-sync/run.ts sends the event).
 */
export function ProSyncToast() {
  const [first, setFirst] = useState<First | null>(null);

  useEffect(() => {
    const show = (event: Event) => setFirst((event as CustomEvent<First>).detail);
    window.addEventListener(FIRST_SYNC_EVENT, show);
    return () => window.removeEventListener(FIRST_SYNC_EVENT, show);
  }, []);

  useEffect(() => {
    if (!first) return;
    const timer = window.setTimeout(() => setFirst(null), 20_000);
    return () => window.clearTimeout(timer);
  }, [first]);

  if (!first) return null;
  const close = () => setFirst(null);
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-50 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-lg sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[380px]"
    >
      <div className="flex gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-correct/15">
          <CloudCheck aria-hidden="true" className="h-4 w-4 text-correct-foreground" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            Progress from this browser is now saved to your account
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {first.count === 1 ? '1 item' : `${first.count} items`} from {listTypes(first.types)}.
            Sign in on another device to pick up where you left off.
          </p>
          <button
            type="button"
            onClick={close}
            className="mt-2.5 text-xs font-semibold text-primary hover:underline"
          >
            Got it
          </button>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
