import fs from 'fs';
import path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildCatalog,
  catalogIds,
  CATALOG_KINDS,
  isSyncableId,
  readAliases,
  stepProgress,
  type Catalog,
} from '@/lib/catalog';
import { getAllLearningPaths } from '@/lib/learning-paths';
import { interviewQuestions } from '@/content/interview-questions';
import { ADAPTERS } from '@/lib/pro-sync/content';
import { splitItemId } from '@/lib/pro-sync/merge';

const IDS_FILE = path.join(process.cwd(), 'tests', 'fixtures', 'catalog-ids.json');
const saved: string[] = JSON.parse(fs.readFileSync(IDS_FILE, 'utf-8'));
const postExists = (slug: string) =>
  fs.existsSync(path.join(process.cwd(), 'content', 'posts', `${slug}.md`));

let catalog: Catalog;

describe('content catalog', () => {
  // Reads every guide, exercise, checklist, quiz and path; slow machines need time.
  beforeAll(async () => {
    catalog = await buildCatalog(new Date('2026-01-01T00:00:00Z'));
  }, 120_000);

  it('has one entry per id, each "<kind>/<slug>"', () => {
    const ids = catalog.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of catalog.items) {
      expect(CATALOG_KINDS, item.id).toContain(item.kind);
      expect(item.id, item.id).toMatch(new RegExp(`^${item.kind}/[a-z0-9]+(?:-[a-z0-9]+)*$`));
      expect(item.title.trim(), item.id).not.toBe('');
      expect(item.href, item.id).toMatch(/^\/[a-z0-9-/#]*$/);
      if (item.minutes !== null) expect(item.minutes, item.id).toBeGreaterThan(0);
    }
  });

  // An item the site's sync code or the learning app refuses is never saved,
  // so the catalog must list exactly the ids the pages write.
  it('lists only ids that progress sync accepts', () => {
    for (const item of catalog.items) {
      if (item.kind === 'path') continue;
      expect(item.progress?.items.length, item.id).toBeGreaterThan(0);
      const { type, items } = item.progress!;
      for (const { id } of items) {
        expect(isSyncableId(type, id), `${item.id}: ${type} ${id}`).toBe(true);
        const siteAccepts =
          type === 'roadmap' ? splitItemId(id) !== null : ADAPTERS[type].ownerOf(id) !== null;
        expect(siteAccepts, `${item.id}: ${type} ${id}`).toBe(true);
      }
    }
  });

  // A quiz or simulator page saves its own result when finished; a path
  // step's mark still counts, so the mark items stay as they were.
  it('names the result a quiz or simulator page saves', () => {
    const byId = new Map(catalog.items.map((item) => [item.id, item]));
    const quizzes = catalog.items.filter((item) => item.kind === 'quiz');
    expect(quizzes.length).toBeGreaterThan(0);
    for (const quiz of quizzes) {
      const slug = quiz.id.slice('quiz/'.length);
      expect(quiz.progress, quiz.id).toMatchObject({
        type: 'mark',
        items: [{ id: quiz.id }],
        tracked: 'page',
        result: { type: 'quiz', id: slug },
      });
    }
    expect(byId.get('simulator/k8s-rbac-simulator')!.progress).toMatchObject({
      tracked: 'page',
      result: { type: 'sim', id: 'k8s-rbac-simulator' },
    });
    // The game page shows the same quiz: one result for both.
    expect(byId.get('simulator/git-quiz')!.progress?.result).toEqual({
      type: 'quiz',
      id: 'git-quiz',
    });
    // A game with no end card saves nothing of its own.
    expect(byId.get('simulator/infra-tarot')!.progress?.result).toBeUndefined();
    expect(byId.get('simulator/infra-tarot')!.progress?.tracked).not.toBe('page');
    const sims = catalog.items.filter((item) => item.progress?.result?.type === 'sim');
    expect(sims.length).toBeGreaterThanOrEqual(45);
    for (const item of catalog.items) {
      const result = item.progress?.result;
      if (!result) continue;
      expect(isSyncableId(result.type, result.id), item.id).toBe(true);
      expect(ADAPTERS[result.type].ownerOf(result.id), item.id).toBe('all');
    }
    const ids = catalogIds(catalog);
    expect(ids).toContain('quiz|git-quiz');
    expect(ids).toContain('sim|k8s-rbac-simulator');
  });

  it('lists each synced item under one entry only', () => {
    const owners = new Map<string, string>();
    for (const item of catalog.items) {
      for (const { id } of item.progress?.items ?? []) {
        const key = `${item.progress!.type}|${id}`;
        expect(owners.get(key), `${key} in ${item.id}`).toBeUndefined();
        owners.set(key, item.id);
      }
    }
  });

  // Question pages save progress by id, path steps by slug.
  it('has interview question ids that equal their slugs', () => {
    for (const question of interviewQuestions) expect(question.id).toBe(question.slug);
    const ids = interviewQuestions.map((question) => question.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('syncs every item a path step marks done', async () => {
    for (const learningPath of await getAllLearningPaths()) {
      for (const step of learningPath.stages.flatMap((stage) => stage.steps)) {
        expect(stepProgress(step.track).items.length, `${learningPath.slug}: ${step.id}`).toBe(
          step.track.items.length
        );
      }
    }
  });

  it('points every path step at an entry that holds its items', () => {
    const byId = new Map(catalog.items.map((item) => [item.id, item]));
    for (const learningPath of catalog.items.filter((item) => item.kind === 'path')) {
      const steps = learningPath.stages!.flatMap((stage) => stage.steps);
      expect(steps.length, learningPath.id).toBeGreaterThan(0);
      for (const step of steps) {
        const target = byId.get(step.ref);
        expect(target, `${learningPath.id}: ${step.id}`).toBeDefined();
        expect(step.progress.type, step.id).toBe(target!.progress!.type);
        const known = target!.progress!.items.map((item) => item.id);
        for (const id of step.progress.items) expect(known, `${step.id}: ${id}`).toContain(id);
      }
    }
  });

  // Saved progress is keyed by these ids. A renamed slug, chapter, step or
  // checklist item would drop it silently, so a removed id must be recorded
  // in content/catalog-aliases.json: "old": "new" for a rename (the learning
  // app moves progress over), "old": null for a removal on purpose.
  it('keeps every id it listed before, unless content/catalog-aliases.json names it', () => {
    const now = new Set(catalogIds(catalog));
    const aliases = readAliases();
    const missing = saved.filter((id) => {
      if (now.has(id) || id in aliases) return false;
      // Posts are listed only while a path uses them; the page itself stays.
      const post = /^(?:post\/|mark\|post\/)([a-z0-9-]+)$/.exec(id);
      return !(post && postExists(post[1]!));
    });
    expect(
      missing,
      'Ids users have progress on are gone. Add each to content/catalog-aliases.json as "old": "new" (renamed) or "old": null (removed on purpose).'
    ).toEqual([]);
  });

  it('maps aliases to ids that exist', () => {
    const now = new Set(catalogIds(catalog));
    // "guide/a" -> "guide/b", "guide|a/01-intro" -> "guide|a/01-start": same kind or sync type.
    const namespace = (id: string) => (id.includes('|') ? id.split('|')[0] : id.split('/')[0]);
    for (const [from, to] of Object.entries(readAliases())) {
      expect(now.has(from), `${from} is still in the catalog`).toBe(false);
      if (to === null) continue;
      expect(now.has(to), `${from} -> ${to}`).toBe(true);
      expect(namespace(to), `${from} -> ${to}`).toBe(namespace(from));
    }
  });

  // The ids file only grows; without new ids a later rename of new content
  // would go unnoticed. `pnpm catalog:ids` adds them.
  it('has every current id in tests/fixtures/catalog-ids.json', () => {
    const known = new Set(saved);
    const fresh = catalogIds(catalog).filter((id) => !known.has(id));
    expect(fresh, 'New content: run `pnpm catalog:ids` and commit the ids file.').toEqual([]);
  });
});
