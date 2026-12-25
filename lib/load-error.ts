const RELOAD_KEY = 'dd-load-error-reload';
const RELOAD_WINDOW_MS = 30_000;

/**
 * True for errors from a failed download during a client navigation: a code
 * chunk (Turbopack's ChunkLoadError) or a page payload fetch. Safari words a
 * failed fetch as "Load failed".
 */
export function isLoadError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { name = '', message = '' } = error as { name?: string; message?: string };
  if (name === 'ChunkLoadError') return true;
  return /failed to load chunk|loading (css )?chunk|dynamically imported module|importing a module script failed|failed to fetch|load failed|networkerror/i.test(
    message
  );
}

type LastReload = { path: string; at: number };

function lastReload(): LastReload | null {
  return JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? 'null') as LastReload | null;
}

/**
 * True when a reload may fix the error: it is a load error and this path was
 * not reloaded for one in the last 30 seconds. False without sessionStorage,
 * so a page that fails on a full load too can never loop.
 */
export function shouldReload(error: unknown): boolean {
  if (!isLoadError(error)) return false;
  try {
    const last = lastReload();
    return !(
      last &&
      last.path === window.location.pathname &&
      Date.now() - last.at < RELOAD_WINDOW_MS
    );
  } catch {
    return false;
  }
}

export function reloadForLoadError(): void {
  try {
    sessionStorage.setItem(
      RELOAD_KEY,
      JSON.stringify({ path: window.location.pathname, at: Date.now() } satisfies LastReload)
    );
  } catch {
    return;
  }
  window.location.reload();
}
