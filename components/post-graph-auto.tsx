'use client';

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  layoutGraph,
  routePath,
  wrapText,
  type GraphLayout,
  type Size,
} from '@/lib/diagram-layout';
import type { AutoGraphSpec, DiagramNode } from '@/lib/post-diagram';
import { PdIcon } from '@/components/diagram-icons';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const LABEL_CHARS = 18;
const NODE_MAX = 210;
/** Smallest scale before a graph scrolls sideways instead of shrinking. */
const MIN_SCALE = 0.78;

const edgeLines = (label?: string) => (label ? wrapText(label, LABEL_CHARS) : []);
const labelSize = (lines: string[]): Size => ({
  width: Math.max(...lines.map((l) => l.length)) * 6.7 + 8,
  height: lines.length * 13 + 3,
});

/** A first guess at a node's box; the real height is measured once it renders. */
export function estimateNode(n: DiagramNode, max = NODE_MAX): Size {
  // Narrow nodes (phones) leave the icon out.
  const icon = n.icon && max >= NODE_MAX ? 41 : 0;
  const text = Math.max(n.label.length * 7.7, (n.sub?.length ?? 0) * 7.2);
  const width = Math.round(Math.min(max, Math.max(Math.min(124, max), text + 32 + icon)));
  const room = width - 32 - icon;
  const lines = wrapText(n.label, Math.max(6, Math.floor(room / 7.7))).length;
  const subLines = n.sub ? wrapText(n.sub, Math.max(6, Math.floor(room / 7.2))).length : 0;
  return { width, height: Math.max(icon ? 56 : 46, 26 + lines * 19 + subLines * 16) };
}

export function autoGraphLayouts(spec: AutoGraphSpec, sizes: Record<string, Size>) {
  const ids = spec.nodes.map((n) => n.id!);
  const edges = spec.edges.map(([from, to, label]) => {
    const lines = edgeLines(label);
    return { from, to, ...(lines.length ? { label: labelSize(lines) } : {}) };
  });
  return {
    LR: layoutGraph(ids, sizes, edges, 'LR'),
    TB: layoutGraph(ids, sizes, edges, 'TB'),
  };
}

/** The author's direction while it fits the column, else whichever needs less sideways scrolling. */
export function pickLayout(
  spec: AutoGraphSpec,
  layouts: Record<'LR' | 'TB', GraphLayout>,
  width: number
) {
  const preferred = layouts[spec.direction ?? 'LR'];
  const other = layouts[spec.direction === 'TB' ? 'LR' : 'TB'];
  if (preferred.width * MIN_SCALE <= width) return preferred;
  return other.width < preferred.width ? other : preferred;
}

interface CanvasProps {
  spec: AutoGraphSpec;
  layout: GraphLayout;
  active: string | null;
  pinned: string | null;
  arrowId: string;
  detailId?: string;
  onHover?: (id: string | null) => void;
  onPin?: (id: string | null) => void;
  nodeRef?: (id: string, el: HTMLDivElement | null) => void;
  traceRef?: (i: number, el: SVGPathElement | null) => void;
  nodeMax?: number;
}

function GraphCanvas({
  spec,
  layout,
  active,
  pinned,
  arrowId,
  detailId,
  onHover,
  onPin,
  nodeRef,
  traceRef,
  nodeMax = NODE_MAX,
}: CanvasProps) {
  const byId = new Map(spec.nodes.map((n) => [n.id!, n]));
  const hi = active
    ? new Set([
        active,
        ...spec.edges.flatMap((e) => (e[0] === active ? [e[1]] : e[1] === active ? [e[0]] : [])),
      ])
    : null;
  return (
    <div
      className={
        'pd-agraph' + (active ? ' pd-dim' : '') + (nodeMax < NODE_MAX ? ' pd-anarrow' : '')
      }
      style={{ width: layout.width, height: layout.height }}
    >
      <svg className="pd-edges" width={layout.width} height={layout.height} aria-hidden="true">
        <defs>
          <marker
            id={arrowId}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path className="pd-arrow" d="M0 1.5 L9 5 L0 8.5 z" />
          </marker>
        </defs>
        {layout.edges.map((e, i) => {
          const hot = Boolean(active && (e.from === active || e.to === active));
          const d = routePath(e.points);
          return (
            <path
              key={'e' + i}
              className={'pd-edge' + (hot ? ' hot' : '')}
              d={d}
              markerEnd={`url(#${arrowId})`}
            />
          );
        })}
        {layout.edges.map((e, i) => (
          <path
            key={'t' + i}
            className="pd-flow-link-trace"
            d={routePath(e.points)}
            pathLength={1}
            ref={traceRef ? (el) => traceRef(i, el) : undefined}
          />
        ))}
        {layout.edges.map((e, i) => {
          if (!e.label) return null;
          const lines = edgeLines(spec.edges[e.index]?.[2]);
          const hot = Boolean(active && (e.from === active || e.to === active));
          const cx = e.label.x + e.label.width / 2;
          const top = e.label.y + e.label.height / 2 - ((lines.length - 1) * 13) / 2;
          return (
            <g key={'l' + i} className={'pd-elabel' + (hot ? ' hot' : '')}>
              <rect
                x={e.label.x}
                y={e.label.y}
                width={e.label.width}
                height={e.label.height}
                rx={3}
              />
              <text className={'pd-edge-label' + (hot ? ' hot' : '')} x={cx} y={top}>
                {lines.map((l, li) => (
                  <tspan key={li} x={cx} dy={li === 0 ? 0 : 13}>
                    {l}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
      {spec.nodes.map((n) => {
        const id = n.id!;
        const box = layout.nodes[id];
        const dim = hi && !hi.has(id);
        return (
          <div
            key={id}
            ref={nodeRef ? (el) => nodeRef(id, el) : undefined}
            className={
              'pd-node pd-clickable' +
              (n.tone ? ' t-' + n.tone : '') +
              (n.icon ? '' : ' pd-noicon') +
              (dim ? ' pd-faded' : '') +
              (id === active ? ' pd-hot' : '')
            }
            style={{
              left: box.x,
              top: box.y,
              width: 'max-content',
              minWidth: box.width,
              maxWidth: Math.max(nodeMax, box.width),
              minHeight: box.height,
            }}
            tabIndex={onPin ? 0 : -1}
            role={onPin ? 'button' : undefined}
            aria-pressed={onPin ? pinned === id : undefined}
            aria-describedby={byId.get(id)?.detail && detailId ? detailId : undefined}
            onMouseEnter={() => onHover?.(id)}
            onMouseLeave={() => onHover?.(null)}
            onFocus={() => onHover?.(id)}
            onBlur={() => onHover?.(null)}
            onClick={() => onPin?.(pinned === id ? null : id)}
            onKeyDown={(ev) => {
              if (ev.key === 'Escape' && pinned) {
                onPin?.(null);
                return;
              }
              if (ev.key !== 'Enter' && ev.key !== ' ') return;
              ev.preventDefault();
              onPin?.(pinned === id ? null : id);
            }}
          >
            {n.status && (
              <>
                <span className={'pd-dot s-' + n.status} aria-hidden="true" />
                <span className="pd-sr">Status: {n.status}.</span>
              </>
            )}
            <PdIcon name={n.icon} tone={n.tone} />
            <div className="pd-ntext">
              <div className="pd-lab">{n.label}</div>
              {n.sub && <div className="pd-sub">{n.sub}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];

function Fullscreen({
  spec,
  layout,
  nodeMax,
  onClose,
}: {
  spec: AutoGraphSpec;
  layout: GraphLayout;
  nodeMax: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [active, setActive] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const uid = useId().replace(/:/g, '');
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const fit = () => {
    const body = bodyRef.current;
    if (!body || body.clientWidth === 0) return 1;
    return Math.max(
      0.1,
      Math.min(2, (body.clientWidth - 24) / layout.width, (body.clientHeight - 24) / layout.height)
    );
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
    setZoom(Math.min(1, fit()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The fitted scale is a step too, so zooming out can always get back to it.
  const step = (dir: 1 | -1) =>
    setZoom((z) => {
      const levels = [...ZOOMS, fit()].sort((a, b) => a - b);
      return dir > 0
        ? (levels.find((v) => v > z + 0.01) ?? z)
        : ([...levels].reverse().find((v) => v < z - 0.01) ?? z);
    });
  const shown = spec.nodes.find((n) => n.id === (pinned ?? active) && n.detail);

  return (
    <dialog
      ref={ref}
      className="pd-dialog"
      aria-label={spec.title ?? 'Diagram'}
      onClose={onClose}
      onCancel={onClose}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLElement && e.target.classList.contains('pd-node')) return;
        if (e.key === '+' || e.key === '=') step(1);
        else if (e.key === '-') step(-1);
        else if (e.key === '0') setZoom(1);
      }}
    >
      <div className="pdiag pd-dialog-inner">
        <div className="pd-toolbar pd-dialog-bar">
          <span className="pd-title pd-title-inline">{spec.title ?? 'Diagram'}</span>
          <div className="pd-stepper">
            <button type="button" className="pd-btn" aria-label="Zoom out" onClick={() => step(-1)}>
              &#8722;
            </button>
            <span className="pd-step-count" aria-live="polite">
              {Math.round(zoom * 100)}%
            </span>
            <button type="button" className="pd-btn" aria-label="Zoom in" onClick={() => step(1)}>
              +
            </button>
            <button type="button" className="pd-btn" onClick={() => setZoom(fit())}>
              Fit
            </button>
            <button type="button" className="pd-btn" onClick={() => setZoom(1)}>
              Reset
            </button>
            <button
              type="button"
              className="pd-btn"
              onClick={() => {
                ref.current?.close?.();
                onClose();
              }}
            >
              Close
            </button>
          </div>
        </div>
        <div
          ref={bodyRef}
          className="pd-dialog-body"
          onPointerDown={(e) => {
            if (e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('.pd-node')) return;
            const b = bodyRef.current!;
            drag.current = { x: e.clientX, y: e.clientY, left: b.scrollLeft, top: b.scrollTop };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            bodyRef.current!.scrollLeft = d.left - (e.clientX - d.x);
            bodyRef.current!.scrollTop = d.top - (e.clientY - d.y);
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerLeave={() => (drag.current = null)}
        >
          <div
            className="pd-zoom"
            style={{ width: layout.width * zoom, height: layout.height * zoom }}
          >
            <div style={{ transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
              <GraphCanvas
                spec={spec}
                layout={layout}
                active={pinned ?? active}
                pinned={pinned}
                arrowId={'pd-farrow-' + uid}
                onHover={setActive}
                onPin={setPinned}
                nodeMax={nodeMax}
              />
            </div>
          </div>
        </div>
        {spec.nodes.some((n) => n.detail) && (
          <p className="pd-detail pd-dialog-detail" aria-live="polite">
            {shown ? (
              <>
                <b>{shown.label}</b> {shown.detail}
              </>
            ) : (
              <span className="pd-detail-hint">Select a node to see what it does.</span>
            )}
          </p>
        )}
      </div>
    </dialog>
  );
}

/**
 * A graph placed by lib/diagram-layout.ts. It shrinks a little to fit the
 * column, switches to top-to-bottom when only that fits, and scrolls
 * sideways after that. Full screen shows it with zoom, fit and reset.
 */
export function AutoGraph({
  spec,
  width,
  active,
  pinned,
  detailId,
  onHover,
  onPin,
  staticTrace,
  traceSignal,
  full,
  onFullClose,
  nodeMax = NODE_MAX,
}: {
  spec: AutoGraphSpec;
  width: number;
  /** Widest a node gets; less on phones, so a layer of two fits side by side */
  nodeMax?: number;
  active: string | null;
  pinned: string | null;
  detailId?: string;
  onHover: (id: string | null) => void;
  onPin: (id: string | null) => void;
  staticTrace: boolean;
  /** Increments each time Trace is pressed */
  traceSignal: number;
  full: boolean;
  onFullClose: () => void;
}) {
  const [sizes, setSizes] = useState<Record<string, Size>>(() =>
    Object.fromEntries(spec.nodes.map((n) => [n.id!, estimateNode(n, nodeMax)]))
  );
  const layouts = useMemo(() => autoGraphLayouts(spec, sizes), [spec, sizes]);
  const layout = pickLayout(spec, layouts, width);
  const scale = Math.max(MIN_SCALE, Math.min(1, width / layout.width));
  const nodeEls = useRef(new Map<string, HTMLDivElement>());
  const traceEls = useRef(new Map<number, SVGPathElement>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const uid = useId().replace(/:/g, '');

  // Real sizes once the text is laid out. Boxes only grow, so this settles.
  useIsoLayoutEffect(() => {
    let changed = false;
    const next = { ...sizes };
    nodeEls.current.forEach((el, id) => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0 && (w - sizes[id].width > 1 || h - sizes[id].height > 1)) {
        next[id] = { width: Math.max(w, sizes[id].width), height: Math.max(h, sizes[id].height) };
        changed = true;
      }
    });
    if (changed) setSizes(next);
  });

  useEffect(() => {
    if (traceSignal === 0 || staticTrace) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const order = layout.edges.map((e, i) => ({ i, rank: layout.nodes[e.from]?.rank ?? 0 }));
    order.forEach(({ i, rank }) => {
      const el = traceEls.current.get(i);
      if (!el) return;
      timers.current.push(
        setTimeout(() => {
          el.classList.remove('is-tracing');
          void el.getBoundingClientRect();
          el.classList.add('is-tracing');
          timers.current.push(setTimeout(() => el.classList.remove('is-tracing'), 700));
        }, rank * 420)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traceSignal]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  return (
    <>
      <div className="pd-gscroll pd-ascroll">
        <div
          className="pd-ascale"
          style={{ width: layout.width * scale, height: layout.height * scale }}
          data-direction={layout.direction}
        >
          <div
            style={scale < 1 ? { transform: `scale(${scale})`, transformOrigin: '0 0' } : undefined}
          >
            <GraphCanvas
              spec={spec}
              layout={layout}
              active={active}
              pinned={pinned}
              arrowId={'pd-aarrow-' + uid}
              detailId={detailId}
              onHover={onHover}
              onPin={onPin}
              nodeMax={nodeMax}
              nodeRef={(id, el) => {
                if (el) nodeEls.current.set(id, el);
                else nodeEls.current.delete(id);
              }}
              traceRef={(i, el) => {
                if (el) traceEls.current.set(i, el);
                else traceEls.current.delete(i);
              }}
            />
          </div>
        </div>
      </div>
      {full && (
        <Fullscreen
          spec={spec}
          layout={layouts[spec.direction ?? 'LR']}
          nodeMax={nodeMax}
          onClose={onFullClose}
        />
      )}
    </>
  );
}
