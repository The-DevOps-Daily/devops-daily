import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import saved from '@/lib/pro/pricing.json';
import { money, parsePricing, PRO_PRICING, proNavBadge } from '@/lib/pro/pricing';
import { mainNavigation } from '@/components/header/nav-items';
import { listTypes } from '@/components/pro-sync-toast';
import { toAccount } from '@/lib/pro-sync/account';

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('Pro pricing', () => {
  it('the committed copy is valid and written the way the build script writes it', () => {
    expect(PRO_PRICING).not.toBeNull();
    expect(read('lib/pro/pricing.json')).toBe(`${JSON.stringify(parsePricing(saved), null, 2)}\n`);
  });

  it('offer prices are below the full prices, annual Pro is cheaper per month', () => {
    const { pro, team } = PRO_PRICING!.plans;
    for (const price of [pro.monthly, pro.annual.perMonth, pro.annual.perYear, team.perSeatMonth]) {
      expect(price.price).toBeLessThanOrEqual(price.full);
    }
    expect(pro.annual.perMonth.full).toBeLessThan(pro.monthly.full);
    expect(pro.annual.perMonth.full * 12).toBe(pro.annual.perYear.full);
  });

  it('refuses answers with the wrong shape, so a bad answer never reaches the page', () => {
    const good = JSON.parse(JSON.stringify(saved));
    expect(parsePricing(good)).toEqual(PRO_PRICING);
    const broken = [
      null,
      [],
      'html',
      { ...good, plans: null },
      { ...good, offer: { label: '50% off' } },
      { ...good, offer: { ...good.offer, percentOff: 100 } },
      {
        ...good,
        plans: { ...good.plans, pro: { ...good.plans.pro, monthly: { full: 19, price: 25 } } },
      },
      { ...good, plans: { ...good.plans, team: { ...good.plans.team, features: [] } } },
      { ...good, plans: { ...good.plans, free: { ...good.plans.free, price: -1 } } },
    ];
    for (const raw of broken) expect(parsePricing(raw), JSON.stringify(raw)).toBeNull();
    const extra = parsePricing({ ...good, secret: 'x', offer: { ...good.offer, html: '<b>' } });
    expect(JSON.stringify(extra)).not.toMatch(/secret|html/);
  });

  it('the menu badge is the offer while it runs, and nothing after', () => {
    expect(proNavBadge()).toBe(PRO_PRICING!.offer?.label);
    expect(proNavBadge(parsePricing({ ...saved, offer: null }))).toBeUndefined();
    expect(proNavBadge(null)).toBeUndefined();
  });

  it('formats money like the learning app', () => {
    expect([money(9.5), money(19), money(0), money(7.5)]).toEqual(['$9.50', '$19', '$0', '$7.50']);
  });
});

describe('header', () => {
  it('"Pro" opens /pro on this site, with the offer badge', () => {
    const pro = mainNavigation.find((item) => item.label === 'Pro');
    expect(pro).toMatchObject({ href: '/pro', badge: proNavBadge() });
    expect(pro?.external).toBeFalsy();
  });

  it('marks a signed-in reader before paint, from the dd_s cookie only', () => {
    const layout = read('app/layout.tsx');
    const script = /const SIGNED_IN_HINT =\s*"([^"]+)"/.exec(layout)?.[1];
    expect(script).toBeTruthy();
    expect(layout).toMatch(/<script dangerouslySetInnerHTML=\{\{ __html: SIGNED_IN_HINT \}\} \/>/);
    const run = (cookie: string) => {
      const attrs: Record<string, string> = {};
      const document = {
        cookie,
        documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
      };
      new Function('document', JSON.parse(`"${script}"`))(document);
      return 'data-signed-in' in attrs;
    };
    expect(run('a=1; dd_s=1')).toBe(true);
    expect(run('dd_s=1')).toBe(true);
    for (const cookie of ['', 'dd_s=0', 'xdd_s=1', 'dd_s=11'])
      expect(run(cookie), cookie).toBe(false);
    expect(read('app/globals.css')).toMatch(/html\[data-signed-in\] \.account-out-hint/);
  });

  it('reads the menu fields from /me and nothing else', () => {
    expect(
      toAccount({
        signedIn: true,
        pro: true,
        enabled: true,
        firstName: 'Alex',
        initials: 'am',
        email: 'x',
      })
    ).toEqual({ firstName: 'Alex', initials: 'AM', pro: true, sync: true });
    expect(toAccount({ signedIn: true, pro: false, enabled: true })).toEqual({
      firstName: '',
      initials: '?',
      pro: false,
      sync: false,
    });
    expect(toAccount({ signedIn: false })).toBeNull();
    expect(toAccount(null)).toBeNull();
  });

  it('sign in and sign out come back to this page on devops-daily.com', async () => {
    vi.stubGlobal('window', {
      location: {
        hostname: 'devops-daily.com',
        origin: 'https://devops-daily.com',
        pathname: '/checklists/aws-security',
        search: '?a=1',
        hash: '#x',
      },
    });
    const { signInUrl, signOutUrl, signUpUrl } = await import('@/lib/pro-sync/account');
    const page = encodeURIComponent('https://devops-daily.com/checklists/aws-security?a=1#x');
    expect(signInUrl()).toBe(`https://learning.devops-daily.com/auth/sign-in?next=${page}`);
    expect(signUpUrl()).toBe(`https://learning.devops-daily.com/auth/sign-up?next=${page}`);
    expect(signOutUrl()).toBe(`https://learning.devops-daily.com/sign-out?next=${page}`);
  });
});

describe('sync indicator', () => {
  it('names the synced types in plain words', () => {
    expect(listTypes(['roadmap', 'guide', 'checklist'])).toBe('roadmaps, guides and checklists');
    expect(listTypes(['interview'])).toBe('interview questions');
    expect(listTypes(['sim', 'quiz'])).toBe('simulators and quizzes');
    expect(listTypes([])).toBe('this site');
  });

  it('shows only on types that sync today, never on simulators or quizzes', () => {
    const users = [
      'components/checklists/checklist-progress.tsx',
      'components/exercise-detail-client.tsx',
      'components/guide-sidebar.tsx',
      'components/interview-questions/question-practice.tsx',
    ];
    for (const file of users) expect(read(file), file).toMatch(/<SyncStatus/);
    for (const file of [
      'components/games/sim/sim-complete.tsx',
      'components/games/generic-quiz.tsx',
    ]) {
      let source = '';
      try {
        source = read(file);
      } catch {
        continue;
      }
      expect(source, file).not.toMatch(/SyncStatus|useProSync/);
    }
  });
});

describe('/pro page', () => {
  it('has its hero art, canonical URL and sitemap entry', () => {
    const page = read('app/pro/page.tsx');
    expect(page).toMatch(/<HeroArt name="pro" \/>/);
    expect(page).toMatch(/canonical: '\/pro'/);
    expect(read('app/sitemap.ts')).toMatch(/\$\{baseUrl\}\/pro`/);
  });
});
