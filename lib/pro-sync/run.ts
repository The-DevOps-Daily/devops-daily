// The network half of Pro progress sync, loaded by components/pro-sync-loader.tsx
// only when the dd_s hint cookie is there. It talks to the learning app with
// the browser's session cookie (credentials: 'include'): no token is ever
// held in JavaScript. localStorage stays the source the pages read; this
// module pulls newer items from other devices into it and sends the outbox:
// roadmap topics, guide chapters, checklist items, exercise steps, interview
// questions, path marks, and quiz and simulator results (lib/pro-sync/content.ts).

import { clearSyncHint } from './hint';
import {
  cachedSync,
  fetchMe,
  syncsFor,
  FIRST_SYNC_EVENT,
  LAST_SYNC_KEY,
  LEARN_URL,
  SAVED_EVENT,
  STATUS_EVENT,
  type SyncStatus,
} from './account';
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
import {
  applyContentItems,
  contentSource,
  CONTENT_TYPES,
  forgetContent,
  type ContentItem,
} from './content';
import {
  applyItems,
  decide,
  isSyncItem,
  queueId,
  reconcile,
  roadmapSource,
  splitItemId,
  splitQueueId,
  type ItemType,
  type Source,
  type SyncItem,
} from './merge';

const ACCOUNT_KEY = 'pro-sync:account';
/** Item types already merged on this browser for the account; a new type gets a first merge. */
const MERGED_KEY = 'pro-sync:merged';
const ITEM_TYPES: ItemType[] = ['roadmap', ...CONTENT_TYPES];
const CURSOR_KEY = 'pro-sync:cursor';
const SKIP_KEY = 'pro-sync:skip-until';
const DAY_MS = 24 * 60 * 60 * 1000;
const FLUSH_DELAY_MS = 3000;
const PULL_GAP_MS = 60_000;
/** Stays under the server's 200 items and 32 KB per write (about 230 bytes an item at most). */
const BATCH = 100;
const MAX_PAGES = 20;
/** Refusals (the server does not know an id or a type) handled per flush; refused items are dropped. */
const MAX_REFUSED = 20;

let started = false;
let stopped = false;
let flushing: Promise<boolean> | null = null;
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

/** Tells the "Saved to your account" lines how sync is doing; a good step also records the time. */
function status(state: SyncStatus) {
  if (state === 'saved') set(LAST_SYNC_KEY, String(Date.now()));
  window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: state }));
}

type Answer = { status: number; body: Record<string, unknown> | null };

async function call(path: string, init: RequestInit = {}): Promise<Answer | null> {
  try {
    const res = await fetch(`${LEARN_URL}${path}`, {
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

function sources(): Record<ItemType, Source> {
  const all = { roadmap: roadmapSource(localState()) } as Record<ItemType, Source>;
  for (const type of CONTENT_TYPES) all[type] = contentSource(type);
  return all;
}

function applyRoadmaps(items: SyncItem[]) {
  const byRoadmap: Partial<Record<RoadmapName, SyncItem[]>> = {};
  for (const item of items) {
    const where = splitItemId(item.itemId);
    if (where) (byRoadmap[where.roadmap] ??= []).push(item);
  }
  const changed = Object.keys(byRoadmap) as RoadmapName[];
  for (const roadmap of changed) {
    const current = read(roadmap);
    const next = applyItems(current.progress, current.times, byRoadmap[roadmap]!);
    writeProgress(roadmap, next.progress);
    writeTimes(roadmap, next.times);
  }
  if (changed.length) window.dispatchEvent(new CustomEvent(APPLIED_EVENT, { detail: changed }));
}

/** Takes the server's newer items (open pages reload them) and queues ours that are newer. */
function merge(remote: SyncItem[], firstMerge: ReadonlySet<ItemType> = new Set()) {
  const { apply, push } = reconcile(remote, sources(), firstMerge);
  for (const [type, items] of Object.entries(apply) as [ItemType, SyncItem[]][]) {
    if (type === 'roadmap') applyRoadmaps(items);
    else applyContentItems(type, items as ContentItem[]);
  }
  if (push.length) writeOutbox([...readOutbox(), ...push]);
}

async function pull(firstMerge: ReadonlySet<ItemType>): Promise<boolean> {
  let cursor = firstMerge.size ? null : get(CURSOR_KEY);
  const items: SyncItem[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = cursor ? `?since=${encodeURIComponent(cursor)}` : '';
    const answer = await call(`/api/sync/progress${query}`);
    if (!answer) {
      status('offline');
      return false;
    }
    if (answer.status !== 200 || !answer.body) {
      stop(answer.status);
      return false;
    }
    items.push(...rows(answer.body));
    cursor = typeof answer.body.cursor === 'string' ? answer.body.cursor : cursor;
    if (!answer.body.more) break;
  }
  merge(items, firstMerge);
  set(CURSOR_KEY, cursor);
  pulledAt = Date.now();
  return true;
}

/** This browser's copy of an outbox entry. */
function queued(id: string, all: Record<ItemType, Source>): SyncItem | null {
  const where = splitQueueId(id);
  if (!where) return null;
  const source = all[where.itemType];
  return source.valid(where.itemId) ? source.local(where.itemId) : null;
}

function outboxItems(ids: string[]): SyncItem[] {
  const all = sources();
  return ids.map((id) => queued(id, all)).filter((item): item is SyncItem => item !== null);
}

const KNOWN_TYPES = Object.fromEntries(ITEM_TYPES.map((type) => [type, true]));

/** The items of an answer that have the right shape; the rest are skipped. */
const rows = (body: Record<string, unknown>): SyncItem[] =>
  Array.isArray(body.items)
    ? body.items.filter((item): item is SyncItem => isSyncItem(item, KNOWN_TYPES))
    : [];

/**
 * A learning app older than the site does not know a new item type ("Item 3:
 * unknown type or state, ..."), or a free account may not sync it ("... sync
 * on Pro only."). Then every item of that type is dropped, not one per request.
 */
const typeRefused = (answer: Answer) =>
  /unknown type|on Pro only/.test(String(answer.body?.error ?? ''));

/** The batch index of the item a 400 names ("Item 3: unknown item id."), if any. */
function refusedAt(answer: Answer, size: number): number | null {
  const error = answer.status === 400 ? answer.body?.error : null;
  const match = typeof error === 'string' ? /^Item (\d+):/.exec(error) : null;
  const index = match ? Number(match[1]) : NaN;
  return Number.isInteger(index) && index < size ? index : null;
}

async function send(keepalive: boolean): Promise<boolean> {
  let items = outboxItems(readOutbox());
  let ok = true;
  if (items.length) status('saving');
  const server = new Map<string, SyncItem>();
  const refused = new Set<string>();
  let refusals = 0;
  for (let at = 0; at < items.length;) {
    const batch = items.slice(at, at + BATCH);
    const answer = await call('/api/sync/progress', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: batch }),
      keepalive,
    });
    if (!answer) {
      ok = false;
      break;
    }
    // One item the server does not take must not hold back the rest: drop it and resend.
    const bad = refusedAt(answer, batch.length);
    if (bad !== null && refusals < MAX_REFUSED) {
      refusals += 1;
      const type = batch[bad]!.itemType;
      const gone = typeRefused(answer)
        ? items.filter((item) => item.itemType === type)
        : [batch[bad]!];
      for (const item of gone) refused.add(queueId(item));
      items = items.filter((item) => !gone.includes(item));
      continue;
    }
    if (answer.status !== 200 || !answer.body) {
      stop(answer.status);
      ok = false;
      break;
    }
    const copies = rows(answer.body);
    for (const copy of copies) server.set(queueId(copy), copy);
    merge(copies);
    at += BATCH;
  }
  if (refused.size) unmerge(refused);
  // Keep what was not sent, and what changed again while the request was out.
  const all = sources();
  writeOutbox(
    readOutbox().filter((id) => {
      if (refused.has(id)) return false;
      const mine = queued(id, all);
      if (!mine) return false;
      const copy = server.get(id);
      return !copy || decide(mine, copy) === 'push';
    })
  );
  // The Pro simulator frame tells Pro to read these again (lib/games/pro-embed.ts).
  if (server.size)
    window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: [...server.keys()] }));
  status(ok ? 'saved' : 'offline');
  return ok;
}

function flush(keepalive = false): Promise<boolean> {
  if (stopped) return Promise.resolve(false);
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
  // A frame that is taken away (Pro leaving a simulator) fires no visibilitychange.
  window.addEventListener('pagehide', () => {
    window.clearTimeout(timer);
    void flush(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      window.clearTimeout(timer);
      void flush(true);
    } else if (!stopped && Date.now() - pulledAt > PULL_GAP_MS) {
      void pull(new Set()).then((ok) => (ok ? flush() : undefined));
    }
  });
}

/** Another account signed in on this browser: its progress is in its own account, start clean. */
function forgetLocal() {
  for (const roadmap of ROADMAPS) {
    set(ROADMAP_KEYS[roadmap], null);
    set(`pro-sync:times:${roadmap}`, null);
  }
  forgetContent();
  set(CURSOR_KEY, null);
  set(MERGED_KEY, null);
  writeOutbox([]);
  window.dispatchEvent(new CustomEvent(APPLIED_EVENT, { detail: ROADMAPS }));
}

/**
 * A refused item may be fine for a newer server (the site shipped first):
 * its type gets a first merge again on the next page view, which offers it
 * once more.
 */
function unmerge(refused: Set<string>) {
  const types = new Set([...refused].map((id) => splitQueueId(id)?.itemType));
  set(MERGED_KEY, JSON.stringify(mergedTypes().filter((type) => !types.has(type))));
}

/** Types merged before on this browser. Before this list existed, a known account meant the roadmaps. */
function mergedTypes(): ItemType[] {
  try {
    const raw = JSON.parse(get(MERGED_KEY) ?? 'null') as unknown;
    if (Array.isArray(raw)) return ITEM_TYPES.filter((type) => raw.includes(type));
  } catch {
    // Unreadable: merge everything again, which is safe.
  }
  return get(ACCOUNT_KEY) ? ['roadmap'] : [];
}

export async function startProSync(): Promise<void> {
  if (started) return;
  started = true;
  // Accounts that do not sync are not asked again for a day, unless the menu has seen sync on since.
  if (Number(get(SKIP_KEY)) > Date.now() && !cachedSync()) return;
  const me = await fetchMe();
  if (!me) return;
  if (me.status !== 200 || !me.body) return stop(me.status);
  if (!syncsFor(me.body) || typeof me.body.account !== 'string') {
    set(SKIP_KEY, String(Date.now() + DAY_MS));
    return;
  }
  const account = me.body.account;
  const known = get(ACCOUNT_KEY);
  if (known && known !== account) forgetLocal();
  const merged = known === account ? mergedTypes() : [];
  const firstMerge = new Set(ITEM_TYPES.filter((type) => !merged.includes(type)));
  if (!(await pull(firstMerge))) return;
  set(ACCOUNT_KEY, account);
  set(MERGED_KEY, JSON.stringify(ITEM_TYPES));
  listen();
  const fromHere = firstMerge.size === ITEM_TYPES.length ? readOutbox() : [];
  if ((await flush()) && fromHere.length) announceFirstSync(fromHere);
}

/** The first sync on this browser saved its progress: say so once, with what was saved. */
function announceFirstSync(ids: string[]) {
  const types = [...new Set(ids.map((id) => splitQueueId(id)?.itemType))].filter(
    (type): type is ItemType => !!type
  );
  window.dispatchEvent(new CustomEvent(FIRST_SYNC_EVENT, { detail: { count: ids.length, types } }));
}
