import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import saved from '@/lib/pro/practice.json';
import {
  parsePractice,
  practiceForPost,
  type PracticeCard as Card,
  type PracticeCatalog,
} from '@/lib/pro/practice';
import { splitAtFirstH2 } from '@/lib/split-intro';
import { parseMarkdown } from '@/lib/markdown';
import { PracticeCard } from '@/components/pro/practice-card';
import { MarkdownContent } from '@/components/markdown-content';

const FILE = path.join(process.cwd(), 'lib/pro/practice.json');
const read = () => readFileSync(FILE, 'utf8');

const card = (id: string, extra: Partial<Card> = {}): Card => ({
  id,
  kind: 'simulator',
  title: `${id} title`,
  summary: `${id} summary.`,
  url: `https://learning.devops-daily.com/practice/${id}?utm_source=devops-daily`,
  free: true,
  ...extra,
});

const catalog: PracticeCatalog = {
  schema: 1,
  tags: { docker: 'docker', kubernetes: 'kubernetes', cicd: 'ci-cd', 'ci-cd': 'ci-cd' },
  topics: {
    docker: [card('docker-terminal')],
    kubernetes: [card('kubernetes-terminal')],
    'ci-cd': [card('cicd-pipeline')],
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('practice catalog', () => {
  it('accepts the committed copy, written the way the build script writes it', () => {
    const parsed = parsePractice(saved);
    expect(parsed).not.toBeNull();
    expect(read()).toBe(`${JSON.stringify(parsed, null, 2)}\n`);
  });

  it('refuses a wrong schema, a foreign URL and a tag without its topic', () => {
    expect(parsePractice({ ...catalog, schema: 2 })).toBeNull();
    expect(
      parsePractice({
        ...catalog,
        topics: {
          ...catalog.topics,
          docker: [card('x', { url: 'https://example.com/practice/x' })],
        },
      })
    ).toBeNull();
    expect(parsePractice({ ...catalog, tags: { ...catalog.tags, helm: 'helm' } })).toBeNull();
    expect(parsePractice(null)).toBeNull();
  });

  it('keeps only the known fields', () => {
    const parsed = parsePractice({
      ...catalog,
      topics: { ...catalog.topics, docker: [{ ...card('docker-terminal'), extra: 'x' }] },
    });
    expect(parsed?.topics.docker[0]).toEqual(card('docker-terminal'));
  });
});

describe('practiceForPost', () => {
  it('uses the category before the tags', () => {
    const post = { category: { slug: 'kubernetes' }, tags: ['Docker'] };
    expect(practiceForPost(post, catalog)[0].id).toBe('kubernetes-terminal');
  });

  it('falls back to the tags, in the post order', () => {
    const post = { category: { slug: 'devops' }, tags: ['DevOps', 'Docker', 'Kubernetes'] };
    expect(practiceForPost(post, catalog)[0].id).toBe('docker-terminal');
  });

  it('matches CI/CD and ci-cd to the same topic', () => {
    expect(practiceForPost({ tags: ['CI/CD'] }, catalog)[0].id).toBe('cicd-pipeline');
    expect(practiceForPost({ tags: ['ci-cd'] }, catalog)[0].id).toBe('cicd-pipeline');
  });

  it('gives no card to a post without a matching topic', () => {
    expect(practiceForPost({ category: { slug: 'devops' }, tags: ['DevOps'] })).toEqual([]);
    expect(practiceForPost({})).toEqual([]);
  });

  it('matches real tags with the committed catalog', () => {
    expect(practiceForPost({ tags: ['Docker'] }).length).toBeGreaterThan(0);
    expect(practiceForPost({ tags: ['CI/CD'] })).toEqual(practiceForPost({ tags: ['ci-cd'] }));
  });
});

describe('splitAtFirstH2', () => {
  it('splits before the first <h2> and keeps every character', () => {
    const html = parseMarkdown(
      'Intro with a [ref link][a].\n\n## First\n\nText.\n\n## Second\n\n[a]: https://example.com\n'
    );
    const parts = splitAtFirstH2(html);
    expect(parts).not.toBeNull();
    expect(parts!.join('')).toBe(html);
    expect(parts![0]).toContain('href="https://example.com"');
    expect(parts![1].startsWith('<h2')).toBe(true);
  });

  it('refuses HTML without an <h2>, without an intro, or with an open element', () => {
    expect(splitAtFirstH2('<p>Only text.</p><h3>Small</h3>')).toBeNull();
    expect(splitAtFirstH2('<h2 id="a">First</h2><p>Text.</p>')).toBeNull();
    expect(splitAtFirstH2('<blockquote><p>Quote</p><h2>In it</h2></blockquote>')).toBeNull();
    expect(splitAtFirstH2('<div class="x"><p>Box</p><h2>In it</h2></div>')).toBeNull();
    expect(splitAtFirstH2('<ul><li><p>Item</p><h2>In it</h2></li></ul>')).toBeNull();
  });
});

describe('PracticeCard', () => {
  const three = [
    card('a', { kind: 'postgres-lab', free: false, freeSession: true, minutes: 15 }),
    card('b', { kind: 'real-lab', free: false }),
    card('c'),
    card('d'),
  ];

  it('renders nothing for an empty list', () => {
    expect(renderToStaticMarkup(createElement(PracticeCard, { cards: [], placement: 'end' }))).toBe(
      ''
    );
  });

  it('shows one card under the intro, with a <p> heading', () => {
    const html = renderToStaticMarkup(
      createElement(PracticeCard, { cards: three, placement: 'intro' })
    );
    expect(html).toContain('<p id="practice-intro-heading"');
    expect(html).toContain('aria-labelledby="practice-intro-heading"');
    expect(html).toContain('Practice this on a real Postgres');
    expect(html.match(/<li/g)).toHaveLength(1);
    expect(html).not.toContain('<h2');
  });

  it('shows up to three at the end, with labels and one link each', () => {
    const html = renderToStaticMarkup(
      createElement(PracticeCard, { cards: three, placement: 'end' })
    );
    expect(html).toContain('<h2 id="practice-end-heading"');
    expect(html.match(/<li/g)).toHaveLength(3);
    expect(html.match(/<a /g)).toHaveLength(3);
    expect(html).toContain('1 free session');
    expect(html).toContain('About 15 min');
    expect(html).toContain('>Pro<');
    expect(html).toContain('>Free<');
    expect(html).toContain(`href="${three[0].url.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('See the lab<span class="sr-only">: a title</span>');
    expect(html).toContain('Open the simulator<span class="sr-only">: c title</span>');
    expect(html).not.toContain('rel=');
    expect(html).not.toContain('\u2014');
  });

  it('picks the heading from the first card kind', () => {
    const heading = (kind: Card['kind']) =>
      renderToStaticMarkup(
        createElement(PracticeCard, { cards: [card('x', { kind })], placement: 'end' })
      );
    expect(heading('simulator')).toContain('Practice this in a free simulator');
    expect(heading('mission')).toContain('Practice this in a free simulator');
    expect(heading('real-lab')).toContain('Practice this in a real terminal');
  });

  it('sits between the intro and the first section of the post HTML', () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownContent, {
        content: 'Intro.\n\n## First\n\nText.\n',
        afterIntro: createElement(PracticeCard, { cards: [card('x')], placement: 'intro' }),
      })
    );
    const at = html.indexOf('data-practice-card="intro"');
    expect(at).toBeGreaterThan(html.indexOf('Intro.'));
    expect(at).toBeLessThan(html.indexOf('<h2'));
  });
});

describe('scripts/fetch-pro-practice.ts', () => {
  async function run(fetchImpl: () => Promise<unknown>) {
    const before = read();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(fetchImpl));
    await import('../scripts/fetch-pro-practice');
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(read()).toBe(before);
    return String(warn.mock.calls[0][0]);
  }

  it('keeps the saved copy when the request fails', async () => {
    expect(await run(() => Promise.reject(new Error('offline')))).toContain(
      'keeping the saved copy'
    );
  });

  it('keeps the saved copy on an error status', async () => {
    expect(await run(() => Promise.resolve(new Response('nope', { status: 503 })))).toContain(
      'HTTP 503'
    );
  });

  it('keeps the saved copy on an unexpected answer', async () => {
    const answer = () => Promise.resolve(Response.json({ ...catalog, schema: 2 }));
    expect(await run(answer)).toContain('unexpected answer');
  });
});
