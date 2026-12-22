'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, Loader2, RotateCcw, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CVE_LIST_CLASS, CveRow } from '@/components/security/cve-row';
import { getProducts, listCves, normalizeCveId, type CveFilters } from '@/lib/security/api';
import { cvePath, hasStaticPage, type StaticRule } from '@/lib/security/links';
import { daysBefore } from '@/lib/security/format';
import {
  SEVERITIES,
  type CveListItem,
  type SecurityProduct,
  type Severity,
} from '@/lib/security/types';
import { cn } from '@/lib/utils';

const PERIODS = [
  { id: '', label: 'Any time' },
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 90 days' },
  { id: '365', label: 'Last year' },
] as const;

type Period = (typeof PERIODS)[number]['id'];

export interface SearchState {
  q: string;
  severity: Severity | '';
  product: string;
  kev: boolean;
  period: Period;
}

const EMPTY: SearchState = { q: '', severity: '', product: '', kev: false, period: '' };

/** URL query to state; unknown values are ignored. */
export function stateFromQuery(
  search: string,
  products: Set<string>,
  /** Without a product list (API down at build time) keep any well-formed slug. */
  lenient = false
): SearchState {
  const p = new URLSearchParams(search);
  const sev = p.get('severity') ?? '';
  const prod = p.get('product') ?? '';
  const period = p.get('period') ?? '';
  return {
    q: (p.get('q') ?? '').slice(0, 120),
    severity: (SEVERITIES as string[]).includes(sev) ? (sev as Severity) : '',
    product: products.has(prod) || (lenient && /^[a-z0-9-]{1,60}$/.test(prod)) ? prod : '',
    kev: p.get('kev') === '1',
    period: PERIODS.some((x) => x.id === period) ? (period as Period) : '',
  };
}

export function stateToQuery(s: SearchState): string {
  const p = new URLSearchParams();
  if (s.q.trim()) p.set('q', s.q.trim());
  if (s.severity) p.set('severity', s.severity);
  if (s.product) p.set('product', s.product);
  if (s.kev) p.set('kev', '1');
  if (s.period) p.set('period', s.period);
  return p.toString();
}

export function stateToFilters(s: SearchState, today: string): CveFilters {
  return {
    q: s.q,
    severity: s.severity,
    product: s.product,
    kev: s.kev,
    // "Last 7 days" is today and the 6 days before it.
    from: s.period ? daysBefore(today, Number(s.period) - 1) : undefined,
  };
}

type Status = 'loading' | 'ready' | 'error';

interface Result {
  key: string;
  items: CveListItem[];
  next: string | null;
  error: boolean;
}

interface SecuritySearchProps {
  products: SecurityProduct[];
  rule: StaticRule;
  /** Product page: fixed product, no product filter, no URL sync. */
  fixedProduct?: string;
  className?: string;
  /** Shown in place of the results until something is searched or filtered. */
  children?: ReactNode;
}

/** A CVE ID, or the start of one: it is opened on submit, not searched while typing. */
const CVE_ID_START = /^cve[-\s\d]*$/i;

const selectClass =
  'h-9 rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

export function SecuritySearch({
  products: built,
  rule,
  fixedProduct,
  className,
  children,
}: SecuritySearchProps) {
  // The build had no product list (API down): read it in the browser.
  const [fetched, setFetched] = useState<SecurityProduct[] | null>(null);
  useEffect(() => {
    if (built.length) return;
    const ctrl = new AbortController();
    getProducts(ctrl.signal)
      .then(setFetched)
      .catch(() => {});
    return () => ctrl.abort();
  }, [built.length]);
  const products = useMemo(() => (built.length ? built : (fetched ?? [])), [built, fetched]);
  const names = useMemo(
    () => Object.fromEntries(products.map((p) => [p.slug, p.name])),
    [products]
  );
  const slugs = useMemo(() => new Set(products.map((p) => p.slug)), [products]);
  const byCategory = useMemo(() => {
    const map = new Map<string, SecurityProduct[]>();
    for (const p of products) map.set(p.category_name, [...(map.get(p.category_name) ?? []), p]);
    return [...map.entries()];
  }, [products]);

  // The page is static: the filters in the address are only known in the
  // browser, so the page wraps this component in <Suspense>.
  const params = useSearchParams();
  const [state, setState] = useState<SearchState>(() =>
    fixedProduct ? EMPTY : stateFromQuery(params.toString(), slugs, built.length === 0)
  );
  const [query, setQuery] = useState(state.q);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const more = useRef<AbortController | null>(null);

  const filters = useMemo(() => {
    const f = stateToFilters(state, new Date().toISOString());
    return fixedProduct ? { ...f, product: fixedProduct } : f;
  }, [state, fixedProduct]);
  const key = JSON.stringify([filters, attempt]);

  const active = [
    state.q,
    state.severity,
    !fixedProduct && state.product,
    state.kev,
    state.period,
  ].filter(Boolean).length;
  const idle = active === 0 && children !== undefined;

  useEffect(() => {
    if (idle) return;
    const ctrl = new AbortController();
    more.current?.abort();
    listCves({ ...filters, limit: 20 }, ctrl.signal)
      .then((res) => setResult({ key, items: res.items, next: res.next, error: false }))
      .catch(() => {
        if (!ctrl.signal.aborted) setResult({ key, items: [], next: null, error: true });
      });
    return () => ctrl.abort();
    // key covers filters and retries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (fixedProduct) return;
    const qs = stateToQuery(state);
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
    );
  }, [state, fixedProduct]);

  const current = result?.key === key ? result : null;
  const status: Status = !current ? 'loading' : current.error ? 'error' : 'ready';
  const items = current?.items ?? [];
  const next = current?.next ?? null;

  async function loadMore() {
    if (!current?.next) return;
    more.current?.abort();
    const ctrl = new AbortController();
    more.current = ctrl;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const res = await listCves({ ...filters, cursor: current.next, limit: 20 }, ctrl.signal);
      setResult((r) =>
        r && r.key === key ? { ...r, items: [...r.items, ...res.items], next: res.next } : r
      );
    } catch {
      if (!ctrl.signal.aborted) setMoreFailed(true);
    } finally {
      if (more.current === ctrl) setLoadingMore(false);
    }
  }

  const update = (patch: Partial<SearchState>) => setState((s) => ({ ...s, ...patch }));

  // Results follow the typing after a short pause.
  useEffect(() => {
    const q = query.trim();
    if (q === state.q || (q && (q.length < 3 || CVE_ID_START.test(q)))) return;
    const timer = setTimeout(() => setState((s) => ({ ...s, q })), q ? 400 : 0);
    return () => clearTimeout(timer);
  }, [query, state.q]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const id = normalizeCveId(query);
    if (id) {
      // A full load: a CVE without a static page is served by security/cve/404.html.
      window.location.assign(cvePath(id));
      return;
    }
    update({ q: query.trim() });
  };

  const clear = () => {
    setQuery('');
    setState(EMPTY);
  };

  return (
    <div className={cn('space-y-4', className)}>
      <form onSubmit={onSubmit} role="search" className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={120}
            placeholder="CVE ID, product or keyword, e.g. openssh"
            aria-label="Search CVEs"
            className="pl-10"
          />
        </div>
        <Button type="submit">Search</Button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Severity"
          className={selectClass}
          value={state.severity}
          onChange={(e) => update({ severity: e.target.value as Severity | '' })}
        >
          <option value="">Any severity</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s[0]!.toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
        {!fixedProduct && (
          <select
            aria-label="Product"
            className={cn(selectClass, 'max-w-[14rem]')}
            value={state.product}
            onChange={(e) => update({ product: e.target.value })}
          >
            <option value="">Any product</option>
            {byCategory.map(([cat, list]) => (
              <optgroup key={cat} label={cat}>
                {list.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
        <select
          aria-label="Published"
          className={selectClass}
          value={state.period}
          onChange={(e) => update({ period: e.target.value as Period })}
        >
          {PERIODS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="sm"
          variant={state.kev ? 'default' : 'outline'}
          aria-pressed={state.kev}
          onClick={() => update({ kev: !state.kev })}
          className="h-9"
        >
          Exploited (KEV)
        </Button>
        {active > 0 && (
          <Button type="button" size="sm" variant="ghost" onClick={clear} className="h-9">
            <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Clear ({active})
          </Button>
        )}
      </div>

      {idle && <div className="pt-6">{children}</div>}

      <div aria-live="polite" aria-busy={!idle && status === 'loading'} hidden={idle}>
        {!idle && status === 'loading' && (
          <ul className="space-y-3" aria-label="Loading CVEs">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i}>
                <Skeleton className="h-24 w-full" />
              </li>
            ))}
          </ul>
        )}

        {status === 'error' && (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-8 text-center">
            <AlertTriangle className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">Could not load CVEs right now.</p>
            <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}

        {status === 'ready' && items.length === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-8 text-center">
            <p className="text-sm text-muted-foreground">
              {active > 0 ? 'No CVEs match these filters.' : 'No CVEs yet. Check back soon.'}
            </p>
            {active > 0 && (
              <Button variant="outline" size="sm" onClick={clear}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {status === 'ready' && items.length > 0 && (
          <>
            <ul className={CVE_LIST_CLASS}>
              {items.map((item) => (
                <CveRow key={item.id} item={item} built={hasStaticPage(item, rule)} names={names} />
              ))}
            </ul>
            {next && (
              <div className="mt-6 text-center">
                <Button variant="outline" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  {moreFailed ? 'Could not load more. Try again' : 'Load more'}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Shown in the static HTML until the browser reads the filters from the address. */
export function SecuritySearchFallback({ children }: { children?: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="space-y-4" aria-hidden="true">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-2/3" />
        {!children &&
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 w-full" />)}
      </div>
      {children && <div className="pt-6">{children}</div>}
    </div>
  );
}
