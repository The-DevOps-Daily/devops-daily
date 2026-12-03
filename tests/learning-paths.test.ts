import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  getAllLearningPaths,
  getPathPlacements,
  parseMinutes,
  PRO_LINKS,
} from '@/lib/learning-paths';
import { doneItems, exerciseKey, guideKey, withStepDone } from '@/lib/learning-path-progress';
import { ADAPTERS } from '@/lib/pro-sync/content';
import type { StepTrack } from '@/lib/learning-path-types';

const dir = path.join(process.cwd(), 'content', 'learning-paths');
const files = fs.readdirSync(dir).filter((file) => file.endsWith('.json'));

describe('learning path content', () => {
  it('has the paths', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  // getAllLearningPaths resolves every step against the content loaders and
  // throws on a slug, guide chapter, simulator or Pro link that does not exist.
  it('resolves every step to a real page', async () => {
    const paths = await getAllLearningPaths();
    expect(paths.map((p) => p.slug).sort()).toEqual(
      files.map((file) => file.replace(/\.json$/, '')).sort()
    );
    for (const learningPath of paths) {
      for (const step of learningPath.stages.flatMap((stage) => stage.steps)) {
        expect(step.href, step.id).toMatch(/^\/[a-z0-9-/#]+$/);
        expect(step.minutes, step.id).toBeGreaterThan(0);
        expect(step.title, step.id).not.toBe('');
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

  // The page keys must be the ones Pro sync watches, or path ticks never reach the account.
  it('writes the keys Pro progress sync reads', () => {
    expect(ADAPTERS.guide.owner(guide.key)).toBe('x');
    expect(ADAPTERS.exercise.owner(exercise.key)).toBe('x');
    expect(ADAPTERS.checklist.owner(checklist.key)).toBe('x');
    expect(ADAPTERS.interview.owner(interview.key)).toBe('all');
    for (const type of ['guide', 'exercise', 'checklist', 'interview'] as const) {
      expect(ADAPTERS[type].owner(manual.key)).toBeNull();
    }
    const synced = ADAPTERS.exercise.read('x', withStepDone(exercise, null, true));
    expect(Object.keys(synced).sort()).toEqual(['x/s1', 'x/s2']);
  });
});
