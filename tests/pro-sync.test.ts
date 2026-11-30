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
    const first = reconcile(remote, local, true);
    expect(first.apply.main?.map((i) => i.itemId).sort()).toEqual(['main:b', 'main:c']);
    expect(first.push).toEqual(['main:a']);
    // Later pulls leave pushing to the outbox.
    expect(reconcile(remote, local, false).push).toEqual([]);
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
    const { apply } = reconcile([item('main:a', 'done', T)], local, false);
    const next = applyItems(local.main.progress, local.main.times, apply.main ?? []);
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
function fakeLearnApp(opts: { pro?: boolean; enabled?: boolean; signedIn?: boolean } = {}) {
  const rows = new Map<string, SyncItem & { updatedAt: number }>();
  let clock = T;
  const calls: string[] = [];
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
        account: 'acct1',
      });
    }
    if (init.method === 'PUT') {
      const { items } = JSON.parse(String(init.body)) as { items: SyncItem[] };
      for (const i of items) {
        const row = rows.get(i.itemId);
        if (!row || row.clientUpdatedAt < i.clientUpdatedAt)
          rows.set(i.itemId, { ...i, updatedAt: ++clock });
      }
      return json({ items: items.map((i) => rows.get(i.itemId)) });
    }
    return json({ items: [...rows.values()], more: false, cursor: 'c' });
  });
  return { rows, calls, fetch };
}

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
    await vi.waitFor(() => expect(app.rows.get('main:fundamentals/linux')?.state).toBe('done'));

    const two = await startBrowser(app);
    expect(JSON.parse(two.storage.getItem('roadmap-progress:v1')!).topics).toEqual({
      'fundamentals/linux': 'done',
    });

    // Back on the first browser: uncheck, which must win over the older "done".
    use(one);
    store.save({ topics: {} });
    one.doc.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(app.rows.get('main:fundamentals/linux')?.state).toBe('cleared'));
    const three = await startBrowser(app);
    expect(JSON.parse(three.storage.getItem('roadmap-progress:v1')!).topics).toEqual({});
  });

  it('a free account or sync turned off makes one call and then waits a day', async () => {
    for (const opts of [{ pro: false }, { enabled: false }]) {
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

  it('a signed-out session clears the stale hint and stops', async () => {
    const app = fakeLearnApp({ signedIn: false });
    const b = await startBrowser(app);
    expect(app.calls).toEqual(['GET /api/sync/me']);
    expect(b.doc.cookie).toMatch(/dd_s=; Max-Age=0/);
  });
});
