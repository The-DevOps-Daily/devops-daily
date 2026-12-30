// Who is signed in to DevOps Daily, for the header's account menu and the
// "Saved to your account" line. Only a browser with the dd_s hint cookie asks
// the learning app (GET /api/sync/me, with its session cookie); everyone else
// stays signed out here and makes no request. The answer is kept for a few
// minutes in localStorage so the menu shows at once on the next page, and the
// sync code (run.ts) reuses the same request instead of making its own.

import { clearSyncHint, hasSyncHint } from './hint';

export const LEARN_URL = (
  process.env.NEXT_PUBLIC_LEARN_URL || 'https://learning.devops-daily.com'
).replace(/\/$/, '');

export interface Account {
  firstName: string;
  initials: string;
  pro: boolean;
  /** Progress sync runs for this account (Pro, or a free account with free sync on; sync switched on). */
  sync: boolean;
}

export type AccountState =
  { status: 'out' } | { status: 'loading' } | { status: 'in'; account: Account };

export type MeAnswer = { status: number; body: Record<string, unknown> | null } | null;

const CACHE_KEY = 'dd-account';
const CACHE_MS = 10 * 60 * 1000;
/** When progress sync last finished without an error, for "Synced 2 min ago". */
export const LAST_SYNC_KEY = 'pro-sync:last-ok';
/** Fired on window after a sync step: detail is a SyncStatus. */
export const STATUS_EVENT = 'pro-sync:status';
/** Fired on window after the learning app saved a write: detail is the outbox ids it saved ("sim|<slug>"). */
export const SAVED_EVENT = 'pro-sync:saved';
/** Fired once per account and browser, after the first sync saved local progress. */
export const FIRST_SYNC_EVENT = 'pro-sync:first';

export type SyncStatus = 'saving' | 'saved' | 'offline';

const OUT: AccountState = { status: 'out' };
const LOADING: AccountState = { status: 'loading' };

let state: AccountState | null = null;
let me: Promise<MeAnswer> | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The /me answer as an account, or null when it is not one. */
export function toAccount(body: Record<string, unknown> | null): Account | null {
  if (!body || body.signedIn !== true) return null;
  const text = (value: unknown, max: number) =>
    typeof value === 'string' ? value.trim().slice(0, max) : '';
  return {
    firstName: text(body.firstName, 40),
    initials: text(body.initials, 2).toUpperCase() || '?',
    pro: body.pro === true,
    sync: syncsFor(body),
  };
}

/**
 * Sync runs when it is switched on and the account is Pro, or the learning
 * app says a free account may sync too (`free`). An older app never sends
 * `free`, so that stays Pro only.
 */
export function syncsFor(body: Record<string, unknown>): boolean {
  return body.enabled === true && (body.pro === true || body.free === true);
}

function readCache(maxAge = CACHE_MS): Account | null {
  try {
    const raw = JSON.parse(storage()?.getItem(CACHE_KEY) ?? 'null') as {
      at?: unknown;
      account?: Record<string, unknown>;
    } | null;
    if (!raw || typeof raw.at !== 'number' || Date.now() - raw.at > maxAge) return null;
    return toAccount({
      signedIn: true,
      ...raw.account,
      enabled: raw.account?.sync,
      free: raw.account?.sync,
    });
  } catch {
    return null;
  }
}

function writeCache(account: Account | null) {
  try {
    if (account) storage()?.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), account }));
    else storage()?.removeItem(CACHE_KEY);
  } catch {
    // Blocked storage: the menu asks again on the next page.
  }
}

function emit(next: AccountState) {
  state = next;
  for (const listener of listeners) listener();
}

/** One GET /api/sync/me per page view, shared by the header and the sync code. */
export function fetchMe(): Promise<MeAnswer> {
  me ??= fetch(`${LEARN_URL}/api/sync/me`, { credentials: 'include', cache: 'no-store' })
    .then(async (res) => ({
      status: res.status,
      body: (await res.json().catch(() => null)) as Record<string, unknown> | null,
    }))
    .catch(() => null)
    .then((answer) => {
      settle(answer);
      return answer;
    });
  return me;
}

/** Updates the menu from a /me answer: 401 signs out here too, a failed call keeps what we had. */
function settle(answer: MeAnswer) {
  if (answer?.status === 200) {
    const account = toAccount(answer.body);
    writeCache(account);
    emit(account ? { status: 'in', account } : OUT);
  } else if (answer?.status === 401) {
    clearSyncHint();
    writeCache(null);
    emit(OUT);
  } else if (state?.status === 'loading') {
    const kept = readCache(Infinity);
    emit(kept ? { status: 'in', account: kept } : OUT);
  }
}

function start(): AccountState {
  if (!hasSyncHint(document.cookie)) {
    writeCache(null);
    return OUT;
  }
  const cached = readCache();
  if (cached) return { status: 'in', account: cached };
  void fetchMe();
  return LOADING;
}

export function subscribeAccount(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current state; the first call on a page decides whether to ask /me. */
export function getAccount(): AccountState {
  state ??= start();
  return state;
}

/** What the static HTML was built with: nobody is signed in on the server. */
export const getServerAccount = (): AccountState => LOADING;

/** The cached account says sync runs for it (Pro, sync on): worth starting even inside the skip window. */
export const cachedSync = () => readCache()?.sync === true;

/** Signing out from the site: forget the account here at once. */
export function forgetAccount() {
  clearSyncHint();
  writeCache(null);
  try {
    storage()?.removeItem(LAST_SYNC_KEY);
  } catch {
    // Nothing to forget.
  }
  emit(OUT);
}

export function lastSyncAt(): number | null {
  const value = Number(storage()?.getItem(LAST_SYNC_KEY) ?? NaN);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** The page to come back to after signing in or out: this one, on devops-daily.com. */
function here(): string {
  const { origin, pathname, search, hash } = window.location;
  const site = /(^|\.)devops-daily\.com$/.test(window.location.hostname)
    ? 'https://devops-daily.com'
    : origin;
  return `${site}${pathname}${search}${hash}`;
}

export const signInUrl = (page = here()) =>
  `${LEARN_URL}/auth/sign-in?next=${encodeURIComponent(page)}`;
export const signUpUrl = (page = here()) =>
  `${LEARN_URL}/auth/sign-up?next=${encodeURIComponent(page)}`;
export const signOutUrl = (page = here()) =>
  `${LEARN_URL}/sign-out?next=${encodeURIComponent(page)}`;
export const learnUrl = (path: string) => `${LEARN_URL}${path}`;
