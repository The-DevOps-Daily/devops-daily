'use client';

import { useEffect, useState } from 'react';
import { Check, CloudOff, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { lastSyncAt, STATUS_EVENT, type SyncStatus as State } from '@/lib/pro-sync/account';
import { useAccount } from '@/hooks/use-account';

/**
 * Whether this page's progress is saved to a DevOps Daily account, and how
 * the last sync went. Inactive for everyone else, so they see nothing new.
 */
export function useProSync(): { active: boolean; state: State } {
  const account = useAccount();
  const active = account.status === 'in' && account.account.sync;
  const [reported, setReported] = useState<State | null>(null);
  useEffect(() => {
    if (!active) return;
    const update = (event: Event) => setReported((event as CustomEvent<State>).detail);
    window.addEventListener(STATUS_EVENT, update);
    return () => window.removeEventListener(STATUS_EVENT, update);
  }, [active]);
  // Before this page's first sync step, a browser that never synced is still saving.
  const state = reported ?? (active && !lastSyncAt() ? 'saving' : 'saved');
  return { active, state };
}

const LINES: Record<State, { text: string; icon: React.ComponentType<{ className?: string }> }> = {
  saved: { text: 'Saved to your account', icon: Check },
  saving: { text: 'Saving to your account', icon: Loader2 },
  offline: { text: 'Saved in this browser for now', icon: CloudOff },
};

/**
 * "✓ Saved to your account" next to a progress bar, for signed-in readers
 * whose progress syncs (Pro, or free with free sync on) on this page type (roadmaps, guides, checklists, exercises,
 * interview questions). Never use it on a type that does not sync.
 */
export function SyncStatus({ className }: { className?: string }) {
  const { active, state } = useProSync();
  if (!active) return null;
  const { text, icon: Icon } = LINES[state];
  return (
    <span
      role="status"
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground',
        className
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          'h-3.5 w-3.5 shrink-0',
          state === 'saved' && 'text-correct-foreground',
          state === 'saving' && 'animate-spin motion-reduce:animate-none'
        )}
      />
      {text}
    </span>
  );
}
