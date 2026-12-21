'use client';

import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { CVE_LIST_CLASS, CveRow } from '@/components/security/cve-row';
import { cn } from '@/lib/utils';
import type { CveListItem } from '@/lib/security/types';

export interface ListSection {
  id: string;
  title: string;
  /** "All ..." link to the full search. */
  more: { href: string; label: string };
  /** null: the list could not be read when the page was built. */
  items: CveListItem[] | null;
  kevDate?: boolean;
  empty: string;
}

export interface ListFilter {
  kev: boolean;
  critical: boolean;
  written: boolean;
  q: string;
}

const PILLS: { key: 'kev' | 'critical' | 'written'; label: string }[] = [
  { key: 'kev', label: 'Exploited' },
  { key: 'critical', label: 'Critical' },
  { key: 'written', label: 'Has write-up' },
];

const NONE: ListFilter = { kev: false, critical: false, written: false, q: '' };

/** Whether a row passes the filters; q matches product names and the title. */
export function matchesFilter(
  item: CveListItem,
  f: ListFilter,
  names: Record<string, string>
): boolean {
  if (f.kev && !item.kev) return false;
  if (f.critical && item.severity !== 'critical') return false;
  if (f.written && !item.written) return false;
  const q = f.q.trim().toLowerCase();
  if (!q) return true;
  const text = [item.title, ...item.products, ...item.products.map((s) => names[s] ?? '')]
    .join(' ')
    .toLowerCase();
  return q.split(/\s+/).every((word) => text.includes(word));
}

/** The /security lists from the build, filtered in the browser. */
export function SecurityLists({
  sections,
  ids,
  names,
}: {
  sections: ListSection[];
  /** CVEs with a static page in this build. */
  ids: string[];
  names: Record<string, string>;
}) {
  const [filter, setFilter] = useState<ListFilter>(NONE);
  const built = useMemo(() => new Set(ids), [ids]);
  const active = filter.kev || filter.critical || filter.written || filter.q.trim() !== '';

  return (
    <div className="space-y-12">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter the lists">
          {PILLS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter[key]}
              onClick={() => setFilter((f) => ({ ...f, [key]: !f[key] }))}
              className={cn(
                'rounded-full border px-3 py-1 text-sm transition-colors',
                filter[key]
                  ? 'border-primary bg-primary/10 font-medium text-primary'
                  : 'hover:border-primary/40 hover:bg-muted/50'
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-64">
          <Search
            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filter.q}
            onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value.slice(0, 60) }))}
            placeholder="Product, e.g. Exchange"
            aria-label="Filter by product"
            className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>
      </div>

      {sections.map((s) => {
        const shown = s.items?.filter((i) => matchesFilter(i, filter, names)) ?? null;
        return (
          <section key={s.id} aria-labelledby={s.id}>
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <h2 id={s.id} className="text-2xl font-bold">
                {s.title}
              </h2>
              <a href={s.more.href} className="shrink-0 text-sm text-primary hover:underline">
                {s.more.label}
              </a>
            </div>
            {!shown ? (
              <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                This list could not be loaded when the page was built. The search below has the live
                data.
              </p>
            ) : !shown.length ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                <span>
                  {active && s.items!.length ? 'No CVEs here match the filters.' : s.empty}
                </span>
                {active && s.items!.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilter(NONE)}
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <ul className={CVE_LIST_CLASS}>
                {shown.map((item) => (
                  <CveRow
                    key={item.id}
                    item={item}
                    built={built.has(item.id)}
                    names={names}
                    kevDate={s.kevDate}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
