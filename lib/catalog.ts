// The content catalog: every page a learner can make progress on, with the
// exact (itemType, itemId) pairs progress sync stores for it
// (lib/pro-sync/content.ts and lib/pro-sync/merge.ts). The learning app reads
// it as public/catalog.json to list site content and name synced items.
// Ids are stored in users' progress, so tests/catalog.test.ts fails when one
// disappears; record a rename or removal in content/catalog-aliases.json.

import fs from 'fs';
import path from 'path';
import { getAllGuides, partReadingMinutes } from './guides';
import { getPostBySlug } from './posts';
import { getAllExercises } from './exercises';
import { getAllChecklists } from './checklists';
import { getAllQuizzes } from './quiz-loader';
import { getFlashCardSetsWithCards } from './flashcard-loader';
import { getActiveGames } from './games';
import { getSimulatorExplainer } from './games-seo-content';
import { getAllChallenges } from './challenges';
import { getAllLearningPaths, parseMinutes } from './learning-paths';
import type { StepTrack } from './learning-path-types';
import { QUIZ_GAMES, withStepDone } from './learning-path-progress';
import { ADAPTERS, type ContentType } from './pro-sync/content';
import { interviewQuestions } from '../content/interview-questions';
import { getInterviewTopicHref } from './interview-utils';
import { tagToSlug } from './tag-utils';
import { roadmapCatalog } from './roadmap-catalog';
import { roadmapStages } from './roadmap-data';
import { juniorStages } from './roadmap-junior-data';
import { devsecopsStages } from './roadmap-devsecops-data';

export const CATALOG_SCHEMA = 1;

export const CATALOG_KINDS = [
  'roadmap',
  'path',
  'guide',
  'exercise',
  'checklist',
  'interview-topic',
  'quiz',
  'flashcards',
  'simulator',
  'challenge',
  'post',
] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

/** The sync item types (the learning app's ITEM_TYPES). */
export type SyncType =
  'roadmap' | 'guide' | 'checklist' | 'exercise' | 'interview' | 'mark' | 'sim' | 'quiz';

/** What a quiz or simulator page saves when it is finished (lib/learning-results.ts). */
export interface CatalogResult {
  type: 'sim' | 'quiz';
  id: string;
}

export type Level = 'beginner' | 'intermediate' | 'advanced';

/** One synced item: its itemId, and a title when it differs from the entry's. */
export interface CatalogPart {
  id: string;
  title?: string;
}

export interface CatalogProgress {
  type: SyncType;
  items: CatalogPart[];
  /**
   * What saves these items: the page itself, only the "done" button of a
   * learning path step that uses the page, or nothing yet.
   */
  tracked: 'page' | 'path' | 'none';
  /**
   * The item the page saves when it is finished. A path step's mark (the
   * items) still counts as done, so progress from before stays.
   */
  result?: CatalogResult;
}

export interface CatalogStep {
  /** The path step id: "<type>/<slug>", guides add "/<chapters>". */
  id: string;
  /** The catalog entry the step points at. */
  ref: string;
  title: string;
  href: string;
  minutes: number;
  why: string;
  /** The step is done when all these items are done. */
  progress: { type: SyncType; items: string[] };
}

export interface CatalogEntry {
  /** "<kind>/<slug>". */
  id: string;
  kind: CatalogKind;
  title: string;
  /** Path on the site. */
  href: string;
  /** Simulators: the frame-ready page. */
  embedHref?: string;
  description?: string;
  minutes: number | null;
  level?: Level;
  topic?: string;
  objectives?: string[];
  /** "game" for /games entries; simulators and games share the "mark" kind. */
  format?: 'simulator' | 'game';
  progress?: CatalogProgress;
  /** Paths only. */
  stages?: { title: string; summary: string; steps: CatalogStep[] }[];
  /** Paths only: pages on the learning app the path sends readers to. */
  pro?: string[];
}

export interface Catalog {
  schema: number;
  generatedAt: string;
  /** Old id -> new id, for entry ids and synced item ids that were renamed. */
  aliases: Record<string, string>;
  items: CatalogEntry[];
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isSlug = (value: string) => value.length <= 80 && SLUG.test(value);
const isPair = (value: string) => {
  if (value.length > 140) return false;
  const parts = value.split('/');
  return parts.length === 2 && parts.every(isSlug);
};
const TOPIC_ID = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/;
const ROADMAPS = ['main', 'junior', 'devsecops'];
const MARK_KINDS = ['post', 'quiz', 'flashcards', 'simulator', 'challenge'];

/**
 * Whether the learning app accepts this item id (src/lib/sync/items.ts there):
 * an item it refuses is never synced, so the catalog must not promise it.
 */
export function isSyncableId(type: SyncType, id: string): boolean {
  switch (type) {
    case 'roadmap': {
      const at = id.indexOf(':');
      const topic = id.slice(at + 1);
      return (
        id.length <= 140 &&
        ROADMAPS.includes(id.slice(0, at)) &&
        topic.length <= 120 &&
        TOPIC_ID.test(topic)
      );
    }
    case 'interview':
    case 'sim':
    case 'quiz':
      return isSlug(id);
    case 'mark':
      return isPair(id) && MARK_KINDS.includes(id.slice(0, id.indexOf('/')));
    default:
      return isPair(id);
  }
}

const LEVELS: readonly string[] = ['beginner', 'intermediate', 'advanced'];
const asLevel = (value: string | undefined): Level | undefined => {
  const level = value?.toLowerCase() === 'starter' ? 'beginner' : value?.toLowerCase();
  return level && LEVELS.includes(level) ? (level as Level) : undefined;
};

// "none" until paths() has run and marks the ones a path step uses.
const mark = (kind: CatalogKind, slug: string): CatalogProgress => ({
  type: 'mark',
  items: [{ id: `${kind}/${slug}` }],
  tracked: 'none',
});

/** A quiz or simulator: the path step's mark, and the result its page saves. */
const finishable = (kind: CatalogKind, slug: string, result: CatalogResult): CatalogProgress => ({
  ...mark(kind, slug),
  tracked: 'page',
  result,
});

const GAMES_DIR = path.join(process.cwd(), 'components', 'games');

/**
 * Game id -> the result its page saves: the quiz it shows (QUIZ_GAMES), or
 * the game itself when its component ends on the SimComplete card, which
 * saves the finish. Other games save nothing.
 */
function gameResults(): Map<string, CatalogResult> {
  const registry = fs.readFileSync(path.join(GAMES_DIR, 'game-component-registry.ts'), 'utf-8');
  const files = new Map(
    [...registry.matchAll(/^import (\w+) from '@\/components\/games\/([\w-]+)';$/gm)].map(
      ([, name, file]) => [name!, file!]
    )
  );
  const results = new Map<string, CatalogResult>();
  for (const [, id, name] of registry.matchAll(/^\s+'([a-z0-9-]+)': (\w+),$/gm)) {
    const quiz = QUIZ_GAMES[id!];
    const file = files.get(name!);
    if (quiz) results.set(id!, { type: 'quiz', id: quiz });
    else if (
      file &&
      /<SimComplete\b/.test(fs.readFileSync(path.join(GAMES_DIR, `${file}.tsx`), 'utf-8'))
    )
      results.set(id!, { type: 'sim', id: id! });
  }
  return results;
}

const parts = (type: SyncType, list: { id: string; title: string }[]): CatalogProgress => ({
  type,
  items: list.map(({ id, title }) => ({ id, title })),
  tracked: 'page',
});

const syncTypeOf: Record<StepTrack['kind'], ContentType> = {
  guide: 'guide',
  exercise: 'exercise',
  checklist: 'checklist',
  interview: 'interview',
  manual: 'mark',
};

/** The items sync reads after the step's "done" button writes its key. */
export function stepProgress(track: StepTrack): CatalogStep['progress'] {
  const type = syncTypeOf[track.kind];
  const adapter = ADAPTERS[type];
  const owner = adapter.owner(track.key);
  const read = owner ? adapter.read(owner, withStepDone(track, null, true, 0)) : {};
  return { type, items: Object.keys(read) };
}

async function roadmaps(): Promise<CatalogEntry[]> {
  const topicsOf = {
    // The ongoing stage on /roadmap has no progress.
    main: roadmapStages.filter((s) => !s.ongoing).flatMap((s) => s.topics),
    junior: juniorStages.flatMap((s) => s.topics),
    devsecops: devsecopsStages.flatMap((s) => s.topics),
  };
  return roadmapCatalog.map((roadmap) => ({
    id: `roadmap/${roadmap.id}`,
    kind: 'roadmap',
    title: roadmap.title,
    href: roadmap.href,
    description: roadmap.description,
    minutes: null,
    level: asLevel(roadmap.level),
    progress: parts(
      'roadmap',
      topicsOf[roadmap.id].map((t) => ({ id: `${roadmap.id}:${t.id}`, title: t.name }))
    ),
  }));
}

async function guides(): Promise<CatalogEntry[]> {
  return (await getAllGuides()).map((guide) => ({
    id: `guide/${guide.slug}`,
    kind: 'guide',
    title: guide.title,
    href: `/guides/${guide.slug}`,
    description: guide.description,
    minutes: guide.parts.reduce((sum, p) => sum + partReadingMinutes(p.content), 0),
    topic: guide.category?.name,
    progress: parts(
      'guide',
      guide.parts.map((p) => ({ id: `${guide.slug}/${p.slug}`, title: p.title }))
    ),
  }));
}

async function exercises(): Promise<CatalogEntry[]> {
  return (await getAllExercises()).map((exercise) => ({
    id: `exercise/${exercise.id}`,
    kind: 'exercise',
    title: exercise.title,
    href: `/exercises/${exercise.id}`,
    description: exercise.description,
    minutes: parseMinutes(exercise.estimatedTime),
    level: asLevel(exercise.difficulty),
    topic: exercise.category?.name,
    objectives: exercise.learningObjectives,
    progress: parts(
      'exercise',
      exercise.steps.map((s) => ({ id: `${exercise.id}/${s.id}`, title: s.title }))
    ),
  }));
}

async function checklists(): Promise<CatalogEntry[]> {
  // The page keys progress by the checklist id (lib/checklist-utils.ts).
  return (await getAllChecklists()).map((checklist) => ({
    id: `checklist/${checklist.slug}`,
    kind: 'checklist',
    title: checklist.title,
    href: `/checklists/${checklist.slug}`,
    description: checklist.description,
    minutes: parseMinutes(checklist.estimatedTime),
    level: asLevel(checklist.difficulty),
    topic: checklist.category,
    progress: parts(
      'checklist',
      checklist.items.map((i) => ({ id: `${checklist.id}/${i.id}`, title: i.title }))
    ),
  }));
}

function interviewTopics(): CatalogEntry[] {
  const byTopic = new Map<string, typeof interviewQuestions>();
  for (const question of interviewQuestions) {
    const list = byTopic.get(question.category) ?? [];
    list.push(question);
    byTopic.set(question.category, list);
  }
  return [...byTopic].map(([category, questions]) => ({
    id: `interview-topic/${tagToSlug(category)}`,
    kind: 'interview-topic',
    title: `${category} Interview Questions`,
    href: getInterviewTopicHref(category),
    minutes: null,
    topic: category,
    // The page keys progress by the question id (question-practice.tsx).
    progress: parts(
      'interview',
      questions.map((q) => ({ id: q.id, title: q.title }))
    ),
  }));
}

async function quizzes(): Promise<CatalogEntry[]> {
  return (await getAllQuizzes()).map((quiz) => ({
    id: `quiz/${quiz.id}`,
    kind: 'quiz',
    title: quiz.title,
    href: `/quizzes/${quiz.id}`,
    description: quiz.description,
    minutes: parseMinutes(quiz.metadata?.estimatedTime),
    topic: quiz.category,
    progress: finishable('quiz', quiz.id, { type: 'quiz', id: quiz.id }),
  }));
}

async function flashcards(): Promise<CatalogEntry[]> {
  return (await getFlashCardSetsWithCards()).map((set) => ({
    id: `flashcards/${set.id}`,
    kind: 'flashcards',
    title: set.title,
    href: `/flashcards/${set.id}`,
    description: set.description,
    minutes: parseMinutes(set.estimatedTime),
    level: asLevel(set.difficulty),
    topic: set.category,
    progress: mark('flashcards', set.id),
  }));
}

async function simulators(): Promise<CatalogEntry[]> {
  const results = gameResults();
  return (await getActiveGames()).map((game) => {
    const result = results.get(game.id);
    const explainer = getSimulatorExplainer(game.id);
    const own = game.href === `/games/${game.id}`;
    return {
      id: `simulator/${game.id}`,
      kind: 'simulator',
      title: game.title,
      href: game.href,
      ...(own ? { embedHref: `/games/${game.id}/embed` } : {}),
      description: game.description,
      minutes: null,
      level: asLevel(explainer?.level),
      topic: game.category,
      objectives: explainer?.teaches,
      format: game.type,
      progress: result ? finishable('simulator', game.id, result) : mark('simulator', game.id),
    };
  });
}

async function challenges(): Promise<CatalogEntry[]> {
  return (await getAllChallenges()).map((challenge) => ({
    id: `challenge/${challenge.slug}`,
    kind: 'challenge',
    title: challenge.title,
    href: `/challenges/${challenge.slug}`,
    description: challenge.summary,
    minutes: challenge.minutes,
    level: asLevel(challenge.difficulty),
    topic: challenge.topic,
    objectives: challenge.task,
    progress: mark('challenge', challenge.slug),
  }));
}

/** Learning paths, plus the posts their steps use (posts are not listed otherwise). */
async function paths(): Promise<CatalogEntry[]> {
  const entries: CatalogEntry[] = [];
  const posts = new Map<string, CatalogEntry>();
  for (const learningPath of await getAllLearningPaths()) {
    for (const step of learningPath.stages.flatMap((stage) => stage.steps)) {
      const slug = step.id.slice('post/'.length);
      if (step.type !== 'post' || posts.has(slug)) continue;
      const post = await getPostBySlug(slug);
      posts.set(slug, {
        id: `post/${slug}`,
        kind: 'post',
        title: post?.title ?? step.title,
        href: step.href,
        minutes: step.minutes,
        progress: mark('post', slug),
      });
    }
    entries.push({
      id: `path/${learningPath.slug}`,
      kind: 'path',
      title: learningPath.title,
      href: `/learning-paths/${learningPath.slug}`,
      description: learningPath.description,
      minutes: learningPath.totals.minutes,
      level: learningPath.level,
      objectives: learningPath.outcomes,
      stages: learningPath.stages.map((stage) => ({
        title: stage.title,
        summary: stage.summary,
        steps: stage.steps.map((step) => {
          const slug = step.id.split('/')[1]!;
          const ref =
            step.type === 'interview'
              ? `interview-topic/${step.href.split('/').pop()!.split('#')[0]}`
              : `${step.type}/${slug}`;
          return {
            id: step.id,
            ref,
            title: step.title,
            href: step.href,
            minutes: step.minutes,
            why: step.why,
            progress: stepProgress(step.track),
          };
        }),
      })),
      pro: learningPath.pro.map((link) => link.path),
    });
  }
  return [...entries, ...posts.values()];
}

const ALIASES_FILE = path.join(process.cwd(), 'content', 'catalog-aliases.json');

/** Old id -> new id, or null for an id removed on purpose. */
export function readAliases(): Record<string, string | null> {
  const raw = JSON.parse(fs.readFileSync(ALIASES_FILE, 'utf-8')) as {
    aliases: Record<string, string | null>;
  };
  return raw.aliases;
}

export async function buildCatalog(now = new Date()): Promise<Catalog> {
  const groups = await Promise.all([
    roadmaps(),
    paths(),
    guides(),
    exercises(),
    checklists(),
    interviewTopics(),
    quizzes(),
    flashcards(),
    simulators(),
    challenges(),
  ]);
  const order = (id: string) => CATALOG_KINDS.indexOf(id.split('/')[0] as CatalogKind);
  const items = groups.flat().sort((a, b) => order(a.id) - order(b.id) || a.id.localeCompare(b.id));
  const onPaths = new Set(
    items
      .flatMap((item) => item.stages ?? [])
      .flatMap((stage) => stage.steps)
      .flatMap((step) => (step.progress.type === 'mark' ? step.progress.items : []))
  );
  for (const item of items) {
    const progress = item.progress;
    if (
      progress?.type === 'mark' &&
      progress.tracked === 'none' &&
      onPaths.has(progress.items[0]!.id)
    ) {
      progress.tracked = 'path';
    }
  }
  const aliases = Object.fromEntries(
    Object.entries(readAliases()).filter((entry): entry is [string, string] => !!entry[1])
  );
  return { schema: CATALOG_SCHEMA, generatedAt: now.toISOString(), aliases, items };
}

/** Every id the catalog promises to keep: entry ids and "<sync type>|<item id>" pairs, results included. */
export function catalogIds(catalog: Catalog): string[] {
  const ids = new Set<string>();
  for (const entry of catalog.items) {
    ids.add(entry.id);
    for (const item of entry.progress?.items ?? []) ids.add(`${entry.progress!.type}|${item.id}`);
    const result = entry.progress?.result;
    if (result) ids.add(`${result.type}|${result.id}`);
  }
  return [...ids].sort();
}
