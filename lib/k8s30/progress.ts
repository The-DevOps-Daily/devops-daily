'use client';

// Solved days live in the simulator results list (simulators-completed) as
// "k8s30-dayNN", so Pro progress sync carries them as "sim" items, free
// accounts included.

import { useEffect, useState } from 'react';
import { SIM_KEY } from '@/lib/learning-path-progress';
import { saveSimComplete } from '@/lib/learning-results';
import { readJson, STORAGE_SYNC_EVENT } from '@/lib/pro-sync/storage';
import { K8S30_DAYS, simItemId } from './schedule';

export function readSolvedDays(): Set<number> {
  const saved = readJson(SIM_KEY);
  const solved = new Set<number>();
  if (!Array.isArray(saved)) return solved;
  for (let day = 1; day <= K8S30_DAYS; day++) if (saved.includes(simItemId(day))) solved.add(day);
  return solved;
}

export function saveSolvedDay(day: number) {
  saveSimComplete(simItemId(day));
}

/** Solved days in this browser, or null before the first read (server HTML). */
export function useSolvedDays(): Set<number> | null {
  const [solved, setSolved] = useState<Set<number> | null>(null);
  useEffect(() => {
    const load = () => setSolved(readSolvedDays());
    load();
    const onSync = (event: Event) => {
      if ((event as CustomEvent<string>).detail === SIM_KEY) load();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SIM_KEY || event.key === null) load();
    };
    window.addEventListener(STORAGE_SYNC_EVENT, onSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(STORAGE_SYNC_EVENT, onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return solved;
}
