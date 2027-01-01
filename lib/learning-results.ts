// Results the quiz and simulator pages save in this browser when finished:
// which simulators were finished, and the best score per quiz. Learning path
// steps read them (lib/learning-path-progress.ts), and Pro progress sync
// carries them as "sim" and "quiz" items (lib/pro-sync/content.ts).

import { writeLocalStorage } from './local-storage';
import { QUIZ_KEY, SIM_KEY, quizScore } from './learning-path-progress';
import { readJson } from './pro-sync/storage';
import { isSlug } from './pro-sync/content';

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function saveSimComplete(slug: string) {
  if (!isSlug(slug)) return;
  const saved = readJson(SIM_KEY);
  const list = Array.isArray(saved) ? saved : [];
  if (!list.includes(slug)) writeLocalStorage(SIM_KEY, [...list, slug]);
}

/** Keeps the best score: a lower one changes nothing. */
export function saveQuizScore(id: string, percent: number) {
  if (!isSlug(id) || !Number.isFinite(percent)) return;
  const score = Math.min(100, Math.max(0, Math.round(percent)));
  const saved = readJson(QUIZ_KEY);
  const best = quizScore(saved, id);
  if (best !== null && best >= score) return;
  writeLocalStorage(QUIZ_KEY, { ...(isObject(saved) ? saved : {}), [id]: score });
}
