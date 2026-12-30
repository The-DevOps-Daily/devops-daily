import fs from 'fs';
import path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  getAllLearningPaths,
  getPathPlacements,
  parseMinutes,
  PRO_LINKS,
} from '@/lib/learning-paths';
import {
  doneItems,
  exerciseKey,
  guideKey,
  MANUAL_KEY,
  QUIZ_KEY,
  QUIZ_PASS_PERCENT,
  quizBestLabel,
  resultDone,
  SIM_KEY,
  stepProgress,
  withStepDone,
} from '@/lib/learning-path-progress';
import { ADAPTERS } from '@/lib/pro-sync/content';
import type { StepTrack } from '@/lib/learning-path-types';
import { freeRealLab, pathCta } from '@/lib/pro/path-cta';
import { parsePricing } from '@/lib/pro/pricing';
import savedPricing from '@/lib/pro/pricing.json';

const dir = path.join(process.cwd(), 'content', 'learning-paths');
const files = fs.readdirSync(dir).filter((file) => file.endsWith('.json'));

describe('learning path content', () => {
  // The first load reads every post, guide and quiz; slow machines need longer than 5 s.
  beforeAll(() => getAllLearningPaths(), 60_000);

  it('has the paths', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  // getAllLearningPaths resolves every step against the content loaders and
  // throws on a slug, guide chapter, simulator or Pro link that does not exist.
  it('resolves every step to a real page', async () => {
    const paths = await getAllLearningPaths();
    // "learning-paths" is the hub's cover key in generate-content-og.ts.
    expect(paths.map((p) => p.slug)).not.toContain('learning-paths');
    expect(paths.map((p) => p.slug).sort()).toEqual(
      files.map((file) => file.replace(/\.json$/, '')).sort()
    );
    for (const learningPath of paths) {
      for (const step of learningPath.stages.flatMap((stage) => stage.steps)) {
        expect(step.href, step.id).toMatch(/^\/[a-z0-9-/#]+$/);
        expect(step.minutes, step.id).toBeGreaterThan(0);
        expect(step.title, step.id).not.toBe('');
        if (step.track.kind === 'manual') {
          expect(ADAPTERS.mark.ownerOf(step.track.items[0]), step.id).toBe('all');
        }
        // Finishing the quiz or simulator on its page ticks the step too.
        const slug = step.id.split('/')[1];
        const result = step.track.kind === 'manual' ? step.track.result : undefined;
        if (step.type === 'quiz') {
          expect(result, step.id).toEqual({ kind: 'quiz', key: QUIZ_KEY, id: slug });
        } else if (step.type === 'simulator') {
          const quizGame = slug === 'git-quiz';
          expect(result, step.id).toEqual(
            quizGame
              ? { kind: 'quiz', key: QUIZ_KEY, id: 'git-quiz' }
              : { kind: 'sim', key: SIM_KEY, id: slug }
          );
        } else {
          expect(result, step.id).toBeUndefined();
        }
      }
    }
  });

  it('fits search results and cards', async () => {
    for (const learningPath of await getAllLearningPaths()) {
      expect(learningPath.description.length, learningPath.slug).toBeLessThanOrEqual(155);
      expect(learningPath.seoTitle.length, learningPath.slug).toBeLessThanOrEqual(70);
      expect(learningPath.outcomes.length, learningPath.slug).toBeGreaterThanOrEqual(3);
      expect(learningPath.totals.steps, learningPath.slug).toBeGreaterThanOrEqual(10);
    }
  });

  it('keeps to the house style', () => {
    for (const file of files) {
      const text = fs.readFileSync(path.join(dir, file), 'utf-8');
      expect(text, file).not.toMatch(/—/);
      expect(text, file).not.toMatch(/\b(practitioner|delve|seamless|leverage|unlock|journey)/i);
    }
  });

  it('links Pro pages from the known list only', () => {
    for (const link of Object.values(PRO_LINKS)) {
      expect(link.path).toMatch(/^\/(labs|paths)\/[a-z0-9-/]+$/);
    }
  });

  it('places a page in its path, with the next step', async () => {
    const [placement] = await getPathPlacements('quiz', 'docker-quiz');
    expect(placement.path.slug).toBe('docker');
    expect(placement.next).toBeDefined();
    const chapter = await getPathPlacements(
      'guide',
      'introduction-to-docker',
      '05-building-custom-docker-images'
    );
    expect(chapter[0]?.step.track.items).toContain('05-building-custom-docker-images');
    expect(await getPathPlacements('post', 'no-such-post')).toEqual([]);
  });
});

describe('parseMinutes', () => {
  it('reads the time formats content uses', () => {
    expect(parseMinutes('8 min read')).toBe(8);
    expect(parseMinutes('60-90 minutes')).toBe(60);
    expect(parseMinutes('2-3 hours')).toBe(120);
    expect(parseMinutes('1-2 hours')).toBe(60);
    expect(parseMinutes('15 min')).toBe(15);
    expect(parseMinutes('soon')).toBeNull();
  });
});

describe('learning path progress', () => {
  const guide: StepTrack = { kind: 'guide', key: guideKey('x'), items: ['01-a', '02-b'] };
  const exercise: StepTrack = { kind: 'exercise', key: exerciseKey('x'), items: ['s1', 's2'] };
  const checklist: StepTrack = { kind: 'checklist', key: 'checklist_progress_x', items: ['i1'] };
  const interview: StepTrack = { kind: 'interview', key: 'interview_progress_all', items: ['q'] };
  const manual: StepTrack = { kind: 'manual', key: 'learning-paths-done', items: ['post/p'] };

  it('marks and clears every item, keeping what the page saved', () => {
    expect(withStepDone(guide, ['09-z'], true)).toEqual(['09-z', '01-a', '02-b']);
    expect(withStepDone(guide, ['09-z', '01-a'], false)).toEqual(['09-z']);
    expect(withStepDone(exercise, { completedSteps: ['s0'], currentStep: 3 }, true)).toEqual({
      completedSteps: ['s0', 's1', 's2'],
      currentStep: 3,
      isStarted: true,
    });
    expect(withStepDone(checklist, { other: true }, true)).toEqual({ other: true, i1: true });
    expect(withStepDone(manual, null, true)).toEqual(['post/p']);
  });

  it('counts only confident interview answers as done', () => {
    expect(doneItems(interview, { q: { reviewed: true, confident: false } })).toEqual([]);
    expect(doneItems(interview, withStepDone(interview, {}, true))).toEqual(['q']);
  });

  it('counts a quiz or simulator step done once its page saved a result', () => {
    const quiz = { kind: 'quiz' as const, key: QUIZ_KEY, id: 'q' };
    const sim = { kind: 'sim' as const, key: SIM_KEY, id: 's' };
    expect(resultDone(quiz, { q: 70 })).toBe(true);
    expect(resultDone(quiz, { q: 100 })).toBe(true);
    for (const value of [null, {}, { q: 101 }, { q: '80' }, { q: -1 }, { other: 50 }, ['q']]) {
      expect(resultDone(quiz, value), JSON.stringify(value)).toBe(false);
    }
    expect(resultDone(sim, ['x', 's'])).toBe(true);
    for (const value of [null, [], ['t'], { s: true }, 's']) {
      expect(resultDone(sim, value), JSON.stringify(value)).toBe(false);
    }
    expect(ADAPTERS.quiz.owner(QUIZ_KEY)).toBe('all');
    expect(ADAPTERS.sim.owner(SIM_KEY)).toBe('all');
  });

  it('ticks a quiz step only at a best score of 70% or more, and keeps its best score', () => {
    expect(QUIZ_PASS_PERCENT).toBe(70);
    const quiz = { kind: 'quiz' as const, key: QUIZ_KEY, id: 'q' };
    for (const score of [0, 50, 69])
      expect(resultDone(quiz, { q: score }), String(score)).toBe(false);
    const step: StepTrack = { kind: 'manual', key: MANUAL_KEY, items: ['quiz/q'], result: quiz };
    const read = (marks: unknown, scores: unknown) => (key: string) =>
      key === MANUAL_KEY ? marks : key === QUIZ_KEY ? scores : null;
    expect(stepProgress(step, read([], { q: 55 }))).toEqual({
      done: 0,
      total: 1,
      complete: false,
      finished: false,
      best: 55,
    });
    expect(stepProgress(step, read([], { q: 90 }))).toEqual({
      done: 1,
      total: 1,
      complete: true,
      finished: true,
      best: 90,
    });
    // Marked done on the path before: it stays done.
    expect(stepProgress(step, read(['quiz/q'], { q: 40 }))).toMatchObject({
      complete: true,
      finished: false,
      best: 40,
    });
    expect(stepProgress(step, read([], null)).best).toBeNull();
    const sim: StepTrack = {
      kind: 'manual',
      key: MANUAL_KEY,
      items: ['simulator/s'],
      result: { kind: 'sim', key: SIM_KEY, id: 's' },
    };
    expect(stepProgress(sim, (key) => (key === SIM_KEY ? ['s'] : null))).toMatchObject({
      complete: true,
      best: null,
    });
    expect(quizBestLabel(55)).toBe('Best 55% (pass 70%)');
  });

  // The keys must be the ones progress sync watches, or path ticks never reach the account.
  it('writes the keys Pro progress sync reads', () => {
    expect(ADAPTERS.guide.owner(guide.key)).toBe('x');
    expect(ADAPTERS.exercise.owner(exercise.key)).toBe('x');
    expect(ADAPTERS.checklist.owner(checklist.key)).toBe('x');
    expect(ADAPTERS.interview.owner(interview.key)).toBe('all');
    expect(ADAPTERS.mark.owner(manual.key)).toBe('all');
    for (const type of ['guide', 'exercise', 'checklist', 'interview'] as const) {
      expect(ADAPTERS[type].owner(manual.key)).toBeNull();
    }
    const synced = ADAPTERS.exercise.read('x', withStepDone(exercise, null, true));
    expect(Object.keys(synced).sort()).toEqual(['x/s1', 'x/s2']);
    expect(Object.keys(ADAPTERS.mark.read('all', withStepDone(manual, null, true)))).toEqual([
      'post/p',
    ]);
  });
});

describe('the labs card wording', () => {
  it('follows the free plan the learning app reports, unless set by hand', () => {
    const pricing = parsePricing(savedPricing)!;
    const withFreeLab = structuredClone(pricing);
    withFreeLab.plans.free.features.push(
      '1 free lab session: 20 minutes on a real machine, after you verify your email'
    );
    expect(freeRealLab('auto', withFreeLab)).toBe(true);
    expect(freeRealLab(true, pricing)).toBe(true);
    expect(freeRealLab(false, withFreeLab)).toBe(false);
    expect(freeRealLab('auto', null)).toBe(false);
  });

  it('promises a real machine to free accounts only while LABS_FREE is on', () => {
    expect(pathCta(false).body).not.toMatch(/real machine after/);
    expect(pathCta(false).badges.real).toBe('Pro');
    expect(pathCta(true).body).toMatch(/one 20-minute session on a real machine/);
    for (const on of [true, false]) expect(pathCta(on).body).not.toMatch(/\u2014/);
  });
});
