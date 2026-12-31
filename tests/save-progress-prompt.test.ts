import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SaveProgressPrompt } from '@/components/save-progress-prompt';
import { EmbedProvider } from '@/lib/games/embed-context';
import {
  SAVE_PROMPT_ATTR,
  SAVE_PROMPT_HINT,
  SAVE_PROMPT_KEY,
  dismissSavePrompt,
  savePromptDismissed,
  savePromptVisible,
} from '@/lib/save-progress-prompt';

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

function memoryStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('when the prompt shows', () => {
  it('shows to signed-out visitors, and while the account is still loading', () => {
    expect(savePromptVisible({ embedded: false, account: 'out', dismissed: false })).toBe(true);
    expect(savePromptVisible({ embedded: false, account: 'loading', dismissed: false })).toBe(true);
  });

  it('is hidden for signed-in readers', () => {
    expect(savePromptVisible({ embedded: false, account: 'in', dismissed: false })).toBe(false);
  });

  it('is hidden once dismissed', () => {
    expect(savePromptVisible({ embedded: false, account: 'out', dismissed: true })).toBe(false);
  });

  it('is hidden in an embed, the Pro frame included', () => {
    expect(savePromptVisible({ embedded: true, account: 'out', dismissed: false })).toBe(false);
  });
});

describe('dismissal', () => {
  it('is remembered in localStorage and hides every prompt on the page at once', () => {
    const store = memoryStorage();
    const attrs: Record<string, string> = {};
    const root = { setAttribute: (k: string, v: string) => (attrs[k] = v) };
    expect(savePromptDismissed(store)).toBe(false);
    dismissSavePrompt(store, root);
    expect(store.getItem(SAVE_PROMPT_KEY)).toBe('1');
    expect(savePromptDismissed(store)).toBe(true);
    expect(SAVE_PROMPT_ATTR in attrs).toBe(true);
  });

  it('blocked storage reads as not dismissed and never throws', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(savePromptDismissed(blocked)).toBe(false);
    expect(savePromptDismissed(null)).toBe(false);
    expect(() => dismissSavePrompt(blocked, { setAttribute: () => {} })).not.toThrow();
  });

  it('the head script hides a dismissed prompt before paint, so nothing moves', () => {
    const run = (seed: Record<string, string>) => {
      const attrs: Record<string, string> = {};
      const document = {
        documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
      };
      new Function('document', 'localStorage', SAVE_PROMPT_HINT)(document, memoryStorage(seed));
      return SAVE_PROMPT_ATTR in attrs;
    };
    expect(run({ [SAVE_PROMPT_KEY]: '1' })).toBe(true);
    expect(run({})).toBe(false);
    expect(run({ [SAVE_PROMPT_KEY]: '0' })).toBe(false);
    expect(() =>
      new Function('document', 'localStorage', SAVE_PROMPT_HINT)({}, null)
    ).not.toThrow();

    const layout = read('app/layout.tsx');
    expect(layout).toMatch(
      /<script dangerouslySetInnerHTML=\{\{ __html: SAVE_PROMPT_HINT \}\} \/>/
    );
    const css = read('app/globals.css');
    expect(css).toMatch(new RegExp(`html\\[${SAVE_PROMPT_ATTR}\\] \\.save-progress-prompt`));
    expect(css).toMatch(/html\[data-signed-in\] \.account-out-hint/);
  });
});

describe('the prompt', () => {
  it('is in the static HTML with a free sign-up link, hidden by CSS for signed-in readers', () => {
    const html = renderToStaticMarkup(createElement(SaveProgressPrompt));
    expect(html).toContain('save-progress-prompt');
    expect(html).toContain('account-out-hint');
    expect(html).toContain('Create a free account');
    expect(html).toContain('href="https://learning.devops-daily.com/auth/sign-up"');
    expect(html).toMatch(/<button[^>]*aria-label="Dismiss"/);
  });

  it('renders nothing inside an embed', () => {
    for (const host of ['other', 'opsville'] as const) {
      const html = renderToStaticMarkup(
        createElement(EmbedProvider, { host }, createElement(SaveProgressPrompt))
      );
      expect(html, host).toBe('');
    }
  });

  it('sits next to the progress on simulators, quizzes and learning paths', () => {
    // Quizzes end on SimComplete too (components/games/generic-quiz.tsx).
    expect(read('components/games/generic-quiz.tsx')).toMatch(/<SimComplete/);
    expect(read('components/games/sim/sim-complete.tsx')).toMatch(/<SaveProgressPrompt/);
    expect(read('components/learning-paths/path-progress-card.tsx')).toMatch(/<SaveProgressPrompt/);
  });
});
