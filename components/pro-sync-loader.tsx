'use client';

import { useEffect } from 'react';
import { maybeStartProSync } from '@/lib/pro-sync/hint';
import { ProSyncToast } from '@/components/pro-sync-toast';

/**
 * Pro progress sync. Loads lib/pro-sync/run.ts only for a browser with the
 * dd_s hint cookie (signed in to DevOps Daily); every other visitor gets
 * nothing extra. The toast says once that local progress was saved.
 */
export function ProSyncLoader() {
  useEffect(() => {
    maybeStartProSync(document, () => import('@/lib/pro-sync/run'));
  }, []);
  return <ProSyncToast />;
}
