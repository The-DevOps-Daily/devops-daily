'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Bit } from '@/components/bit';
import { pickLostPose, type BitState } from '@/lib/bit';
import { cutOffPrefix, matchCutOffPath } from '@/lib/cut-off-links';
import { securityFallback } from '@/lib/security/links';
import {
  complete,
  needsIndex,
  runCommand,
  suggestForPath,
  type ShellLine,
  type ShellLink,
} from '@/lib/not-found-shell';
import { createSearchIndex } from '@/lib/search';
import type { SearchItem } from '@/lib/search-types';
import { cn } from '@/lib/utils';

const noSubscription = () => () => {};

/**
 * The static HTML shows Bit unplugged; after hydration each visit picks one
 * of the three lost poses. Same 96 px box, so nothing moves. With reduced
 * motion Bit keeps the first pose.
 */
const SERVER_POSE: BitState = 'unplugged';
let visitPose: BitState | null = null;
function clientPose(): BitState {
  if (!visitPose) {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    visitPose = reduce ? SERVER_POSE : pickLostPose(Math.random());
  }
  return visitPose;
}

const QUICK_LINKS = [
  { label: 'Posts', href: '/posts', note: 'articles' },
  { label: 'Guides', href: '/guides', note: 'tutorials' },
  { label: 'Simulators', href: '/simulators', note: 'hands-on' },
  { label: 'Advent of DevOps', href: '/advent-of-devops', note: '25 days' },
];

/** Tap targets for phones; "search " only fills the prompt. */
const BUTTONS = ['help', 'ls', 'ls posts', 'search ', 'cd ~'];

interface Entry {
  id: number;
  line: ShellLine;
}

const LINE_CLASS: Record<Exclude<ShellLine['kind'], 'links'>, string> = {
  in: 'text-foreground',
  out: 'whitespace-pre-wrap text-foreground',
  err: 'text-red-600 dark:text-red-400',
  dim: 'text-muted-foreground',
  ok: 'text-green-700 dark:text-green-400',
};

function Line({ line }: { line: ShellLine }) {
  if (line.kind === 'in') {
    return (
      <p className="break-all">
        <span className="text-green-600 dark:text-green-500">$</span> {line.text}
      </p>
    );
  }
  if (line.kind === 'links') {
    return (
      <ol className="space-y-0.5">
        {line.links.map((link, i) => (
          <li key={link.href + i} className="flex gap-2">
            <span className="shrink-0 tabular-nums text-muted-foreground">[{i + 1}]</span>
            <span className="min-w-0">
              <Link href={link.href} className="text-primary hover:underline">
                {link.label}
              </Link>
              {link.note && <span className="text-muted-foreground"> # {link.note}</span>}
            </span>
          </li>
        ))}
      </ol>
    );
  }
  return <p className={cn('break-words', LINE_CLASS[line.kind])}>{line.text}</p>;
}

/**
 * The 404 page: Bit is lost too, next to a small working shell. The page is
 * static and rendered once for every path, so the real path, the "did you
 * mean" list and the commands all run in the browser, off /search-index.json.
 */
export function NotFoundClient({ santa = false }: { santa?: boolean }) {
  const router = useRouter();
  const path = useSyncExternalStore(
    noSubscription,
    () => window.location.pathname || '/',
    () => '/'
  );
  const pose = useSyncExternalStore(noSubscription, clientPose, () => SERVER_POSE);
  const [loaded, setLoaded] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyAt, setHistoryAt] = useState(-1);
  // Read by the commands, which run from event handlers and the index load.
  const items = useRef<SearchItem[] | null>(null);
  const fuse = useRef<ReturnType<typeof createSearchIndex> | null>(null);
  const listing = useRef<ShellLink[]>([]);
  const pending = useRef<string | null>(null);
  const nextId = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const push = (lines: ShellLine[]) => {
    setEntries((prev) => [...prev, ...lines.map((line) => ({ id: nextId.current++, line }))]);
  };

  const search = (query: string) =>
    fuse.current ? fuse.current.search(query, { limit: 8 }).map((r) => r.item) : [];

  function execute(raw: string, echo = true) {
    const command = raw.trim();
    if (echo) {
      push([{ kind: 'in', text: command }]);
      if (command) setHistory((h) => (h[h.length - 1] === command ? h : [...h, command]));
      setHistoryAt(-1);
    }
    if (!command) return;
    if (!items.current && needsIndex(command)) {
      pending.current = command;
      push([{ kind: 'dim', text: 'reading the search index...' }]);
      return;
    }
    const result = runCommand(command, {
      items: items.current,
      listing: listing.current,
      search,
      path: window.location.pathname || '/',
    });
    if (result.clear) setEntries([]);
    else push(result.lines);
    if (result.listing) listing.current = result.listing;
    if (result.navigate) router.push(result.navigate);
  }

  /** What Bit says first: the Markdown hint and pages with a similar address. */
  function opening(current: string, list: SearchItem[]): ShellLine[] {
    const lines: ShellLine[] = [];
    if (current.endsWith('.md')) {
      const stripped = current.replace(/\.md$/, '');
      // Only a plain site-relative path: `//host/x.md` would leave the site.
      if (/^\/(?!\/)[\w./-]*$/.test(stripped)) {
        lines.push({ kind: 'dim', text: '# the Markdown copy is not here, the page might be:' });
        lines.push({ kind: 'links', links: [{ label: stripped, href: stripped }] });
      }
    }
    const cutOff = matchCutOffPath(
      current,
      list.map((i) => i.url)
    ).map((href) => ({ label: href, href }));
    const seen = new Set<string>();
    const found = [...cutOff, ...suggestForPath(current, list)]
      .filter((l) => !seen.has(l.href) && seen.add(l.href))
      .slice(0, 5);
    if (found.length) {
      lines.push({
        kind: 'dim',
        text: '# Bit sniffed around and found pages with a similar address:',
      });
      lines.push({ kind: 'links', links: found });
      listing.current = found;
    } else {
      lines.push({ kind: 'dim', text: '# nothing close to that address. Try: search <words>' });
    }
    lines.push({ kind: 'dim', text: '# type help, or tap a command below' });
    return lines;
  }

  // Load the index; a cut-off link with one match goes straight there.
  useEffect(() => {
    // A CVE or product page newer than this build: the API-backed view has it.
    const security = securityFallback(window.location.pathname || '/');
    if (security) {
      window.location.replace(security + window.location.hash);
      return;
    }
    let cancelled = false;
    fetch('/search-index.json')
      .then((res) => (res.ok ? (res.json() as Promise<SearchItem[]>) : []))
      .catch(() => [] as SearchItem[])
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data.filter((i) => typeof i?.url === 'string') : [];
        const current = window.location.pathname || '/';
        if (!current.endsWith('.md') && cutOffPrefix(current)) {
          const matches = matchCutOffPath(
            current,
            list.map((i) => i.url)
          );
          if (matches.length === 1) {
            window.location.replace(matches[0] + window.location.search + window.location.hash);
            return;
          }
        }
        items.current = list;
        fuse.current = list.length ? createSearchIndex(list) : null;
        setLoaded(true);
        push(opening(current, list));
        // Run what was typed while the index loaded.
        const waiting = pending.current;
        pending.current = null;
        if (waiting) execute(waiting, false);
      });
    return () => {
      cancelled = true;
    };
    // Once, on load; execute and opening only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Desktop gets the cursor in the prompt; phones keep the keyboard down.
  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)').matches)
      inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [entries]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    execute(input);
    setInput('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (!history.length) return;
      event.preventDefault();
      const up = event.key === 'ArrowUp';
      const at = historyAt === -1 ? (up ? history.length - 1 : -1) : historyAt + (up ? -1 : 1);
      const clamped = at < 0 ? (up ? 0 : -1) : at >= history.length ? -1 : at;
      setHistoryAt(clamped);
      setInput(clamped === -1 ? '' : history[clamped]);
    } else if (event.key === 'Tab' && input.trim()) {
      const next = complete(input);
      // Only keep Tab when it completed something; otherwise it moves focus.
      if (next !== input) {
        event.preventDefault();
        setInput(next);
      }
    } else if (event.key === 'l' && event.ctrlKey) {
      event.preventDefault();
      setEntries([]);
    }
  };

  const tap = (command: string) => {
    if (command.endsWith(' ')) {
      setInput(command);
      inputRef.current?.focus();
      return;
    }
    execute(command);
  };

  return (
    <main className="flex min-h-[70vh] justify-center px-4 py-10">
      <div className="w-full max-w-3xl">
        <div className="mb-5 flex items-center gap-4">
          <Bit
            state={pose}
            accessory={santa ? 'santa' : undefined}
            size={96}
            className="shrink-0"
          />
          <div className="min-w-0">
            <p className="font-mono text-xs text-muted-foreground">{'// 404'}</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Bit can&apos;t find this page
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              It moved, or the link has a typo. Ask the shell below:{' '}
              <code className="font-mono text-foreground">search</code>,{' '}
              <code className="font-mono text-foreground">ls</code> or{' '}
              <code className="font-mono text-foreground">help</code>.
            </p>
          </div>
        </div>

        <div
          className="overflow-hidden rounded-md border bg-card font-mono text-[13px] sm:text-sm"
          onClick={(event) => {
            if (!(event.target as HTMLElement).closest('a, button')) inputRef.current?.focus();
          }}
        >
          <div className="flex items-center gap-2 border-b bg-muted/60 px-4 py-2.5">
            <div className="flex gap-1.5" aria-hidden="true">
              <div className="h-3 w-3 rounded-full bg-red-400/70" />
              <div className="h-3 w-3 rounded-full bg-yellow-400/70" />
              <div className="h-3 w-3 rounded-full bg-green-400/70" />
            </div>
            <span className="ml-2 text-xs text-muted-foreground">bit@devops-daily: ~ (404)</span>
          </div>
          <div
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-label="Shell output"
            className="max-h-[55vh] space-y-1.5 overflow-y-auto p-4 sm:p-5"
          >
            <p className="break-all">
              <span className="text-green-600 dark:text-green-500">$</span>{' '}
              <span className="text-muted-foreground">cd {path}</span>
            </p>
            <p className="break-all pl-4 text-red-600 dark:text-red-400">
              bash: cd: {path}: No such file or directory
            </p>
            {!loaded && (
              <p className="text-muted-foreground"># looking for pages with a similar address...</p>
            )}
            {entries.map((entry) => (
              <Line key={entry.id} line={entry.line} />
            ))}
          </div>
          <form onSubmit={onSubmit} className="flex items-center gap-2 border-t px-4 py-3 sm:px-5">
            <label htmlFor="not-found-shell" className="sr-only">
              Command
            </label>
            <span aria-hidden="true" className="text-green-600 dark:text-green-500">
              $
            </span>
            <input
              id="not-found-shell"
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onKeyDown}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              placeholder="type help"
              className="min-w-0 flex-1 bg-transparent text-foreground caret-primary outline-none placeholder:text-muted-foreground/60"
            />
          </form>
        </div>

        <div className="mt-3 flex flex-wrap gap-2" aria-label="Commands">
          {BUTTONS.map((command) => (
            <button
              key={command}
              type="button"
              onClick={() => tap(command)}
              className="h-9 rounded-md border bg-card px-3 font-mono text-xs text-foreground transition-colors hover:border-primary/50 hover:text-primary"
            >
              {command.endsWith(' ') ? `${command.trim()}...` : command}
            </button>
          ))}
        </div>

        <nav aria-label="Popular sections" className="mt-8">
          <p className="mb-2 font-mono text-xs text-muted-foreground"># or start somewhere good</p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {QUICK_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="block rounded-md border bg-card px-3 py-2.5 transition-colors hover:border-primary/50"
                >
                  <span className="block font-medium">{link.label}</span>
                  <span className="block font-mono text-xs text-muted-foreground">{link.note}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          <Link href="/" className="font-mono transition-colors hover:text-primary">
            <span className="text-green-600 dark:text-green-500">$</span> cd ~
          </Link>
        </p>
      </div>
    </main>
  );
}
