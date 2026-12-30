'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { writeLocalStorage } from '@/lib/local-storage';
import { STORAGE_SYNC_EVENT } from '@/lib/pro-sync/storage';
import { doneItems, resultDone, withStepDone } from '@/lib/learning-path-progress';
import type { StepTrack } from '@/lib/learning-path-types';

export interface StepProgress {
  done: number;
  total: number;
  complete: boolean;
  /** The quiz or simulator was finished on its page: the step stays done. */
  finished: boolean;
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

const keysOf = (track: StepTrack) =>
  track.kind === 'manual' && track.result ? [track.key, track.result.key] : [track.key];

/**
 * Progress for a list of steps. The server and the first client render have
 * none (null); it then follows the steps' keys whenever one changes: a tick
 * here, on the content page in another tab, or Pro sync from another device.
 */
export function usePathProgress(steps: TrackedStep[]) {
  const keys = useMemo(() => [...new Set(steps.flatMap((step) => keysOf(step.track)))], [steps]);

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
      const { track } = step;
      const finished =
        track.kind === 'manual' &&
        !!track.result &&
        resultDone(track.result, values.get(track.result.key));
      const total = track.items.length;
      const done = finished ? total : doneItems(track, values.get(track.key)).length;
      result[step.id] = { done, total, complete: total > 0 && done === total, finished };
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
