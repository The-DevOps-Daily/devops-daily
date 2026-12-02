// @vitest-environment jsdom

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SimFocusBar, SimFocusButton } from '@/components/games/sim-focus';
import {
  SIM_FOCUS_ATTR,
  SIM_FOCUS_HINT,
  SIM_FOCUS_KEY,
  isSimFocusExitKey,
  readSimFocus,
  saveSimFocus,
} from '@/lib/games/sim-focus';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const html = document.documentElement;
const focusOn = () => html.hasAttribute(SIM_FOCUS_ATTR);

const throwingStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

function escape(target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute(SIM_FOCUS_ATTR);
  window.scrollTo = () => {};
});

describe('saved choice', () => {
  it('reads and writes the choice, and survives blocked storage', () => {
    expect(readSimFocus(localStorage)).toBe(false);
    saveSimFocus(localStorage, true);
    expect(localStorage.getItem(SIM_FOCUS_KEY)).toBe('1');
    expect(readSimFocus(localStorage)).toBe(true);
    saveSimFocus(localStorage, false);
    expect(localStorage.getItem(SIM_FOCUS_KEY)).toBeNull();

    expect(readSimFocus(throwingStorage)).toBe(false);
    expect(() => saveSimFocus(throwingStorage, true)).not.toThrow();
    expect(readSimFocus(null)).toBe(false);
  });

  it('turns focus mode on in the head only on a simulator page', () => {
    const run = (path: string) => {
      html.removeAttribute(SIM_FOCUS_ATTR);
      window.history.replaceState(null, '', path);
      new Function(SIM_FOCUS_HINT)();
      return focusOn();
    };
    expect(run('/games/docker-simulator')).toBe(false);
    localStorage.setItem(SIM_FOCUS_KEY, '1');
    expect(run('/games/docker-simulator')).toBe(true);
    expect(run('/games/docker-simulator/')).toBe(true);
    // The embed route has no chrome to hide; the hubs and other pages keep theirs.
    expect(run('/games/docker-simulator/embed')).toBe(false);
    expect(run('/games')).toBe(false);
    expect(run('/posts/some-post')).toBe(false);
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

describe('focus button and bar', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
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
          createElement('div', { 'data-sim-focus-open': '' }, createElement(SimFocusButton))
        )
      )
    );

  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

  it('toggles focus mode, keeps the choice and exits on Escape', () => {
    render();
    expect(focusOn()).toBe(false);
    expect(container.querySelector('[data-sim-focus-bar]')?.textContent).toContain(
      'Docker Simulator'
    );

    act(() => button('Focus').click());
    expect(focusOn()).toBe(true);
    expect(localStorage.getItem(SIM_FOCUS_KEY)).toBe('1');
    expect(document.activeElement).toBe(button('Exit focus'));

    // Escape in a text field does not exit.
    const input = document.createElement('input');
    container.append(input);
    escape(input);
    expect(focusOn()).toBe(true);

    const event = escape();
    expect(event.defaultPrevented).toBe(true);
    expect(focusOn()).toBe(false);
    expect(localStorage.getItem(SIM_FOCUS_KEY)).toBeNull();
    expect(document.activeElement).toBe(button('Focus'));

    act(() => button('Focus').click());
    act(() => button('Exit focus').click());
    expect(focusOn()).toBe(false);
  });

  it('applies the saved choice on mount and drops it when the page goes', () => {
    localStorage.setItem(SIM_FOCUS_KEY, '1');
    render();
    expect(focusOn()).toBe(true);
    act(() => root.unmount());
    expect(focusOn()).toBe(false);
    root = createRoot(container);
  });

  it('ignores Escape while focus mode is off', () => {
    render();
    const event = escape();
    expect(event.defaultPrevented).toBe(false);
    expect(focusOn()).toBe(false);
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
