// Merge rules for Pro progress sync, kept pure so they can be tested. The
// learning app applies the same rule on its side (src/lib/sync/items.ts,
// wins): per item, the change with the later clientUpdatedAt wins, and a tie
// keeps the server's copy. Unchecking a topic is a "cleared" item with its
// own time, so an older "done" from another device cannot undo it. A quiz
// keeps its best score instead, and a finished sim never changes.

import type { RoadmapProgress, TopicStatus } from '@/lib/roadmap-progress';
import { outboxId, splitOutboxId, type ContentType, type QuizData } from './content';
import { LAST, type RoadmapName, type Times } from './local';

export type ItemState = TopicStatus | 'cleared';
export type ItemType = 'roadmap' | ContentType;

export interface LastData {
  topicId: string;
  title: string;
  href: string;
}

export interface SyncItem {
  itemType: ItemType;
  itemId: string;
  state: ItemState;
  data: LastData | QuizData | null;
  /** Epoch ms of the change; 0 when it was made before sync existed. */
  clientUpdatedAt: number;
}

export const itemId = (roadmap: RoadmapName, key: string) => `${roadmap}:${key}`;

export function splitItemId(id: string): { roadmap: RoadmapName; key: string } | null {
  const at = id.indexOf(':');
  const roadmap = id.slice(0, at);
  if (at < 0 || (roadmap !== 'main' && roadmap !== 'junior' && roadmap !== 'devsecops'))
    return null;
  return { roadmap, key: id.slice(at + 1) };
}

/** The local item for one topic (or LAST), or null when this browser never touched it. */
export function localItem(
  roadmap: RoadmapName,
  progress: RoadmapProgress,
  times: Times,
  key: string
): SyncItem | null {
  const id = itemId(roadmap, key);
  if (key === LAST) {
    const last = progress.last;
    if (last) {
      return {
        itemType: 'roadmap',
        itemId: id,
        state: 'progress',
        data: { topicId: last.topicId, title: last.title, href: last.href },
        clientUpdatedAt: times[LAST] ?? last.at ?? 0,
      };
    }
    return times[LAST] === undefined ? null : cleared(id, times[LAST]);
  }
  // Own keys only: a topic id like "constructor" must not find Object.prototype.
  const status = Object.hasOwn(progress.topics, key) ? progress.topics[key] : undefined;
  const at = Object.hasOwn(times, key) ? times[key] : undefined;
  if (status) {
    return {
      itemType: 'roadmap',
      itemId: id,
      state: status,
      data: null,
      clientUpdatedAt: at ?? 0,
    };
  }
  return at === undefined ? null : cleared(id, at);
}

const cleared = (id: string, at: number): SyncItem => ({
  itemType: 'roadmap',
  itemId: id,
  state: 'cleared',
  data: null,
  clientUpdatedAt: at,
});

/** Every item this browser holds for one roadmap: set topics, cleared ones and the last opened. */
export function localItems(
  roadmap: RoadmapName,
  progress: RoadmapProgress,
  times: Times
): SyncItem[] {
  const keys = new Set([...Object.keys(progress.topics), ...Object.keys(times), LAST]);
  return [...keys]
    .map((key) => localItem(roadmap, progress, times, key))
    .filter((item): item is SyncItem => item !== null);
}

export function sameContent(a: SyncItem, b: SyncItem): boolean {
  return a.state === b.state && JSON.stringify(a.data ?? null) === JSON.stringify(b.data ?? null);
}

const bestOf = (item: SyncItem) => {
  const best = (item.data as Partial<QuizData> | null)?.best;
  return typeof best === 'number' ? best : -1;
};

/** What to do with one item: send ours, take theirs, or nothing. */
export function decide(local: SyncItem | null, remote: SyncItem | null): 'push' | 'apply' | 'same' {
  if (!remote) return local ? 'push' : 'same';
  if (!local) return 'apply';
  if (sameContent(local, remote)) return 'same';
  if (remote.itemType === 'quiz') return bestOf(local) > bestOf(remote) ? 'push' : 'apply';
  return local.clientUpdatedAt > remote.clientUpdatedAt ? 'push' : 'apply';
}

/** Writes server items into one roadmap's progress and times. */
export function applyItems(
  progress: RoadmapProgress,
  times: Times,
  items: SyncItem[]
): { progress: RoadmapProgress; times: Times } {
  const next: RoadmapProgress = { ...progress, topics: { ...progress.topics } };
  const nextTimes = { ...times };
  for (const item of items) {
    const key = splitItemId(item.itemId)?.key;
    if (!key) continue;
    nextTimes[key] = item.clientUpdatedAt;
    if (key === LAST) {
      if (item.state === 'cleared' || !item.data) delete next.last;
      else next.last = { ...(item.data as LastData), at: item.clientUpdatedAt };
    } else if (item.state === 'cleared') {
      delete next.topics[key];
    } else {
      next.topics[key] = item.state;
    }
  }
  return { progress: next, times: nextTimes };
}

/** One item type as this browser holds it (roadmap topics, guide chapters, ...). */
export interface Source {
  /** Whether the id names something this browser can hold (a known roadmap, a valid slug). */
  valid(itemId: string): boolean;
  /** This browser's copy of an item, or null when it never had it (or the id is not valid). */
  local(itemId: string): SyncItem | null;
  /** Every item this browser holds, cleared ones with a time included. */
  all(): SyncItem[];
}

/** The outbox entry for an item: roadmap ids as they are ("main:a"), others "<type>|<id>". */
export const queueId = (item: Pick<SyncItem, 'itemType' | 'itemId'>) =>
  item.itemType === 'roadmap' ? item.itemId : outboxId(item.itemType, item.itemId);

export function splitQueueId(id: string): { itemType: ItemType; itemId: string } | null {
  return id.includes('|') ? splitOutboxId(id) : { itemType: 'roadmap', itemId: id };
}

/**
 * Compares server items with this browser's items. Types in `firstMerge`
 * (the first sync of that type on this browser) also send every local item
 * the server does not have; after that, local changes travel in the outbox.
 */
const STATES = new Set<unknown>(['done', 'progress', 'skip', 'cleared']);

/** A server row in the shape this browser can apply; anything else is skipped, not trusted. */
export function isSyncItem(value: unknown, types: object): value is SyncItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.itemType === 'string' &&
    Object.hasOwn(types, item.itemType) &&
    typeof item.itemId === 'string' &&
    item.itemId.length <= 200 &&
    STATES.has(item.state) &&
    Number.isInteger(item.clientUpdatedAt) &&
    (item.clientUpdatedAt as number) >= 0 &&
    (item.clientUpdatedAt as number) <= 8.64e15 &&
    (item.data === null || item.data === undefined || typeof item.data === 'object')
  );
}

export function reconcile(
  remote: SyncItem[],
  sources: Partial<Record<ItemType, Source>>,
  firstMerge: ReadonlySet<ItemType>
): { apply: Partial<Record<ItemType, SyncItem[]>>; push: string[] } {
  const apply: Partial<Record<ItemType, SyncItem[]>> = {};
  const push: string[] = [];
  const seen = new Set<string>();
  for (const item of remote) {
    if (!isSyncItem(item, sources)) continue;
    const source = sources[item.itemType];
    if (!source?.valid(item.itemId)) continue;
    const mine = source.local(item.itemId);
    seen.add(queueId(item));
    const verdict = decide(mine, item);
    // Same content at another time: take the server's time. The server clamps
    // times to its own clock, so a browser whose clock runs fast does not keep
    // winning over newer changes from other devices.
    const adopt =
      verdict === 'same' && mine !== null && mine.clientUpdatedAt !== item.clientUpdatedAt;
    if (verdict === 'apply' || adopt) (apply[item.itemType] ??= []).push(item);
    else if (verdict === 'push') push.push(queueId(item));
  }
  for (const type of firstMerge) {
    for (const item of sources[type]?.all() ?? []) {
      if (!seen.has(queueId(item))) push.push(queueId(item));
    }
  }
  return { apply, push };
}

/** The three roadmaps as one source, from their saved progress and times. */
export function roadmapSource(
  local: Record<RoadmapName, { progress: RoadmapProgress; times: Times }>
): Source {
  return {
    valid: (itemId) => splitItemId(itemId) !== null,
    local(itemId) {
      const where = splitItemId(itemId);
      if (!where) return null;
      const { progress, times } = local[where.roadmap];
      return localItem(where.roadmap, progress, times, where.key);
    },
    all: () =>
      (Object.keys(local) as RoadmapName[]).flatMap((roadmap) =>
        localItems(roadmap, local[roadmap].progress, local[roadmap].times)
      ),
  };
}
