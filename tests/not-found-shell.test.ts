import { describe, expect, it } from 'vitest';
import {
  complete,
  editDistance,
  needsIndex,
  parseBadPath,
  runCommand,
  suggestForPath,
  type ShellContext,
} from '@/lib/not-found-shell';
import type { SearchItem } from '@/lib/search-types';

const item = (type: SearchItem['type'], url: string, title: string, date?: string): SearchItem => ({
  id: url,
  type,
  url,
  title,
  description: '',
  date,
});

const ITEMS: SearchItem[] = [
  item('post', '/posts/kubernetes-ingress-explained', 'Kubernetes Ingress explained', '2026-11-01'),
  item('post', '/posts/docker-compose-healthchecks', 'Docker Compose healthchecks', '2026-11-20'),
  item('post', '/posts/terraform-state-locking', 'Terraform state locking', '2026-10-02'),
  item('guide', '/guides/introduction-to-linux', 'Introduction to Linux'),
  item('game', '/games/dns-simulator', 'DNS Simulator'),
  item('page', '/posts', 'Posts'),
];

function ctx(over: Partial<ShellContext> = {}): ShellContext {
  return {
    items: ITEMS,
    listing: [],
    search: (q) => ITEMS.filter((i) => i.title.toLowerCase().includes(q.toLowerCase())),
    path: '/nope',
    ...over,
  };
}

describe('suggestForPath', () => {
  const hrefs = (path: string) => suggestForPath(path, ITEMS).map((l) => l.href);

  it('finds a slug with a typo', () => {
    expect(hrefs('/posts/kubernets-ingress-explained')[0]).toBe(
      '/posts/kubernetes-ingress-explained'
    );
    expect(hrefs('/guides/introducton-to-linux')[0]).toBe('/guides/introduction-to-linux');
  });

  it('finds a slug with words missing or swapped, under a wrong section', () => {
    expect(hrefs('/post/kubernetes-ingress')[0]).toBe('/posts/kubernetes-ingress-explained');
    expect(hrefs('/blog/state-locking-terraform')).toContain('/posts/terraform-state-locking');
    expect(hrefs('/simulator/dns')).toContain('/games/dns-simulator');
  });

  it('turns a mistyped section into the section', () => {
    expect(hrefs('/postss')[0]).toBe('/posts');
    expect(hrefs('/simulator')[0]).toBe('/simulators');
  });

  it('ignores .md, cut-off marks and encoded paths, and never suggests the path itself', () => {
    expect(hrefs('/posts/docker-compose-healthcheck.md')[0]).toBe(
      '/posts/docker-compose-healthchecks'
    );
    expect(hrefs('/posts/docker-compose-health...')[0]).toBe('/posts/docker-compose-healthchecks');
    expect(hrefs('/posts/docker%2Dcompose%2Dhealthchecks')).toContain(
      '/posts/docker-compose-healthchecks'
    );
    expect(parseBadPath('/')).toEqual({ slug: '' });
  });

  it('returns nothing for an unrelated path', () => {
    expect(hrefs('/xq/zzzzzzzz')).toEqual([]);
  });
});

describe('runCommand', () => {
  it('lists sections and the newest pages in one', () => {
    const top = runCommand('ls', ctx());
    expect(top.listing?.map((l) => l.href)).toContain('/advent-of-devops');
    const posts = runCommand('ls posts', ctx());
    expect(posts.listing?.[0].href).toBe('/posts/docker-compose-healthchecks');
    expect(runCommand('ls postz', ctx()).lines.map((l) => ('text' in l ? l.text : ''))).toContain(
      'did you mean: ls posts'
    );
  });

  it('cd goes to a section or home, and suggests a close one', () => {
    expect(runCommand('cd posts', ctx()).navigate).toBe('/posts');
    expect(runCommand('cd simulator', ctx()).navigate).toBe('/simulators');
    expect(runCommand('cd ~', ctx()).navigate).toBe('/');
    const miss = runCommand('cd gides', ctx());
    expect(miss.navigate).toBeUndefined();
    expect(JSON.stringify(miss.lines)).toContain('cd guides');
  });

  it('search numbers the results and open follows them', () => {
    const found = runCommand('search docker', ctx());
    expect(found.listing).toHaveLength(1);
    const opened = runCommand('open 1', ctx({ listing: found.listing }));
    expect(opened.navigate).toBe('/posts/docker-compose-healthchecks');
    expect(runCommand('1', ctx({ listing: found.listing })).navigate).toBe(opened.navigate);
    expect(runCommand('open 5', ctx({ listing: found.listing })).navigate).toBeUndefined();
    expect(runCommand('search nothing-like-this', ctx()).listing).toBeUndefined();
  });

  it('waits for the index when it has not loaded', () => {
    expect(runCommand('search docker', ctx({ items: null })).waitForIndex).toBe(true);
    expect(runCommand('ls posts', ctx({ items: null })).waitForIndex).toBe(true);
    expect(needsIndex('search docker')).toBe(true);
    expect(needsIndex('ls')).toBe(false);
    expect(needsIndex('ls advent')).toBe(false);
  });

  it('answers unknown commands with the closest real one', () => {
    expect(JSON.stringify(runCommand('hlep', ctx()).lines)).toContain('did you mean: help');
    expect(JSON.stringify(runCommand('posts', ctx()).lines)).toContain('cd posts');
    expect(runCommand('clear', ctx()).clear).toBe(true);
    expect(runCommand('   ', ctx()).lines).toEqual([]);
  });
});

describe('helpers', () => {
  it('completes commands and sections', () => {
    expect(complete('sea')).toBe('search ');
    expect(complete('cd gu')).toBe('cd guides');
    expect(complete('c')).toBe('c');
  });

  it('measures edit distance', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('abc', 'abc')).toBe(0);
    expect(editDistance('a', 'abcdef', 2)).toBe(3);
  });
});
