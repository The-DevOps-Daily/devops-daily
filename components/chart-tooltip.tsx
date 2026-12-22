'use client';

import React, { useEffect, useRef, useState } from 'react';

/** A value the reader can select by pointer, tap or arrow keys. */
export interface ChartPoint {
  /** Anchor of the tooltip, in SVG units */
  x: number;
  y: number;
  /** Up and Down arrows move between groups (series or rows) */
  group: number;
  title: string;
  lines: Array<{ name?: string; value: string; color?: string }>;
  /** Rings drawn on the selected values; defaults to the anchor */
  marks?: Array<{ x: number; y: number }>;
  /** A guide from the point to the axes: 'x' is vertical, 'xy' runs to both axes */
  guide?: 'x' | 'xy';
  /** A highlight band behind a bar row */
  band?: { x: number; y: number; width: number; height: number };
}

export interface PlotBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** How a pointer position picks a point: nearest x, nearest y, or nearest within a radius. */
export type HitMode = 'x' | 'y' | 'xy';

function nearest(
  points: ChartPoint[],
  x: number,
  y: number,
  mode: HitMode,
  radius: number
): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  points.forEach((p, i) => {
    const d =
      mode === 'x'
        ? Math.abs(p.x - x)
        : mode === 'y'
          ? Math.abs(p.y - y)
          : Math.hypot(p.x - x, p.y - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return mode === 'xy' && bestD > radius ? null : best;
}

/** Next point for an arrow key: Left/Right step through the order, Up/Down jump to the nearest point of the previous/next group. */
export function stepPoint(points: ChartPoint[], from: number | null, key: string): number | null {
  if (points.length === 0) return null;
  const last = points.length - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  if (from !== null && (from < 0 || from > last)) from = null;
  if (from === null) return ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(key) ? last : 0;
  const groups = new Set(points.map((p) => p.group)).size;
  if (key === 'ArrowRight' || (groups === 1 && key === 'ArrowDown'))
    return Math.min(last, from + 1);
  if (key === 'ArrowLeft' || (groups === 1 && key === 'ArrowUp')) return Math.max(0, from - 1);
  if (key === 'PageDown') return Math.min(last, from + 10);
  if (key === 'PageUp') return Math.max(0, from - 10);
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    const cur = points[from];
    const ordered = [...new Set(points.map((p) => p.group))];
    const g = ordered[ordered.indexOf(cur.group) + (key === 'ArrowDown' ? 1 : -1)];
    if (g === undefined) return from;
    let pick = from;
    let bestD = Infinity;
    points.forEach((p, i) => {
      if (p.group !== g) return;
      const d = Math.abs(p.x - cur.x);
      if (d < bestD) {
        bestD = d;
        pick = i;
      }
    });
    return pick;
  }
  return from;
}

export function pointText(p: ChartPoint): string {
  return `${p.title}: ${p.lines.map((l) => (l.name ? `${l.name} ${l.value}` : l.value)).join(', ')}`;
}

const NAV_KEYS = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];

/**
 * The SVG of one chart plus its shared tooltip. Hover shows the nearest
 * value, a tap or click pins it, a tap outside or Escape dismisses it, and the
 * arrow keys move between values while the chart has focus. The selected
 * value is announced through a polite live region.
 */
export function ChartFrame({
  width,
  height,
  points,
  hit,
  plot,
  label,
  describedBy,
  children,
}: {
  width: number;
  height: number;
  points: ChartPoint[];
  hit: HitMode;
  plot: PlotBox;
  label: string;
  describedBy?: string;
  children: React.ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const current = active !== null && active < points.length ? points[active] : null;
  const pointerType = useRef('mouse');

  const clear = () => {
    setActive(null);
    setPinned(false);
  };

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) clear();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clear();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [pinned]);

  const locate = (e: React.PointerEvent | React.MouseEvent) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    const x = ((e.clientX - r.left) * width) / r.width;
    const y = ((e.clientY - r.top) * height) / r.height;
    return nearest(points, x, y, hit, pointerType.current === 'mouse' ? 28 : 44);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    pointerType.current = e.pointerType;
    if (pinned || e.pointerType !== 'mouse') return;
    setActive(locate(e));
  };

  const onClick = (e: React.MouseEvent) => {
    const i = locate(e);
    if (i === null || (pinned && i === active)) {
      clear();
      return;
    }
    setActive(i);
    setPinned(true);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (current) {
        e.preventDefault();
        clear();
      }
      return;
    }
    if (NAV_KEYS.includes(e.key) || ((e.key === 'Enter' || e.key === ' ') && active === null)) {
      e.preventDefault();
      setActive(
        stepPoint(points, current ? active : null, NAV_KEYS.includes(e.key) ? e.key : 'Home')
      );
      setPinned(true);
    }
  };

  const fx = current ? current.x / width : 0;
  const fy = current ? current.y / height : 0;
  const shiftX = fx < 0.2 ? '-12px' : fx > 0.8 ? 'calc(-100% + 12px)' : '-50%';
  const below = current ? current.y < 64 : false;

  return (
    <div ref={wrapRef} className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        className="block h-auto touch-manipulation overflow-visible rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
        role="img"
        aria-label={label}
        aria-describedby={describedBy}
        tabIndex={0}
        onPointerDown={(e) => {
          pointerType.current = e.pointerType;
        }}
        onPointerMove={onPointerMove}
        onPointerLeave={() => !pinned && setActive(null)}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) clear();
        }}
      >
        {children}
        {current && (
          <g aria-hidden="true" pointerEvents="none">
            {current.band && (
              <rect {...current.band} rx={4} className="fill-foreground" fillOpacity={0.06} />
            )}
            {current.guide && (
              <line
                x1={current.x}
                y1={current.guide === 'x' ? plot.top : current.y}
                x2={current.x}
                y2={plot.bottom}
                className="stroke-foreground"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
              />
            )}
            {current.guide === 'xy' && (
              <line
                x1={plot.left}
                y1={current.y}
                x2={current.x}
                y2={current.y}
                className="stroke-foreground"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
              />
            )}
            {(current.marks ?? [{ x: current.x, y: current.y }]).map((m, i) => (
              <circle
                key={i}
                cx={m.x}
                cy={m.y}
                r={6}
                fill="none"
                className="stroke-foreground"
                strokeWidth={2}
              />
            ))}
          </g>
        )}
      </svg>
      {current && (
        <div
          className="pointer-events-none absolute z-10 w-max max-w-[16rem] rounded-md border border-border bg-background px-2.5 py-1.5 text-xs leading-snug text-foreground shadow-sm tabular-nums"
          style={{
            left: `${fx * 100}%`,
            top: `${fy * 100}%`,
            transform: `translate(${shiftX}, ${below ? '14px' : 'calc(-100% - 12px)'})`,
          }}
        >
          <div className="font-semibold">{current.title}</div>
          {current.lines.map((l, i) => (
            <div key={i} className="flex items-baseline gap-1.5">
              {l.color && (
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-sm"
                  style={{ background: l.color }}
                  aria-hidden="true"
                />
              )}
              {l.name && <span className="text-muted-foreground">{l.name}</span>}
              <span className="ml-auto pl-2 font-medium">{l.value}</span>
            </div>
          ))}
        </div>
      )}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {current ? pointText(current) : ''}
      </p>
    </div>
  );
}
