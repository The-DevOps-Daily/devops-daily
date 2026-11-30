// The network half of Pro progress sync, loaded by components/pro-sync-loader.tsx
// only when the dd_s hint cookie is there. It talks to the learning app with
// the browser's session cookie (credentials: 'include'): no token is ever
// held in JavaScript. localStorage stays the source the pages read; this
// module pulls newer items from other devices into it and sends the outbox.

import { clearSyncHint } from './hint';
import {
  APPLIED_EVENT,
  CHANGE_EVENT,
  readOutbox,
  readProgress,
  readTimes,
  ROADMAP_KEYS,
  ROADMAPS,
  writeOutbox,
  writeProgress,
  writeTimes,
  type RoadmapName,
} from './local';
import { applyItems, decide, localItem, reconcile, splitItemId, type SyncItem } from './merge';

const LEARN = (process.env.NEXT_PUBLIC_LEARN_URL || 'https://learning.devops-daily.com').replace(
  /\/$/,
  ''
);
const ACCOUNT_KEY = 'pro-sync:account';
const CURSOR_KEY = 'pro-sync:cursor';
const SKIP_KEY = 'pro-sync:skip-until';
const DAY_MS = 24 * 60 * 60 * 1000;
const FLUSH_DELAY_MS = 3000;
const PULL_GAP_MS = 60_000;
/** Stays under the server's 200 items and 32 KB per write (about 230 bytes an item at most). */
const BATCH = 100;
const MAX_PAGES = 20;

let started = false;
let stopped = false;
let flushing: Promise<void> | null = null;
let timer: number | undefined;
let pulledAt = 0;

function get(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Blocked storage: sync simply starts over next time.
  }
}

type Answer = { status: number; body: Record<string, unknown> | null };

async function call(path: string, init: RequestInit = {}): Promise<Answer | null> {
  try {
    const res = await fetch(`${LEARN}${path}`, {
      credentials: 'include',
      cache: 'no-store',
      ...init,
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: res.status, body };
  } catch {
    return null;
  }
}

/**
 * Signed out: drop the hint. Not Pro or sync off: do not ask again for a day.
 * Anything else (rate limit, server down) only ends this page view's sync;
 * the outbox waits for the next one.
 */
function stop(status: number) {
  stopped = true;
  if (status === 401) clearSyncHint();
  else if (status === 403 || status === 404) set(SKIP_KEY, String(Date.now() + DAY_MS));
}

function localState() {
  const state = {} as Record<RoadmapName, ReturnType<typeof read>>;
  for (const roadmap of ROADMAPS) state[roadmap] = read(roadmap);
  return state;
}

const read = (roadmap: RoadmapName) => ({
  progress: readProgress(roadmap),
  times: readTimes(roadmap),
});

/** Takes the server's newer items and queues ours that are newer. */
function merge(remote: SyncItem[], firstMerge: boolean) {
  const { apply, push } = reconcile(remote, localState(), firstMerge);
  const changed = Object.keys(apply) as RoadmapName[];
  for (const roadmap of changed) {
    const current = read(roadmap);
    const next = applyItems(current.progress, current.times, apply[roadmap]!);
    writeProgress(roadmap, next.progress);
    writeTimes(roadmap, next.times);
  }
  if (push.length) writeOutbox([...readOutbox(), ...push]);
  if (changed.length) window.dispatchEvent(new CustomEvent(APPLIED_EVENT, { detail: changed }));
}

async function pull(firstMerge: boolean): Promise<boolean> {
  let cursor = firstMerge ? null : get(CURSOR_KEY);
  const items: SyncItem[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = cursor ? `?since=${encodeURIComponent(cursor)}` : '';
    const answer = await call(`/api/sync/progress${query}`);
    if (!answer) return false;
    if (answer.status !== 200 || !answer.body) {
      stop(answer.status);
      return false;
    }
    items.push(...((answer.body.items as SyncItem[]) ?? []));
    cursor = typeof answer.body.cursor === 'string' ? answer.body.cursor : cursor;
    if (!answer.body.more) break;
  }
  merge(items, firstMerge);
  set(CURSOR_KEY, cursor);
  pulledAt = Date.now();
  return true;
}

function outboxItems(ids: string[]): SyncItem[] {
  const state = localState();
  const items: SyncItem[] = [];
  for (const id of ids) {
    const where = splitItemId(id);
    if (!where) continue;
    const { progress, times } = state[where.roadmap];
    const item = localItem(where.roadmap, progress, times, where.key);
    if (item) items.push(item);
  }
  return items;
}

async function send(keepalive: boolean) {
  const items = outboxItems(readOutbox());
  const server = new Map<string, SyncItem>();
  for (let at = 0; at < items.length; at += BATCH) {
    const answer = await call('/api/sync/progress', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: items.slice(at, at + BATCH) }),
      keepalive,
    });
    if (!answer) break;
    if (answer.status !== 200 || !answer.body) {
      stop(answer.status);
      break;
    }
    const copies = (answer.body.items as SyncItem[]) ?? [];
    for (const copy of copies) server.set(copy.itemId, copy);
    merge(copies, false);
  }
  // Keep what was not sent, and what changed again while the request was out.
  const state = localState();
  writeOutbox(
    readOutbox().filter((id) => {
      const where = splitItemId(id);
      if (!where) return false;
      const { progress, times } = state[where.roadmap];
      const mine = localItem(where.roadmap, progress, times, where.key);
      if (!mine) return false;
      const copy = server.get(id);
      return !copy || decide(mine, copy) === 'push';
    })
  );
}

function flush(keepalive = false): Promise<void> {
  if (stopped) return Promise.resolve();
  if (flushing) return flushing;
  flushing = send(keepalive).finally(() => {
    flushing = null;
  });
  return flushing;
}

function listen() {
  window.addEventListener(CHANGE_EVENT, () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), FLUSH_DELAY_MS);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      window.clearTimeout(timer);
      void flush(true);
    } else if (!stopped && Date.now() - pulledAt > PULL_GAP_MS) {
      void pull(false).then((ok) => (ok ? flush() : undefined));
    }
  });
}

/** Another account signed in on this browser: its progress is in its own account, start clean. */
function forgetLocal() {
  for (const roadmap of ROADMAPS) {
    set(ROADMAP_KEYS[roadmap], null);
    set(`pro-sync:times:${roadmap}`, null);
  }
  set(CURSOR_KEY, null);
  writeOutbox([]);
  window.dispatchEvent(new CustomEvent(APPLIED_EVENT, { detail: ROADMAPS }));
}

export async function startProSync(): Promise<void> {
  if (started) return;
  started = true;
  if (Number(get(SKIP_KEY)) > Date.now()) return;
  const me = await call('/api/sync/me');
  if (!me) return;
  if (me.status !== 200 || !me.body) return stop(me.status);
  if (!me.body.pro || !me.body.enabled || typeof me.body.account !== 'string') {
    set(SKIP_KEY, String(Date.now() + DAY_MS));
    return;
  }
  const account = me.body.account;
  const known = get(ACCOUNT_KEY);
  if (known && known !== account) forgetLocal();
  const firstMerge = known !== account;
  if (!(await pull(firstMerge))) return;
  if (firstMerge) set(ACCOUNT_KEY, account);
  listen();
  await flush();
}
