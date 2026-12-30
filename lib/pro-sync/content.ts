// Pro progress sync for the content pages: guide chapters, checklist items,
// exercise steps and interview questions, the learning path "done" marks for
// pages that keep no progress of their own (mark), and the results quiz and
// simulator pages save when finished (sim, quiz). Each has one adapter
// for the localStorage key the page already uses. The useLocalStorage hook calls
// recordStorageWrite on every write, which notes when each item changed and
// queues it in the outbox (no request: run.ts sends it, and only for signed-in
// Pro members). run.ts uses the rest of this file to read items and to write
// items from other devices back into the same keys.

import { MANUAL_KEY, QUIZ_KEY, SIM_KEY, quizScore } from '../learning-path-progress';
import {
  CHANGE_EVENT,
  readJson,
  readOutbox,
  STORAGE_SYNC_EVENT,
  writeJson,
  writeOutbox,
} from './storage';

export type ContentType =
  'guide' | 'checklist' | 'exercise' | 'interview' | 'mark' | 'sim' | 'quiz';
export const CONTENT_TYPES: ContentType[] = [
  'guide',
  'checklist',
  'exercise',
  'interview',
  'mark',
  'sim',
  'quiz',
];

/** What quiz and simulator pages save when finished: always done, never cleared. */
const RESULT_TYPES: ContentType[] = ['sim', 'quiz'];

export type ContentState = 'done' | 'progress' | 'cleared';

/** A quiz result: the best score in percent. The other types carry no data. */
export interface QuizData {
  best: number;
}

export interface ContentItem {
  itemType: ContentType;
  itemId: string;
  state: ContentState;
  data: QuizData | null;
  clientUpdatedAt: number;
}

/** Item id -> state for the items one key holds; cleared items are absent. */
type States = Record<string, 'done' | 'progress'>;

// Ids as in content/ (file names and JSON ids): lower-case words joined by "-".
// The learning app checks the same rule.
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 80 && SLUG.test(value);
const SLUG_SOURCE = '([a-z0-9]+(?:-[a-z0-9]+)*)';

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

interface Adapter {
  /** The page or item set a key belongs to (a guide slug), or null when the key is not this type's. */
  owner(key: string): string | null;
  key(owner: string): string;
  /** The owner of an item id, or null when the id is not valid for this type. */
  ownerOf(itemId: string): string | null;
  read(owner: string, value: unknown): States;
  /** An item's data (a quiz's best score), for the types that carry some. */
  data?(owner: string, value: unknown, itemId: string): QuizData | null;
  /** The stored value with these items changed; fields sync does not know about are kept. */
  write(owner: string, value: unknown, items: ContentItem[]): unknown;
}

/** "<owner>/<part>" ids: guide chapters, checklist items, exercise steps. */
function pairOwner(itemId: string): string | null {
  // The server takes ids up to 140 characters; a longer one would fail the whole batch.
  if (itemId.length > 140) return null;
  const parts = itemId.split('/');
  return parts.length === 2 && parts.every(isSlug) ? parts[0]! : null;
}

const part = (itemId: string) => itemId.slice(itemId.indexOf('/') + 1);

/** The pages a learning path step can be marked done for; the learning app checks the same list. */
const MARK_KINDS = ['post', 'quiz', 'flashcards', 'simulator', 'challenge'];
const isMark = (itemId: unknown): itemId is string =>
  typeof itemId === 'string' &&
  pairOwner(itemId) !== null &&
  MARK_KINDS.includes(itemId.slice(0, itemId.indexOf('/')));

/** The item id for one part of an owner, or null when the server would refuse it. */
function pairId(owner: string, id: unknown): string | null {
  const itemId = `${owner}/${String(id)}`;
  return isSlug(id) && pairOwner(itemId) ? itemId : null;
}

/** A map without a prototype, so ids like "constructor" never find inherited values. */
const emptyStates = (): States => Object.create(null) as States;

/** For keys that hold a list of done ids: guide chapters, exercise steps. */
function readList(owner: string, list: unknown): States {
  const states = emptyStates();
  if (Array.isArray(list)) {
    for (const id of list) {
      const itemId = pairId(owner, id);
      if (itemId) states[itemId] = 'done';
    }
  }
  return states;
}

function writeList(list: unknown, items: ContentItem[]): unknown[] {
  const next = Array.isArray(list) ? [...list] : [];
  for (const item of items) {
    const id = part(item.itemId);
    const at = next.indexOf(id);
    if (item.state === 'cleared') {
      if (at >= 0) next.splice(at, 1);
    } else if (at < 0) {
      next.push(id);
    }
  }
  return next;
}

function prefixed(pattern: RegExp) {
  return (key: string) => pattern.exec(key)?.[1] ?? null;
}

/** A valid best score sent by the server, or null. */
function bestIn(item: ContentItem): number | null {
  const best: unknown = item.data?.best;
  return typeof best === 'number' && Number.isInteger(best) && best >= 0 && best <= 100
    ? best
    : null;
}

export const ADAPTERS: Record<ContentType, Adapter> = {
  // guide-<slug>-completed: ["01-intro", "02-setup"] (components/guide-chapter-list.tsx)
  guide: {
    owner: prefixed(new RegExp(`^guide-${SLUG_SOURCE}-completed$`)),
    key: (owner) => `guide-${owner}-completed`,
    ownerOf: pairOwner,
    read: readList,
    write: (_owner, value, items) => writeList(value, items),
  },
  // checklist_progress_<id>: { "<item id>": true } (lib/checklist-utils.ts)
  checklist: {
    owner: prefixed(new RegExp(`^checklist_progress_${SLUG_SOURCE}$`)),
    key: (owner) => `checklist_progress_${owner}`,
    ownerOf: pairOwner,
    read(owner, value) {
      const states = emptyStates();
      if (isObject(value)) {
        for (const [id, on] of Object.entries(value)) {
          const itemId = pairId(owner, id);
          if (on === true && itemId) states[itemId] = 'done';
        }
      }
      return states;
    },
    write(_owner, value, items) {
      const next: Record<string, unknown> = isObject(value) ? { ...value } : {};
      for (const item of items) {
        if (item.state === 'cleared') delete next[part(item.itemId)];
        else next[part(item.itemId)] = true;
      }
      return next;
    },
  },
  // exercise-<id>-progress: { completedSteps: [...], currentStep, isStarted, startTime }
  exercise: {
    owner: prefixed(new RegExp(`^exercise-${SLUG_SOURCE}-progress$`)),
    key: (owner) => `exercise-${owner}-progress`,
    ownerOf: pairOwner,
    read: (owner, value) => readList(owner, isObject(value) ? value.completedSteps : null),
    write(_owner, value, items) {
      const saved = isObject(value) ? value : { currentStep: 0, isStarted: false };
      const completedSteps = writeList(saved.completedSteps, items);
      // A step done on another device means the exercise was started.
      return {
        ...saved,
        completedSteps,
        isStarted: saved.isStarted === true || completedSteps.length > 0,
      };
    },
  },
  // interview_progress_all: { "<question id>": { reviewed, confident, reviewedAt } }
  // (lib/interview-utils.ts). "Got it" is done, "need review" is progress.
  interview: {
    owner: (key) => (key === 'interview_progress_all' ? 'all' : null),
    key: () => 'interview_progress_all',
    ownerOf: (itemId) => (isSlug(itemId) ? 'all' : null),
    read(_owner, value) {
      const states = emptyStates();
      if (isObject(value)) {
        for (const [id, entry] of Object.entries(value)) {
          if (isSlug(id) && isObject(entry) && entry.reviewed === true) {
            states[id] = entry.confident === true ? 'done' : 'progress';
          }
        }
      }
      return states;
    },
    write(_owner, value, items) {
      const next: Record<string, unknown> = isObject(value) ? { ...value } : {};
      for (const item of items) {
        if (item.state === 'cleared') delete next[item.itemId];
        else
          next[item.itemId] = {
            reviewed: true,
            confident: item.state === 'done',
            reviewedAt: new Date(item.clientUpdatedAt).toISOString(),
          };
      }
      return next;
    },
  },
  // learning-paths-done: ["post/<slug>", "quiz/<slug>"] (lib/learning-path-progress.ts)
  mark: {
    owner: (key) => (key === MANUAL_KEY ? 'all' : null),
    key: () => MANUAL_KEY,
    ownerOf: (itemId) => (isMark(itemId) ? 'all' : null),
    read(_owner, value) {
      const states = emptyStates();
      if (Array.isArray(value)) for (const id of value) if (isMark(id)) states[id] = 'done';
      return states;
    },
    write(_owner, value, items) {
      const next = Array.isArray(value) ? [...value] : [];
      for (const item of items) {
        const at = next.indexOf(item.itemId);
        if (item.state === 'cleared') {
          if (at >= 0) next.splice(at, 1);
        } else if (at < 0) {
          next.push(item.itemId);
        }
      }
      return next;
    },
  },
  sim: {
    // simulators-completed: ["k8s-rbac-simulator"] (lib/learning-results.ts)
    owner: (key) => (key === SIM_KEY ? 'all' : null),
    key: () => SIM_KEY,
    ownerOf: (itemId) => (isSlug(itemId) ? 'all' : null),
    read(_owner, value) {
      const states = emptyStates();
      if (Array.isArray(value)) for (const id of value) if (isSlug(id)) states[id] = 'done';
      return states;
    },
    // A finished simulator is never taken back.
    write(_owner, value, items) {
      const next = Array.isArray(value) ? [...value] : [];
      for (const item of items)
        if (item.state === 'done' && !next.includes(item.itemId)) next.push(item.itemId);
      return next;
    },
  },
  quiz: {
    // quiz-best-scores: { "git-quiz": 80 } (lib/learning-results.ts)
    owner: (key) => (key === QUIZ_KEY ? 'all' : null),
    key: () => QUIZ_KEY,
    ownerOf: (itemId) => (isSlug(itemId) ? 'all' : null),
    read(_owner, value) {
      const states = emptyStates();
      if (isObject(value)) {
        for (const id of Object.keys(value))
          if (isSlug(id) && quizScore(value, id) !== null) states[id] = 'done';
      }
      return states;
    },
    data(_owner, value, itemId) {
      const best = isSlug(itemId) ? quizScore(value, itemId) : null;
      return best === null ? null : { best };
    },
    // The best score wins, whichever device made it.
    write(_owner, value, items) {
      const next: Record<string, unknown> = isObject(value) ? { ...value } : {};
      for (const item of items) {
        const best = bestIn(item);
        const held = quizScore(next, item.itemId);
        if (item.state === 'done' && best !== null && (held === null || best > held))
          next[item.itemId] = best;
      }
      return next;
    },
  },
};

/** Outbox entries for content items; roadmap entries have no prefix. */
export const outboxId = (type: ContentType, itemId: string) => `${type}|${itemId}`;

export function splitOutboxId(id: string): { itemType: ContentType; itemId: string } | null {
  const at = id.indexOf('|');
  if (at < 0) return null;
  const itemType = id.slice(0, at) as ContentType;
  return CONTENT_TYPES.includes(itemType) ? { itemType, itemId: id.slice(at + 1) } : null;
}

const timesKey = (type: ContentType) => `pro-sync:times:${type}`;

/** Epoch ms of the last change per item id, cleared items included. */
export function readContentTimes(type: ContentType): Record<string, number> {
  const raw = readJson(timesKey(type));
  const times = Object.create(null) as Record<string, number>;
  if (isObject(raw)) {
    for (const [id, at] of Object.entries(raw)) {
      if (Number.isInteger(at) && (at as number) >= 0 && ADAPTERS[type].ownerOf(id)) {
        times[id] = at as number;
      }
    }
  }
  return times;
}

function parse(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function adapterFor(key: string): { type: ContentType; owner: string } | null {
  for (const type of CONTENT_TYPES) {
    const owner = ADAPTERS[type].owner(key);
    if (owner) return { type, owner };
  }
  return null;
}

/**
 * Called by the useLocalStorage hook after it writes a key (raw JSON before
 * and after). Notes the items that changed and when; other keys are ignored.
 */
export function recordStorageWrite(
  key: string,
  before: string | null,
  after: string | null,
  at = Date.now()
) {
  try {
    const found = adapterFor(key);
    if (!found) return;
    const { type, owner } = found;
    const adapter = ADAPTERS[type];
    const old = parse(before);
    const now = parse(after);
    const a = adapter.read(owner, old);
    const b = adapter.read(owner, now);
    const dataOf = (value: unknown, id: string) =>
      JSON.stringify(adapter.data?.(owner, value, id) ?? null);
    const changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
      (id) => a[id] !== b[id] || dataOf(old, id) !== dataOf(now, id)
    );
    if (!changed.length) return;
    const times = readContentTimes(type);
    for (const id of changed) times[id] = at;
    writeJson(timesKey(type), times);
    writeOutbox([...readOutbox(), ...changed.map((id) => outboxId(type, id))]);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Sync is a bonus; the page keeps working without it.
  }
}

function localKeys(): string[] {
  const keys: string[] = [];
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null) keys.push(key);
    }
  } catch {
    // Blocked storage: nothing to sync.
  }
  return keys;
}

/** This browser's copy of one item, or null when it never had it. */
export function localContentItem(
  type: ContentType,
  itemId: string,
  times = readContentTimes(type)
): ContentItem | null {
  const adapter = ADAPTERS[type];
  const owner = adapter.ownerOf(itemId);
  if (!owner) return null;
  const value = readJson(adapter.key(owner));
  const state = adapter.read(owner, value)[itemId];
  const at = times[itemId];
  if (state) {
    const data = adapter.data?.(owner, value, itemId) ?? null;
    return { itemType: type, itemId, state, data, clientUpdatedAt: at ?? 0 };
  }
  // A result is never taken back, so a missing one is not a cleared item.
  return at === undefined || RESULT_TYPES.includes(type)
    ? null
    : { itemType: type, itemId, state: 'cleared', data: null, clientUpdatedAt: at };
}

/** Every item of one type this browser holds: done ones from the page keys, cleared ones from the times. */
export function localContentItems(type: ContentType): ContentItem[] {
  const adapter = ADAPTERS[type];
  const times = readContentTimes(type);
  const ids = new Set(Object.keys(times));
  for (const key of localKeys()) {
    const owner = adapter.owner(key);
    if (owner) for (const id of Object.keys(adapter.read(owner, readJson(key)))) ids.add(id);
  }
  return [...ids]
    .map((id) => localContentItem(type, id, times))
    .filter((item): item is ContentItem => item !== null);
}

/**
 * Writes items from the server into the page keys and the times, then tells
 * open pages to reload those keys. This is not a local change, so nothing is
 * queued.
 */
export function applyContentItems(type: ContentType, items: ContentItem[]) {
  const adapter = ADAPTERS[type];
  const byOwner = new Map<string, ContentItem[]>();
  for (const item of items) {
    const owner = adapter.ownerOf(item.itemId);
    if (owner) byOwner.set(owner, [...(byOwner.get(owner) ?? []), item]);
  }
  if (!byOwner.size) return;
  const times = readContentTimes(type);
  for (const [owner, list] of byOwner) {
    const key = adapter.key(owner);
    writeJson(key, adapter.write(owner, readJson(key), list));
    for (const item of list) times[item.itemId] = item.clientUpdatedAt;
  }
  writeJson(timesKey(type), times);
  for (const owner of byOwner.keys()) {
    window.dispatchEvent(new CustomEvent(STORAGE_SYNC_EVENT, { detail: adapter.key(owner) }));
  }
}

/** Another account signed in on this browser: drop the content progress and its times. */
export function forgetContent() {
  const keys = localKeys().filter((key) => adapterFor(key));
  for (const key of keys) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Blocked storage.
    }
  }
  for (const type of CONTENT_TYPES) {
    try {
      window.localStorage.removeItem(timesKey(type));
    } catch {
      // Blocked storage.
    }
  }
  for (const key of keys) {
    window.dispatchEvent(new CustomEvent(STORAGE_SYNC_EVENT, { detail: key }));
  }
}

/** One content type as a sync source (the Source shape in merge.ts), read from localStorage. */
export function contentSource(type: ContentType) {
  const times = readContentTimes(type);
  return {
    valid: (itemId: string) => ADAPTERS[type].ownerOf(itemId) !== null,
    local: (itemId: string) => localContentItem(type, itemId, times),
    all: () => localContentItems(type),
  };
}
