// Progress for learning path steps, read from and written to the same
// localStorage keys the content pages use. Guide chapters, exercise steps,
// checklist items and interview questions go through writeLocalStorage, so
// progress sync (lib/pro-sync/content.ts) records them like a tick on the
// page itself. Pages that save nothing (posts, flashcards, challenges) get a
// "done" mark in MANUAL_KEY, which syncs as the "mark" item type for
// signed-in readers and stays in this browser otherwise. Quizzes and
// simulators save their own result when finished (SIM_KEY, QUIZ_KEY); a mark
// still ticks their step. A quiz ticks it only at QUIZ_PASS_PERCENT or more.

import type { StepResult, StepTrack } from './learning-path-types';

/** "post/<slug>", "quiz/<slug>"... marked done from a path page. */
export const MANUAL_KEY = 'learning-paths-done';
/** Simulators finished on their page: ["k8s-rbac-simulator"] (components/games/sim/sim-complete.tsx). */
export const SIM_KEY = 'simulators-completed';
/** Best quiz score in percent: { "git-quiz": 80 } (components/games/generic-quiz.tsx). */
export const QUIZ_KEY = 'quiz-best-scores';
/** A quiz ticks its path step at this best score or above; Pro uses the same number. */
export const QUIZ_PASS_PERCENT = 70;
/** Games that show a quiz from content/quizzes: they save that quiz's score, not a simulator. */
export const QUIZ_GAMES: Readonly<Record<string, string>> = { 'git-quiz': 'git-quiz' };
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

/** A saved quiz score (0 to 100), or null. */
export function quizScore(value: unknown, id: string): number | null {
  if (!isObject(value) || !Object.hasOwn(value, id)) return null;
  const score = value[id];
  return Number.isInteger(score) && (score as number) >= 0 && (score as number) <= 100
    ? (score as number)
    : null;
}

/** Whether the simulator page saved its result, or the quiz page a passing best score. */
export function resultDone(result: StepResult, value: unknown): boolean {
  return result.kind === 'quiz'
    ? (quizScore(value, result.id) ?? -1) >= QUIZ_PASS_PERCENT
    : asList(value).includes(result.id);
}

export const quizBestLabel = (best: number) => `Best ${best}% (pass ${QUIZ_PASS_PERCENT}%)`;

export interface StepProgress {
  done: number;
  total: number;
  complete: boolean;
  /** The quiz or simulator was finished on its page: the step stays done. */
  finished: boolean;
  /** The quiz's best score, passed or not. */
  best: number | null;
}

/** A step's progress, given a reader for the parsed value of each key. */
export function stepProgress(track: StepTrack, read: (key: string) => unknown): StepProgress {
  const result = track.kind === 'manual' ? track.result : undefined;
  const finished = !!result && resultDone(result, read(result.key));
  const best = result?.kind === 'quiz' ? quizScore(read(result.key), result.id) : null;
  const total = track.items.length;
  const done = finished ? total : doneItems(track, read(track.key)).length;
  return { done, total, complete: total > 0 && done === total, finished, best };
}
