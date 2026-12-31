import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ProPage from '@/app/pro/page';
import { FREE_ACCOUNT, PRO_ADDS, freePlanFeatures } from '@/lib/pro/free-account';
import { money, PRO_PRICING } from '@/lib/pro/pricing';

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

const page = text(renderToStaticMarkup(createElement(ProPage)));

describe('/pro: what a free account gets', () => {
  it('names the Library, skill paths, synced progress and quiz best scores', () => {
    const free = FREE_ACCOUNT.map((item) => `${item.title} ${item.text}`).join(' ');
    expect(free).toMatch(/Library/);
    expect(free).toMatch(/roadmap.*guide.*checklist.*quiz.*simulator/i);
    expect(free).toMatch(/Skill paths/);
    expect(free).toMatch(/each stage/i);
    expect(free).toMatch(/every device/i);
    expect(free).toMatch(/500 items/);
    expect(free).toMatch(/best score/i);
    expect(free).toMatch(/70%/);
    for (const item of FREE_ACCOUNT) {
      expect(page).toContain(item.title);
      expect(page).toContain(item.text);
    }
  });

  it('says what Pro adds: real labs, full exams and certificates, interviews, spaced review, teams', () => {
    const pro = PRO_ADDS.join(' ');
    for (const fact of [
      /real lab/i,
      /mock exams/i,
      /certificates/i,
      /interviews/i,
      /spaced review/i,
      /team/i,
    ]) {
      expect(pro).toMatch(fact);
    }
    for (const line of PRO_ADDS) expect(page).toContain(line);
  });

  it('does not promise what is not live for everyone yet', () => {
    // Simulators inside the learning app are still a canary (LIBRARY_EMBED).
    expect(page).not.toMatch(/simulators? (open|run|play)s? (inside|in) (Pro|the learning app)/i);
    expect(page).not.toMatch(/\d[\d,.]*\+?\s*(learners|users|engineers|students|members)/i);
  });

  it('keeps the prices from pricing.json', () => {
    const { pro, team } = PRO_PRICING!.plans;
    expect(page).toContain(money(pro.monthly.price));
    expect(page).toContain(money(team.perSeatMonth.price));
    if (PRO_PRICING!.offer) expect(page).toContain(money(pro.monthly.full));
  });
});

describe('the free plan list in the price table', () => {
  const apiList = [
    '3 reviewed quizzes every week',
    'Your devops-daily.com progress saved to your account, up to 500 items',
  ];

  it('adds the Library, skill paths and quiz best scores when the learning app does not list them', () => {
    const list = freePlanFeatures(apiList);
    expect(list.slice(0, apiList.length)).toEqual(apiList);
    expect(list.some((line) => /Library/.test(line))).toBe(true);
    expect(list.some((line) => /skill paths/i.test(line))).toBe(true);
    expect(list.some((line) => /70%/.test(line))).toBe(true);
    expect(page).toContain(list[list.length - 1]);
  });

  it('never repeats a line the learning app starts sending itself', () => {
    const later = [
      ...apiList,
      'The Library: every devops-daily.com page',
      'Skill paths with progress per stage',
      'Best quiz scores, done at 70%',
    ];
    expect(freePlanFeatures(later)).toEqual(later);
  });
});
