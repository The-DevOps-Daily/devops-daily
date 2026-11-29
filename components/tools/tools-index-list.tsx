'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RotateCcw, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardFooter, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { TOOLS, CATEGORY_LABEL, type Tool } from '@/lib/tools';
import { cn } from '@/lib/utils';

// Note: TOOLS is imported directly (not passed as a prop) because its `icon`
// field holds lucide component functions. Functions can't be serialized across
// the server → client boundary during static export, so we keep the data
// inside the client bundle instead.

type CategoryFilter = 'all' | Tool['category'];

export function ToolsIndexList() {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const chips = useMemo(() => {
    const counts = new Map<Tool['category'], number>();
    for (const t of TOOLS) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
    return [
      { id: 'all' as CategoryFilter, label: 'All', count: TOOLS.length },
      ...Array.from(counts, ([id, count]) => ({ id, label: CATEGORY_LABEL[id], count })),
    ];
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOOLS.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      const haystack = [t.title, t.shortTitle, t.description, ...t.keywords]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query, categoryFilter]);

  const isFiltered = query.trim() !== '' || categoryFilter !== 'all';
  const clear = () => {
    setQuery('');
    setCategoryFilter('all');
  };

  return (
    <div className="w-full">
      <div className="mb-8 space-y-4">
        <div className="relative">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tools by name or keyword..."
            className="pl-10 h-12"
            aria-label="Filter tools"
          />
        </div>

        <div
          role="group"
          aria-label="Filter by category"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
        >
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setCategoryFilter(chip.id)}
              aria-pressed={categoryFilter === chip.id}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                categoryFilter === chip.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              )}
            >
              {chip.label} <span className="tabular-nums opacity-80">{chip.count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-sm text-muted-foreground" aria-live="polite">
          <span>
            Showing {filtered.length} of {TOOLS.length} tools
          </span>
          {isFiltered && (
            <Button variant="ghost" size="sm" onClick={clear} className="h-8 gap-2">
              <RotateCcw className="h-3 w-3" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-muted-foreground mb-4">
            No tools match &quot;{query}&quot;. Request it below and we may build it.
          </p>
          <Button variant="outline" onClick={clear}>
            <RotateCcw className="h-4 w-4 mr-2" />
            Clear filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((tool) => {
            const Icon = tool.icon;
            return (
              <Link key={tool.slug} href={`/tools/${tool.slug}`} className="group block h-full">
                <Card className="h-full flex flex-col border-border transition-colors hover:border-primary/40 hover:bg-muted/30">
                  <CardHeader className="pb-4 flex-1">
                    <div className="flex justify-between items-start mb-4">
                      <div className="p-3 rounded-xl bg-primary/10 text-primary border border-primary/20">
                        <Icon className="h-6 w-6" strokeWidth={1.75} />
                      </div>
                      <Badge variant="secondary" className="text-xs">
                        {CATEGORY_LABEL[tool.category]}
                      </Badge>
                    </div>
                    <h2 className="text-xl font-semibold leading-tight mb-2 group-hover:text-primary transition-colors">
                      {tool.shortTitle}
                    </h2>
                    <CardDescription className="text-sm line-clamp-2">
                      {tool.description}
                    </CardDescription>
                  </CardHeader>
                  <CardFooter className="pt-0">
                    <span className="flex items-center gap-2 text-sm font-medium text-primary group-hover:gap-3 transition-all">
                      Open tool
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </CardFooter>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
