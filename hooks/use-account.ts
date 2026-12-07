'use client';

import { useSyncExternalStore } from 'react';
import { getAccount, getServerAccount, subscribeAccount } from '@/lib/pro-sync/account';

/** Who is signed in to DevOps Daily (lib/pro-sync/account.ts). */
export function useAccount() {
  return useSyncExternalStore(subscribeAccount, getAccount, getServerAccount);
}
