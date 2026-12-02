// @vitest-environment jsdom

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SimFocusBar,
  SimPlayArea,
  SimPreviewFrame,
  SimStartButton,
} from '@/components/games/sim-focus';
import { SIM_FOCUS_ATTR, SIM_FOCUS_HINT, isSimFocusExitKey } from '@/lib/games/sim-focus';
import { simPreviewImage } from '@/lib/games/sim-preview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const html = document.documentElement;
const playing = () => html.hasAttribute(SIM_FOCUS_ATTR);

function escape(target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

let scrolls: number[] = [];
beforeEach(() => {
  html.removeAttribute(SIM_FOCUS_ATTR);
  window.history.replaceState(null, '', '/games/docker-simulator');
  scrolls = [];
  window.scrollTo = ((x: number, y: number) => {
    scrolls.push(y);
  }) as typeof window.scrollTo;
  // Run animation frames at once.
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('#play in the page head', () => {
  it('opens the simulator before the first paint only for #play on a simulator page', () => {
    const run = (path: string) => {
      html.removeAttribute(SIM_FOCUS_ATTR);
      window.history.replaceState(null, '', path);
      new Function(SIM_FOCUS_HINT)();
      return playing();
    };
    expect(run('/games/docker-simulator')).toBe(false);
    expect(run('/games/docker-simulator#play')).toBe(true);
    expect(run('/games/docker-simulator/#play')).toBe(true);
    // Only the plain #play hash; other anchors stay on the landing page.
    expect(run('/games/docker-simulator#faq')).toBe(false);
    expect(run('/games/docker-simulator#play-now')).toBe(false);
    // The embed route has no chrome to hide; the hubs and other pages keep theirs.
    expect(run('/games/docker-simulator/embed#play')).toBe(false);
    expect(run('/games#play')).toBe(false);
    expect(run('/posts/some-post#play')).toBe(false);
  });
});

describe('Escape', () => {
  const key = (target: EventTarget | null, extra: Partial<KeyboardEvent> = {}) =>
    isSimFocusExitKey(
      {
        key: 'Escape',
        defaultPrevented: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        isComposing: false,
        target,
        ...extra,
      },
      document
    );

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('exits from the page, not from a text field, an open dialog or another key', () => {
    expect(key(document.body)).toBe(true);
    expect(key(document.body, { key: 'Enter' })).toBe(false);
    expect(key(document.body, { ctrlKey: true })).toBe(false);
    expect(key(document.body, { defaultPrevented: true })).toBe(false);

    // The terminal's own Escape leaves the prompt first.
    const input = document.createElement('input');
    document.body.append(input);
    expect(key(input)).toBe(false);

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('data-state', 'open');
    document.body.append(dialog);
    expect(key(document.body)).toBe(false);
  });
});

describe('landing page and play mode', () => {
  let container: HTMLDivElement;
  let root: Root;
  let mounts = 0;

  function Game() {
    mounts++;
    return createElement('input', { 'aria-label': 'Terminal command' });
  }

  beforeEach(() => {
    mounts = 0;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    window.matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = () =>
    act(() =>
      root.render(
        createElement(
          Fragment,
          null,
          createElement(SimFocusBar, { title: 'Docker Simulator' }),
          createElement(SimStartButton),
          createElement(SimPreviewFrame, null, createElement('img', { alt: 'preview' })),
          createElement(SimPlayArea, { title: 'Docker Simulator' }, createElement(Game))
        )
      )
    );

  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
  const prompt = () => container.querySelector('input[aria-label="Terminal command"]');
  const popTo = (url: string) =>
    act(() => {
      window.history.replaceState(null, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

  it('shows the landing page and does not run the game before Start', () => {
    render();
    expect(playing()).toBe(false);
    expect(prompt()).toBeNull();
    expect(mounts).toBe(0);
    expect(container.querySelector('[data-sim-play]')?.textContent).toContain('Loading');
  });

  it('Start opens the game with a #play entry, moves focus into it, and Exit comes back', () => {
    render();
    Object.defineProperty(window, 'scrollY', { value: 640, configurable: true });
    const length = window.history.length;
    act(() => button('Start simulator').click());
    expect(playing()).toBe(true);
    expect(window.location.hash).toBe('#play');
    expect(window.history.length).toBe(length + 1);
    expect(scrolls.at(-1)).toBe(0);
    expect(document.activeElement).toBe(prompt());

    // Exit goes back to the landing entry (no second entry), where the page was.
    const backSpy = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => popTo('/games/docker-simulator'));
    act(() => button('Exit').click());
    expect(backSpy).toHaveBeenCalledTimes(1);
    backSpy.mockRestore();
    expect(playing()).toBe(false);
    expect(window.location.hash).toBe('');
    expect(scrolls.at(-1)).toBe(640);
    expect(document.activeElement).toBe(button('Start simulator'));

    // The game stays mounted, so a second Start keeps the player's progress.
    const mounted = mounts;
    act(() => button('Start simulator').click());
    expect(playing()).toBe(true);
    expect(prompt()).not.toBeNull();
    expect(mounts).toBe(mounted);
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('a click on the preview starts the game too', () => {
    render();
    act(() => (container.querySelector('img')!.parentElement as HTMLElement).click());
    expect(playing()).toBe(true);
  });

  it('follows Back and Forward, and Escape exits', () => {
    render();
    act(() => button('Start simulator').click());
    popTo('/games/docker-simulator');
    expect(playing()).toBe(false);
    popTo('/games/docker-simulator#play');
    expect(playing()).toBe(true);

    // Escape in a text field does not exit: it leaves the prompt first.
    const input = document.createElement('input');
    container.append(input);
    escape(input);
    expect(playing()).toBe(true);

    const backSpy = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => popTo('/games/docker-simulator'));
    const event = escape();
    expect(event.defaultPrevented).toBe(true);
    expect(backSpy).toHaveBeenCalledTimes(1);
    backSpy.mockRestore();
    expect(playing()).toBe(false);
  });

  it('a #play link opens the game on load, and Exit replaces the entry instead of leaving the site', () => {
    window.history.replaceState(null, '', '/games/docker-simulator#play');
    const length = window.history.length;
    const backSpy = vi.spyOn(window.history, 'back');
    render();
    expect(playing()).toBe(true);
    expect(prompt()).not.toBeNull();
    act(() => button('Exit').click());
    expect(backSpy).not.toHaveBeenCalled();
    expect(playing()).toBe(false);
    expect(window.location.hash).toBe('');
    expect(window.history.length).toBe(length);
    backSpy.mockRestore();
  });

  it('ignores Escape on the landing page and leaves play mode when the page goes', () => {
    render();
    const event = escape();
    expect(event.defaultPrevented).toBe(false);
    act(() => button('Start simulator').click());
    act(() => root.unmount());
    expect(playing()).toBe(false);
    root = createRoot(container);
  });

  it('puts focus on the game itself, not the prompt, on a touch screen', () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes('pointer: coarse'),
      media: query,
    })) as unknown as typeof window.matchMedia;
    render();
    act(() => button('Start simulator').click());
    expect(document.activeElement).toBe(container.querySelector('[data-sim-play]'));
  });
});

describe('landing preview', () => {
  it('uses the light and dark screenshots, or the cover', () => {
    expect(simPreviewImage('linux-terminal')?.screenshot).toBe(true);
    const cover = simPreviewImage('docker-escape');
    expect(cover?.light ?? '').toMatch(
      /\/images\/games\/(previews\/docker-escape-light|docker-escape-og)\.jpg$/
    );
    expect(simPreviewImage('no-such-game')).toBeUndefined();
  });
});

describe('scroll areas', () => {
  it('contain the scroll only in focus mode', () => {
    const css = readFileSync('app/globals.css', 'utf8');
    expect(css).toMatch(
      /html\[data-sim-focus\] \[data-sim-shell\] \[data-sim-scroll\] \{\s*overscroll-behavior: contain;/
    );
  });

  it('never hold the wheel or touch on a game page', () => {
    const files = readdirSync('components/games', { recursive: true, encoding: 'utf8' }).filter(
      (f) => f.endsWith('.tsx') || f.endsWith('.ts')
    );
    expect(files.length).toBeGreaterThan(40);
    const traps = files.filter((f) =>
      /overscroll-(contain|none)|addEventListener\(\s*['"](wheel|touchmove)['"]|onWheel|onTouchMove/.test(
        readFileSync(join('components/games', f), 'utf8')
      )
    );
    expect(traps).toEqual([]);
  });
});
