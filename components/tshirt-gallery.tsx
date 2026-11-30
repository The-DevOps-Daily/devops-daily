'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { TshirtDesign } from '@/lib/tshirts';
import { cn } from '@/lib/utils';

type Variant = 'light' | 'dark';
type StyleFilter = 'all' | TshirtDesign['style'];

const STYLE_LABEL: Record<TshirtDesign['style'], string> = {
  stacked: 'Stacked',
  statement: 'Statement',
  terminal: 'Terminal',
  badge: 'Badge',
};

export function TshirtGallery({ designs }: { designs: TshirtDesign[] }) {
  const [active, setActive] = useState<TshirtDesign | null>(null);
  const [variant, setVariant] = useState<Variant>('light');
  const [style, setStyle] = useState<StyleFilter>('all');

  const chips = useMemo(
    () => [
      { id: 'all' as StyleFilter, label: 'All', count: designs.length },
      ...(Object.keys(STYLE_LABEL) as TshirtDesign['style'][]).map((id) => ({
        id: id as StyleFilter,
        label: STYLE_LABEL[id],
        count: designs.filter((d) => d.style === id).length,
      })),
    ],
    [designs]
  );
  const shown = style === 'all' ? designs : designs.filter((d) => d.style === style);

  const close = useCallback(() => setActive(null), []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [active, close]);

  const open = (d: TshirtDesign) => {
    setVariant('light');
    setActive(d);
  };

  const img = active ? (variant === 'light' ? active.png : active.pngDark) : '';
  const svg = active ? (variant === 'light' ? active.svg : active.svgDark) : '';
  const png = active ? (variant === 'light' ? active.png : active.pngDark) : '';

  return (
    <>
      <div className="mb-6 space-y-3">
        <div
          role="group"
          aria-label="Filter by design style"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
        >
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setStyle(chip.id)}
              aria-pressed={style === chip.id}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                style === chip.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              )}
            >
              {chip.label}{' '}
              <span className={cn('tabular-nums', style === chip.id && 'opacity-80')}>
                {chip.count}
              </span>
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          Showing {shown.length} of {designs.length} designs
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((d) => (
          <div
            key={d.slug}
            className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/40"
          >
            <button
              type="button"
              onClick={() => open(d)}
              className="flex aspect-[4/5] items-center justify-center bg-[#f8fafc] p-3 transition-opacity hover:opacity-90 sm:p-6"
              aria-label={`View ${d.title} larger`}
            >
              <img
                src={d.png}
                alt={d.title}
                loading="lazy"
                className="max-h-full max-w-full object-contain"
              />
            </button>
            <div className="flex flex-1 flex-col gap-2 border-t border-border p-2.5 sm:flex-row sm:items-center sm:justify-between sm:p-3">
              <button
                type="button"
                onClick={() => open(d)}
                className="line-clamp-2 text-left text-xs font-medium hover:text-primary sm:line-clamp-1 sm:text-sm"
                title={d.title}
              >
                {d.title}
              </button>
              <div className="mt-auto grid shrink-0 grid-cols-2 gap-1.5 sm:mt-0 sm:flex">
                {(['svg', 'png'] as const).map((format) => (
                  <a
                    key={format}
                    href={d[format]}
                    download
                    aria-label={`Download ${d.title} as ${format.toUpperCase()}`}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-border px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground sm:py-1"
                  >
                    <Download className="hidden h-3 w-3 sm:block" aria-hidden="true" />
                    {format.toUpperCase()}
                  </a>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      {active && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={close}
          role="dialog"
          aria-modal="true"
          aria-label={active.title}
        >
          <div
            className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border bg-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border p-4">
              <h2 className="truncate text-base font-semibold">{active.title}</h2>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div
              className="flex flex-1 items-center justify-center overflow-auto p-6"
              style={{ backgroundColor: variant === 'light' ? '#f8fafc' : '#0f172a' }}
            >
              <img
                src={img}
                alt={active.title}
                className="max-h-[55vh] max-w-full object-contain"
              />
            </div>

            <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex rounded-lg border border-border p-0.5 text-sm">
                <button
                  type="button"
                  onClick={() => setVariant('light')}
                  className={`rounded-md px-3 py-1.5 transition-colors ${variant === 'light' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Light shirt
                </button>
                <button
                  type="button"
                  onClick={() => setVariant('dark')}
                  className={`rounded-md px-3 py-1.5 transition-colors ${variant === 'dark' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Dark shirt
                </button>
              </div>
              <div className="flex gap-2">
                <a
                  href={svg}
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm transition-colors hover:border-primary/40"
                >
                  <Download className="h-4 w-4" /> SVG
                </a>
                <a
                  href={png}
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  <Download className="h-4 w-4" /> PNG
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
