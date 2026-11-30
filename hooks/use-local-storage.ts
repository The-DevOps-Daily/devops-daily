'use client';

import { useEffect, useRef, useState } from 'react';
import { writeLocalStorage } from '@/lib/local-storage';
import { STORAGE_SYNC_EVENT as SYNC_EVENT } from '@/lib/pro-sync/storage';

/**
 * useState persisted to localStorage as JSON. The saved value is loaded in an
 * effect after mount (not during render) so server HTML and the first client
 * render stay identical; writes only start once the load for the current key
 * has finished, so the initial value never clobbers stored data. Instances
 * with the same key on one page or in other tabs stay in sync, and they
 * reload when Pro sync writes the key from another device. The command palette keeps its bespoke
 * event-driven handling.
 */
export function useLocalStorage<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(initialValue);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  // The JSON last read or written, so a sync never echoes back as a new write.
  const lastJson = useRef<string | null>(null);
  // What a removed key goes back to.
  const [initial] = useState(initialValue);

  useEffect(() => {
    const load = () => {
      try {
        const saved = window.localStorage.getItem(key);
        if (saved !== null && saved !== lastJson.current) {
          lastJson.current = saved;
          setValue(JSON.parse(saved));
        } else if (saved === null && lastJson.current !== null) {
          // Removed elsewhere (another account signed in): back to the start.
          lastJson.current = null;
          setValue(initial);
        }
      } catch {
        // Unreadable storage (private mode, corrupted JSON): keep the current value
      }
    };
    load();
    setLoadedKey(key);

    const onSync = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) load();
    };
    // Another tab wrote the key: reload, so this tab never saves (and syncs) an old copy over it.
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) load();
    };
    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, [key, initial]);

  useEffect(() => {
    if (loadedKey !== key) return;
    try {
      const json = JSON.stringify(value);
      if (json === lastJson.current) return;
      lastJson.current = json;
      writeLocalStorage(key, value);
    } catch {
      // Unserializable value: state still works for this session
    }
  }, [key, value, loadedKey]);

  return [value, setValue] as const;
}
