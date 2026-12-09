'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { writeLocalStorage } from '@/lib/local-storage';
import { STORAGE_SYNC_EVENT } from '@/lib/pro-sync/storage';
import { doneItems, withStepDone } from '@/lib/learning-path-progress';
import type { StepTrack } from '@/lib/learning-path-types';

export interface StepProgress {
  done: number;
  total: number;
  complete: boolean;
}

interface TrackedStep {
  id: string;
  track: StepTrack;
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parse(raw: string | null | undefined): unknown {
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Progress for a list of steps. The server and the first client render have
 * none (null); it then follows the steps' keys whenever one changes: a tick
 * here, on the content page in another tab, or Pro sync from another device.
 */
export function usePathProgress(steps: TrackedStep[]) {
  const keys = useMemo(() => [...new Set(steps.map((step) => step.track.key))], [steps]);

  const subscribe = useCallback(
    (onChange: () => void) => {
      const onSync = (event: Event) => {
        if (keys.includes((event as CustomEvent<string>).detail)) onChange();
      };
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || keys.includes(event.key)) onChange();
      };
      window.addEventListener(STORAGE_SYNC_EVENT, onSync);
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener(STORAGE_SYNC_EVENT, onSync);
        window.removeEventListener('storage', onStorage);
      };
    },
    [keys]
  );
  // A string, so an unchanged store compares equal and causes no render.
  const snapshot = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(keys.map(readRaw)),
    () => null
  );

  const progress = useMemo(() => {
    if (snapshot === null) return null;
    const raws = JSON.parse(snapshot) as (string | null)[];
    const values = new Map(keys.map((key, i) => [key, parse(raws[i])]));
    const result: Record<string, StepProgress> = {};
    for (const step of steps) {
      const done = doneItems(step.track, values.get(step.track.key)).length;
      const total = step.track.items.length;
      result[step.id] = { done, total, complete: total > 0 && done === total };
    }
    return result;
  }, [snapshot, keys, steps]);

  const setDone = useCallback((step: TrackedStep, done: boolean) => {
    // writeLocalStorage notes synced items for Pro sync and tells open pages to reload the key.
    writeLocalStorage(
      step.track.key,
      withStepDone(step.track, parse(readRaw(step.track.key)), done)
    );
  }, []);

  return { progress, setDone };
}
