// Learning paths: ordered tracks through content the site already has.
// Each path is content/learning-paths/<slug>.json; every step names a real
// slug and is resolved here against the content loaders, so a renamed or
// deleted page fails the build (and tests/learning-paths.test.ts) instead of
// shipping a dead link. The Pro labs a path points to are named by key from
// PRO_LINKS, for the same reason.

import fs from 'fs/promises';
import path from 'path';
import { getPostBySlug } from './posts';
import { getGuideBySlug, partReadingMinutes } from './guides';
import { getExerciseById } from './exercises';
import { getQuizById } from './quiz-loader';
import { getFlashCardSet } from './flashcard-loader';
import { getChecklistBySlug } from './checklists';
import { getChallengeBySlug } from './challenges';
import { getGameById } from './games';
import { getQuestionBySlug } from '../content/interview-questions';
import { getInterviewQuestionHref, INTERVIEW_PROGRESS_KEY } from './interview-utils';
import { checklistProgressKey } from './checklist-utils';
import {
  MANUAL_KEY,
  QUIZ_GAMES,
  QUIZ_KEY,
  SIM_KEY,
  guideKey,
  exerciseKey,
} from './learning-path-progress';
import {
  LEVELS,
  STEP_TYPES,
  type LearningPath,
  type PathLevel,
  type PathStage,
  type PathStep,
  type ProLink,
  type StepType,
} from './learning-path-types';

const DIR = path.join(process.cwd(), 'content', 'learning-paths');

/**
 * Pages on learning.devops-daily.com a path may send readers to. "free": the
 * guided labs, open to any account. "real": a real machine, Pro (or the one
 * free session when LABS_FREE is on). "preview": exam prep with a free preview.
 */
export const PRO_LINKS: Record<string, ProLink> = {
  'linux-terminal': {
    title: 'Guided Linux lab',
    description: 'Files, permissions, processes, pipes and redirection, with every step checked.',
    path: '/labs/linux-terminal',
    access: 'free',
  },
  'linux-real': {
    title: 'Linux on a real machine',
    description: 'The same lessons on a real Linux box that starts just for you.',
    path: '/labs/linux-terminal/real',
    access: 'real',
  },
  'docker-terminal': {
    title: 'Guided Docker lab',
    description: 'Run containers, debug services, build images and manage Compose stacks.',
    path: '/labs/docker-terminal',
    access: 'free',
  },
  'kubernetes-terminal': {
    title: 'Guided Kubernetes lab',
    description: 'Create workloads, expose Services, roll out changes and debug Pods with kubectl.',
    path: '/labs/kubernetes-terminal',
    access: 'free',
  },
  'kubernetes-rbac': {
    title: 'Kubernetes RBAC lab',
    description: 'Grant the least access a workload needs, then prove it step by step.',
    path: '/labs/kubernetes-rbac',
    access: 'free',
  },
  'break-fix': {
    title: 'Break-fix missions',
    description:
      'Fix a full disk, a service that will not start, a taken port and a crash-looping Pod.',
    path: '/labs/break-fix',
    access: 'free',
  },
  'terraform-terminal': {
    title: 'Guided Terraform lab',
    description: 'init, plan, apply and state, with your progress saved between sessions.',
    path: '/labs/terraform-terminal',
    access: 'free',
  },
  'terraform-real': {
    title: 'Terraform on a real machine',
    description: 'Real terraform commands against a disposable environment.',
    path: '/labs/terraform-terminal/real',
    access: 'real',
  },
  'promql-playground': {
    title: 'Guided PromQL lab',
    description: 'Write the queries behind real dashboards and alerts, checked as you go.',
    path: '/labs/promql-playground',
    access: 'free',
  },
  'promql-real': {
    title: 'PromQL on a real Prometheus',
    description: 'The same queries against a real Prometheus that starts just for you.',
    path: '/labs/promql-playground/real',
    access: 'real',
  },
  'git-concepts': {
    title: 'Guided Git lab',
    description: 'Stage, commit, branch, merge, fetch and rebase, with every step checked.',
    path: '/labs/git-concepts',
    access: 'free',
  },
  'git-real': {
    title: 'Git on a real repository',
    description: 'The same lessons with real git, a real repository and a real remote.',
    path: '/labs/git-concepts/real',
    access: 'real',
  },
  'git-merge-conflicts': {
    title: 'Merge conflict lab',
    description:
      'Read conflict markers, resolve by editing, and take a whole side when that is right.',
    path: '/labs/git-merge-conflicts',
    access: 'free',
  },
  'path-cka': {
    title: 'CKA exam prep',
    description:
      'The Certified Kubernetes Administrator domains, with quizzes and mock interviews.',
    path: '/paths/cka',
    access: 'preview',
  },
  'path-ckad': {
    title: 'CKAD exam prep',
    description: 'The Kubernetes application developer exam, domain by domain.',
    path: '/paths/ckad',
    access: 'preview',
  },
  'path-cks': {
    title: 'CKS exam prep',
    description: 'The Kubernetes security specialist exam, domain by domain.',
    path: '/paths/cks',
    access: 'preview',
  },
  'path-terraform-associate': {
    title: 'Terraform Associate exam prep',
    description: 'The HashiCorp exam domains, with practice that adapts to your gaps.',
    path: '/paths/terraform-associate',
    access: 'preview',
  },
  'path-aws-saa': {
    title: 'AWS Solutions Architect Associate prep',
    description: 'Secure, resilient, fast and cost-aware designs for the SAA-C03 exam.',
    path: '/paths/aws-solutions-architect-associate',
    access: 'preview',
  },
  'path-aws-devops-pro': {
    title: 'AWS DevOps Engineer Professional prep',
    description: 'SDLC automation, IaC, monitoring and incident response for the DOP-C02 exam.',
    path: '/paths/aws-devops-engineer-professional',
    access: 'preview',
  },
};

interface RawStep {
  type: StepType;
  slug: string;
  parts?: string[];
  title?: string;
  minutes?: number;
  why: string;
}

interface RawPath {
  slug: string;
  title: string;
  shortTitle: string;
  seoTitle: string;
  description: string;
  level: PathLevel;
  order: number;
  outcomes: string[];
  prerequisites?: string[];
  updatedAt: string;
  next?: string;
  stages: { title: string; summary: string; steps: RawStep[] }[];
  pro: string[];
}

/** "60-90 minutes" -> 60, "2-3 hours" -> 120, "8 min read" -> 8. */
export function parseMinutes(text: string | undefined): number | null {
  const match =
    /(\d+(?:\.\d+)?)(?:\s*-\s*\d+(?:\.\d+)?)?\s*(h|hours?|hrs?|m|min|mins|minutes?)\b/i.exec(
      text ?? ''
    );
  if (!match) return null;
  const value = Number(match[1]);
  return Math.round(match[2].toLowerCase().startsWith('h') ? value * 60 : value);
}

function fail(pathSlug: string, step: RawStep, reason: string): never {
  throw new Error(`Learning path "${pathSlug}": ${step.type}/${step.slug} ${reason}`);
}

const manual = (type: StepType, slug: string) => ({
  kind: 'manual' as const,
  key: MANUAL_KEY,
  items: [`${type}/${slug}`],
});

/** A quiz or simulator step: the "done" mark, or the result its page saves when finished. */
function finishable(type: 'quiz' | 'simulator', slug: string) {
  const quiz = type === 'quiz' ? slug : QUIZ_GAMES[slug];
  return {
    ...manual(type, slug),
    result: quiz
      ? { kind: 'quiz' as const, key: QUIZ_KEY, id: quiz }
      : { kind: 'sim' as const, key: SIM_KEY, id: slug },
  };
}

async function resolveStep(pathSlug: string, step: RawStep): Promise<PathStep> {
  const { type, slug } = step;
  const base = { why: step.why, type };

  switch (type) {
    case 'guide': {
      const guide = await getGuideBySlug(slug);
      if (!guide) fail(pathSlug, step, 'is not a guide');
      const wanted = step.parts ?? guide.parts.map((p) => p.slug);
      const parts = wanted.map(
        (s) => guide.parts.find((p) => p.slug === s) ?? fail(pathSlug, step, `has no chapter ${s}`)
      );
      if (parts.length > 1 && !step.title)
        fail(pathSlug, step, 'needs a title for several chapters');
      const first = parts[0];
      return {
        ...base,
        id: `guide/${slug}/${wanted.join('+')}`,
        label: parts.length === 1 ? 'Guide chapter' : 'Guide chapters',
        title: step.title ?? first.title,
        href: `/guides/${slug}/${first.slug}`,
        minutes: step.minutes ?? parts.reduce((sum, p) => sum + partReadingMinutes(p.content), 0),
        track: { kind: 'guide', key: guideKey(slug), items: wanted },
      };
    }
    case 'post': {
      const post = await getPostBySlug(slug);
      if (!post) fail(pathSlug, step, 'is not a post');
      return {
        ...base,
        id: `post/${slug}`,
        label: 'Article',
        title: step.title ?? post.title,
        href: `/posts/${slug}`,
        minutes:
          step.minutes ??
          parseMinutes(post.readingTime) ??
          Math.ceil(post.content.split(/\s+/).length / 200),
        track: manual(type, slug),
      };
    }
    case 'exercise': {
      const exercise = await getExerciseById(slug);
      if (!exercise) fail(pathSlug, step, 'is not an exercise');
      return {
        ...base,
        id: `exercise/${slug}`,
        label: 'Exercise',
        title: step.title ?? exercise.title,
        href: `/exercises/${slug}`,
        minutes: step.minutes ?? parseMinutes(exercise.estimatedTime) ?? 60,
        track: { kind: 'exercise', key: exerciseKey(slug), items: exercise.steps.map((s) => s.id) },
      };
    }
    case 'quiz': {
      const quiz = await getQuizById(slug);
      if (!quiz) fail(pathSlug, step, 'is not a quiz');
      return {
        ...base,
        id: `quiz/${slug}`,
        label: 'Quiz',
        title: step.title ?? quiz.title,
        href: `/quizzes/${slug}`,
        minutes: step.minutes ?? parseMinutes(quiz.metadata?.estimatedTime) ?? 20,
        track: finishable('quiz', slug),
      };
    }
    case 'flashcards': {
      const set = await getFlashCardSet(slug);
      if (!set) fail(pathSlug, step, 'is not a flashcard deck');
      return {
        ...base,
        id: `flashcards/${slug}`,
        label: 'Flashcards',
        title: step.title ?? set.title,
        href: `/flashcards/${slug}`,
        minutes: step.minutes ?? parseMinutes(set.estimatedTime) ?? 15,
        track: manual(type, slug),
      };
    }
    case 'checklist': {
      const checklist = await getChecklistBySlug(slug);
      if (!checklist) fail(pathSlug, step, 'is not a checklist');
      return {
        ...base,
        id: `checklist/${slug}`,
        label: 'Checklist',
        title: step.title ?? checklist.title,
        href: `/checklists/${slug}`,
        minutes: step.minutes ?? parseMinutes(checklist.estimatedTime) ?? 45,
        track: {
          kind: 'checklist',
          key: checklistProgressKey(checklist.id),
          items: checklist.items.map((item) => item.id),
        },
      };
    }
    case 'challenge': {
      const challenge = await getChallengeBySlug(slug);
      if (!challenge) fail(pathSlug, step, 'is not a challenge');
      return {
        ...base,
        id: `challenge/${slug}`,
        label: 'Challenge',
        title: step.title ?? challenge.title,
        href: `/challenges/${slug}`,
        minutes: step.minutes ?? challenge.minutes,
        track: manual(type, slug),
      };
    }
    case 'interview': {
      const question = getQuestionBySlug(slug);
      if (!question) fail(pathSlug, step, 'is not an interview question');
      return {
        ...base,
        id: `interview/${slug}`,
        label: 'Interview question',
        title: step.title ?? question.title,
        href: getInterviewQuestionHref(question),
        minutes: step.minutes ?? 5,
        track: { kind: 'interview', key: INTERVIEW_PROGRESS_KEY, items: [slug] },
      };
    }
    case 'simulator': {
      const game = await getGameById(slug);
      if (!game || game.isComingSoon) fail(pathSlug, step, 'is not a live simulator or game');
      if (!step.minutes)
        fail(pathSlug, step, 'needs minutes (simulators have no time of their own)');
      return {
        ...base,
        id: `simulator/${slug}`,
        label: game.type === 'game' ? 'Game' : 'Simulator',
        title: step.title ?? game.title,
        href: game.href,
        minutes: step.minutes,
        track: finishable('simulator', slug),
      };
    }
    default:
      throw new Error(`Learning path "${pathSlug}": unknown step type ${String(type)}`);
  }
}

function checkShape(raw: RawPath, file: string) {
  const problems: string[] = [];
  if (raw.slug !== file.replace(/\.json$/, '')) problems.push('slug must match the file name');
  if (!LEVELS.includes(raw.level)) problems.push(`unknown level ${raw.level}`);
  if (!raw.stages?.length) problems.push('has no stages');
  for (const key of raw.pro ?? []) if (!PRO_LINKS[key]) problems.push(`unknown Pro link ${key}`);
  for (const stage of raw.stages ?? []) {
    if (!stage.steps?.length) problems.push(`stage "${stage.title}" has no steps`);
    for (const step of stage.steps ?? []) {
      if (!STEP_TYPES.includes(step.type)) problems.push(`unknown step type ${step.type}`);
      if (!step.why?.trim()) problems.push(`${step.type}/${step.slug} has no "why"`);
    }
  }
  if (problems.length) throw new Error(`content/learning-paths/${file}: ${problems.join('; ')}`);
}

async function loadPath(raw: RawPath): Promise<Omit<LearningPath, 'next'>> {
  const stages: PathStage[] = [];
  for (const stage of raw.stages) {
    const steps = await Promise.all(stage.steps.map((step) => resolveStep(raw.slug, step)));
    stages.push({ title: stage.title, summary: stage.summary, steps });
  }
  const steps = stages.flatMap((stage) => stage.steps);
  const ids = new Set<string>();
  for (const step of steps) {
    if (ids.has(step.id)) throw new Error(`Learning path "${raw.slug}": ${step.id} appears twice`);
    ids.add(step.id);
  }
  const byType: Partial<Record<StepType, number>> = {};
  for (const step of steps) byType[step.type] = (byType[step.type] ?? 0) + 1;
  return {
    slug: raw.slug,
    title: raw.title,
    shortTitle: raw.shortTitle,
    seoTitle: raw.seoTitle,
    description: raw.description,
    level: raw.level,
    order: raw.order,
    outcomes: raw.outcomes,
    prerequisites: raw.prerequisites ?? [],
    updatedAt: raw.updatedAt,
    stages,
    pro: raw.pro.map((key) => PRO_LINKS[key]),
    totals: {
      steps: steps.length,
      minutes: steps.reduce((sum, step) => sum + step.minutes, 0),
      byType,
    },
  };
}

async function readAll(): Promise<LearningPath[]> {
  const files = (await fs.readdir(DIR)).filter((file) => file.endsWith('.json')).sort();
  const raws = await Promise.all(
    files.map(async (file) => {
      const raw = JSON.parse(await fs.readFile(path.join(DIR, file), 'utf-8')) as RawPath;
      checkShape(raw, file);
      return raw;
    })
  );
  const loaded = await Promise.all(raws.map(loadPath));
  const bySlug = new Map(loaded.map((p) => [p.slug, p]));
  return raws
    .map((raw, index): LearningPath => {
      const next = raw.next ? bySlug.get(raw.next) : undefined;
      if (raw.next && !next)
        throw new Error(`Learning path "${raw.slug}": next path ${raw.next} does not exist`);
      return {
        ...loaded[index],
        ...(next ? { next: { slug: next.slug, title: next.title } } : {}),
      };
    })
    .sort((a, b) => a.order - b.order);
}

let cache: Promise<LearningPath[]> | null = null;

export function getAllLearningPaths(): Promise<LearningPath[]> {
  cache ??= readAll().catch((error) => {
    cache = null;
    throw error;
  });
  return cache;
}

export async function getLearningPath(slug: string): Promise<LearningPath | undefined> {
  return (await getAllLearningPaths()).find((p) => p.slug === slug);
}

export interface PathPlacement {
  path: { slug: string; title: string; shortTitle: string };
  index: number;
  total: number;
  step: PathStep;
  next?: PathStep;
}

/**
 * Where a page sits in the paths, for the "Part of the X path" banner. A
 * guide chapter matches a step that covers it. Paths come in their order, so
 * the first is the one to show.
 */
export async function getPathPlacements(
  type: StepType,
  slug: string,
  part?: string
): Promise<PathPlacement[]> {
  const placements: PathPlacement[] = [];
  for (const learningPath of await getAllLearningPaths()) {
    const steps = learningPath.stages.flatMap((stage) => stage.steps);
    const index = steps.findIndex((step) => {
      if (step.type !== type) return false;
      if (type !== 'guide') return step.id === `${type}/${slug}`;
      if (!step.id.startsWith(`guide/${slug}/`)) return false;
      return part ? step.track.items.includes(part) : false;
    });
    if (index < 0) continue;
    placements.push({
      path: {
        slug: learningPath.slug,
        title: learningPath.title,
        shortTitle: learningPath.shortTitle,
      },
      index,
      total: steps.length,
      step: steps[index],
      ...(steps[index + 1] ? { next: steps[index + 1] } : {}),
    });
  }
  return placements;
}
