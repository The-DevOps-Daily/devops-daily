'use client';

import { useEffect } from 'react';
import { maybeStartProSync } from '@/lib/pro-sync/hint';

/**
 * Pro progress sync. Loads lib/pro-sync/run.ts only for a browser with the
 * dd_s hint cookie (signed in to DevOps Daily Pro); every other visitor gets
 * nothing extra.
 */
export function ProSyncLoader() {
  useEffect(() => {
    maybeStartProSync(document, () => import('@/lib/pro-sync/run'));
  }, []);
  return null;
}
