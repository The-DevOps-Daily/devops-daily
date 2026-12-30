import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasSyncHint, maybeStartProSync } from '@/lib/pro-sync/hint';
import {
  applyItems,
  decide,
  localItem,
  localItems,
  reconcile,
  roadmapSource,
  type SyncItem,
} from '@/lib/pro-sync/merge';
import type { RoadmapName, Times } from '@/lib/pro-sync/local';
import { emptyProgress, localProgressStore, type RoadmapProgress } from '@/lib/roadmap-progress';

const ROOT = process.cwd();
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
  });
}

// A browser in Node: localStorage, window and document events, cookies.
class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  get length() {
    return this.data.size;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
}

function fakeBrowser(cookie = '') {
  const storage = new MemoryStorage();
  const win = Object.assign(new EventTarget(), {
    localStorage: storage,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
  });
  const doc = Object.assign(new EventTarget(), {
    cookie,
    visibilityState: 'visible',
    location: { hostname: 'devops-daily.com' },
  });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  return { storage, win, doc };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the loader', () => {
  it('reads only the exact dd_s=1 hint', () => {
    expect(hasSyncHint('dd_s=1')).toBe(true);
    expect(hasSyncHint('a=b; dd_s=1; c=d')).toBe(true);
    for (const cookie of ['', 'dd_s=0', 'dd_s=', 'xdd_s=1', 'dd_s=11', 'a=dd_s=1', 'dd_sx=1']) {
      expect(hasSyncHint(cookie), cookie).toBe(false);
    }
  });

  it('does not load the sync chunk without the cookie', () => {
    const load = vi.fn(async () => ({ startProSync: async () => undefined }));
    expect(maybeStartProSync({ cookie: 'theme=dark; _ga=1' }, load)).toBe(false);
    expect(maybeStartProSync({ cookie: '' }, load)).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('loads and starts it with the cookie', async () => {
    const startProSync = vi.fn(async () => undefined);
    const load = vi.fn(async () => ({ startProSync }));
    expect(maybeStartProSync({ cookie: 'dd_s=1' }, load)).toBe(true);
    await vi.waitFor(() => expect(startProSync).toHaveBeenCalledOnce());
  });

  it('is in the root layout and imports the sync code only behind the check', () => {
    expect(read('app/layout.tsx')).toMatch(/<ProSyncLoader \/>/);
    const loader = read('components/pro-sync-loader.tsx');
    expect(loader).toMatch(
      /maybeStartProSync\(document, \(\) => import\('@\/lib\/pro-sync\/run'\)\)/
    );
    const importers = ['app', 'components', 'lib', 'hooks']
      .flatMap(sourceFiles)
      .filter((file) => /(?:import\(|from )'(?:@\/lib\/pro-sync|\.)\/run'/.test(read(file)));
    expect(importers).toEqual(['components/pro-sync-loader.tsx']);
  });
});

const T = Date.UTC(2026, 10, 30, 12);
const item = (
  itemId: string,
  state: SyncItem['state'],
  clientUpdatedAt: number,
  data: SyncItem['data'] = null
): SyncItem => ({ itemType: 'roadmap', itemId, state, data, clientUpdatedAt });

describe('merge rules', () => {
  it('the later change wins, a tie goes to the server, equal content is a no-op', () => {
    expect(decide(item('main:a', 'done', 2), item('main:a', 'cleared', 1))).toBe('push');
    expect(decide(item('main:a', 'done', 1), item('main:a', 'cleared', 2))).toBe('apply');
    expect(decide(item('main:a', 'done', 1), item('main:a', 'skip', 1))).toBe('apply');
    expect(decide(item('main:a', 'done', 1), item('main:a', 'done', 9))).toBe('same');
    expect(decide(null, item('main:a', 'done', 1))).toBe('apply');
    expect(decide(item('main:a', 'done', 1), null)).toBe('push');
  });

  it('progress from before sync counts as oldest, so the server wins a conflict', () => {
    const progress: RoadmapProgress = { topics: { 'fundamentals/linux': 'done' } };
    const mine = localItem('main', progress, {}, 'fundamentals/linux');
    expect(mine?.clientUpdatedAt).toBe(0);
    expect(decide(mine, item('main:fundamentals/linux', 'cleared', 5))).toBe('apply');
  });

  it('an uncheck stays as a cleared item with its time', () => {
    const items = localItems('main', { topics: { b: 'done' } }, { a: T, b: T - 1 });
    expect(items).toContainEqual(item('main:a', 'cleared', T));
    expect(items).toContainEqual(item('main:b', 'done', T - 1));
  });

  it('first merge on a browser: union of both sides, newer wins on overlap', () => {
    const empty = { progress: emptyProgress(), times: {} as Times };
    const local = {
      main: { progress: { topics: { a: 'done', b: 'progress' } }, times: { a: T, b: T } },
      junior: empty,
      devsecops: empty,
    } as Record<RoadmapName, { progress: RoadmapProgress; times: Times }>;
    const remote = [item('main:b', 'done', T + 1), item('main:c', 'skip', T - 5)];
    const sources = { roadmap: roadmapSource(local) };
    const first = reconcile(remote, sources, new Set(['roadmap']));
    expect(first.apply.roadmap?.map((i) => i.itemId).sort()).toEqual(['main:b', 'main:c']);
    expect(first.push).toEqual(['main:a']);
    // Later pulls leave pushing to the outbox.
    expect(reconcile(remote, sources, new Set()).push).toEqual([]);
  });

  it('takes the server time for equal content, so a fast clock cannot keep winning', () => {
    const empty = { progress: emptyProgress(), times: {} as Times };
    const fast = T + 3_600_000;
    const local = {
      main: { progress: { topics: { a: 'done' } }, times: { a: fast } },
      junior: empty,
      devsecops: empty,
    } as Record<RoadmapName, { progress: RoadmapProgress; times: Times }>;
    // The server clamped our write to its own clock.
    const { apply } = reconcile(
      [item('main:a', 'done', T)],
      { roadmap: roadmapSource(local) },
      new Set()
    );
    const next = applyItems(local.main.progress, local.main.times, apply.roadmap ?? []);
    expect(next.times.a).toBe(T);
    // A newer change from another device then wins here.
    expect(
      decide(
        localItem('main', next.progress, next.times, 'a'),
        item('main:a', 'cleared', T + 60_000)
      )
    ).toBe('apply');
  });

  it('applies server items, the last opened topic included', () => {
    const { progress, times } = applyItems({ topics: { a: 'done', b: 'done' } }, {}, [
      item('main:a', 'cleared', 3),
      item('main:c', 'skip', 4),
      item('main:_last', 'progress', 5, { topicId: 'c', title: 'C', href: '/c' }),
    ]);
    expect(progress.topics).toEqual({ b: 'done', c: 'skip' });
    expect(progress.last).toEqual({ topicId: 'c', title: 'C', href: '/c', at: 5 });
    expect(times).toEqual({ a: 3, c: 4, _last: 5 });
  });
});

describe('the synced store', () => {
  beforeEach(() => fakeBrowser());

  it('records when each topic changed and queues it, resets included', async () => {
    const { syncedProgressStore, readOutbox, readTimes, CHANGE_EVENT } =
      await import('@/lib/pro-sync/local');
    const changes = vi.fn();
    window.addEventListener(CHANGE_EVENT, changes);
    const store = syncedProgressStore(localProgressStore(new Set(['a', 'b'])), 'main');
    expect(store.load()).toBeNull();
    store.save({ topics: { a: 'done' } });
    store.save({ topics: { a: 'done', b: 'skip' } });
    store.save({ topics: { a: 'done', b: 'skip' } });
    expect(readOutbox()).toEqual(['main:a', 'main:b']);
    expect(Object.keys(readTimes('main')).sort()).toEqual(['a', 'b']);
    expect(changes).toHaveBeenCalledTimes(2);
    store.clear();
    expect(window.localStorage.getItem('roadmap-progress:v1')).toBeNull();
    expect(Object.keys(readTimes('main')).sort()).toEqual(['a', 'b']);
  });
});

// A fake learning app with the same rule as the real one: later wins, tie keeps the server's.
function fakeLearnApp(
  opts: {
    pro?: boolean;
    enabled?: boolean;
    /** Free sync on for this free account (PROGRESS_SYNC_FREE); undefined = an older app that never sends it. */
    free?: boolean;
    signedIn?: boolean;
    /** Items the server refuses with 400 "Item N: ...", like an id it does not know. */
    refuse?: (item: SyncItem) => boolean;
    /** The 400 text after "Item N: " (an older app says "unknown type or state, ..." for a new type). */
    refuseError?: string;
    /** Extra rows a GET returns, junk included. */
    junk?: unknown[];
  } = {}
) {
  const rows = new Map<string, SyncItem & { updatedAt: number }>();
  let clock = T;
  const calls: string[] = [];
  const puts: SyncItem[][] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const { pathname } = new URL(url);
    calls.push(`${init.method ?? 'GET'} ${pathname}`);
    expect(init.credentials).toBe('include');
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    if (opts.signedIn === false) return json({ signedIn: false }, 401);
    if (pathname === '/api/sync/me') {
      return json({
        signedIn: true,
        pro: opts.pro ?? true,
        enabled: opts.enabled ?? true,
        ...(opts.free === undefined ? {} : { free: opts.free }),
        account: 'acct1',
        firstName: 'Alex',
        initials: 'AM',
      });
    }
    if (init.method === 'PUT') {
      const { items } = JSON.parse(String(init.body)) as { items: SyncItem[] };
      puts.push(items);
      const bad = opts.refuse ? items.findIndex(opts.refuse) : -1;
      if (bad >= 0)
        return json({ error: `Item ${bad}: ${opts.refuseError ?? 'unknown item id.'}` }, 400);
      for (const i of items) {
        const row = rows.get(key(i));
        if (!row || serverWins(i, row)) rows.set(key(i), { ...i, updatedAt: ++clock });
      }
      return json({ items: items.map((i) => rows.get(key(i))) });
    }
    return json({ items: [...(opts.junk ?? []), ...rows.values()], more: false, cursor: 'c' });
  });
  return { rows, calls, puts, fetch };
}

const best = (i: SyncItem) => (i.data as { best?: number } | null)?.best ?? -1;
/** The learning app's rule (src/lib/sync/items.ts wins): a quiz keeps its best score, a sim its first save. */
const serverWins = (i: SyncItem, row: SyncItem) =>
  i.itemType === 'quiz'
    ? best(i) > best(row)
    : i.itemType !== 'sim' && row.clientUpdatedAt < i.clientUpdatedAt;

/** Row key in the fake learn app: one row per (type, id), as in the real table. */
const key = (i: Pick<SyncItem, 'itemType' | 'itemId'>) => `${i.itemType} ${i.itemId}`;

type Browser = ReturnType<typeof fakeBrowser>;

/** Points the globals back at one browser before acting on it. */
function use(browser: Browser) {
  vi.stubGlobal('window', browser.win);
  vi.stubGlobal('document', browser.doc);
}

async function startBrowser(app: ReturnType<typeof fakeLearnApp>, cookie = 'dd_s=1') {
  vi.resetModules();
  const browser = fakeBrowser(cookie);
  vi.stubGlobal('fetch', app.fetch);
  const run = await import('@/lib/pro-sync/run');
  const local = await import('@/lib/pro-sync/local');
  await run.startProSync();
  return { ...browser, local };
}

describe('sync between two browsers', () => {
  it('a topic checked on one browser shows up on a fresh one, and an uncheck follows', async () => {
    const app = fakeLearnApp();
    const one = await startBrowser(app);
    const store = one.local.syncedProgressStore(
      localProgressStore(new Set(['fundamentals/linux'])),
      'main'
    );
    store.load();
    store.save({ topics: { 'fundamentals/linux': 'done' } });
    one.doc.visibilityState = 'hidden';
    one.doc.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() =>
      expect(app.rows.get('roadmap main:fundamentals/linux')?.state).toBe('done')
    );

    const two = await startBrowser(app);
    expect(JSON.parse(two.storage.getItem('roadmap-progress:v1')!).topics).toEqual({
      'fundamentals/linux': 'done',
    });

    // Back on the first browser: uncheck, which must win over the older "done".
    use(one);
    store.save({ topics: {} });
    one.doc.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() =>
      expect(app.rows.get('roadmap main:fundamentals/linux')?.state).toBe('cleared')
    );
    const three = await startBrowser(app);
    expect(JSON.parse(three.storage.getItem('roadmap-progress:v1')!).topics).toEqual({});
  });

  it('a free account or sync turned off makes one call and then waits a day', async () => {
    for (const opts of [
      { pro: false },
      { pro: false, free: false },
      { enabled: false },
      { enabled: false, pro: false, free: true },
    ]) {
      const app = fakeLearnApp(opts);
      const b = await startBrowser(app);
      expect(app.calls).toEqual(['GET /api/sync/me']);
      expect(Number(b.storage.getItem('pro-sync:skip-until'))).toBeGreaterThan(Date.now());
      app.calls.length = 0;
      vi.resetModules();
      use(b);
      await (await import('@/lib/pro-sync/run')).startProSync();
      expect(app.calls).toEqual([]);
    }
  });

  it('a free account with free sync on syncs like Pro', async () => {
    const app = fakeLearnApp({ pro: false, free: true });
    const b = await startBrowser(app);
    expect(b.storage.getItem('pro-sync:skip-until')).toBeNull();
    const store = b.local.syncedProgressStore(
      localProgressStore(new Set(['fundamentals/linux'])),
      'main'
    );
    store.load();
    store.save({ topics: { 'fundamentals/linux': 'done' } });
    b.doc.visibilityState = 'hidden';
    b.doc.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() =>
      expect(app.rows.get('roadmap main:fundamentals/linux')?.state).toBe('done')
    );
  });

  it('a signed-out session clears the stale hint and stops', async () => {
    const app = fakeLearnApp({ signedIn: false });
    const b = await startBrowser(app);
    expect(app.calls).toEqual(['GET /api/sync/me']);
    expect(b.doc.cookie).toMatch(/dd_s=; Max-Age=0/);
  });
});

describe('account menu and sync status', () => {
  it('the menu and sync share one /me call; the menu gets the name, initials and plan', async () => {
    const app = fakeLearnApp();
    vi.resetModules();
    fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', app.fetch);
    const account = await import('@/lib/pro-sync/account');
    expect(account.getAccount()).toEqual({ status: 'loading' });
    await (await import('@/lib/pro-sync/run')).startProSync();
    expect(app.calls.filter((call) => call === 'GET /api/sync/me')).toHaveLength(1);
    expect(account.getAccount()).toEqual({
      status: 'in',
      account: { firstName: 'Alex', initials: 'AM', pro: true, sync: true },
    });
  });

  it('the menu marks a free account with free sync as syncing, also from the saved answer', async () => {
    const app = fakeLearnApp({ pro: false, free: true });
    vi.resetModules();
    const b = fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', app.fetch);
    let account = await import('@/lib/pro-sync/account');
    account.getAccount();
    await account.fetchMe();
    expect(account.getAccount()).toMatchObject({
      status: 'in',
      account: { pro: false, sync: true },
    });
    vi.resetModules();
    use(b);
    account = await import('@/lib/pro-sync/account');
    expect(account.getAccount()).toMatchObject({
      status: 'in',
      account: { pro: false, sync: true },
    });
    expect(account.cachedSync()).toBe(true);
  });

  it('toAccount: free counts only with sync on; an older app (no free) stays Pro only', async () => {
    const { toAccount } = await import('@/lib/pro-sync/account');
    const base = { signedIn: true, firstName: 'A', initials: 'A' };
    expect(toAccount({ ...base, pro: true, enabled: true })?.sync).toBe(true);
    expect(toAccount({ ...base, pro: false, enabled: true })?.sync).toBe(false);
    expect(toAccount({ ...base, pro: false, enabled: true, free: true })?.sync).toBe(true);
    expect(toAccount({ ...base, pro: false, enabled: false, free: true })?.sync).toBe(false);
    expect(toAccount({ ...base, pro: false, enabled: true, free: 'yes' })?.sync).toBe(false);
  });

  it('no hint cookie: signed out, and no request at all', async () => {
    const app = fakeLearnApp();
    vi.resetModules();
    fakeBrowser('');
    vi.stubGlobal('fetch', app.fetch);
    const account = await import('@/lib/pro-sync/account');
    expect(account.getAccount()).toEqual({ status: 'out' });
    expect(app.fetch).not.toHaveBeenCalled();
  });

  it('a fresh saved answer shows the menu without asking again; a 401 signs out here', async () => {
    const free = fakeLearnApp({ pro: false });
    vi.resetModules();
    const b = fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', free.fetch);
    let account = await import('@/lib/pro-sync/account');
    account.getAccount();
    await account.fetchMe();
    expect(account.getAccount()).toMatchObject({ status: 'in', account: { pro: false } });

    vi.resetModules();
    use(b);
    account = await import('@/lib/pro-sync/account');
    free.calls.length = 0;
    expect(account.getAccount()).toMatchObject({ status: 'in', account: { initials: 'AM' } });
    expect(free.calls).toEqual([]);

    const gone = fakeLearnApp({ signedIn: false });
    vi.stubGlobal('fetch', gone.fetch);
    b.storage.removeItem('dd-account');
    vi.resetModules();
    account = await import('@/lib/pro-sync/account');
    account.getAccount();
    await account.fetchMe();
    expect(account.getAccount()).toEqual({ status: 'out' });
    expect(b.doc.cookie).toMatch(/dd_s=; Max-Age=0/);
  });

  it('the first sync on a browser saves local progress, records the time and says so once', async () => {
    const app = fakeLearnApp();
    vi.resetModules();
    const b = fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', app.fetch);
    b.storage.setItem('guide-g-completed', JSON.stringify(['01-intro']));
    b.storage.setItem('checklist_progress_c', JSON.stringify({ a: true, b: true }));
    const firsts: { count: number; types: string[] }[] = [];
    const states: string[] = [];
    b.win.addEventListener('pro-sync:first', (e) => firsts.push((e as CustomEvent).detail));
    b.win.addEventListener('pro-sync:status', (e) => states.push((e as CustomEvent).detail));
    await (await import('@/lib/pro-sync/run')).startProSync();
    expect(firsts).toHaveLength(1);
    expect(firsts[0]!.count).toBe(3);
    expect([...firsts[0]!.types].sort()).toEqual(['checklist', 'guide']);
    expect(states).toContain('saving');
    expect(states.at(-1)).toBe('saved');
    expect(Number(b.storage.getItem('pro-sync:last-ok'))).toBeGreaterThan(T);

    vi.resetModules();
    use(b);
    firsts.length = 0;
    await (await import('@/lib/pro-sync/run')).startProSync();
    expect(firsts).toEqual([]);
  });

  it('a browser with nothing local gets no toast', async () => {
    const app = fakeLearnApp();
    vi.resetModules();
    const b = fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', app.fetch);
    const firsts: unknown[] = [];
    b.win.addEventListener('pro-sync:first', (e) => firsts.push((e as CustomEvent).detail));
    await (await import('@/lib/pro-sync/run')).startProSync();
    expect(firsts).toEqual([]);
  });
});

// Phase 2: guide chapters, checklist items, exercise steps and interview questions.
describe('content adapters', () => {
  beforeEach(() => fakeBrowser());

  async function content() {
    vi.resetModules();
    const mod = await import('@/lib/pro-sync/content');
    const { writeLocalStorage } = await import('@/lib/local-storage');
    const { readOutbox } = await import('@/lib/pro-sync/storage');
    return { ...mod, writeLocalStorage, readOutbox };
  }

  it('maps each existing key to its items, and ignores other keys', async () => {
    const { ADAPTERS } = await content();
    const owner = (type: keyof typeof ADAPTERS, key: string) => ADAPTERS[type].owner(key);
    expect(owner('guide', 'guide-introduction-to-ansible-completed')).toBe(
      'introduction-to-ansible'
    );
    expect(owner('checklist', 'checklist_progress_aws-security')).toBe('aws-security');
    expect(owner('exercise', 'exercise-ci-cd-github-actions-progress')).toBe(
      'ci-cd-github-actions'
    );
    expect(owner('interview', 'interview_progress_all')).toBe('all');
    expect(owner('mark', 'learning-paths-done')).toBe('all');
    for (const key of [
      'guide--completed',
      'guide-A-completed',
      'guide-a_b-completed',
      'guide-a-completed-x',
      'checklist_progress_',
      'exercise-a-progress-x',
      'interview_progress_kubernetes',
      'roadmap-progress:v1',
      'pro-sync:outbox',
    ]) {
      for (const type of [
        'guide',
        'checklist',
        'exercise',
        'interview',
        'mark',
        'sim',
        'quiz',
      ] as const) {
        expect(owner(type, key), `${type} ${key}`).toBeNull();
      }
    }
    // Marks: only the kinds the learning app takes.
    expect(
      ADAPTERS.mark.read('all', ['post/a', 'quiz/b', 'simulator/c', 'guide/d', 'post', 'Post/a', 3])
    ).toEqual({ 'post/a': 'done', 'quiz/b': 'done', 'simulator/c': 'done' });
    expect(
      ADAPTERS.mark.write(
        'all',
        ['post/a', 'quiz/b'],
        [
          { itemType: 'mark', itemId: 'quiz/b', state: 'cleared', data: null, clientUpdatedAt: T },
          {
            itemType: 'mark',
            itemId: 'challenge/c',
            state: 'done',
            data: null,
            clientUpdatedAt: T,
          },
        ]
      )
    ).toEqual(['post/a', 'challenge/c']);

    expect(ADAPTERS.guide.read('g', ['01-intro', '02-setup', 'Bad Id', 3])).toEqual({
      'g/01-intro': 'done',
      'g/02-setup': 'done',
    });
    expect(ADAPTERS.checklist.read('c', { a: true, b: false, C: true, d: 'yes' })).toEqual({
      'c/a': 'done',
    });
    expect(
      ADAPTERS.exercise.read('e', { completedSteps: ['s1', 's2'], currentStep: 1, isStarted: true })
    ).toEqual({ 'e/s1': 'done', 'e/s2': 'done' });
    expect(
      ADAPTERS.interview.read('all', {
        q1: { reviewed: true, confident: true },
        q2: { reviewed: true, confident: false },
        q3: { reviewed: false, confident: false },
        Q4: { reviewed: true, confident: true },
      })
    ).toEqual({ q1: 'done', q2: 'progress' });
    // Junk in storage reads as nothing.
    for (const junk of [null, 'x', 1, [], {}]) {
      expect(ADAPTERS.checklist.read('c', junk)).toEqual({});
      expect(ADAPTERS.exercise.read('e', junk)).toEqual({});
      expect(ADAPTERS.interview.read('all', junk)).toEqual({});
    }
  });

  it('writes server items back and keeps the fields sync does not own', async () => {
    const { ADAPTERS } = await content();
    const it = (itemType: string, itemId: string, state: string, clientUpdatedAt = T) =>
      ({ itemType, itemId, state, data: null, clientUpdatedAt }) as never;
    expect(
      ADAPTERS.guide.write(
        'g',
        ['01-intro'],
        [it('guide', 'g/02-setup', 'done'), it('guide', 'g/01-intro', 'cleared')]
      )
    ).toEqual(['02-setup']);
    expect(
      ADAPTERS.checklist.write('c', { a: true, b: false }, [
        it('checklist', 'c/a', 'cleared'),
        it('checklist', 'c/z', 'done'),
      ])
    ).toEqual({ b: false, z: true });
    expect(
      ADAPTERS.exercise.write(
        'e',
        { completedSteps: ['s1'], currentStep: 3, isStarted: true, startTime: 'x' },
        [it('exercise', 'e/s2', 'done')]
      )
    ).toEqual({ completedSteps: ['s1', 's2'], currentStep: 3, isStarted: true, startTime: 'x' });
    // No saved exercise yet: a done step from another device starts it.
    expect(ADAPTERS.exercise.write('e', null, [it('exercise', 'e/s1', 'done')])).toEqual({
      completedSteps: ['s1'],
      currentStep: 0,
      isStarted: true,
    });
    expect(
      ADAPTERS.interview.write('all', { q1: { reviewed: true, confident: true } }, [
        it('interview', 'q1', 'cleared'),
        it('interview', 'q2', 'progress'),
      ])
    ).toEqual({ q2: { reviewed: true, confident: false, reviewedAt: new Date(T).toISOString() } });
  });

  it('a write through the shared hook records what changed and when, nothing else', async () => {
    const c = await content();
    const changes = vi.fn();
    window.addEventListener('pro-sync:change', changes);
    c.writeLocalStorage('guide-g-completed', []);
    expect(c.readOutbox()).toEqual([]);
    c.writeLocalStorage('guide-g-completed', ['01-intro']);
    c.writeLocalStorage('guide-g-completed', ['01-intro']);
    c.writeLocalStorage('checklist_progress_c', { a: true });
    c.writeLocalStorage('checklist_progress_c', { a: false });
    c.writeLocalStorage('exercise-e-progress', {
      completedSteps: [],
      currentStep: 0,
      isStarted: true,
    });
    c.writeLocalStorage('exercise-e-progress', {
      completedSteps: [],
      currentStep: 2,
      isStarted: true,
    });
    c.writeLocalStorage('exercise-e-progress', {
      completedSteps: ['s1'],
      currentStep: 2,
      isStarted: true,
    });
    c.writeLocalStorage('interview_progress_all', { q1: { reviewed: true, confident: false } });
    c.writeLocalStorage('interview_progress_all', { q1: { reviewed: true, confident: true } });
    c.writeLocalStorage('book-promo-dismissed', true);
    expect(c.readOutbox()).toEqual([
      'guide|g/01-intro',
      'checklist|c/a',
      'exercise|e/s1',
      'interview|q1',
    ]);
    expect(changes).toHaveBeenCalledTimes(6);
    expect(Object.keys(c.readContentTimes('checklist'))).toEqual(['c/a']);
    // The unticked item is a cleared item with its time, so an older tick elsewhere cannot win.
    expect(c.localContentItem('checklist', 'c/a')?.state).toBe('cleared');
    expect(c.localContentItem('interview', 'q1')?.state).toBe('done');
    expect(c.localContentItems('guide').map((i) => i.itemId)).toEqual(['g/01-intro']);
    // An id the server would refuse (over 140 characters) is never queued.
    c.writeLocalStorage(`guide-${'g'.repeat(70)}-completed`, ['p'.repeat(75)]);
    expect(c.readOutbox()).toHaveLength(4);
  });

  it('progress from before sync has time 0 and still counts as an item', async () => {
    const c = await content();
    window.localStorage.setItem('guide-g-completed', JSON.stringify(['01-intro']));
    window.localStorage.setItem('checklist_progress_c', JSON.stringify({ a: true, b: false }));
    expect(c.localContentItems('guide')).toEqual([
      { itemType: 'guide', itemId: 'g/01-intro', state: 'done', data: null, clientUpdatedAt: 0 },
    ]);
    expect(c.localContentItems('checklist').map((i) => i.itemId)).toEqual(['c/a']);
  });

  it('applying server items reloads open pages and queues nothing', async () => {
    const c = await content();
    const reloads: string[] = [];
    window.addEventListener('local-storage-sync', (e) =>
      reloads.push((e as CustomEvent<string>).detail)
    );
    c.applyContentItems('guide', [
      { itemType: 'guide', itemId: 'g/01-intro', state: 'done', data: null, clientUpdatedAt: T },
      { itemType: 'guide', itemId: 'h/02-x', state: 'done', data: null, clientUpdatedAt: T },
      { itemType: 'guide', itemId: '../evil', state: 'done', data: null, clientUpdatedAt: T },
    ]);
    expect(JSON.parse(window.localStorage.getItem('guide-g-completed')!)).toEqual(['01-intro']);
    expect(reloads.sort()).toEqual(['guide-g-completed', 'guide-h-completed']);
    expect(c.readOutbox()).toEqual([]);
    expect(c.readContentTimes('guide')).toEqual({ 'g/01-intro': T, 'h/02-x': T });
  });
});

/** One local change per type, the way the pages write them (through the shared hook). */
async function tickEverything(write: (key: string, value: unknown) => void) {
  write('guide-introduction-to-ansible-completed', ['01-intro']);
  write('checklist_progress_aws-security', { 'enable-mfa': true });
  write('exercise-ci-cd-github-actions-progress', {
    completedSteps: ['project-setup'],
    currentStep: 1,
    isStarted: true,
  });
  write('interview_progress_all', {
    'argocd-app-of-apps-vs-applicationsets': { reviewed: true, confident: true },
  });
  write('learning-paths-done', ['post/how-docker-works-under-the-hood']);
}

async function writer() {
  return (await import('@/lib/local-storage')).writeLocalStorage;
}

function flushNow(b: Browser) {
  b.doc.visibilityState = 'hidden';
  b.doc.dispatchEvent(new Event('visibilitychange'));
  b.doc.visibilityState = 'visible';
}

describe('content sync between two browsers', () => {
  const ids = [
    'guide introduction-to-ansible/01-intro',
    'checklist aws-security/enable-mfa',
    'exercise ci-cd-github-actions/project-setup',
    'interview argocd-app-of-apps-vs-applicationsets',
    'mark post/how-docker-works-under-the-hood',
  ];

  it('each type ticked on one browser shows up on a fresh one, and unticks follow', async () => {
    const app = fakeLearnApp();
    const one = await startBrowser(app);
    const write = await writer();
    await tickEverything(write);
    flushNow(one);
    await vi.waitFor(() =>
      expect(ids.map((id) => app.rows.get(id)?.state)).toEqual([
        'done',
        'done',
        'done',
        'done',
        'done',
      ])
    );

    const two = await startBrowser(app);
    const got = (k: string) => JSON.parse(two.storage.getItem(k)!);
    expect(got('guide-introduction-to-ansible-completed')).toEqual(['01-intro']);
    expect(got('checklist_progress_aws-security')).toEqual({ 'enable-mfa': true });
    expect(got('exercise-ci-cd-github-actions-progress')).toMatchObject({
      completedSteps: ['project-setup'],
      isStarted: true,
    });
    expect(got('interview_progress_all')['argocd-app-of-apps-vs-applicationsets']).toMatchObject({
      reviewed: true,
      confident: true,
    });
    expect(got('learning-paths-done')).toEqual(['post/how-docker-works-under-the-hood']);
    // B pushed nothing back: it only took the server's items.
    expect(app.calls.filter((c) => c.startsWith('PUT')).length).toBe(1);

    // Back on the first browser: untick all four, later than the ticks.
    use(one);
    await new Promise((r) => setTimeout(r, 2));
    write('guide-introduction-to-ansible-completed', []);
    write('checklist_progress_aws-security', { 'enable-mfa': false });
    write('exercise-ci-cd-github-actions-progress', {
      completedSteps: [],
      currentStep: 1,
      isStarted: true,
    });
    write('interview_progress_all', {});
    write('learning-paths-done', []);
    flushNow(one);
    await vi.waitFor(() =>
      expect(ids.map((id) => app.rows.get(id)?.state)).toEqual([
        'cleared',
        'cleared',
        'cleared',
        'cleared',
        'cleared',
      ])
    );
    const three = await startBrowser(app);
    expect(JSON.parse(three.storage.getItem('guide-introduction-to-ansible-completed')!)).toEqual(
      []
    );
    expect(JSON.parse(three.storage.getItem('interview_progress_all')!)).toEqual({});
  });

  it('a browser merged in phase 1 (roadmaps only) sends its older content progress once', async () => {
    const app = fakeLearnApp();
    vi.resetModules();
    const b = fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', app.fetch);
    b.storage.setItem('pro-sync:account', 'acct1');
    b.storage.setItem('pro-sync:cursor', 'c');
    b.storage.setItem('guide-g-completed', JSON.stringify(['01-intro']));
    b.storage.setItem('checklist_progress_c', JSON.stringify({ a: true }));
    await (await import('@/lib/pro-sync/run')).startProSync();
    expect(app.calls).toContain('GET /api/sync/progress');
    await vi.waitFor(() => expect(app.rows.get('guide g/01-intro')?.state).toBe('done'));
    expect(app.rows.get('checklist c/a')?.clientUpdatedAt).toBe(0);
    expect(JSON.parse(b.storage.getItem('pro-sync:merged')!)).toEqual([
      'roadmap',
      'guide',
      'checklist',
      'exercise',
      'interview',
      'mark',
      'sim',
      'quiz',
    ]);
  });

  it('a pull does not undo a newer local untick, and an older local tick loses', async () => {
    const app = fakeLearnApp();
    app.rows.set('guide g/01-intro', {
      itemType: 'guide',
      itemId: 'g/01-intro',
      state: 'cleared',
      data: null,
      clientUpdatedAt: T,
      updatedAt: T,
    });
    app.rows.set('guide g/02-x', {
      itemType: 'guide',
      itemId: 'g/02-x',
      state: 'done',
      data: null,
      clientUpdatedAt: T,
      updatedAt: T,
    });
    vi.resetModules();
    const b = fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', app.fetch);
    // Before sign-in: an old tick (no time) on 01, and 02 unticked after the server's tick.
    b.storage.setItem('guide-g-completed', JSON.stringify(['01-intro']));
    b.storage.setItem('pro-sync:times:guide', JSON.stringify({ 'g/02-x': T + 5 }));
    await (await import('@/lib/pro-sync/run')).startProSync();
    expect(JSON.parse(b.storage.getItem('guide-g-completed')!)).toEqual([]);
    await vi.waitFor(() => expect(app.rows.get('guide g/02-x')?.state).toBe('cleared'));
    expect(app.rows.get('guide g/01-intro')?.state).toBe('cleared');
  });

  it('another account on the same browser starts clean', async () => {
    const app = fakeLearnApp();
    vi.resetModules();
    const b = fakeBrowser('dd_s=1');
    vi.stubGlobal('fetch', app.fetch);
    b.storage.setItem('pro-sync:account', 'someone-else');
    b.storage.setItem('guide-g-completed', JSON.stringify(['01-intro']));
    b.storage.setItem(
      'interview_progress_all',
      JSON.stringify({ q: { reviewed: true, confident: true } })
    );
    await (await import('@/lib/pro-sync/run')).startProSync();
    expect(b.storage.getItem('guide-g-completed')).toBeNull();
    expect(b.storage.getItem('interview_progress_all')).toBeNull();
    expect(app.puts).toEqual([]);
  });

  it('without the hint cookie the shared hook still records locally but nothing is sent', async () => {
    const app = fakeLearnApp();
    vi.resetModules();
    fakeBrowser('');
    vi.stubGlobal('fetch', app.fetch);
    const { maybeStartProSync } = await import('@/lib/pro-sync/hint');
    expect(maybeStartProSync(document, () => import('@/lib/pro-sync/run'))).toBe(false);
    await tickEverything(await writer());
    await new Promise((r) => setTimeout(r, 50));
    expect(app.fetch).not.toHaveBeenCalled();
  });
});

describe('the pages write through the shared hook', () => {
  it('no page writes the synced keys around it', () => {
    const files = ['app', 'components', 'lib', 'hooks'].flatMap(sourceFiles);
    const direct = files.filter((file) =>
      /localStorage\.(setItem|removeItem)\(\s*[`'"](guide-|checklist_progress_|exercise-|interview_progress_)/.test(
        read(file)
      )
    );
    expect(direct).toEqual([]);
    expect(read('components/checklists/checklist-page-client.tsx')).toMatch(/useLocalStorage</);
    expect(read('components/exercise-detail-client.tsx')).toMatch(/useLocalStorage</);
    expect(read('components/guide-sidebar.tsx')).toMatch(/useLocalStorage</);
    expect(read('lib/interview-utils.ts')).toMatch(/writeLocalStorage\(key, progress\)/);
  });
});

describe('a bad item or row does not stop sync', () => {
  it('an item the server refuses is dropped, the rest of the batch still lands', async () => {
    const app = fakeLearnApp({ refuse: (i) => i.itemId === 'g/02-refused' });
    const b = await startBrowser(app);
    const write = await writer();
    write('guide-g-completed', ['01-intro', '02-refused']);
    write('checklist_progress_c', { a: true });
    flushNow(b);
    await vi.waitFor(() => expect(app.rows.get('checklist c/a')?.state).toBe('done'));
    expect(app.rows.get('guide g/01-intro')?.state).toBe('done');
    expect(app.rows.has('guide g/02-refused')).toBe(false);
    expect(JSON.parse(b.storage.getItem('pro-sync:outbox')!)).toEqual([]);
    // The type is offered again on the next page view, in case the server is newer by then.
    expect(JSON.parse(b.storage.getItem('pro-sync:merged')!)).not.toContain('guide');
    // A later change still goes out.
    write('checklist_progress_c', { a: true, b: true });
    flushNow(b);
    await vi.waitFor(() => expect(app.rows.get('checklist c/b')?.state).toBe('done'));
  });

  it('an older learning app that does not know marks: no error, marks stay local, the rest lands', async () => {
    const app = fakeLearnApp({
      refuse: (i) => i.itemType === 'mark',
      refuseError: 'unknown type or state, or a malformed field.',
    });
    const b = await startBrowser(app);
    const statuses: string[] = [];
    b.win.addEventListener('pro-sync:status', (e: Event) =>
      statuses.push((e as CustomEvent<string>).detail)
    );
    const write = await writer();
    const marks = Array.from({ length: 30 }, (_, i) => `post/p${i}`);
    write('learning-paths-done', marks);
    write('guide-g-completed', ['01-intro']);
    flushNow(b);
    await vi.waitFor(() => expect(app.rows.get('guide g/01-intro')?.state).toBe('done'));
    // One refusal drops every mark, not one request per mark.
    expect(app.puts.filter((batch) => batch.some((i) => i.itemType === 'mark')).length).toBe(1);
    expect([...app.rows.keys()].some((k) => k.startsWith('mark '))).toBe(false);
    expect(JSON.parse(b.storage.getItem('learning-paths-done')!)).toEqual(marks);
    expect(JSON.parse(b.storage.getItem('pro-sync:outbox')!)).toEqual([]);
    expect(statuses.at(-1)).toBe('saved');
    // Offered again on a later page view, for when the learning app is updated.
    expect(JSON.parse(b.storage.getItem('pro-sync:merged')!)).not.toContain('mark');
  });

  it('junk rows from the server are skipped and the good ones applied', async () => {
    const good = {
      itemType: 'guide',
      itemId: 'g/01-intro',
      state: 'done',
      data: null,
      clientUpdatedAt: T,
    };
    const app = fakeLearnApp({
      junk: [
        null,
        'x',
        { ...good, itemType: 'constructor' },
        { ...good, itemType: '__proto__' },
        { ...good, itemId: 'g/02-x', clientUpdatedAt: 1e300 },
        { ...good, itemId: 'g/03-x', clientUpdatedAt: -1 },
        { ...good, itemId: 'g/04-x', state: 'pwned' },
        { ...good, itemId: 7 },
        { ...good, itemType: 'interview', itemId: 'constructor' },
        good,
      ],
    });
    const b = await startBrowser(app);
    expect(JSON.parse(b.storage.getItem('guide-g-completed')!)).toEqual(['01-intro']);
    expect(b.storage.getItem('pro-sync:cursor')).toBe('c');
    // "constructor" is a plain id: it is applied as an own key, nothing inherited is read.
    expect(JSON.parse(b.storage.getItem('interview_progress_all')!)).toHaveProperty('constructor');
  });

  it('inherited object keys are never read as progress', async () => {
    fakeBrowser();
    vi.resetModules();
    const c = await import('@/lib/pro-sync/content');
    expect(c.localContentItem('interview', 'constructor')).toBeNull();
    expect(c.localContentItem('guide', 'g/constructor')).toBeNull();
    expect(localItem('main', { topics: {} }, {}, 'constructor')).toBeNull();
  });
});

describe('simulator and quiz results', () => {
  const quizItem = (itemId: string, best: number, clientUpdatedAt: number): SyncItem => ({
    itemType: 'quiz',
    itemId,
    state: 'done',
    data: { best },
    clientUpdatedAt,
  });

  it('a quiz keeps its best score: a higher one wins even when older, a lower one never', () => {
    expect(decide(quizItem('q', 90, 1), quizItem('q', 60, 9))).toBe('push');
    expect(decide(quizItem('q', 60, 9), quizItem('q', 90, 1))).toBe('apply');
    expect(decide(quizItem('q', 80, 9), quizItem('q', 80, 1))).toBe('same');
  });

  it('reads and writes the keys the pages save, and ignores junk', async () => {
    fakeBrowser();
    vi.resetModules();
    const { ADAPTERS } = await import('@/lib/pro-sync/content');
    expect(ADAPTERS.sim.owner('simulators-completed')).toBe('all');
    expect(ADAPTERS.quiz.owner('quiz-best-scores')).toBe('all');
    expect(ADAPTERS.sim.owner('learning-paths-done')).toBeNull();
    expect(ADAPTERS.mark.owner('quiz-best-scores')).toBeNull();
    expect(ADAPTERS.sim.read('all', ['k8s-rbac-simulator', 'Bad', 'a/b', 3])).toEqual({
      'k8s-rbac-simulator': 'done',
    });
    const scores = { 'git-quiz': 80, 'docker-quiz': 0, a: 101, b: -1, c: 50.5, d: '70', E: 50 };
    expect(ADAPTERS.quiz.read('all', scores)).toEqual({
      'git-quiz': 'done',
      'docker-quiz': 'done',
    });
    expect(ADAPTERS.quiz.data?.('all', scores, 'git-quiz')).toEqual({ best: 80 });
    expect(ADAPTERS.quiz.data?.('all', scores, 'a')).toBeNull();
    for (const junk of [null, 'x', 1, [], {}]) {
      expect(ADAPTERS.sim.read('all', junk)).toEqual({});
      expect(ADAPTERS.quiz.read('all', junk)).toEqual({});
    }
    // A score from another device is taken only when it beats this one.
    const it = (itemId: string, best: unknown) =>
      ({ itemType: 'quiz', itemId, state: 'done', data: { best }, clientUpdatedAt: T }) as never;
    expect(
      ADAPTERS.quiz.write('all', { a: 50, b: 90, keep: 10 }, [
        it('a', 70),
        it('b', 60),
        it('c', 0),
        it('d', 'x'),
      ])
    ).toEqual({ a: 70, b: 90, keep: 10, c: 0 });
    expect(
      ADAPTERS.sim.write(
        'all',
        ['s1'],
        [
          { itemType: 'sim', itemId: 's2', state: 'done', data: null, clientUpdatedAt: T },
          { itemType: 'sim', itemId: 's1', state: 'done', data: null, clientUpdatedAt: T },
        ]
      )
    ).toEqual(['s1', 's2']);
  });

  it('saving a result writes through the shared hook; a lower score or a second finish saves nothing', async () => {
    fakeBrowser();
    vi.resetModules();
    const { saveQuizScore, saveSimComplete } = await import('@/lib/learning-results');
    const { readOutbox } = await import('@/lib/pro-sync/storage');
    saveSimComplete('k8s-rbac-simulator');
    saveSimComplete('k8s-rbac-simulator');
    saveQuizScore('git-quiz', 60);
    saveQuizScore('git-quiz', 40);
    saveQuizScore('git-quiz', 60);
    saveQuizScore('docker-quiz', 104.6);
    saveSimComplete('Not A Slug');
    saveQuizScore('../x', 50);
    expect(JSON.parse(window.localStorage.getItem('simulators-completed')!)).toEqual([
      'k8s-rbac-simulator',
    ]);
    expect(JSON.parse(window.localStorage.getItem('quiz-best-scores')!)).toEqual({
      'git-quiz': 60,
      'docker-quiz': 100,
    });
    expect(readOutbox()).toEqual(['sim|k8s-rbac-simulator', 'quiz|git-quiz', 'quiz|docker-quiz']);

    // A result that is gone from storage is not sent as cleared: the learning app keeps results.
    const { localContentItem } = await import('@/lib/pro-sync/content');
    window.localStorage.removeItem('simulators-completed');
    expect(localContentItem('sim', 'k8s-rbac-simulator')).toBeNull();
  });

  it('results sync between browsers, and the best score wins over a newer lower one', async () => {
    const app = fakeLearnApp();
    const one = await startBrowser(app);
    let results = await import('@/lib/learning-results');
    results.saveSimComplete('k8s-rbac-simulator');
    results.saveQuizScore('git-quiz', 60);
    flushNow(one);
    await vi.waitFor(() => expect(app.rows.get('quiz git-quiz')?.data).toEqual({ best: 60 }));
    expect(app.rows.get('sim k8s-rbac-simulator')).toMatchObject({ state: 'done', data: null });
    await vi.waitFor(() => expect(JSON.parse(one.storage.getItem('pro-sync:outbox')!)).toEqual([]));

    const two = await startBrowser(app);
    expect(JSON.parse(two.storage.getItem('simulators-completed')!)).toEqual([
      'k8s-rbac-simulator',
    ]);
    expect(JSON.parse(two.storage.getItem('quiz-best-scores')!)).toEqual({ 'git-quiz': 60 });
    results = await import('@/lib/learning-results');
    results.saveQuizScore('git-quiz', 90);
    flushNow(two);
    await vi.waitFor(() => expect(app.rows.get('quiz git-quiz')?.data).toEqual({ best: 90 }));
    await vi.waitFor(() => expect(JSON.parse(two.storage.getItem('pro-sync:outbox')!)).toEqual([]));

    // The first browser plays again later and scores lower than the other one did.
    use(one);
    vi.resetModules();
    results = await import('@/lib/learning-results');
    await new Promise((r) => setTimeout(r, 2));
    results.saveQuizScore('git-quiz', 70);
    expect(one.storage.getItem('pro-sync:outbox')).toContain('quiz|git-quiz');
    vi.resetModules();
    await (await import('@/lib/pro-sync/run')).startProSync();
    await vi.waitFor(() =>
      expect(JSON.parse(one.storage.getItem('quiz-best-scores')!)).toEqual({ 'git-quiz': 90 })
    );
    expect(app.rows.get('quiz git-quiz')?.data).toEqual({ best: 90 });
    expect(JSON.parse(one.storage.getItem('pro-sync:outbox')!)).toEqual([]);
  });

  it('an older learning app that does not know results: they stay local, the rest lands', async () => {
    const app = fakeLearnApp({
      refuse: (i) => i.itemType === 'sim' || i.itemType === 'quiz',
      refuseError: 'unknown type or state, or a malformed field.',
    });
    const b = await startBrowser(app);
    const results = await import('@/lib/learning-results');
    results.saveSimComplete('linux-terminal');
    results.saveQuizScore('git-quiz', 75);
    (await writer())('guide-g-completed', ['01-intro']);
    flushNow(b);
    await vi.waitFor(() => expect(app.rows.get('guide g/01-intro')?.state).toBe('done'));
    expect([...app.rows.keys()].some((k) => k.startsWith('sim ') || k.startsWith('quiz '))).toBe(
      false
    );
    expect(JSON.parse(b.storage.getItem('quiz-best-scores')!)).toEqual({ 'git-quiz': 75 });
    expect(JSON.parse(b.storage.getItem('pro-sync:merged')!)).not.toContain('quiz');
  });
});

describe('the "saved" event for the Pro simulator frame', () => {
  it('names the items only after the learning app saved them', async () => {
    const app = fakeLearnApp();
    const b = await startBrowser(app);
    const saved: unknown[] = [];
    b.win.addEventListener('pro-sync:saved', (e) => {
      // The row is on the server by the time the event fires.
      expect(app.rows.get('sim k8s-rbac-simulator')?.state).toBe('done');
      saved.push((e as CustomEvent).detail);
    });
    const results = await import('@/lib/learning-results');
    results.saveSimComplete('k8s-rbac-simulator');
    expect(saved).toEqual([]);
    flushNow(b);
    await vi.waitFor(() => expect(saved).toEqual([['sim|k8s-rbac-simulator']]));
  });

  it('a frame taken away before the debounce still sends the result', async () => {
    const app = fakeLearnApp();
    const b = await startBrowser(app);
    (await import('@/lib/learning-results')).saveSimComplete('k8s-rbac-simulator');
    b.win.dispatchEvent(new Event('pagehide'));
    await vi.waitFor(() => expect(app.rows.get('sim k8s-rbac-simulator')?.state).toBe('done'));
    const put = app.fetch.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(put?.[1]?.keepalive).toBe(true);
  });

  it('does not fire when the write fails', async () => {
    const app = fakeLearnApp();
    const b = await startBrowser(app);
    const saved = vi.fn();
    b.win.addEventListener('pro-sync:saved', saved);
    const states: unknown[] = [];
    b.win.addEventListener('pro-sync:status', (e) => states.push((e as CustomEvent).detail));
    app.fetch.mockImplementation(async () => {
      throw new TypeError('offline');
    });
    (await import('@/lib/learning-results')).saveSimComplete('linux-terminal');
    flushNow(b);
    await vi.waitFor(() => expect(states).toContain('offline'));
    expect(saved).not.toHaveBeenCalled();
  });
});
