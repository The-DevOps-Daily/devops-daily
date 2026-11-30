// devops-daily.com loads the sync code only when the dd_s cookie is there.
// learning.devops-daily.com sets it on the parent domain after a sign-in: it
// holds no secret, it only says "this browser has signed in to DevOps Daily
// Pro, sync is worth trying". Anonymous visitors download nothing and make no
// request.

export const HINT_COOKIE = 'dd_s';

export function hasSyncHint(cookie: string): boolean {
  return cookie.split(';').some((part) => part.trim() === `${HINT_COOKIE}=1`);
}

/** Drops a stale hint (signed out, or the session ended), on this host and the parent domain. */
export function clearSyncHint(doc: Document = document) {
  const base = `${HINT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  doc.cookie = base;
  if (/(^|\.)devops-daily\.com$/.test(doc.location.hostname)) {
    doc.cookie = `${base}; Domain=devops-daily.com; Secure`;
  }
}

/**
 * Starts sync when the hint is there. The loader is a dynamic import, so
 * without the cookie the sync chunk is never fetched. Returns whether it ran.
 */
export function maybeStartProSync(
  doc: Pick<Document, 'cookie'>,
  load: () => Promise<{ startProSync: () => Promise<void> }>
): boolean {
  if (!hasSyncHint(doc.cookie)) return false;
  load()
    .then((sync) => sync.startProSync())
    .catch(() => {
      // Sync is a bonus; the page works the same without it.
    });
  return true;
}
