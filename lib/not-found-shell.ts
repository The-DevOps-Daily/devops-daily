// The little shell on the 404 page (components/not-found-client.tsx). Pure
// functions, so the commands and the "did you mean" ranking are testable
// without a browser. Everything works off /search-index.json.

import type { SearchItem } from '@/lib/search-types';

export interface ShellLink {
  label: string;
  href: string;
  /** Shown dimmed after the link, such as the section. */
  note?: string;
}

export type ShellLine =
  | { kind: 'in'; text: string }
  | { kind: 'out' | 'err' | 'dim' | 'ok'; text: string }
  | { kind: 'links'; links: ShellLink[] };

export interface ShellContext {
  /** Null while the index is loading. */
  items: SearchItem[] | null;
  /** The last numbered list, for `open <n>`. */
  listing: ShellLink[];
  /** Full-text search over the index (Fuse on the page). */
  search: (query: string) => SearchItem[];
  path: string;
}

export interface ShellResult {
  lines: ShellLine[];
  /** Replaces the numbered list when set. */
  listing?: ShellLink[];
  navigate?: string;
  clear?: boolean;
  /** The command needs the index, which has not loaded yet. */
  waitForIndex?: boolean;
}

export interface ShellSection {
  dir: string;
  href: string;
  note: string;
  type?: SearchItem['type'];
}

export const SECTIONS: ShellSection[] = [
  { dir: 'posts', href: '/posts', note: 'articles', type: 'post' },
  { dir: 'guides', href: '/guides', note: 'step-by-step tutorials', type: 'guide' },
  { dir: 'simulators', href: '/simulators', note: 'interactive simulators', type: 'game' },
  { dir: 'advent', href: '/advent-of-devops', note: 'Advent of DevOps' },
  { dir: 'exercises', href: '/exercises', note: 'hands-on labs', type: 'exercise' },
  { dir: 'quizzes', href: '/quizzes', note: 'test yourself', type: 'quiz' },
  { dir: 'checklists', href: '/checklists', note: 'checklists', type: 'checklist' },
  { dir: 'comparisons', href: '/comparisons', note: 'tool comparisons', type: 'comparison' },
  { dir: 'news', href: '/news', note: 'weekly news digests', type: 'news' },
  { dir: 'tools', href: '/tools', note: 'small browser tools', type: 'tool' },
];

/** Section names people type that are not the real path. */
const SECTION_ALIASES: Record<string, string> = {
  post: 'posts',
  blog: 'posts',
  article: 'posts',
  articles: 'posts',
  guide: 'guides',
  tutorials: 'guides',
  games: 'simulators',
  game: 'simulators',
  simulator: 'simulators',
  sims: 'simulators',
  exercise: 'exercises',
  labs: 'exercises',
  quiz: 'quizzes',
  checklist: 'checklists',
  comparison: 'comparisons',
  tool: 'tools',
  'advent-of-devops': 'advent',
};

export const COMMANDS = ['help', 'ls', 'cd', 'search', 'open', 'pwd', 'whoami', 'clear', 'exit'];
const HIDDEN_COMMANDS = ['sudo', 'echo', 'cat', 'man', 'rm', 'vim', 'nano', 'grep', 'find'];

export const HELP_LINES: ShellLine[] = [
  { kind: 'out', text: 'help              this list' },
  { kind: 'out', text: 'ls [section]      list sections, or the newest pages in one' },
  { kind: 'out', text: 'cd <section>      go there (cd ~ goes home)' },
  { kind: 'out', text: 'search <words>    search every post, guide and simulator' },
  { kind: 'out', text: 'open <n>          open result n from the last list' },
  { kind: 'out', text: 'clear             clear the screen' },
];

/** Levenshtein distance, with an early exit once it passes `max`. */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (row[j] < best) best = row[j];
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

function closest(word: string, options: string[], maxDistance = 2): string | null {
  let best: string | null = null;
  let bestDistance = maxDistance + 1;
  for (const option of options) {
    const d = editDistance(word, option, maxDistance);
    if (d < bestDistance) {
      best = option;
      bestDistance = d;
    }
  }
  return best;
}

export function findSection(name: string): ShellSection | undefined {
  const dir = name.toLowerCase().replace(/^\/+|\/+$/g, '');
  const real = SECTION_ALIASES[dir] ?? dir;
  return SECTIONS.find((s) => s.dir === real);
}

/** Words that say nothing about which page was meant. */
const STOP_WORDS = new Set(
  'a an the to of in on for and or vs is how with your you my do what why when'.split(' ')
);

function tokens(slug: string): string[] {
  const all = slug.split(/[-_.\s]+/).filter((t) => t.length >= 2);
  const useful = all.filter((t) => !STOP_WORDS.has(t));
  return useful.length ? useful : all;
}

function tokenMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    if (a.startsWith(b) || b.startsWith(a)) return true;
    return editDistance(a, b, 1) <= 1;
  }
  return false;
}

/** The slug and section a mistyped path was probably after. */
export function parseBadPath(pathname: string): { section?: string; slug: string } {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Keep the raw path.
  }
  const parts = path
    .toLowerCase()
    .replace(/\.(md|html?)$/, '')
    .replace(/(?:\.|…|-)+$/, '')
    .split('/')
    .filter(Boolean);
  if (parts.length === 0) return { slug: '' };
  if (parts.length === 1) return { slug: parts[0] };
  return { section: parts[0], slug: parts[parts.length - 1] };
}

const TYPE_NOTE: Partial<Record<SearchItem['type'], string>> = {
  post: 'post',
  guide: 'guide',
  game: 'simulator',
  exercise: 'exercise',
  quiz: 'quiz',
  checklist: 'checklist',
  comparison: 'comparison',
  news: 'news',
  tool: 'tool',
  flashcard: 'flashcards',
  'interview-question': 'interview questions',
};

function itemLink(item: SearchItem): ShellLink {
  return { label: item.title, href: item.url, note: TYPE_NOTE[item.type] ?? item.type };
}

/**
 * Pages whose address looks like the one that was not found, best first.
 * Typo-tolerant: it compares the whole slug by edit distance and the slug's
 * words one by one, so a missing letter, a swapped word or a wrong section
 * still finds the page.
 */
export function suggestForPath(pathname: string, items: SearchItem[], limit = 5): ShellLink[] {
  const { section, slug } = parseBadPath(pathname);
  if (slug.length < 2) return [];
  const wanted = section ? findSection(section) : undefined;
  const queryTokens = tokens(slug);
  const out: ShellLink[] = [];

  // A mistyped section on its own: /postss, /simulator.
  if (!section) {
    const dir =
      findSection(slug) ??
      findSection(
        closest(
          slug,
          SECTIONS.map((s) => s.dir)
        ) ?? ''
      );
    if (dir) out.push({ label: dir.dir, href: dir.href, note: dir.note });
  }

  const scored: { item: SearchItem; score: number }[] = [];
  for (const item of items) {
    if (typeof item.url !== 'string' || item.url === pathname) continue;
    const itemSlug = item.url.toLowerCase().split('/').filter(Boolean).pop() ?? '';
    if (!itemSlug) continue;
    const longest = Math.max(slug.length, itemSlug.length);
    const maxEdits = Math.floor(longest * 0.4);
    const edits = editDistance(slug, itemSlug, maxEdits);
    const byLetters = edits > maxEdits ? 0 : 1 - edits / longest;
    // Mostly: how much of what was typed is in the page's address.
    const itemTokens = tokens(itemSlug);
    let matched = 0;
    for (const t of queryTokens) if (itemTokens.some((u) => tokenMatch(t, u))) matched++;
    const byWords =
      queryTokens.length && itemTokens.length
        ? 0.7 * (matched / queryTokens.length) + 0.3 * Math.min(1, matched / itemTokens.length)
        : 0;
    const base = Math.max(byLetters, byWords);
    const sameSection = base >= 0.5 && wanted?.type !== undefined && wanted.type === item.type;
    const score = base + (sameSection ? 0.08 : 0);
    if (score >= 0.55) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set(out.map((l) => l.href));
  for (const { item } of scored) {
    if (out.length >= limit) break;
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    out.push(itemLink(item));
  }
  return out;
}

function newestIn(section: ShellSection, items: SearchItem[], count = 10): SearchItem[] {
  return items
    .filter((i) => i.type === section.type)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .slice(0, count);
}

function numbered(links: ShellLink[]): ShellLine {
  return { kind: 'links', links };
}

/** Completes the word under the cursor: a command, or a section after ls/cd. */
export function complete(input: string): string {
  const parts = input.replace(/^\s+/, '').split(/\s+/);
  if (parts.length === 1) {
    const hits = COMMANDS.filter((c) => c.startsWith(parts[0].toLowerCase()));
    return hits.length === 1 ? `${hits[0]} ` : input;
  }
  if (parts.length === 2 && (parts[0] === 'ls' || parts[0] === 'cd')) {
    const hits = SECTIONS.map((s) => s.dir).filter((d) => d.startsWith(parts[1].toLowerCase()));
    return hits.length === 1 ? `${parts[0]} ${hits[0]}` : input;
  }
  return input;
}

export function runCommand(raw: string, ctx: ShellContext): ShellResult {
  const input = raw.trim();
  if (!input) return { lines: [] };
  const [first, ...rest] = input.split(/\s+/);
  const cmd = first.toLowerCase();
  const arg = rest.join(' ');

  // A bare number opens that result.
  if (/^\d+$/.test(cmd)) return runCommand(`open ${cmd}`, ctx);

  switch (cmd) {
    case 'help':
    case 'man':
    case '?':
      return { lines: HELP_LINES };
    case 'clear':
      return { lines: [], clear: true };
    case 'pwd':
      return { lines: [{ kind: 'out', text: `${ctx.path}  (Bit is not sure either)` }] };
    case 'whoami':
      return { lines: [{ kind: 'out', text: 'visitor. Bit says hi.' }] };
    case 'exit':
    case 'logout':
      return { lines: [{ kind: 'dim', text: 'cd ~' }], navigate: '/' };
    case 'sudo':
      return {
        lines: [
          {
            kind: 'err',
            text: 'visitor is not in the sudoers file. This incident will be reported to Bit.',
          },
        ],
      };
    case 'rm':
      return {
        lines: [
          { kind: 'err', text: 'rm: nice try. The pages are fine; this one just never existed.' },
        ],
      };
    case 'echo':
      return { lines: [{ kind: 'out', text: arg }] };
    case 'ls':
    case 'll':
    case 'dir': {
      if (!arg || arg === '~' || arg === '/' || arg === '.') {
        const links = SECTIONS.map((s) => {
          const count = s.type && ctx.items ? ctx.items.filter((i) => i.type === s.type).length : 0;
          return { label: `${s.dir}/`, href: s.href, note: count ? `${s.note}, ${count}` : s.note };
        });
        return { lines: [numbered(links)], listing: links };
      }
      const section = findSection(arg);
      if (!section) {
        const guess = closest(
          arg.toLowerCase(),
          SECTIONS.map((s) => s.dir)
        );
        return {
          lines: [
            { kind: 'err', text: `ls: cannot access '${arg}': No such file or directory` },
            ...(guess ? [{ kind: 'dim' as const, text: `did you mean: ls ${guess}` }] : []),
          ],
        };
      }
      if (!section.type) {
        const links = [{ label: section.dir, href: section.href, note: section.note }];
        return { lines: [numbered(links)], listing: links };
      }
      if (!ctx.items) return { lines: [], waitForIndex: true };
      const links = newestIn(section, ctx.items).map(itemLink);
      return {
        lines: [
          { kind: 'dim', text: `newest in ${section.dir}/ (cd ${section.dir} for all of them)` },
          numbered(links),
        ],
        listing: links,
      };
    }
    case 'cd': {
      if (!arg || arg === '~' || arg === '/' || arg === '..' || arg === '-') {
        return { lines: [], navigate: '/' };
      }
      const section = findSection(arg);
      if (section) return { lines: [], navigate: section.href };
      if (/^\d+$/.test(arg)) return runCommand(`open ${arg}`, ctx);
      const guess = closest(
        arg.toLowerCase().replace(/\/+$/, ''),
        SECTIONS.map((s) => s.dir)
      );
      return {
        lines: [
          { kind: 'err', text: `bash: cd: ${arg}: No such file or directory` },
          { kind: 'dim', text: guess ? `did you mean: cd ${guess}` : 'try: ls' },
        ],
      };
    }
    case 'search':
    case 'grep':
    case 'find': {
      if (!arg)
        return {
          lines: [
            { kind: 'err', text: 'usage: search <words>, for example: search kubernetes ingress' },
          ],
        };
      if (!ctx.items) return { lines: [], waitForIndex: true };
      const links = ctx.search(arg).slice(0, 8).map(itemLink);
      if (links.length === 0) {
        return {
          lines: [{ kind: 'err', text: `no results for "${arg}". Try fewer or shorter words.` }],
        };
      }
      return {
        lines: [
          {
            kind: 'dim',
            text: `${links.length} result${links.length === 1 ? '' : 's'}, open one with: open <n>`,
          },
          numbered(links),
        ],
        listing: links,
      };
    }
    case 'open':
    case 'cat':
    case 'less':
    case 'vim':
    case 'nano': {
      const n = Number(arg);
      if (!Number.isInteger(n) || n < 1) {
        return {
          lines: [
            {
              kind: 'err',
              text: `usage: open <n>, the number of a result${ctx.listing.length ? ` (1-${ctx.listing.length})` : ''}`,
            },
          ],
        };
      }
      const link = ctx.listing[n - 1];
      if (!link) {
        return {
          lines: [
            {
              kind: 'err',
              text: ctx.listing.length
                ? `open: ${n}: only ${ctx.listing.length} in the last list`
                : 'open: nothing listed yet. Try: ls posts, or search <words>',
            },
          ],
        };
      }
      return { lines: [{ kind: 'ok', text: `opening ${link.href}` }], navigate: link.href };
    }
    default: {
      const section = findSection(cmd);
      if (section)
        return { lines: [{ kind: 'dim', text: `that's a section. Try: cd ${section.dir}` }] };
      const guess = closest(cmd, [...COMMANDS, ...HIDDEN_COMMANDS.filter((c) => c !== 'rm')]);
      return {
        lines: [
          { kind: 'err', text: `bash: ${first}: command not found` },
          { kind: 'dim', text: guess ? `did you mean: ${guess}` : 'type help for the commands' },
        ],
      };
    }
  }
}

/** Commands that need /search-index.json before they can answer. */
export function needsIndex(raw: string): boolean {
  const [cmd, arg] = raw.trim().toLowerCase().split(/\s+/);
  if (cmd === 'search' || cmd === 'grep' || cmd === 'find') return Boolean(arg);
  if (cmd === 'ls' || cmd === 'll' || cmd === 'dir') return Boolean(findSection(arg ?? '')?.type);
  return false;
}
