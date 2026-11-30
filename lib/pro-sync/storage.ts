// localStorage helpers shared by the local half of Pro progress sync (the
// roadmap store, the content adapters in content.ts) and the network half
// (run.ts). No imports, so the useLocalStorage hook can use it cheaply.

export const OUTBOX_KEY = 'pro-sync:outbox';
/** A local change was recorded: run.ts sends the outbox a moment later. */
export const CHANGE_EVENT = 'pro-sync:change';
/** Sync wrote roadmap progress from another device. */
export const APPLIED_EVENT = 'pro-sync:applied';
/** The useLocalStorage hook reloads every instance whose key is the event detail. */
export const STORAGE_SYNC_EVENT = 'local-storage-sync';

export function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: sync catches up from the server next time.
  }
}

/** Items changed here and not yet sent: "main:fundamentals/linux" for roadmaps, "guide|<id>" for the rest. */
export function readOutbox(): string[] {
  const raw = readJson(OUTBOX_KEY);
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
}

export const writeOutbox = (ids: string[]) => writeJson(OUTBOX_KEY, [...new Set(ids)]);
