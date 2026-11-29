'use client';

import { memo, useEffect, useState, useCallback, useMemo, useRef, useDeferredValue } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Fuse from 'fuse.js';
import {
  FileText,
  BookOpen,
  Dumbbell,
  HelpCircle,
  Gamepad2,
  Newspaper,
  Home,
  Search,
  X,
  Filter,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Hash,
  Loader2,
  Sparkles,
  ChevronDown,
  ListChecks,
  MessageSquare,
  Scale,
  Layers,
  Wrench,
  Swords,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { useIsMobile } from '@/components/ui/use-mobile';
import {
  type SearchItem,
  type SearchResult,
  type SearchFilters,
  DEFAULT_FILTERS,
  createSearchIndex,
  searchWithFuse,
  extractFiltersFromItems,
  getSuggestions,
  TYPE_LABELS,
  TYPE_COLORS,
  POPULAR_SEARCHES,
  getDidYouMean,
} from '@/lib/search';

const TYPE_ICONS: Record<string, React.ElementType> = {
  post: FileText,
  guide: BookOpen,
  exercise: Dumbbell,
  quiz: HelpCircle,
  game: Gamepad2,
  news: Newspaper,
  page: Home,
  checklist: ListChecks,
  'interview-question': MessageSquare,
  comparison: Scale,
  flashcard: Layers,
  tool: Wrench,
  challenge: Swords,
};

export function SearchPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  const isMobile = useIsMobile();

  const [searchIndex, setSearchIndex] = useState<SearchItem[]>([]);
  const [fuse, setFuse] = useState<Fuse<SearchItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);

  // Load search index on mount
  useEffect(() => {
    fetch('/search-index.json')
      .then((res) => res.json())
      .then((data: SearchItem[]) => {
        setSearchIndex(data);
        setFuse(createSearchIndex(data));
        setLoading(false);
      })
      .catch((error) => {
        console.error('Failed to load search index:', error);
        setLoading(false);
      });
  }, []);

  // Initialize filters from URL params
  useEffect(() => {
    const types = searchParams.get('types')?.split(',').filter(Boolean) || [];
    const categories = searchParams.get('categories')?.split(',').filter(Boolean) || [];
    const tags = searchParams.get('tags')?.split(',').filter(Boolean) || [];
    const sortBy = (searchParams.get('sort') as SearchFilters['sortBy']) || 'relevance';
    const sortDirection = (searchParams.get('dir') as SearchFilters['sortDirection']) || 'desc';

    const next = { types, categories, tags, sortBy, sortDirection };
    // Typing replaces the URL on every key; keep the same object when nothing changed.
    setFilters((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [searchParams]);

  // Update URL when query or filters change
  const updateURL = useCallback(
    (newQuery: string, newFilters: SearchFilters) => {
      const params = new URLSearchParams();
      if (newQuery) params.set('q', newQuery);
      if (newFilters.types.length > 0) params.set('types', newFilters.types.join(','));
      if (newFilters.categories.length > 0)
        params.set('categories', newFilters.categories.join(','));
      if (newFilters.tags.length > 0) params.set('tags', newFilters.tags.join(','));
      if (newFilters.sortBy !== 'relevance') params.set('sort', newFilters.sortBy);
      if (newFilters.sortDirection !== 'desc') params.set('dir', newFilters.sortDirection);

      const newURL = params.toString() ? `/search?${params.toString()}` : '/search';
      router.replace(newURL, { scroll: false });
    },
    [router]
  );

  // Results follow the input at a lower priority, so a keystroke paints first.
  const resultsQuery = useDeferredValue(query);
  const resultsFilters = useDeferredValue(filters);

  // Search results
  const results = useMemo(() => {
    if (!fuse) {
      return [];
    }
    // Check if any filters are active
    const hasFilters =
      resultsFilters.types.length > 0 ||
      resultsFilters.categories.length > 0 ||
      resultsFilters.tags.length > 0;

    // If no query and no filters, return empty
    if (!resultsQuery.trim() && !hasFilters) {
      return [];
    }

    // Pass searchIndex for filter-only browsing (when no query)
    return searchWithFuse(fuse, resultsQuery, resultsFilters, searchIndex);
  }, [fuse, resultsQuery, resultsFilters, searchIndex]);

  // Available filter options
  const filterOptions = useMemo(() => {
    return extractFiltersFromItems(searchIndex);
  }, [searchIndex]);

  // Update suggestions when query changes
  useEffect(() => {
    if (resultsQuery.length >= 2 && searchIndex.length > 0) {
      setSuggestions(getSuggestions(resultsQuery, searchIndex));
    } else {
      setSuggestions([]);
    }
  }, [resultsQuery, searchIndex]);

  // Handle search input change
  const handleQueryChange = (newQuery: string) => {
    setQuery(newQuery);
    setShowSuggestions(true);
    updateURL(newQuery, filters);
  };

  // Handle filter changes
  const handleFilterChange = (newFilters: SearchFilters) => {
    setFilters(newFilters);
    updateURL(query, newFilters);
  };

  // Toggle type filter
  const toggleType = (type: string) => {
    const newTypes = filters.types.includes(type)
      ? filters.types.filter((t) => t !== type)
      : [...filters.types, type];
    handleFilterChange({ ...filters, types: newTypes });
  };

  // Toggle category filter
  const toggleCategory = (category: string) => {
    const newCategories = filters.categories.includes(category)
      ? filters.categories.filter((c) => c !== category)
      : [...filters.categories, category];
    handleFilterChange({ ...filters, categories: newCategories });
  };

  // Toggle tag filter
  const toggleTag = (tag: string) => {
    const newTags = filters.tags.includes(tag)
      ? filters.tags.filter((t) => t !== tag)
      : [...filters.tags, tag];
    handleFilterChange({ ...filters, tags: newTags });
  };

  // Clear all filters
  const clearFilters = () => {
    handleFilterChange(DEFAULT_FILTERS);
  };

  // Select a suggestion
  const selectSuggestion = (suggestion: string) => {
    setQuery(suggestion);
    setShowSuggestions(false);
    setSuggestionIndex(-1);
    updateURL(suggestion, filters);
  };

  // Handle keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Handle suggestions navigation when suggestions are visible
      if (showSuggestions && suggestions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSuggestionIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : prev));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSuggestionIndex((prev) => (prev > 0 ? prev - 1 : -1));
        } else if (e.key === 'Enter' && suggestionIndex >= 0) {
          e.preventDefault();
          selectSuggestion(suggestions[suggestionIndex]);
          return;
        } else if (e.key === 'Escape') {
          setShowSuggestions(false);
          setSuggestionIndex(-1);
          return;
        }
      }

      // Handle results navigation when no suggestions visible
      if (!showSuggestions && results.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex((prev) => (prev < results.length - 1 ? prev + 1 : prev));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex((prev) => (prev > 0 ? prev - 1 : -1));
          if (selectedIndex === 0) {
            inputRef.current?.focus();
          }
        } else if (e.key === 'Enter' && selectedIndex >= 0) {
          e.preventDefault();
          router.push(results[selectedIndex].url);
        } else if (e.key === 'Escape') {
          setSelectedIndex(-1);
          inputRef.current?.focus();
        }
      }
    },
    [
      showSuggestions,
      suggestions,
      suggestionIndex,
      results,
      selectedIndex,
      router,
      selectSuggestion,
    ]
  );

  // Reset selected index when results change
  useEffect(() => {
    setSelectedIndex(-1);
  }, [results]);

  // Reset suggestion index when suggestions change
  useEffect(() => {
    setSuggestionIndex(-1);
  }, [suggestions]);

  const hasActiveFilters =
    filters.types.length > 0 ||
    filters.categories.length > 0 ||
    filters.tags.length > 0 ||
    filters.sortBy !== 'relevance' ||
    filters.sortDirection !== 'desc';

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-5xl">
        {/* Search Input */}
        <div className="relative mb-6">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
            <Input
              ref={inputRef}
              type="text"
              aria-label="Search DevOps Daily"
              placeholder="Search for tutorials, guides, quizzes..."
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
              className="h-14 pl-12 pr-12 text-base sm:text-lg shadow-sm focus-visible:border-primary"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => handleQueryChange('')}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Suggestions Dropdown */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute z-50 w-full mt-2 bg-popover text-popover-foreground border rounded-lg shadow-lg overflow-hidden">
              <div className="p-2">
                <div className="text-xs text-muted-foreground px-3 py-2">Suggestions</div>
                {suggestions.map((suggestion, index) => (
                  <button
                    key={index}
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      selectSuggestion(suggestion);
                    }}
                    onClick={(e) => {
                      if (e.detail === 0) {
                        selectSuggestion(suggestion);
                      }
                    }}
                    className={`w-full text-left px-3 py-2 rounded-md flex items-center gap-2 ${
                      index === suggestionIndex
                        ? 'bg-primary text-primary-foreground'
                        : 'hover:bg-muted'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-muted-foreground" />
                    <span>{suggestion}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Filter Toggle & Sort */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-2">
            <Button
              variant={showFilters ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setShowFilters(!showFilters)}
              className="gap-2"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Filters
              {hasActiveFilters && (
                <Badge variant="secondary" className="ml-1">
                  {filters.types.length + filters.categories.length + filters.tags.length}
                </Badge>
              )}
            </Button>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear all
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Select
              value={filters.sortBy}
              onValueChange={(value) =>
                handleFilterChange({ ...filters, sortBy: value as SearchFilters['sortBy'] })
              }
            >
              <SelectTrigger className="w-32">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="relevance">Relevance</SelectItem>
                <SelectItem value="title">Title</SelectItem>
                <SelectItem value="type">Type</SelectItem>
                <SelectItem value="date">Date</SelectItem>
              </SelectContent>
            </Select>
            {filters.sortBy !== 'relevance' && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() =>
                  handleFilterChange({
                    ...filters,
                    sortDirection: filters.sortDirection === 'asc' ? 'desc' : 'asc',
                  })
                }
                title={filters.sortDirection === 'asc' ? 'Ascending' : 'Descending'}
              >
                {filters.sortDirection === 'asc' ? (
                  <ArrowUp className="w-4 h-4" />
                ) : (
                  <ArrowDown className="w-4 h-4" />
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Mobile Filters Sheet */}
        <Sheet open={isMobile && showFilters} onOpenChange={setShowFilters}>
          <SheetContent side="left" className="w-[300px] sm:w-[350px] overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription>Refine your search results</SheetDescription>
            </SheetHeader>
            <div className="mt-6 space-y-6">
              {/* Content Type Filter */}
              <div>
                <h3 className="font-semibold mb-3 flex items-center gap-2">
                  <Filter className="w-4 h-4" />
                  Content Type
                </h3>
                <div className="flex flex-wrap gap-2">
                  {filterOptions.types.map((type) => (
                    <button
                      key={type}
                      onClick={() => toggleType(type)}
                      className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
                        filters.types.includes(type)
                          ? TYPE_COLORS[type]
                          : 'bg-background hover:bg-muted'
                      }`}
                    >
                      {TYPE_LABELS[type] || type}
                    </button>
                  ))}
                </div>
              </div>

              {/* Category Filter */}
              {filterOptions.categories.length > 0 && (
                <Collapsible defaultOpen>
                  <CollapsibleTrigger className="flex items-center gap-2 font-semibold">
                    <Hash className="w-4 h-4" />
                    Categories
                    <ChevronDown className="w-4 h-4" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {filterOptions.categories.slice(0, 20).map((category) => (
                        <label
                          key={category}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-background border hover:bg-muted cursor-pointer"
                        >
                          <Checkbox
                            checked={filters.categories.includes(category)}
                            onCheckedChange={() => toggleCategory(category)}
                          />
                          <span className="text-sm">{category}</span>
                        </label>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}

              {/* Tags Filter */}
              {filterOptions.tags.length > 0 && (
                <Collapsible>
                  <CollapsibleTrigger className="flex items-center gap-2 font-semibold">
                    <Hash className="w-4 h-4" />
                    Tags
                    <ChevronDown className="w-4 h-4" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-wrap gap-2 mt-3 max-h-60 overflow-y-auto">
                      {filterOptions.tags.slice(0, 50).map((tag) => (
                        <button
                          key={tag}
                          onClick={() => toggleTag(tag)}
                          className={`px-2 py-1 rounded text-xs border transition-colors ${
                            filters.tags.includes(tag)
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-background hover:bg-muted'
                          }`}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}

              {/* Clear Filters Button */}
              {hasActiveFilters && (
                <Button variant="outline" onClick={clearFilters} className="w-full">
                  Clear all filters
                </Button>
              )}
            </div>
          </SheetContent>
        </Sheet>

        {/* Desktop Filters Panel */}
        {!isMobile && showFilters && (
          <div className="overflow-hidden">
            <div className="rounded-lg border bg-card p-6 mb-6 space-y-6">
              {/* Content Type Filter */}
              <div>
                <h3 className="font-semibold mb-3 flex items-center gap-2">
                  <Filter className="w-4 h-4" />
                  Content Type
                </h3>
                <div className="flex flex-wrap gap-2">
                  {filterOptions.types.map((type) => (
                    <button
                      key={type}
                      onClick={() => toggleType(type)}
                      className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
                        filters.types.includes(type)
                          ? TYPE_COLORS[type]
                          : 'bg-background hover:bg-muted'
                      }`}
                    >
                      {TYPE_LABELS[type] || type}
                    </button>
                  ))}
                </div>
              </div>

              {/* Category Filter */}
              {filterOptions.categories.length > 0 && (
                <Collapsible>
                  <CollapsibleTrigger className="flex items-center gap-2 font-semibold">
                    <Hash className="w-4 h-4" />
                    Categories
                    <ChevronDown className="w-4 h-4" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {filterOptions.categories.slice(0, 20).map((category) => (
                        <label
                          key={category}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-background border hover:bg-muted cursor-pointer"
                        >
                          <Checkbox
                            checked={filters.categories.includes(category)}
                            onCheckedChange={() => toggleCategory(category)}
                          />
                          <span className="text-sm">{category}</span>
                        </label>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}

              {/* Tags Filter */}
              {filterOptions.tags.length > 0 && (
                <Collapsible>
                  <CollapsibleTrigger className="flex items-center gap-2 font-semibold">
                    <Hash className="w-4 h-4" />
                    Tags
                    <ChevronDown className="w-4 h-4" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-wrap gap-2 mt-3 max-h-40 overflow-y-auto">
                      {filterOptions.tags.slice(0, 50).map((tag) => (
                        <button
                          key={tag}
                          onClick={() => toggleTag(tag)}
                          className={`px-2 py-1 rounded text-xs border transition-colors ${
                            filters.tags.includes(tag)
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-background hover:bg-muted'
                          }`}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </div>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
          </div>
        )}

        {/* Results */}
        {!loading && (
          <>
            {(resultsQuery || results.length > 0) && (
              <div className="mb-4 text-sm text-muted-foreground">
                Found {results.length} result{results.length !== 1 ? 's' : ''}
                {resultsQuery ? <> for &quot;{resultsQuery}&quot;</> : ' matching your filters'}
              </div>
            )}

            {resultsQuery && results.length === 0 && (
              <div className="rounded-lg border border-dashed bg-card px-6 py-12 text-center">
                <Search className="w-10 h-10 mx-auto mb-4 text-muted-foreground" />
                <h2 className="text-lg font-semibold mb-2">No results found</h2>
                <p className="text-muted-foreground mb-4">
                  No matches for &quot;{resultsQuery}&quot;
                </p>

                {/* Did you mean suggestions */}
                {(() => {
                  const didYouMean = getDidYouMean(resultsQuery, searchIndex);
                  if (didYouMean.length > 0) {
                    return (
                      <div className="mb-6">
                        <p className="text-sm text-muted-foreground mb-2">Did you mean:</p>
                        <div className="flex flex-wrap justify-center gap-2">
                          {didYouMean.map((term) => (
                            <Button
                              key={term}
                              variant="outline"
                              size="sm"
                              onClick={() => selectSuggestion(term)}
                              className="gap-1"
                            >
                              <Sparkles className="w-3 h-3" />
                              {term}
                            </Button>
                          ))}
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}

                {hasActiveFilters && (
                  <Button variant="outline" onClick={clearFilters} className="mb-6">
                    Clear filters
                  </Button>
                )}

                {/* Popular searches */}
                <div className="mt-8 pt-6 border-t">
                  <p className="text-sm text-muted-foreground mb-3">Popular searches:</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {POPULAR_SEARCHES.map((term) => (
                      <Button
                        key={term}
                        variant="ghost"
                        size="sm"
                        onClick={() => selectSuggestion(term)}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        {term}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {!resultsQuery && results.length === 0 && (
              <div className="rounded-lg border border-dashed bg-card px-6 py-12 text-center">
                <Search className="w-10 h-10 mx-auto mb-4 text-muted-foreground" />
                <h2 className="text-lg font-semibold mb-2">Start searching</h2>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  Type above to search across {searchIndex.length} items, or use filters to browse.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {POPULAR_SEARCHES.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => selectSuggestion(term)}
                      className="inline-flex items-center rounded-full border border-border bg-background px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground hover:border-primary/40"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Results Grid */}
            {results.length > 0 && (
              <div className="grid grid-cols-1 gap-3">
                {results.map((result, index) => (
                  <SearchResultCard
                    key={result.id}
                    result={result}
                    isSelected={index === selectedIndex}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// Memoized so a keystroke does not re-render every card before the results update.
const SearchResultCard = memo(function SearchResultCard({
  result,
  isSelected,
}: {
  result: SearchResult;
  isSelected: boolean;
}) {
  const Icon = TYPE_ICONS[result.type] || FileText;

  return (
    <Link href={result.url}>
      <div
        className={`group p-4 sm:p-5 rounded-lg border bg-card transition-colors ${
          isSelected
            ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
            : 'border-border hover:border-primary/40 hover:bg-muted/30'
        }`}
      >
        <div className="flex items-start gap-4">
          {/* Icon */}
          <div className={`p-3 rounded-lg border shrink-0 ${TYPE_COLORS[result.type]}`}>
            <Icon className="w-5 h-5" />
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <Badge variant="secondary" className="text-xs">
                {TYPE_LABELS[result.type]}
              </Badge>
              {result.category && (
                <Badge variant="outline" className="text-xs">
                  {result.category}
                </Badge>
              )}
              {result.date && (
                <time dateTime={result.date} className="text-xs text-muted-foreground ml-auto">
                  {new Date(result.date).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </time>
              )}
            </div>

            <h3 className="font-semibold text-lg group-hover:text-primary transition-colors truncate">
              {result.title}
            </h3>

            <p className="text-muted-foreground text-sm line-clamp-2 mt-1">{result.description}</p>

            {/* Tags */}
            {result.tags && result.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {result.tags.slice(0, 5).map((tag) => (
                  <span
                    key={tag}
                    className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded"
                  >
                    #{tag}
                  </span>
                ))}
                {result.tags.length > 5 && (
                  <span className="text-xs text-muted-foreground">
                    +{result.tags.length - 5} more
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
});
