'use client';

import { useMemo, useState } from 'react';
import { ArrowUpRight, RotateCcw, Search, Star } from 'lucide-react';
import { useDeferredSearch } from '@/hooks/use-deferred-search';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardFooter, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { TOOLBOX, TOOLBOX_CATEGORIES, type ToolboxCategory, type ToolboxTool } from '@/lib/toolbox';
import { cn } from '@/lib/utils';

// TOOLBOX is imported here, not passed from the page, because its `icon`
// fields are components and cannot cross the server/client boundary.

type CategoryFilter = 'all' | ToolboxCategory;

const LABEL = Object.fromEntries(TOOLBOX_CATEGORIES.map((c) => [c.id, c.label])) as Record<
  ToolboxCategory,
  string
>;

export function ToolboxList() {
  const { searchQuery, setSearchQuery, deferredSearchQuery } = useDeferredSearch();
  const [category, setCategory] = useState<CategoryFilter>('all');

  const chips = useMemo(
    () => [
      { id: 'all' as CategoryFilter, label: 'All', count: TOOLBOX.length },
      ...TOOLBOX_CATEGORIES.map((c) => ({
        id: c.id as CategoryFilter,
        label: c.label,
        count: TOOLBOX.filter((t) => t.category === c.id).length,
      })),
    ],
    []
  );

  const filtered = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return TOOLBOX.filter((t) => {
      if (category !== 'all' && t.category !== category) return false;
      if (!q) return true;
      return [t.name, t.description, LABEL[t.category], ...t.tags]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [deferredSearchQuery, category]);

  const isFiltered = searchQuery.trim() !== '' || category !== 'all';
  const clear = () => {
    setSearchQuery('');
    setCategory('all');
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
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by name, category or tag..."
            className="pl-10 h-12"
            aria-label="Filter the toolbox"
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
              onClick={() => setCategory(chip.id)}
              aria-pressed={category === chip.id}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                category === chip.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              )}
            >
              {chip.label}{' '}
              <span className={cn('tabular-nums', category === chip.id && 'opacity-80')}>
                {chip.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-sm text-muted-foreground" aria-live="polite">
          <span>
            Showing {filtered.length} of {TOOLBOX.length} tools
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
          <p className="text-muted-foreground mb-4">No tools match your filter.</p>
          <Button variant="outline" onClick={clear}>
            <RotateCcw className="h-4 w-4 mr-2" />
            Clear filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((tool) => (
            <ToolboxCard key={tool.name} tool={tool} />
          ))}
        </div>
      )}
    </div>
  );
}

function ToolboxCard({ tool }: { tool: ToolboxTool }) {
  const Icon = tool.icon;
  return (
    <a
      href={tool.href}
      target="_blank"
      rel="noopener noreferrer"
      className="group block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="h-full flex flex-col border-border transition-colors hover:border-primary/40 hover:bg-muted/30">
        <CardHeader className="pb-4 flex-1">
          <div className="flex justify-between items-start gap-3 mb-4">
            <div className="p-3 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <Icon className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              {tool.isPopular && (
                <Badge
                  variant="outline"
                  className="gap-1 border-primary/30 bg-primary/10 text-primary"
                >
                  <Star className="h-3 w-3" aria-hidden="true" />
                  Popular
                </Badge>
              )}
              {tool.isNew && (
                <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">
                  New
                </Badge>
              )}
              {tool.isPremium && (
                <Badge variant="outline" className="text-muted-foreground">
                  Premium
                </Badge>
              )}
              {tool.isAffiliate && (
                <Badge variant="outline" className="text-muted-foreground">
                  Affiliate
                </Badge>
              )}
            </div>
          </div>
          <h2 className="text-xl font-semibold leading-tight mb-2 group-hover:text-primary transition-colors">
            {tool.name}
          </h2>
          <CardDescription className="text-sm">{tool.description}</CardDescription>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {tool.tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-xs font-medium">
                {tag}
              </Badge>
            ))}
          </div>
        </CardHeader>
        <CardFooter className="pt-0">
          <span className="flex items-center gap-2 text-sm font-medium text-primary group-hover:gap-3 transition-all">
            Visit site
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </span>
        </CardFooter>
      </Card>
    </a>
  );
}
