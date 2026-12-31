import { afterEach, describe, expect, it, vi } from 'vitest';
import { hubDays, openAtBuild, scenarioFile } from '@/lib/k8s30/content';
import { GET, generateStaticParams } from '@/app/challenges/kubernetes-30/scenarios/[file]/route';
import {
  K8S30_SCENARIO_HINT,
  dayId,
  isOpen,
  openDayCount,
  opensAt,
  parseDayId,
  playHref,
  simItemId,
  streak,
} from '@/lib/k8s30/schedule';
import { ADAPTERS, isSlug } from '@/lib/pro-sync/content';

const at = (iso: string) => Date.parse(iso);

describe('30 Days of Kubernetes schedule', () => {
  it('opens day N at 00:00 UTC on 18 Jan 2027 + N - 1', () => {
    expect(new Date(opensAt(1)).toISOString()).toBe('2027-01-18T00:00:00.000Z');
    expect(new Date(opensAt(30)).toISOString()).toBe('2027-02-16T00:00:00.000Z');
    expect(isOpen(1, at('2027-01-17T23:59:59Z'))).toBe(false);
    expect(isOpen(1, at('2027-01-18T00:00:00Z'))).toBe(true);
    expect(isOpen(2, at('2027-01-18T23:00:00Z'))).toBe(false);
    expect(openDayCount(at('2027-01-01T00:00:00Z'))).toBe(0);
    expect(openDayCount(at('2027-01-20T12:00:00Z'))).toBe(3);
    expect(openDayCount(at('2027-06-01T00:00:00Z'))).toBe(30);
  });

  it('takes only day01..day30 from the URL', () => {
    expect(parseDayId('day01')).toBe(1);
    expect(parseDayId('day30')).toBe(30);
    for (const bad of ['day00', 'day31', 'day1', 'Day01', '', null, 'day01x'])
      expect(parseDayId(bad)).toBeNull();
    expect(playHref(7)).toBe('/games/kubernetes-terminal-simulator?scenario=day07');
    const hint = new Function('location', 'document', K8S30_SCENARIO_HINT);
    const set = vi.fn();
    hint(
      { search: '?scenario=day07&utm_source=x&utm_campaign=k8s30' },
      { documentElement: { setAttribute: set } }
    );
    hint({ search: '?scenario=day31' }, { documentElement: { setAttribute: set } });
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('saves each day as a sim item free accounts can sync', () => {
    for (let day = 1; day <= 30; day++) {
      expect(isSlug(simItemId(day))).toBe(true);
      expect(ADAPTERS.sim.ownerOf(simItemId(day))).toBe('all');
    }
    expect(simItemId(3)).toBe(`k8s30-${dayId(3)}`);
  });

  it('counts the streak back from the newest open day', () => {
    const now = at('2027-01-22T10:00:00Z'); // day 5 is open
    expect(streak(new Set([1, 2, 3, 4, 5]), now)).toBe(5);
    expect(streak(new Set([2, 3, 4]), now)).toBe(3); // today not solved yet: still counts
    expect(streak(new Set([1, 2, 3, 5]), now)).toBe(1);
    expect(streak(new Set([1, 2]), now)).toBe(0);
    expect(streak(new Set(), now)).toBe(0);
    expect(streak(new Set([1]), at('2027-01-10T00:00:00Z'))).toBe(0);
  });
});

describe('30 Days of Kubernetes build-time lock', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const main = () => {
    vi.stubEnv('CF_PAGES_BRANCH', 'main');
    vi.stubEnv('K8S30_PREVIEW', '');
  };

  it('puts a day in the build 20 minutes before it opens, not earlier', () => {
    main();
    expect(openAtBuild(3, at('2027-01-19T23:39:00Z'))).toBe(false);
    expect(openAtBuild(3, at('2027-01-19T23:40:00Z'))).toBe(true);
  });

  it('opens every day only for an explicit review build, not public branch previews', () => {
    vi.stubEnv('CF_PAGES_BRANCH', 'feat-k8s30');
    vi.stubEnv('K8S30_PREVIEW', '');
    expect(openAtBuild(30, at('2026-12-31T00:00:00Z'))).toBe(false);
    vi.stubEnv('K8S30_PREVIEW', '1');
    expect(openAtBuild(30, at('2026-12-31T00:00:00Z'))).toBe(true);
  });

  it('keeps the answer and the title of an unopened day out of the build', async () => {
    main();
    const before = at('2027-01-18T12:00:00Z');
    expect(scenarioFile(2, before)).toEqual({
      id: 'day02',
      day: 2,
      date: '2027-01-19',
      locked: true,
    });
    const days = hubDays(before);
    expect(days[0].title).toBeTruthy();
    expect(days.slice(1).every((d) => d.title === undefined && d.difficulty === undefined)).toBe(
      true
    );

    vi.useFakeTimers();
    vi.setSystemTime(new Date(before));
    expect(generateStaticParams()).toHaveLength(30);
    const locked = await (
      await GET(new Request('http://x'), { params: Promise.resolve({ file: 'day02.json' }) })
    ).text();
    expect(JSON.parse(locked)).toEqual({ id: 'day02', day: 2, date: '2027-01-19', locked: true });
    const open = JSON.parse(
      await (
        await GET(new Request('http://x'), { params: Promise.resolve({ file: 'day01.json' }) })
      ).text()
    );
    expect(open.fix.length).toBeGreaterThan(0);
    expect(open.explanation.why).toBeTruthy();
  });
});
