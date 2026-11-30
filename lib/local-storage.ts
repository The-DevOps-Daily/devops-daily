import { recordStorageWrite } from '@/lib/pro-sync/content';
import { STORAGE_SYNC_EVENT } from '@/lib/pro-sync/storage';

/**
 * Writes a value to localStorage as JSON, the same way useLocalStorage does:
 * hook instances with this key reload it, and Pro progress sync notes which
 * items changed (lib/pro-sync/content.ts; no request is made here). Returns
 * the JSON written, or null when storage is unavailable.
 */
export function writeLocalStorage(key: string, value: unknown): string | null {
  try {
    const json = JSON.stringify(value);
    const before = window.localStorage.getItem(key);
    window.localStorage.setItem(key, json);
    recordStorageWrite(key, before, json);
    window.dispatchEvent(new CustomEvent(STORAGE_SYNC_EVENT, { detail: key }));
    return json;
  } catch {
    // Storage full or unavailable: state still works for this session
    return null;
  }
}
