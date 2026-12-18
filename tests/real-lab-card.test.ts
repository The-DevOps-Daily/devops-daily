// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RealLabCard } from '@/components/games/real-lab-card';
import { freeRealLab } from '@/lib/pro/path-cta';
import { LEARN_URL } from '@/lib/pro-sync/account';

vi.mock('next/navigation', () => ({ usePathname: () => window.location.pathname }));
vi.mock('@/lib/pro/path-cta', () => ({ freeRealLab: vi.fn(() => true) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;

afterEach(() => {
  act(() => root.unmount());
  vi.mocked(freeRealLab).mockReset();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function renderCard(path: string) {
  window.history.replaceState(null, '', path);
  const container = document.createElement('div');
  root = createRoot(container);
  act(() => root.render(createElement(RealLabCard)));
  return container;
}

describe('RealLabCard', () => {
  it('explains the verified free session and links to signup and Pro', () => {
    const card = renderCard('/games/linux-terminal');
    expect(card.querySelector('h2')?.textContent).toBe('Try it on a real machine');
    expect(card.textContent).toContain('one 20-minute session after you verify your email');
    const links = [...card.querySelectorAll('a')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Start free', `${LEARN_URL}/signup`],
      ['What Pro includes', '/pro'],
    ]);
  });

  it('stays out of the dedicated embed route even when opened directly', () => {
    expect(renderCard('/games/linux-terminal/embed').childElementCount).toBe(0);
  });

  it('stays out of ordinary pages opened in an iframe', () => {
    vi.stubGlobal('parent', {});
    expect(renderCard('/simulators').childElementCount).toBe(0);
  });

  it('does not advertise a free session when the plan excludes it', () => {
    vi.mocked(freeRealLab).mockReturnValue(false);
    expect(renderCard('/games/linux-terminal').childElementCount).toBe(0);
  });
});
