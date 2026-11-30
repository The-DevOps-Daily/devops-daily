// The local half of Pro progress sync, loaded with the roadmap pages. It adds
// two things next to the saved progress in localStorage: when each topic last
// changed (so the newest change can win across devices) and an outbox of
// changed items. The network half (lib/pro-sync/run.ts) is loaded only for
// browsers that signed in to DevOps Daily Pro; without it these keys just sit
// in localStorage and nothing is sent anywhere.

import {
  emptyProgress,
  parseProgress,
  progressKey,
  PROGRESS_KEY,
  type ProgressStore,
  type RoadmapProgress,
} from '@/lib/roadmap-progress';

export type RoadmapName = 'main' | 'junior' | 'devsecops';
export const ROADMAPS: RoadmapName[] = ['main', 'junior', 'devsecops'];

export const ROADMAP_KEYS: Record<RoadmapName, string> = {
  main: PROGRESS_KEY,
  junior: progressKey('junior'),
  devsecops: progressKey('devsecops'),
};

/** The item for the topic opened last. */
export const LAST = '_last';
export const OUTBOX_KEY = 'pro-sync:outbox';
export const CHANGE_EVENT = 'pro-sync:change';
export const APPLIED_EVENT = 'pro-sync:applied';
const timesKey = (roadmap: RoadmapName) => `pro-sync:times:${roadmap}`;

/** Epoch ms of the last change per topic id (and LAST), cleared topics included. */
export type Times = Record<string, number>;

const TOPIC_ID = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/;
export const isTopicId = (id: string) => id.length <= 120 && TOPIC_ID.test(id);

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: sync catches up from the server next time.
  }
}

export function readTimes(roadmap: RoadmapName): Times {
  const raw = readJson(timesKey(roadmap));
  const times: Times = {};
  if (raw && typeof raw === 'object') {
    for (const [id, at] of Object.entries(raw)) {
      if ((id === LAST || isTopicId(id)) && Number.isInteger(at) && (at as number) >= 0) {
        times[id] = at as number;
      }
    }
  }
  return times;
}

export const writeTimes = (roadmap: RoadmapName, times: Times) =>
  writeJson(timesKey(roadmap), times);

/** Saved progress of any roadmap, checked for shape only (the pages check ids against their topics). */
export function readProgress(roadmap: RoadmapName): RoadmapProgress {
  const anyTopic = { has: isTopicId } as unknown as ReadonlySet<string>;
  return parseProgress(readJson(ROADMAP_KEYS[roadmap]), anyTopic);
}

export const writeProgress = (roadmap: RoadmapName, progress: RoadmapProgress) =>
  writeJson(ROADMAP_KEYS[roadmap], progress);

/** Item ids ("main:fundamentals/linux") changed here and not yet sent. */
export function readOutbox(): string[] {
  const raw = readJson(OUTBOX_KEY);
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
}

export const writeOutbox = (ids: string[]) => writeJson(OUTBOX_KEY, [...new Set(ids)]);

/** Topic ids (and LAST) that differ between two saved states. */
export function changedKeys(before: RoadmapProgress, after: RoadmapProgress): string[] {
  const keys = new Set([...Object.keys(before.topics), ...Object.keys(after.topics)]);
  const changed = [...keys].filter((id) => before.topics[id] !== after.topics[id]);
  const a = before.last;
  const b = after.last;
  if (
    a?.topicId !== b?.topicId ||
    a?.href !== b?.href ||
    a?.title !== b?.title ||
    a?.at !== b?.at
  ) {
    changed.push(LAST);
  }
  return changed;
}

export function recordChanges(roadmap: RoadmapName, keys: string[], at = Date.now()) {
  if (!keys.length) return;
  const times = readTimes(roadmap);
  for (const key of keys) times[key] = at;
  writeTimes(roadmap, times);
  writeOutbox([...readOutbox(), ...keys.map((key) => `${roadmap}:${key}`)]);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * Wraps the local store: every save and reset also records which topics
 * changed and when. The pages keep working the same with or without sync.
 */
export function syncedProgressStore(inner: ProgressStore, roadmap: RoadmapName): ProgressStore {
  let previous = emptyProgress();
  return {
    load() {
      const saved = inner.load();
      previous = saved ?? emptyProgress();
      return saved;
    },
    save(progress) {
      const keys = changedKeys(previous, progress);
      previous = progress;
      inner.save(progress);
      recordChanges(roadmap, keys);
    },
    clear() {
      const keys = changedKeys(previous, emptyProgress());
      previous = emptyProgress();
      inner.clear();
      recordChanges(roadmap, keys);
    },
  };
}

/** Calls back when sync wrote newer progress for this roadmap from another device. */
export function onSyncApplied(roadmap: RoadmapName, callback: () => void): () => void {
  const listener = (event: Event) => {
    const roadmaps = (event as CustomEvent<RoadmapName[]>).detail;
    if (!Array.isArray(roadmaps) || roadmaps.includes(roadmap)) callback();
  };
  window.addEventListener(APPLIED_EVENT, listener);
  return () => window.removeEventListener(APPLIED_EVENT, listener);
}
