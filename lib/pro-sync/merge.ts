// Merge rules for Pro progress sync, kept pure so they can be tested. The
// learning app applies the same rule on its side (src/lib/sync/items.ts,
// planWrite): per item, the change with the later clientUpdatedAt wins, and a
// tie keeps the server's copy. Unchecking a topic is a "cleared" item with
// its own time, so an older "done" from another device cannot undo it.

import type { RoadmapProgress, TopicStatus } from '@/lib/roadmap-progress';
import { LAST, type RoadmapName, type Times } from './local';

export type ItemState = TopicStatus | 'cleared';

export interface LastData {
  topicId: string;
  title: string;
  href: string;
}

export interface SyncItem {
  itemType: 'roadmap';
  itemId: string;
  state: ItemState;
  data: LastData | null;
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
  const status = progress.topics[key];
  if (status) {
    return {
      itemType: 'roadmap',
      itemId: id,
      state: status,
      data: null,
      clientUpdatedAt: times[key] ?? 0,
    };
  }
  return times[key] === undefined ? null : cleared(id, times[key]);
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

/** What to do with one item: send ours, take theirs, or nothing. */
export function decide(local: SyncItem | null, remote: SyncItem | null): 'push' | 'apply' | 'same' {
  if (!remote) return local ? 'push' : 'same';
  if (!local) return 'apply';
  if (sameContent(local, remote)) return 'same';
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
      else next.last = { ...item.data, at: item.clientUpdatedAt };
    } else if (item.state === 'cleared') {
      delete next.topics[key];
    } else {
      next.topics[key] = item.state;
    }
  }
  return { progress: next, times: nextTimes };
}

/**
 * Compares server items with this browser's state for the roadmaps they
 * touch. `firstMerge` also sends every local item the server does not have
 * (the first sync on this browser); later, local changes travel in the outbox.
 */
export function reconcile(
  remote: SyncItem[],
  local: Record<RoadmapName, { progress: RoadmapProgress; times: Times }>,
  firstMerge: boolean
): { apply: Record<string, SyncItem[]>; push: string[] } {
  const apply: Record<string, SyncItem[]> = {};
  const push: string[] = [];
  const seen = new Set<string>();
  for (const item of remote) {
    const where = splitItemId(item.itemId);
    if (!where || item.itemType !== 'roadmap') continue;
    seen.add(item.itemId);
    const state = local[where.roadmap];
    const mine = localItem(where.roadmap, state.progress, state.times, where.key);
    const verdict = decide(mine, item);
    // Same content at another time: take the server's time. The server clamps
    // times to its own clock, so a browser whose clock runs fast does not keep
    // winning over newer changes from other devices.
    const adopt =
      verdict === 'same' && mine !== null && mine.clientUpdatedAt !== item.clientUpdatedAt;
    if (verdict === 'apply' || adopt) (apply[where.roadmap] ??= []).push(item);
    else if (verdict === 'push') push.push(item.itemId);
  }
  if (firstMerge) {
    for (const roadmap of Object.keys(local) as RoadmapName[]) {
      for (const item of localItems(roadmap, local[roadmap].progress, local[roadmap].times)) {
        if (!seen.has(item.itemId)) push.push(item.itemId);
      }
    }
  }
  return { apply, push };
}
