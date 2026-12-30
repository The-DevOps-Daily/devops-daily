// @vitest-environment jsdom

import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbedClient } from '@/app/games/[slug]/embed/embed-client';
import GitQuiz from '@/components/games/git-quiz';
import { HideInGameEmbed } from '@/components/hide-in-game-embed';
import { SiteThemeProvider, useResolvedTheme } from '@/components/theme-provider';
import gitQuizJson from '@/content/quizzes/git-quiz.json';
import { embedThemeFromSearch, isGameEmbedPath } from '@/lib/games/embed-theme';
import { GAME_COMPLETE_EVENT } from '@/lib/games/game-complete';
import { PRO_ORIGIN, PRO_PROGRESS, framedByPro, proProgressMessages } from '@/lib/games/pro-embed';
import { SAVED_EVENT } from '@/lib/pro-sync/account';
import { getQuizById } from '@/lib/quiz-loader';
import { generateMetadata } from '@/app/games/[slug]/embed/page';

let pathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

// What Opsville opens: /games/<slug>/embed?embed=opsville&theme=dark&hideTitle=true&run=<id>
const OPSVILLE_QUERY = '?embed=opsville&theme=dark&hideTitle=true&run=k3x9q2m7p4w8z1v6';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function ShownTheme() {
  return createElement('p', { id: 'shown-theme' }, useResolvedTheme() ?? 'none');
}

async function render(path: string, element: ReturnType<typeof createElement>) {
  pathname = path.split('?')[0];
  window.history.replaceState(null, '', path);
  await act(async () => root.render(element));
}

function embed(Game: ComponentType = ShownTheme) {
  return createElement(
    SiteThemeProvider,
    null,
    createElement(EmbedClient, { slug: 'git-quiz', title: 'Git Command Quiz', GameComponent: Game })
  );
}

/** Clicks the first button that matches; fails the test when there is none. */
async function clickButton(match: (button: HTMLButtonElement) => boolean, what: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(match);
  if (!button) throw new Error(`no button: ${what}`);
  await act(async () => button.click());
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = '';
  window.matchMedia = vi.fn(() => ({
    matches: false,
    addListener() {},
    removeListener() {},
  })) as unknown as typeof window.matchMedia;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

describe('game embed theme', () => {
  it('matches only the embed route', () => {
    expect(isGameEmbedPath('/games/git-quiz/embed')).toBe(true);
    expect(isGameEmbedPath('/games/git-quiz/embed/')).toBe(true);
    expect(isGameEmbedPath('/games/git-quiz')).toBe(false);
    expect(isGameEmbedPath('/games/embed')).toBe(false);
    expect(isGameEmbedPath(null)).toBe(false);
  });

  it('reads ?theme=, dark by default and the visitor theme for auto', () => {
    expect(embedThemeFromSearch('')).toBe('dark');
    expect(embedThemeFromSearch('?theme=dark')).toBe('dark');
    expect(embedThemeFromSearch('?theme=light')).toBe('light');
    expect(embedThemeFromSearch('?theme=auto')).toBeUndefined();
  });

  it("shows the embed's theme and keeps the visitor's saved one", async () => {
    localStorage.setItem('theme', 'light');

    await render(`/games/git-quiz/embed${OPSVILLE_QUERY}`, embed());

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(container.querySelector('#shown-theme')?.textContent).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('light');
    expect(Object.keys(localStorage)).toEqual(['theme']);
  });

  it('saves nothing for a visitor with no saved theme', async () => {
    await render('/games/git-quiz/embed?theme=light', embed());

    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('leaves the theme to the visitor everywhere else', async () => {
    localStorage.setItem('theme', 'light');

    await render('/games/git-quiz?theme=dark', embed());

    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(container.querySelector('#shown-theme')?.textContent).toBe('light');
  });
});

describe('site extras in a game embed', () => {
  const extras = () =>
    createElement(HideInGameEmbed, null, createElement('p', { id: 'extra' }, 'popup'));

  it('are not rendered on the embed route', async () => {
    await render(`/games/git-quiz/embed${OPSVILLE_QUERY}`, extras());
    expect(container.querySelector('#extra')).toBeNull();
  });

  it('are rendered on the game page', async () => {
    await render('/games/git-quiz', extras());
    expect(container.querySelector('#extra')).not.toBeNull();
  });
});

describe('git-quiz embed', () => {
  it('uses the same quiz data as /games/git-quiz', async () => {
    expect(gitQuizJson).toEqual(await getQuizById('git-quiz'));
  });

  it('signals the end of the quiz once', async () => {
    const done = vi.fn();
    window.addEventListener(GAME_COMPLETE_EVENT, done);

    await render(`/games/git-quiz/embed${OPSVILLE_QUERY}`, embed(GitQuiz));
    await clickButton((b) => !!b.textContent?.includes('Start Quiz'), 'Start Quiz');
    expect(container.textContent).toContain(`1/${gitQuizJson.questions.length}`);

    for (let i = 0; i < gitQuizJson.questions.length; i++) {
      expect(done).not.toHaveBeenCalled();
      // The first option: its key label reads "1".
      await clickButton((b) => b.querySelector('span')?.textContent?.trim() === '1', 'option 1');
      await clickButton((b) => !!b.textContent?.includes('Submit Answer'), 'Submit Answer');
      const next = i === gitQuizJson.questions.length - 1 ? 'See Results' : 'Next Question';
      await clickButton((b) => !!b.textContent?.includes(next), next);
    }

    expect(done).toHaveBeenCalledOnce();
    window.removeEventListener(GAME_COMPLETE_EVENT, done);
  });
});

// What Pro opens: /games/<slug>/embed?embed=pro&theme=auto, in a frame on
// https://learning.devops-daily.com (the learning app's src/lib/library/embed.ts).
const PRO_QUERY = '?embed=pro&theme=auto';

describe('Pro embed: messages', () => {
  it('Pro is the learning app, and the message is for this game only', () => {
    expect(PRO_ORIGIN).toBe('https://learning.devops-daily.com');
    expect(proProgressMessages(['sim|k8s-rbac-simulator'], 'k8s-rbac-simulator')).toEqual([
      { type: PRO_PROGRESS, kind: 'sim', id: 'k8s-rbac-simulator' },
    ]);
    expect(proProgressMessages(['quiz|git-quiz', 'guide|a/b'], 'git-quiz')).toEqual([
      { type: 'dd-progress', kind: 'quiz', id: 'git-quiz' },
    ]);
    expect(proProgressMessages(['sim|other-sim', 'mark|simulator/git-quiz'], 'git-quiz')).toEqual(
      []
    );
    // A quiz saved by another page is not this game's result.
    expect(proProgressMessages(['quiz|docker-quiz'], 'k8s-rbac-simulator')).toEqual([]);
    expect(proProgressMessages('sim|git-quiz', 'git-quiz')).toEqual([]);
    expect(proProgressMessages(undefined, 'git-quiz')).toEqual([]);
  });

  it('knows Pro by the frame parent origin, or the referrer where browsers have no ancestorOrigins', () => {
    const page = (ancestors: string[] | undefined, referrer: string) => ({
      location: { ancestorOrigins: ancestors },
      document: { referrer },
    });
    expect(framedByPro(page(['https://learning.devops-daily.com'], ''))).toBe(true);
    expect(framedByPro(page(['https://evil.example'], 'https://learning.devops-daily.com/'))).toBe(
      false
    );
    expect(framedByPro(page(undefined, 'https://learning.devops-daily.com/library/sim/x'))).toBe(
      true
    );
    expect(framedByPro(page(undefined, 'https://learning.devops-daily.com.evil.example/'))).toBe(
      false
    );
    expect(framedByPro(page(undefined, 'http://learning.devops-daily.com/'))).toBe(false);
    expect(framedByPro(page(undefined, ''))).toBe(false);
    expect(framedByPro(page(undefined, 'not a url'))).toBe(false);
  });
});

describe('Pro embed: the page', () => {
  let parent: { postMessage: ReturnType<typeof vi.fn> };

  function framedIn(referrer: string) {
    parent = { postMessage: vi.fn() };
    vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as unknown as Window);
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelectorAll('[data-test-chrome]').forEach((el) => el.remove());
  });

  const saved = (ids: string[]) =>
    act(async () => {
      window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: ids }));
    });

  it('tells Pro only after sync saved the result, with Pro as the exact target origin', async () => {
    framedIn('https://learning.devops-daily.com/');
    await render(`/games/git-quiz/embed${PRO_QUERY}`, embed(GitQuiz));
    await act(async () => window.dispatchEvent(new CustomEvent(GAME_COMPLETE_EVENT)));
    expect(parent.postMessage).not.toHaveBeenCalled();

    await saved(['guide|a/01-intro', 'sim|another-game']);
    expect(parent.postMessage).not.toHaveBeenCalled();

    await saved(['quiz|git-quiz']);
    expect(parent.postMessage).toHaveBeenCalledOnce();
    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: 'dd-progress', kind: 'quiz', id: 'git-quiz' },
      'https://learning.devops-daily.com'
    );
  });

  it('never posts with a wildcard, even when another site frames ?embed=pro', async () => {
    framedIn('https://evil.example/');
    await render(`/games/git-quiz/embed${PRO_QUERY}`, embed(GitQuiz));
    await saved(['quiz|git-quiz']);
    // The browser drops it: the target origin is Pro, not the framing site.
    expect(parent.postMessage).toHaveBeenCalledOnce();
    expect(parent.postMessage.mock.calls[0][1]).toBe(PRO_ORIGIN);
  });

  it('posts nothing when it is not in a frame, or without ?embed=pro', async () => {
    const own = vi.spyOn(window, 'postMessage');
    await render(`/games/git-quiz/embed${PRO_QUERY}`, embed(GitQuiz));
    await saved(['quiz|git-quiz']);
    expect(own).not.toHaveBeenCalled();

    framedIn('https://learning.devops-daily.com/');
    await render('/games/git-quiz/embed', embed(GitQuiz));
    await saved(['quiz|git-quiz']);
    expect(parent.postMessage).not.toHaveBeenCalled();
  });

  it('in Pro shows only the game: no site header, footer, title bar, badge or site extras', async () => {
    framedIn('https://learning.devops-daily.com/');
    for (const tag of ['header', 'footer']) {
      const el = document.createElement(tag);
      el.setAttribute('data-test-chrome', '');
      document.body.prepend(el);
    }
    await render(
      `/games/git-quiz/embed${PRO_QUERY}`,
      createElement(
        SiteThemeProvider,
        null,
        createElement(EmbedClient, {
          slug: 'git-quiz',
          title: 'Git Command Quiz',
          GameComponent: GitQuiz,
        }),
        createElement(HideInGameEmbed, null, createElement('p', { id: 'extra' }, 'cookie banner'))
      )
    );
    expect(document.querySelector<HTMLElement>('header')?.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('footer')?.style.display).toBe('none');
    expect(container.querySelector('#extra')).toBeNull();
    expect(container.textContent).not.toContain('View Full Version');
    expect(container.textContent).not.toContain('Powered by');
    expect(container.textContent).toContain('Start Quiz');
  });

  it('keeps the title bar and badge when another site frames ?embed=pro', async () => {
    framedIn('https://evil.example/');
    await render(`/games/git-quiz/embed${PRO_QUERY}`, embed(GitQuiz));
    expect(container.textContent).toContain('View Full Version');
    expect(container.textContent).toContain('Powered by');
  });

  it('stays out of search: noindex, with the game page as canonical', async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'git-quiz' }) });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.alternates?.canonical).toBe('/games/git-quiz');
  });
});
