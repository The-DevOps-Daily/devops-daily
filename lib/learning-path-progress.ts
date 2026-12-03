// Progress for learning path steps, read from and written to the same
// localStorage keys the content pages use. Guide chapters, exercise steps,
// checklist items and interview questions go through writeLocalStorage, so
// Pro progress sync (lib/pro-sync/content.ts) records them like a tick on the
// page itself. Pages that save nothing (posts, quizzes, flashcards,
// simulators, challenges) get a "done" mark in MANUAL_KEY, kept in this
// browser only.

import type { StepTrack } from './learning-path-types';

/** "post/<slug>", "quiz/<slug>"... marked done from a path page. */
export const MANUAL_KEY = 'learning-paths-done';
/** Same key as components/guide-chapter-list.tsx (a client module, so not imported here). */
export const guideKey = (slug: string) => `guide-${slug}-completed`;
/** Same key as components/exercise-detail-client.tsx. */
export const exerciseKey = (id: string) => `exercise-${id}-progress`;

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Which of a step's items are done, given the parsed value of its key. */
export function doneItems(track: StepTrack, value: unknown): string[] {
  switch (track.kind) {
    case 'guide':
    case 'manual': {
      const list = asList(value);
      return track.items.filter((item) => list.includes(item));
    }
    case 'exercise': {
      const list = asList(isObject(value) ? value.completedSteps : null);
      return track.items.filter((item) => list.includes(item));
    }
    case 'checklist':
      return isObject(value) ? track.items.filter((item) => value[item] === true) : [];
    case 'interview':
      return isObject(value)
        ? track.items.filter((item) => {
            const entry = value[item];
            return isObject(entry) && entry.reviewed === true && entry.confident === true;
          })
        : [];
  }
}

function setList(value: unknown, items: string[], done: boolean): unknown[] {
  const list = asList(value).filter((item) => !items.includes(item as string));
  return done ? [...list, ...items] : list;
}

/**
 * The key's value with every item of the step set to done (or cleared).
 * Fields the page keeps that a path does not know about stay as they are.
 */
export function withStepDone(track: StepTrack, value: unknown, done: boolean, now = Date.now()) {
  switch (track.kind) {
    case 'guide':
    case 'manual':
      return setList(value, track.items, done);
    case 'exercise': {
      const saved = isObject(value) ? value : { currentStep: 0, isStarted: false };
      const completedSteps = setList(saved.completedSteps, track.items, done);
      return {
        ...saved,
        completedSteps,
        isStarted: saved.isStarted === true || completedSteps.length > 0,
      };
    }
    case 'checklist': {
      const next: Record<string, unknown> = isObject(value) ? { ...value } : {};
      for (const item of track.items) {
        if (done) next[item] = true;
        else delete next[item];
      }
      return next;
    }
    case 'interview': {
      const next: Record<string, unknown> = isObject(value) ? { ...value } : {};
      for (const item of track.items) {
        if (done) {
          next[item] = { reviewed: true, confident: true, reviewedAt: new Date(now).toISOString() };
        } else {
          delete next[item];
        }
      }
      return next;
    }
  }
}

/** Saved to a free DevOps Daily account when sync is on; manual marks stay in this browser. */
export const syncsToAccount = (track: StepTrack) => track.kind !== 'manual';
