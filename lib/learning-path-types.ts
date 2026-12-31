// Shared by the server loader (lib/learning-paths.ts) and the client progress
// code (lib/learning-path-progress.ts), so no Node imports here.

/** The content kinds a step can point at. "simulator" covers /games entries too. */
export const STEP_TYPES = [
  'guide',
  'post',
  'exercise',
  'quiz',
  'flashcards',
  'checklist',
  'challenge',
  'interview',
  'simulator',
] as const;
export type StepType = (typeof STEP_TYPES)[number];

export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type PathLevel = (typeof LEVELS)[number];

/** The result a quiz or simulator page saves when it is finished (lib/learning-results.ts). */
export interface StepResult {
  kind: 'sim' | 'quiz';
  key: string;
  id: string;
}

/**
 * Where a step's progress lives in localStorage. The first four reuse the
 * keys the content pages already write, so Pro progress sync carries them;
 * "manual" is a path-only "mark as done" for pages that save nothing. Quiz
 * and simulator steps are also done when their page saved a `result`.
 */
export type StepTrack =
  | { kind: 'guide'; key: string; items: string[] }
  | { kind: 'exercise'; key: string; items: string[] }
  | { kind: 'checklist'; key: string; items: string[] }
  | { kind: 'interview'; key: string; items: string[] }
  | { kind: 'manual'; key: string; items: string[]; result?: StepResult };

export interface PathStep {
  /** "<type>/<slug>" plus the guide chapters, unique in a path. */
  id: string;
  type: StepType;
  /** "Guide chapter", "Simulator", "Game"... */
  label: string;
  title: string;
  href: string;
  minutes: number;
  why: string;
  track: StepTrack;
}

export interface PathStage {
  title: string;
  summary: string;
  steps: PathStep[];
}

export interface ProLink {
  title: string;
  description: string;
  /** Path on learning.devops-daily.com, e.g. "/labs/docker-terminal". */
  path: string;
  access: 'free' | 'real' | 'preview';
}

export interface LearningPath {
  slug: string;
  title: string;
  /** Shorter name for banners: "the Docker path". */
  shortTitle: string;
  seoTitle: string;
  description: string;
  level: PathLevel;
  order: number;
  outcomes: string[];
  prerequisites: string[];
  updatedAt: string;
  stages: PathStage[];
  pro: ProLink[];
  next?: { slug: string; title: string };
  totals: { steps: number; minutes: number; byType: Partial<Record<StepType, number>> };
}

export const STEP_TYPE_LABELS: Record<StepType, { one: string; many: string }> = {
  guide: { one: 'guide chapter', many: 'guide chapters' },
  post: { one: 'article', many: 'articles' },
  exercise: { one: 'exercise', many: 'exercises' },
  quiz: { one: 'quiz', many: 'quizzes' },
  flashcards: { one: 'flashcard deck', many: 'flashcard decks' },
  checklist: { one: 'checklist', many: 'checklists' },
  challenge: { one: 'challenge', many: 'challenges' },
  interview: { one: 'interview question', many: 'interview questions' },
  simulator: { one: 'simulator', many: 'simulators' },
};

/** "45 min", "2 h", "9 h 30 min". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Hours rounded to the half hour, at least half an hour. */
export const roundHours = (minutes: number) => Math.max(0.5, Math.round(minutes / 30) / 2);

/** For cards: "9.5 hours". */
export function formatHours(minutes: number): string {
  const hours = roundHours(minutes);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}
