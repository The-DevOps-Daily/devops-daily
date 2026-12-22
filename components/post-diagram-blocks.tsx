'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  parseDiagramSpec,
  type DiagramSpec,
  type BranchDiagramSpec,
  type FlowDiagramSpec,
  type GraphDiagramSpec,
  type InfraDiagramSpec,
  type LoopDiagramSpec,
  type DiagramNode,
  type DiagramGroup,
  type DiagramTone,
} from '@/lib/post-diagram';

/* ------------------------------------------------------------------ */
/* Icons: a small inline SVG set, or any emoji passed through as text. */
/* ------------------------------------------------------------------ */

const ICONS: Record<string, string> = {
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  queue: '<rect x="3" y="6" width="5" height="12" rx="1"/><rect x="9.5" y="6" width="5" height="12" rx="1"/><rect x="16" y="6" width="5" height="12" rx="1"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  net: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2"/><path d="M12 7.2v3.8M12 11l-6.4 6M12 11l6.4 6"/>',
  branch: '<circle cx="6" cy="6" r="2.4"/><circle cx="6" cy="18" r="2.4"/><circle cx="18" cy="8" r="2.4"/><path d="M6 8.4v7.2M6 15c0-4.5 12-1.5 12-6.6"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.2 5.2l2.1 2.1M16.7 16.7l2.1 2.1M18.8 5.2l-2.1 2.1M7.3 16.7l-2.1 2.1"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l2.8 2.8L16 9"/>',
  rocket: '<path d="M12 3c3 2.2 4.8 6 4.8 10L14 16h-4l-2.8-3c0-4 1.8-7.8 4.8-10z"/><circle cx="12" cy="10" r="1.6"/><path d="M9.2 16.5 7 20.5M14.8 16.5 17 20.5"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  pod: '<path d="M12 3l7 4v10l-7 4-7-4V7z"/>',
  k8s: '<path d="M12 2l8.5 4v8L12 22 3.5 14V6z"/><circle cx="12" cy="12" r="3"/><path d="M12 2v6.5M20.5 6 14.6 10M20.5 14l-6-2M12 22v-6.5M3.5 14l6-2M3.5 6l6 4"/>',
  cloud: '<path d="M6.5 18a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6 1.5A3.75 3.75 0 0 1 17 18z"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};

function PdIcon({ name, tone }: { name?: string; tone?: string }) {
  if (!name) return null;
  const cls = 'pd-ic' + (tone ? ' t-' + tone : '');
  if (Object.hasOwn(ICONS, name) && ICONS[name]) {
    // Safe: the injected markup is a trusted, hardcoded constant (ICONS[name]).
    // `name` is only used as a lookup key; unknown values fall through to the
    // React-escaped text branch below, so author input never reaches innerHTML.
    return (
      <span
        className={cls}
        dangerouslySetInnerHTML={{
          __html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
        }}
      />
    );
  }
  return <span className={cls}>{name}</span>;
}

function NodeCard({ node, step }: { node: DiagramNode; step?: number }) {
  const statusLabel = node.status ? `Status: ${node.status}.` : null;
  if (node.variant) {
    return (
      <div className={'pd-node pd-fill v-' + node.variant}>
        {step && <span className="pd-sr">Step {step}. </span>}
        {node.status && <span className={'pd-dot s-' + node.status} aria-hidden="true" />}
        {statusLabel && <span className="pd-sr">{statusLabel}</span>}
        <div className="pd-lab">{node.label}</div>
        {node.sub && <div className="pd-sub is-italic">{node.sub}</div>}
      </div>
    );
  }
  return (
    <div className="pd-node">
      {step && <span className="pd-sr">Step {step}. </span>}
      {node.status && <span className={'pd-dot s-' + node.status} aria-hidden="true" />}
      {statusLabel && <span className="pd-sr">{statusLabel}</span>}
      <PdIcon name={node.icon} tone={node.tone} />
      <div>
        <div className="pd-lab">{node.label}</div>
        {node.sub && <div className="pd-sub">{node.sub}</div>}
      </div>
    </div>
  );
}

function Conn() {
  return (
    <svg className="pd-conn" viewBox="0 0 58 24" height="24" preserveAspectRatio="none" aria-hidden="true">
      <line className="base" x1="3" y1="12" x2="47" y2="12" />
      <line className="flow" x1="3" y1="12" x2="47" y2="12" />
      <path className="head" d="M45 8l6 4-6 4" />
    </svg>
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/* Tone name -> CSS custom property, and the auto-assign order for branch paths
   that don't declare a tone, so every fork gets a distinct color for free. */
const TONE_VAR: Record<string, string> = {
  blue: '--pd-blue',
  green: '--pd-green',
  violet: '--pd-violet',
  red: '--pd-red',
  amber: '--pd-amber',
  accent: '--pd-accent',
  slate: '--pd-slate',
};
const PATH_TONES: DiagramTone[] = ['violet', 'blue', 'green', 'amber', 'red', 'accent'];

function pathTone(node: DiagramNode, i: number): DiagramTone {
  return node.tone && TONE_VAR[node.tone] ? node.tone : PATH_TONES[i % PATH_TONES.length];
}
function toneColor(tone: string): string {
  return `var(${TONE_VAR[tone] ?? '--pd-slate'})`;
}

/* ------------------------------------------------------------------ */
/* branch — parent forks into colored paths with drawn connectors      */
/* ------------------------------------------------------------------ */

function BranchDiagram({ spec }: { spec: BranchDiagramSpec }) {
  const parents = spec.nodes;
  const legs = spec.branch;
  const wrapRef = useRef<HTMLDivElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const legRefs = useRef<(HTMLElement | null)[]>([]);
  const flowRefs = useRef<(SVGPathElement | null)[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState<{ i: number; d: string }[]>([]);
  const [active, setActive] = useState<number | null>(null);

  const draw = () => {
    const wrap = wrapRef.current;
    const parent = parentRef.current;
    if (!wrap || !parent) return;
    const gr = wrap.getBoundingClientRect();
    const pr = parent.getBoundingClientRect();
    const px = pr.left + pr.width / 2 - gr.left;
    const py = pr.bottom - gr.top;
    const next: { i: number; d: string }[] = [];
    legRefs.current.forEach((leg, i) => {
      if (!leg) return;
      const lr = leg.getBoundingClientRect();
      const cx = lr.left + lr.width / 2 - gr.left;
      const cy = lr.top - gr.top;
      const midY = py + (cy - py) * 0.5;
      next.push({ i, d: `M ${px} ${py} C ${px} ${midY}, ${cx} ${midY}, ${cx} ${cy}` });
    });
    setPaths(next);
  };

  useEffect(() => {
    draw();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw()) : null;
    if (ro && wrapRef.current) ro.observe(wrapRef.current);
    window.addEventListener('resize', draw);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', draw);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trace = () => {
    if (prefersReducedMotion()) return;
    paths.forEach((p, idx) => {
      const el = flowRefs.current[p.i];
      const svg = svgRef.current;
      if (!el || !svg) return;
      setTimeout(() => {
        const len = el.getTotalLength();
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('r', '4.5');
        dot.setAttribute('fill', toneColor(pathTone(legs[p.i], p.i)));
        svg.appendChild(dot);
        let start: number | null = null;
        const dur = 720;
        const step = (ts: number) => {
          if (start === null) start = ts;
          const t = Math.min(1, (ts - start) / dur);
          const pt = el.getPointAtLength(t * len);
          dot.setAttribute('cx', String(pt.x));
          dot.setAttribute('cy', String(pt.y));
          if (t < 1) requestAnimationFrame(step);
          else if (dot.parentNode) svg.removeChild(dot);
        };
        requestAnimationFrame(step);
      }, idx * 90);
    });
  };

  return (
    <div className="pdiag">
      <div className="pd-toolbar">
        {spec.title && <span className="pd-title pd-title-inline">{spec.title}</span>}
        {spec.trace !== false && legs.length > 0 && (
          <button type="button" className="pd-btn" onClick={trace}>
            &#9654; Trace paths
          </button>
        )}
      </div>
      <div className={'pd-tree' + (active !== null ? ' pd-dim' : '')} ref={wrapRef}>
        <svg className="pd-tree-links" ref={svgRef} aria-hidden="true">
          {paths.map((p) => (
            <React.Fragment key={p.i}>
              <path className="pd-tlink" d={p.d} />
              <path
                className={'pd-tlink-flow' + (active === p.i ? ' hot' : '')}
                d={p.d}
                pathLength={1}
                style={{ stroke: toneColor(pathTone(legs[p.i], p.i)), animationDelay: 0.1 + p.i * 0.08 + 's' }}
                ref={(el) => {
                  flowRefs.current[p.i] = el;
                }}
              />
            </React.Fragment>
          ))}
        </svg>
        <div className="pd-prow" ref={parentRef}>
          {parents.map((n, i) => (
            <NodeCard node={n} key={i} />
          ))}
        </div>
        <div className="pd-branch">
          {legs.map((n, i) => {
            const tone = pathTone(n, i);
            return (
              <div
                className={'pd-leg' + (active !== null && active !== i ? ' pd-faded' : '')}
                key={i}
                ref={(el) => {
                  legRefs.current[i] = el;
                }}
                style={{ ['--pc' as string]: toneColor(tone) }}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
              >
                <NodeCard node={{ ...n, tone }} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* flow / loop                                                         */
/* ------------------------------------------------------------------ */

interface FlowGridPath {
  d: string;
  head: string;
}

function RowDiagram({ spec }: { spec: FlowDiagramSpec | LoopDiagramSpec }) {
  const nodes = spec.nodes;
  const loop = spec.type === 'loop' ? spec : undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const loopRef = useRef<HTMLDivElement>(null);
  const flowGridRef = useRef<HTMLDivElement>(null);
  const flowNodeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const flowNumberRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const flowPathRefs = useRef<(SVGPathElement | null)[]>([]);
  const flowRequiredWidthRef = useRef(0);
  const traceTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [loopGeometry, setLoopGeometry] = useState({ width: 1000, left: 40, right: 960 });
  const [flowPaths, setFlowPaths] = useState<FlowGridPath[]>([]);
  const [flowNeedsGrid, setFlowNeedsGrid] = useState(false);
  const [staticTrace, setStaticTrace] = useState(false);
  const showTrace = spec.type === 'flow' && spec.trace !== false && nodes.length > 1;
  const useStepGrid = spec.type === 'flow' && (nodes.length > 4 || flowNeedsGrid);

  const clearTrace = () => {
    traceTimersRef.current.forEach(clearTimeout);
    traceTimersRef.current = [];
    flowPathRefs.current.forEach((path) => path?.classList.remove('is-tracing'));
    rootRef.current
      ?.querySelectorAll<HTMLElement>('.pd-flow-content .pd-node')
      .forEach((node) => node.classList.remove('pd-pulse'));
  };

  const trace = () => {
    clearTrace();
    if (prefersReducedMotion()) {
      setStaticTrace(true);
      traceTimersRef.current.push(setTimeout(() => setStaticTrace(false), 1600));
      return;
    }
    setStaticTrace(false);
    const els = Array.from(
      rootRef.current?.querySelectorAll<HTMLElement>('.pd-flow-content .pd-node') ?? []
    );
    els.forEach((e, i) => {
      const timer = setTimeout(() => {
        els.forEach((x) => x.classList.remove('pd-pulse'));
        e.classList.add('pd-pulse');
        const path = flowPathRefs.current[i - 1];
        if (path) {
          path.classList.remove('is-tracing');
          void path.getBoundingClientRect();
          path.classList.add('is-tracing');
          traceTimersRef.current.push(
            setTimeout(() => path.classList.remove('is-tracing'), 560)
          );
        }
        if (i === els.length - 1) {
          traceTimersRef.current.push(
            setTimeout(() => e.classList.remove('pd-pulse'), 620)
          );
        }
      }, 500 * i);
      traceTimersRef.current.push(timer);
    });
  };

  useEffect(() => {
    return () => {
      traceTimersRef.current.forEach(clearTimeout);
      traceTimersRef.current = [];
    };
  }, []);

  // Short flows stay as connected rows while they fit. If their real content
  // overflows the article column, switch to the same measured grid as a long
  // flow; switch back automatically when the available width grows again.
  useEffect(() => {
    if (spec.type !== 'flow' || nodes.length > 4) return;
    const measure = () => {
      if (window.matchMedia('(max-width: 760px)').matches) {
        setFlowNeedsGrid(false);
        return;
      }

      const row = rowRef.current;
      if (row) {
        flowRequiredWidthRef.current = row.scrollWidth;
        setFlowNeedsGrid(row.scrollWidth > row.clientWidth + 1);
        return;
      }

      const grid = flowGridRef.current;
      if (grid && grid.clientWidth >= flowRequiredWidthRef.current + 16) {
        setFlowNeedsGrid(false);
      }
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && rootRef.current) ro.observe(rootRef.current);
    window.addEventListener('resize', measure);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [flowNeedsGrid, nodes.length, spec.type]);

  useEffect(() => {
    if (!useStepGrid) return;
    const draw = () => {
      const grid = flowGridRef.current;
      if (!grid) return;
      const gr = grid.getBoundingClientRect();
      const next: FlowGridPath[] = [];

      for (let i = 0; i < nodes.length - 1; i++) {
        const source = flowNodeRefs.current[i];
        const targetNode = flowNodeRefs.current[i + 1];
        const targetNumber = flowNumberRefs.current[i + 1];
        if (!source || !targetNode || !targetNumber) continue;

        const sr = source.getBoundingClientRect();
        const nr = targetNode.getBoundingClientRect();
        const tr = targetNumber.getBoundingClientRect();
        const sameRow = Math.abs(sr.top - nr.top) < 4;

        if (sameRow) {
          const x1 = sr.right - gr.left;
          const y1 = sr.top + sr.height / 2 - gr.top;
          const x2 = tr.left - gr.left - 3;
          const y2 = tr.top + tr.height / 2 - gr.top;
          const bend = Math.max(5, (x2 - x1) * 0.45);
          next.push({
            d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
            head: `M ${x2 - 5} ${y2 - 4} L ${x2} ${y2} L ${x2 - 5} ${y2 + 4}`,
          });
        } else {
          const x1 = sr.left + sr.width / 2 - gr.left;
          const y1 = sr.bottom - gr.top;
          const x2 = tr.left + tr.width / 2 - gr.left;
          const y2 = tr.top - gr.top - 3;
          const midY = y1 + (y2 - y1) / 2;
          next.push({
            d: `M ${x1} ${y1} V ${midY} H ${x2} V ${y2}`,
            head: `M ${x2 - 4} ${y2 - 5} L ${x2} ${y2} L ${x2 + 4} ${y2 - 5}`,
          });
        }
      }

      setFlowPaths(next);
    };

    draw();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    if (ro && flowGridRef.current) ro.observe(flowGridRef.current);
    window.addEventListener('resize', draw);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', draw);
    };
  }, [nodes.length, useStepGrid]);

  // A short flow remains a literal connected row. Longer flows cannot fit in
  // an article column without misleading wrap-around arrows, so they become a
  // compact numbered process grid with measured connectors between its rows.
  const row = useStepGrid ? (
    <div className="pd-flow-grid-wrap pd-flow-content" ref={flowGridRef}>
      <svg className="pd-flow-links" aria-hidden="true">
        {flowPaths.map((path, i) => (
          <React.Fragment key={i}>
            <path className="pd-flow-link" d={path.d} />
            <path
              className="pd-flow-link-trace"
              d={path.d}
              pathLength={1}
              ref={(el) => {
                flowPathRefs.current[i] = el;
              }}
            />
            <path className="pd-flow-link-head" d={path.head} />
          </React.Fragment>
        ))}
      </svg>
      <ol className="pd-flow-grid" aria-label={spec.title ?? 'Process flow'}>
        {nodes.map((n, i) => (
          <li className="pd-flow-step" key={i}>
            <span
              className="pd-step-number"
              aria-hidden="true"
              ref={(el) => {
                flowNumberRefs.current[i] = el;
              }}
            >
              {String(i + 1).padStart(2, '0')}
            </span>
            <div
              className="pd-flow-node"
              ref={(el) => {
                flowNodeRefs.current[i] = el;
              }}
            >
              <NodeCard node={n} step={i + 1} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  ) : (
    <div
      className={
        'pd-row' +
        (spec.type === 'flow' ? ' pd-flow-row pd-flow-content' : '') +
        (spec.type === 'loop' ? ' pd-loopwide-row' : '')
      }
      style={
        spec.type === 'loop'
          ? {
              gridTemplateColumns: `minmax(0,1fr) repeat(${Math.max(0, nodes.length - 1)},minmax(28px,48px) minmax(0,1fr))`,
            }
          : undefined
      }
      ref={rowRef}
    >
      {nodes.length > 0 && <NodeCard node={nodes[0]} step={1} />}
      {nodes.slice(1).map((n, i) => (
        <div className="pd-seg" key={i + 1}>
          <Conn />
          <NodeCard node={n} step={i + 2} />
        </div>
      ))}
    </div>
  );

  // Keep the loop-back arc anchored to the first and last cards as it resizes.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measureLoop = () => {
      const loop = loopRef.current;
      const rowNodes = rowRef.current?.querySelectorAll<HTMLElement>(':scope .pd-node');
      if (loop && rowNodes?.length) {
        const loopRect = loop.getBoundingClientRect();
        const firstRect = rowNodes[0].getBoundingClientRect();
        const lastRect = rowNodes[rowNodes.length - 1].getBoundingClientRect();
        const next = {
          width: Math.max(1, loopRect.width),
          left: firstRect.left + firstRect.width / 2 - loopRect.left,
          right: lastRect.left + lastRect.width / 2 - loopRect.left,
        };
        setLoopGeometry((current) =>
          Math.abs(current.width - next.width) < 0.5 &&
          Math.abs(current.left - next.left) < 0.5 &&
          Math.abs(current.right - next.right) < 0.5
            ? current
            : next
        );
      }
    };
    measureLoop();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureLoop) : null;
    if (ro) ro.observe(root);
    window.addEventListener('resize', measureLoop);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measureLoop);
    };
  }, []);

  return (
    <div className={'pdiag' + (staticTrace ? ' pd-static-trace' : '')} ref={rootRef}>
      {spec.type === 'flow' && (spec.title || showTrace) ? (
        <div className="pd-toolbar">
          {spec.title && <span className="pd-title pd-title-inline">{spec.title}</span>}
          {showTrace && (
            <button type="button" className="pd-btn" onClick={trace}>
              &#9654; Trace flow
            </button>
          )}
        </div>
      ) : (
        spec.title && <div className="pd-title">{spec.title}</div>
      )}
      {loop?.goal && <div className="pd-goal">{loop?.goal}</div>}
      {spec.type === 'loop' ? (
        <div className="pd-gscroll pd-loopscroll">
        <div className="pd-loopwrap">
          {loop?.loopTop && <div className="pd-toplabel">{loop?.loopTop}</div>}
          <div className="pd-loopwide">
            {row}
            <div className="pd-loopback" ref={loopRef} aria-label={loop?.loopBack ?? 'Return to the first step'}>
              <svg viewBox={`0 0 ${loopGeometry.width} 54`} preserveAspectRatio="none" aria-hidden="true">
                <path
                  className="track"
                  d={`M ${loopGeometry.right} 0 V 38 Q ${loopGeometry.right} 48 ${loopGeometry.right - 10} 48 H ${loopGeometry.left + 10} Q ${loopGeometry.left} 48 ${loopGeometry.left} 38 V 0`}
                />
                <path
                  className="flow"
                  pathLength="1"
                  d={`M ${loopGeometry.right} 0 V 38 Q ${loopGeometry.right} 48 ${loopGeometry.right - 10} 48 H ${loopGeometry.left + 10} Q ${loopGeometry.left} 48 ${loopGeometry.left} 38 V 0`}
                />
                <path
                  className="head"
                  d={`M ${loopGeometry.left - 6} 8 L ${loopGeometry.left} 0 L ${loopGeometry.left + 6} 8`}
                />
              </svg>
              {loop?.loopBack && <span className="pd-lb-label">{loop?.loopBack}</span>}
            </div>
          </div>
          <div className="pd-loopcompact">
            <div className="pd-loopgrid">
              {nodes.map((node, i) => {
                const gridRow = Math.floor(i / 2) + 1;
                const gridColumn = gridRow % 2 === 1 ? (i % 2) + 1 : 2 - (i % 2);
                return (
                  <div className="pd-loopcell" style={{ gridColumn, gridRow }} key={i}>
                    <NodeCard node={node} step={i + 1} />
                    {i < nodes.length - 1 && <Conn />}
                  </div>
                );
              })}
            </div>
            {loop?.loopBack && (
              <div className="pd-loopfeedback" aria-label={loop?.loopBack}>
                <span className="pd-lb-label">{loop?.loopBack}</span>
              </div>
            )}
          </div>
        </div>
        </div>
      ) : (
        row
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* infra                                                               */
/* ------------------------------------------------------------------ */

function GroupBox({ group }: { group: DiagramGroup }) {
  return (
    <div className="pd-group">
      <div className="pd-ghead">
        <PdIcon name={group.icon} tone={group.tone} />
        <div>
          <div className="pd-gtitle">{group.label}</div>
          {group.sub && <div className="pd-gsub">{group.sub}</div>}
        </div>
      </div>
      {group.groups && group.groups.length > 0 ? (
        <div className="pd-nested">
          {group.groups.map((g, i) => (
            <GroupBox group={g} key={i} />
          ))}
        </div>
      ) : (
        <div className="pd-gbody">
          {(group.nodes ?? []).map((n, i) => (
            <NodeCard node={n} key={i} />
          ))}
        </div>
      )}
    </div>
  );
}

function InfraDiagram({ spec }: { spec: InfraDiagramSpec }) {
  return (
    <div className="pdiag">
      {spec.title && <div className="pd-title">{spec.title}</div>}
      {spec.flow && spec.flow.length > 0 && (
        <div className="pd-row">
          {spec.flow.map((n, i) => (
            <React.Fragment key={i}>
              <NodeCard node={n} />
              {i < spec.flow!.length - 1 && <Conn />}
            </React.Fragment>
          ))}
        </div>
      )}
      {(spec.groups ?? []).map((g, i) => (
        <GroupBox group={g} key={i} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* graph: columns of nodes with drawn, measured SVG edges              */
/* ------------------------------------------------------------------ */

interface EdgePath {
  id: string;
  d: string;
  from: string;
  to: string;
  label?: string;
  mx: number;
  my: number;
  /** Both ends in one column: drawn as a short vertical link, label beside it. */
  sameCol?: boolean;
  /** The label split into lines that fit the gap the edge crosses. */
  lines?: string[];
}

/** Greedy word wrap, so a long edge label fits the gap between two columns. */
function wrapLabel(label: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of label.split(' ')) {
    if (line && (line + ' ' + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? line + ' ' + word : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function GraphDiagram({ spec }: { spec: GraphDiagramSpec }) {
  const columns = spec.columns;
  const edges = spec.edges;
  const wrapRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const flowRefs = useRef<Record<string, SVGPathElement | null>>({});
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<EdgePath[]>([]);
  const [fade, setFade] = useState({ left: false, right: false });
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const active = pinned ?? hovered;
  const layer: Record<string, number> = {};
  const byId: Record<string, DiagramNode> = {};
  columns.forEach((col, ci) =>
    col.forEach((n) => {
      if (n.id) {
        layer[n.id] = ci;
        byId[n.id] = n;
      }
    })
  );

  // One arrowhead marker per diagram: several graphs can share a page.
  const uid = useId().replace(/:/g, '');
  const arrowId = 'pd-arrow-' + uid;
  const detailDomId = 'pd-detail-' + uid;
  // Each gap between two columns is widened to fit the longest label on the
  // edges that cross it, so a label never ends up underneath a node.
  const gapExtra = columns.map((_, ci) => {
    if (ci === 0) return 0;
    const longest = Math.max(
      0,
      ...edges
        .filter((e) => {
          const a = layer[e[0]];
          const b = layer[e[1]];
          return Boolean(e[2]) && Math.min(a, b) === ci - 1 && Math.max(a, b) === ci;
        })
        .map((e) => String(e[2]).length)
    );
    // Capped: a longer label wraps instead of pushing the diagram wider.
    return longest ? Math.min(48, Math.max(0, longest * 7 + 28 - 36)) : 0;
  });
  // Columns with an edge inside them get room for the link and its label.
  const linkedCols = new Set(
    edges.filter((e) => layer[e[0]] !== undefined && layer[e[0]] === layer[e[1]]).map((e) => layer[e[0]])
  );

  const draw = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const gr = wrap.getBoundingClientRect();
    const next: EdgePath[] = [];
    edges.forEach((e, i) => {
      const a = nodeRefs.current[e[0]];
      const b = nodeRefs.current[e[1]];
      if (!a || !b) return;
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const la = layer[e[0]] ?? 0;
      const lb = layer[e[1]] ?? 0;
      if (la === lb) {
        // Same column: a short vertical link through the gap between the two
        // nodes. A side-to-side curve here looped round the outside of the
        // column and hid its label behind the nodes.
        const x = ar.left + ar.width / 2 - gr.left;
        const down = ar.top < br.top;
        const y1 = (down ? ar.bottom : ar.top) - gr.top;
        const y2 = (down ? br.top : br.bottom) - gr.top;
        next.push({
          id: 'e' + i,
          from: e[0],
          to: e[1],
          label: e[2],
          mx: x + 10,
          my: (y1 + y2) / 2,
          d: `M${x} ${y1} L ${x} ${y2}`,
          sameCol: true,
        });
        return;
      }
      // Forward edges leave the right side; an edge back to an earlier
      // column leaves the left side, so it never cuts through its own node.
      const back = lb < la;
      const x1 = (back ? ar.left : ar.right) - gr.left;
      const y1 = ar.top + ar.height / 2 - gr.top;
      const x2 = (back ? br.right : br.left) - gr.left;
      const y2 = br.top + br.height / 2 - gr.top;
      const dx = (back ? -1 : 1) * Math.max(28, Math.abs(x2 - x1) * 0.5);
      next.push({
        id: 'e' + i,
        from: e[0],
        to: e[1],
        label: e[2],
        lines: e[2] ? wrapLabel(String(e[2]), Math.max(6, Math.floor((Math.abs(x2 - x1) - 12) / 6.8))) : undefined,
        mx: (x1 + x2) / 2,
        // Just above the line, so the line does not show through the text.
        my: (y1 + y2) / 2 - 10,
        d: `M${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
      });
    });
    setPaths(next);
  };

  // Fade the edge a wide graph can still scroll towards, so a cut-off
  // column reads as "more this way" and not as the end of the diagram.
  const updateFade = () => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setFade((f) => (f.left === left && f.right === right ? f : { left, right }));
  };

  useEffect(() => {
    const redraw = () => {
      draw();
      updateFade();
    };
    redraw();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(redraw)
        : null;
    if (ro && wrapRef.current) ro.observe(wrapRef.current);
    if (ro && scrollRef.current) ro.observe(scrollRef.current);
    window.addEventListener('resize', redraw);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', redraw);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connected = (id: string) => {
    const set = new Set<string>([id]);
    edges.forEach((e) => {
      if (e[0] === id) set.add(e[1]);
      if (e[1] === id) set.add(e[0]);
    });
    return set;
  };
  const hi = active ? connected(active) : null;
  const detailIds = Object.keys(byId).filter((id) => byId[id].detail);

  const firePacket = (pathEl: SVGPathElement, delay: number) => {
    setTimeout(() => {
      const svg = svgRef.current;
      if (!svg) return;
      const len = pathEl.getTotalLength();
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', '4.5');
      dot.setAttribute('class', 'pd-pkt');
      svg.appendChild(dot);
      let start: number | null = null;
      const dur = 620;
      const step = (ts: number) => {
        if (start === null) start = ts;
        const t = Math.min(1, (ts - start) / dur);
        const p = pathEl.getPointAtLength(t * len);
        dot.setAttribute('cx', String(p.x));
        dot.setAttribute('cy', String(p.y));
        if (t < 1) requestAnimationFrame(step);
        else if (dot.parentNode) svg.removeChild(dot);
      };
      requestAnimationFrame(step);
    }, delay);
  };

  const trace = () => {
    if (prefersReducedMotion()) return;
    paths.forEach((p) => {
      const el = flowRefs.current[p.id];
      // A link inside a column starts once the packet before it has arrived.
      if (el) firePacket(el, (layer[p.from] ?? 0) * 520 + (p.sameCol ? 640 : 0));
    });
  };

  return (
    <div className="pdiag">
      <div className="pd-toolbar">
        {spec.title && <span className="pd-title pd-title-inline">{spec.title}</span>}
        {spec.trace !== false && edges.length > 0 && (
          <button type="button" className="pd-btn" onClick={trace}>
            &#9654; Trace requests
          </button>
        )}
      </div>
      <div
        className={'pd-gscroll' + (fade.left ? ' pd-fade-l' : '') + (fade.right ? ' pd-fade-r' : '')}
        ref={scrollRef}
        onScroll={updateFade}
      >
      <div className={'pd-graph' + (active ? ' pd-dim' : '')} ref={wrapRef}>
        <svg className="pd-edges" ref={svgRef} aria-hidden="true">
          <defs>
            <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path className="pd-arrow" d="M0 1.5 L9 5 L0 8.5 z" />
            </marker>
          </defs>
          {paths.map((p) => {
            const hot = hi && (hi.has(p.from) && hi.has(p.to) && (p.from === hovered || p.to === hovered));
            return (
              <g key={p.id}>
                <path className={'pd-edge' + (hot ? ' hot' : '')} d={p.d} markerEnd={`url(#${arrowId})`} />
                <path
                  className={'pd-edge-flow' + (hot ? ' hot' : '')}
                  d={p.d}
                  ref={(el) => {
                    flowRefs.current[p.id] = el;
                  }}
                />
                {p.label && (
                  <text
                    className={'pd-edge-label' + (hot ? ' hot' : '') + (p.sameCol ? ' pd-edge-label-side' : '')}
                    x={p.mx}
                    y={p.my - ((p.lines?.length ?? 1) - 1) * 13}
                  >
                    {p.lines && p.lines.length > 1
                      ? p.lines.map((line, li) => (
                          <tspan key={li} x={p.mx} dy={li === 0 ? 0 : 13}>
                            {line}
                          </tspan>
                        ))
                      : p.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {columns.map((col, ci) => (
          <div
            className={'pd-col' + (linkedCols.has(ci) ? ' pd-col-linked' : '')}
            key={ci}
            style={gapExtra[ci] ? { marginLeft: gapExtra[ci] } : undefined}
          >
            {col.map((n, ni) => {
              const id = n.id ?? `c${ci}n${ni}`;
              const dim = hi && !hi.has(id);
              return (
                <div
                  key={id}
                  className={'pd-node pd-clickable' + (dim ? ' pd-faded' : '') + (id === active ? ' pd-hot' : '')}
                  ref={(el) => {
                    nodeRefs.current[id] = el;
                  }}
                  onMouseEnter={() => setHovered(id)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => setPinned((p) => (p === id ? null : id))}
                  {...(n.detail
                    ? {
                        tabIndex: 0,
                        'aria-describedby': detailDomId,
                        onFocus: () => setHovered(id),
                        onBlur: () => setHovered(null),
                        onKeyDown: (ev: React.KeyboardEvent) => {
                          if (ev.key !== 'Enter' && ev.key !== ' ') return;
                          ev.preventDefault();
                          setPinned((p) => (p === id ? null : id));
                        },
                      }
                    : {})}
                >
                  {n.status && (
                    <>
                      <span className={'pd-dot s-' + n.status} aria-hidden="true" />
                      <span className="pd-sr">Status: {n.status}.</span>
                    </>
                  )}
                  <PdIcon name={n.icon} tone={n.tone} />
                  <div>
                    <div className="pd-lab">{n.label}</div>
                    {n.sub && <div className="pd-sub">{n.sub}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      </div>
      {detailIds.length > 0 && (
        <div className="pd-detail" id={detailDomId} aria-live="polite">
          {detailIds.map((id) => (
            <div key={id} className={'pd-detail-item' + (id === active ? ' is-on' : '')}>
              <b>{byId[id].label}</b> {byId[id].detail}
            </div>
          ))}
          <div className={'pd-detail-item pd-detail-hint' + (active && byId[active]?.detail ? '' : ' is-on')}>
            <span className="pd-hint-hover">Hover over or tap a node to see what it does.</span>
            <span className="pd-hint-touch">Tap a node to see what it does.</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* dispatch + styles + hydration                                       */
/* ------------------------------------------------------------------ */

function DiagramBlock({ spec }: { spec: DiagramSpec }) {
  useEffect(() => ensureStyles(), []);
  let inner: React.ReactElement;
  if (spec.type === 'graph') inner = <GraphDiagram spec={spec} />;
  else if (spec.type === 'infra') inner = <InfraDiagram spec={spec} />;
  else if (spec.type === 'branch') inner = <BranchDiagram spec={spec} />;
  else inner = <RowDiagram spec={spec} />;
  return <div className="not-prose pd-card">{inner}</div>;
}

let stylesInjected = false;
function ensureStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const el = document.createElement('style');
  el.id = 'pd-styles';
  el.textContent = STYLES;
  document.head.appendChild(el);
}

function useHydrate(
  selector: string,
  dataKey: string,
  render: (raw: string) => React.ReactElement | null
) {
  const rootsRef = useRef<Root[]>([]);
  useEffect(() => {
    const nodes = document.querySelectorAll<HTMLElement>(selector);
    nodes.forEach((node) => {
      const element = render(node.dataset[dataKey] ?? '');
      if (!element) return;
      node.setAttribute('data-mounted', 'true');
      const root = createRoot(node);
      root.render(element);
      rootsRef.current.push(root);
    });
    const roots = rootsRef.current;
    return () => {
      setTimeout(() => roots.forEach((root) => root.unmount()), 0);
      rootsRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function DiagramBlockWrapper({ children }: { children: React.ReactNode }) {
  useHydrate('.post-diagram[data-diagram]:not([data-mounted])', 'diagram', (raw) => {
    const spec = parseDiagramSpec(raw);
    return spec ? <DiagramBlock spec={spec} /> : null;
  });
  return <>{children}</>;
}

const STYLES = `
.pd-card{ margin:1.75rem 0; }
.pdiag{ --pd-card:#ffffff; --pd-bg:#fbfaf7; --pd-ink:#1b1a17; --pd-muted:#857f74; --pd-line:#e3ded4; --pd-line2:#d3cdbf;
  --pd-soft-bg:#efeae0; --pd-soft-ink:#1b1a17; --pd-solid-bg:#1a1a1a; --pd-solid-ink:#fff; --pd-accent:#e0792b;
  --pd-blue:#2f6feb; --pd-green:#2f8a52; --pd-violet:#6d54c9; --pd-red:#c2453f; --pd-amber:#c67c1e; --pd-slate:#4a5568;
  --pd-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
  border:1px solid var(--pd-line); border-radius:16px; background:var(--pd-bg); padding:24px 22px;
  box-shadow:0 1px 2px rgba(20,18,14,.03),0 8px 30px -20px rgba(20,18,14,.16);
  font-family:inherit; color:var(--pd-ink); container-type:inline-size; }
.dark .pdiag{ --pd-card:#131a24; --pd-bg:#0f141d; --pd-ink:#e8edf6; --pd-muted:#8b96ab; --pd-line:#27303f; --pd-line2:#33405280;
  --pd-soft-bg:#1b2431; --pd-soft-ink:#e8edf6; --pd-solid-bg:#e8edf6; --pd-solid-ink:#10151d; --pd-accent:#f2a35a;
  --pd-blue:#6fa8ff; --pd-green:#57d08a; --pd-violet:#a996f5; --pd-red:#f6857f; --pd-amber:#e6b45e; --pd-slate:#9aa6b8;
  box-shadow:0 1px 2px rgba(0,0,0,.2),0 8px 30px -20px rgba(0,0,0,.5); }
.pdiag *{ box-sizing:border-box; }
.pdiag .pd-sr{ position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
.pdiag .pd-title{ font-family:var(--pd-mono); font-size:12.5px; color:var(--pd-muted); letter-spacing:.04em; margin-bottom:14px; }
.pdiag .pd-title-inline{ margin-bottom:0; }
.pdiag .pd-toolbar{ display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
.pdiag .pd-btn{ font-family:var(--pd-mono); font-size:12.5px; color:var(--pd-ink); background:var(--pd-card); border:1px solid var(--pd-line2); border-radius:9px; padding:7px 13px; cursor:pointer; transition:border-color .2s,color .2s; }
.pdiag .pd-btn:hover{ border-color:var(--pd-accent); color:var(--pd-accent); }
.pdiag .pd-btn:focus-visible{ outline:2px solid var(--pd-accent); outline-offset:2px; }
.pdiag .pd-toolbar > .pd-btn:only-child{ margin-left:auto; }
.pdiag .pd-goal{ font-family:var(--pd-mono); font-size:13px; background:var(--pd-soft-bg); border:1px solid var(--pd-line); border-radius:8px; padding:8px 14px; width:fit-content; max-width:100%; margin:0 auto 22px; text-align:center; }
.pdiag .pd-toplabel{ text-align:center; font-size:13px; font-style:italic; color:var(--pd-muted); margin-bottom:8px; }
.pdiag .pd-row{ display:flex; align-items:stretch; justify-content:center; flex-wrap:wrap; gap:4px; }
/* Scroll boxes clip on both axes, so pad them (and pull the padding back with
   a negative margin) to leave room for the hover lift and shadow. */
.pdiag .pd-flow-row{ flex-wrap:nowrap; overflow-x:auto; justify-content:safe center; padding:10px 18px 28px; margin:-10px -18px -28px; }
.pdiag .pd-flow-grid-wrap{ position:relative; }
.pdiag .pd-flow-links{ position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:0; }
.pdiag .pd-flow-link{ fill:none; stroke:var(--pd-line2); stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
.pdiag .pd-flow-link-head{ fill:none; stroke:var(--pd-muted); stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
.pdiag .pd-flow-link-trace{ fill:none; stroke:var(--pd-accent); stroke-width:2.4; stroke-linecap:round; stroke-linejoin:round; stroke-dasharray:1; stroke-dashoffset:1; opacity:0; }
.pdiag .pd-flow-link-trace.is-tracing{ opacity:1; animation:pd-flow-trace .52s ease-out forwards; }
.pdiag.pd-static-trace .pd-flow-link-trace{ opacity:1; stroke-dashoffset:0; animation:none; }
@keyframes pd-flow-trace{ to{ stroke-dashoffset:0; } }
.pdiag .pd-flow-grid{ position:relative; z-index:1; list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr)); column-gap:14px; row-gap:38px; }
.pdiag .pd-flow-step{ position:relative; min-width:0; display:grid; grid-template-columns:30px minmax(0,1fr); align-items:stretch; gap:10px; }
.pdiag .pd-step-number{ position:relative; display:grid; place-items:center; width:30px; height:30px; margin-top:10px; border:1px solid color-mix(in srgb,var(--pd-accent) 42%,var(--pd-line2)); border-radius:9px; background:color-mix(in srgb,var(--pd-accent) 9%,var(--pd-card)); color:var(--pd-accent); font-family:var(--pd-mono); font-size:10.5px; font-weight:700; font-variant-numeric:tabular-nums; }
.pdiag .pd-step-number::after{ content:""; position:absolute; left:100%; top:50%; width:10px; border-top:1px solid var(--pd-line2); }
.pdiag .pd-flow-node{ min-width:0; height:100%; }
.pdiag .pd-flow-node .pd-node{ width:100%; min-width:0; height:100%; }
.pdiag .pd-node{ position:relative; display:flex; align-items:center; gap:11px; background:var(--pd-card); border:1px solid var(--pd-line2); border-radius:13px; padding:12px 15px; min-width:140px; transition:transform .22s,box-shadow .22s,border-color .22s; }
@media (prefers-reduced-motion:no-preference){ .pdiag .pd-node{ animation:pd-enter .3s ease backwards; } }
@keyframes pd-enter{ from{ opacity:0; transform:translateY(6px); } }
.pdiag .pd-node:hover{ transform:translateY(-3px); border-color:var(--pd-accent); box-shadow:0 10px 30px -14px rgba(224,121,43,.45); }
.pdiag .pd-node.pd-pulse{ border-color:var(--pd-accent); box-shadow:0 0 0 3px rgba(224,121,43,.15),0 12px 30px -12px rgba(224,121,43,.5); transform:translateY(-3px); opacity:1; }
.pdiag.pd-static-trace .pd-flow-content .pd-node{ border-color:color-mix(in srgb,var(--pd-accent) 62%,var(--pd-line2)); box-shadow:0 0 0 2px color-mix(in srgb,var(--pd-accent) 12%,transparent); }
.pdiag .pd-lab{ font-weight:650; font-size:14px; }
.pdiag .pd-sub{ font-size:12px; color:var(--pd-muted); font-family:var(--pd-mono); margin-top:1px; }
.pdiag .pd-sub.is-italic{ font-style:italic; font-family:inherit; opacity:.75; }
.pdiag .pd-node.pd-fill{ display:block; text-align:center; border:none; }
.pdiag .pd-fill .pd-lab{ font-size:15px; }
.pdiag .pd-fill.v-soft{ background:var(--pd-soft-bg); color:var(--pd-soft-ink); }
.pdiag .pd-fill.v-solid{ background:var(--pd-solid-bg); color:var(--pd-solid-ink); }
.pdiag .pd-fill.v-solid .pd-sub{ color:var(--pd-solid-ink); }
.pdiag .pd-fill.v-accent{ background:color-mix(in srgb, var(--pd-accent) 16%, var(--pd-card)); color:var(--pd-accent); }
.pdiag .pd-fill.v-accent .pd-sub, .pdiag .pd-fill.v-good .pd-sub, .pdiag .pd-fill.v-bad .pd-sub{ color:inherit; }
.pdiag .pd-fill.v-good{ background:color-mix(in srgb, var(--pd-green) 16%, var(--pd-card)); color:var(--pd-green); }
.pdiag .pd-fill.v-bad{ background:color-mix(in srgb, var(--pd-red) 16%, var(--pd-card)); color:var(--pd-red); }
.pdiag .pd-fill.v-line{ background:var(--pd-card); border:1.5px solid var(--pd-line2); }
.pdiag .pd-ic{ width:30px; height:30px; flex:none; display:inline-grid; place-items:center; border-radius:9px; background:var(--pd-soft-bg); color:var(--pd-slate); font-size:16px; }
.pdiag .pd-ic svg{ width:60%; height:60%; }
.pdiag .pd-ic.t-blue{ color:var(--pd-blue); background:color-mix(in srgb,var(--pd-blue) 14%,transparent); }
.pdiag .pd-ic.t-green{ color:var(--pd-green); background:color-mix(in srgb,var(--pd-green) 15%,transparent); }
.pdiag .pd-ic.t-violet{ color:var(--pd-violet); background:color-mix(in srgb,var(--pd-violet) 14%,transparent); }
.pdiag .pd-ic.t-red{ color:var(--pd-red); background:color-mix(in srgb,var(--pd-red) 13%,transparent); }
.pdiag .pd-ic.t-amber{ color:var(--pd-amber); background:color-mix(in srgb,var(--pd-amber) 16%,transparent); }
.pdiag .pd-ic.t-accent{ color:var(--pd-accent); background:color-mix(in srgb,var(--pd-accent) 15%,transparent); }
.pdiag .pd-ic.t-slate{ color:var(--pd-slate); background:color-mix(in srgb,var(--pd-slate) 13%,transparent); }
.pdiag .pd-seg{ display:inline-flex; align-items:stretch; }
.pdiag .pd-conn{ width:56px; align-self:center; }
.pdiag .pd-conn .base{ stroke:var(--pd-line2); stroke-width:2; }
.pdiag .pd-conn .head{ fill:none; stroke:var(--pd-muted); stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
.pdiag .pd-conn .flow{ stroke:var(--pd-accent); stroke-width:2.4; stroke-linecap:round; stroke-dasharray:4 10; }
@media (prefers-reduced-motion:no-preference){ .pdiag .pd-conn .flow{ animation:pd-dash .95s linear infinite; } }
@media (prefers-reduced-motion:reduce){ .pdiag .pd-node{ transition:none; } }
/* No fades while the site theme switches (components/theme-provider.tsx). */
.theme-switching .pdiag .pd-btn,.theme-switching .pdiag .pd-node,.theme-switching .pdiag .pd-leg,.theme-switching .pdiag .pd-edge{ transition:none !important; }
@keyframes pd-dash{ to{ stroke-dashoffset:-14; } }
.pdiag .pd-loopwrap{ width:100%; min-width:0; margin:0 auto; }
.pdiag .pd-loopwide-row{ display:grid; align-items:stretch; width:100%; gap:0; }
.pdiag .pd-loopwide-row > .pd-node,.pdiag .pd-loopwide-row .pd-seg .pd-node{ width:100%; min-width:0; }
.pdiag .pd-loopwide-row .pd-seg{ display:contents; }
.pdiag .pd-loopwide-row .pd-conn{ width:100%; max-width:48px; justify-self:center; }
.pdiag .pd-loopcompact{ display:none; }
.pdiag .pd-loopback{ position:relative; height:54px; margin-top:0; }
.pdiag .pd-loopback svg{ width:100%; height:100%; overflow:visible; }
.pdiag .pd-loopback .track{ fill:none; stroke:var(--pd-line2); stroke-width:1.8; vector-effect:non-scaling-stroke; }
.pdiag .pd-loopback .flow{ fill:none; stroke:var(--pd-accent); stroke-width:2.2; stroke-linecap:round; stroke-dasharray:.008 .022; opacity:.7; vector-effect:non-scaling-stroke; }
.pdiag .pd-loopback .head{ fill:none; stroke:var(--pd-accent); stroke-width:2; stroke-linecap:round; stroke-linejoin:round; vector-effect:non-scaling-stroke; }
@media (prefers-reduced-motion:no-preference){ .pdiag .pd-loopback .flow{ animation:pd-loop-flow 1.8s linear infinite; } }
@keyframes pd-loop-flow{ to{ stroke-dashoffset:-.12; } }
.pdiag .pd-lb-label{ position:absolute; left:50%; top:9px; transform:translateX(-50%); max-width:calc(100% - 140px); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-family:var(--pd-mono); font-size:11.5px; font-style:normal; color:var(--pd-muted); background:var(--pd-card); border:1px solid var(--pd-line); border-radius:999px; padding:4px 10px; box-shadow:0 1px 2px rgba(20,18,14,.06); }
/* branch tree: parent forks into colored paths with drawn connectors */
.pdiag .pd-tree{ position:relative; }
.pdiag .pd-tree-links{ position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:0; }
.pdiag .pd-tlink{ fill:none; stroke:var(--pd-line2); stroke-width:2; }
.pdiag .pd-tlink-flow{ fill:none; stroke-width:2.4; stroke-linecap:round; stroke-dasharray:1; stroke-dashoffset:1; }
@media (prefers-reduced-motion:no-preference){ .pdiag .pd-tlink-flow{ animation:pd-draw .9s cubic-bezier(.4,.5,.2,1) forwards; } }
@media (prefers-reduced-motion:reduce){ .pdiag .pd-tlink-flow{ stroke-dashoffset:0; } }
@keyframes pd-draw{ to{ stroke-dashoffset:0; } }
.pdiag .pd-tree.pd-dim .pd-tlink-flow:not(.hot){ opacity:.25; }
.pdiag .pd-tree-links .pd-tlink-flow.hot{ filter:drop-shadow(0 0 5px currentColor); }
.pdiag .pd-prow{ display:flex; justify-content:center; gap:12px; position:relative; z-index:1; }
.pdiag .pd-prow .pd-node{ border-color:color-mix(in srgb,var(--pd-accent) 42%,var(--pd-line2)); box-shadow:0 0 0 4px color-mix(in srgb,var(--pd-accent) 9%,transparent); }
.pdiag .pd-prow .pd-ic{ color:var(--pd-accent); background:color-mix(in srgb,var(--pd-accent) 15%,transparent); }
.pdiag .pd-branch{ display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:14px; margin-top:74px; position:relative; z-index:1; }
.pdiag .pd-leg{ position:relative; background:var(--pd-card); border:1px solid var(--pd-line2); border-top:2px solid color-mix(in srgb,var(--pc) 62%,transparent); border-radius:13px; transition:transform .24s,box-shadow .24s,border-color .24s,opacity .24s; }
.pdiag .pd-leg .pd-node{ border:none; background:transparent; width:100%; }
.pdiag .pd-leg:hover, .pdiag .pd-tree.pd-dim .pd-leg:not(.pd-faded){ transform:translateY(-4px); border-color:color-mix(in srgb,var(--pc) 60%,transparent); box-shadow:0 16px 38px -18px color-mix(in srgb,var(--pc) 85%,transparent); }
.pdiag .pd-tree.pd-dim .pd-leg.pd-faded{ opacity:.36; }
.pdiag .pd-tree.pd-dim .pd-leg.pd-faded .pd-ic{ opacity:.6; }
.pdiag .pd-group{ border:1.5px solid var(--pd-line2); border-radius:16px; padding:14px 16px 18px; background:var(--pd-card); margin-top:16px; }
.pdiag .pd-ghead{ display:flex; align-items:center; gap:10px; margin-bottom:14px; }
.pdiag .pd-gtitle{ font-weight:700; font-size:15px; }
.pdiag .pd-gsub{ font-size:12.5px; color:var(--pd-muted); font-family:var(--pd-mono); }
.pdiag .pd-gbody{ display:flex; flex-wrap:wrap; gap:12px; }
.pdiag .pd-nested{ display:flex; flex-wrap:wrap; gap:12px; }
.pdiag .pd-nested .pd-group{ flex:1; min-width:210px; margin-top:0; }
.pdiag .pd-group .pd-node{ opacity:1; transform:none; }
.pdiag .pd-graph{ position:relative; display:flex; justify-content:space-between; align-items:center; gap:36px; padding:12px 4px; min-height:200px; }
.pdiag .pd-edges{ position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:0; overflow:visible; }
.pdiag .pd-col{ display:flex; flex-direction:column; justify-content:center; gap:16px; z-index:1; }
.pdiag .pd-col.pd-col-linked{ gap:52px; }
.pdiag .pd-graph .pd-node{ min-width:132px; cursor:default; }
.pdiag .pd-edge{ fill:none; stroke:color-mix(in srgb,var(--pd-muted) 55%,transparent); stroke-width:2; transition:stroke .2s,opacity .2s; }
.pdiag .pd-arrow{ fill:color-mix(in srgb,var(--pd-muted) 80%,transparent); }
.pdiag .pd-edge-flow{ fill:none; stroke:color-mix(in srgb,var(--pd-accent) 55%,var(--pd-line2)); stroke-width:2; stroke-dasharray:3 11; opacity:.8; }
@media (prefers-reduced-motion:no-preference){ .pdiag .pd-edge-flow{ animation:pd-dash 1.1s linear infinite; } }
.pdiag .pd-edge.hot,.pdiag .pd-edge-flow.hot{ stroke:var(--pd-accent); opacity:1; }
.pdiag .pd-edge-label{ font-family:var(--pd-mono); font-size:11px; fill:var(--pd-muted); text-anchor:middle; dominant-baseline:middle; paint-order:stroke; stroke:var(--pd-bg); stroke-width:5px; stroke-linejoin:round; }
.pdiag .pd-edge-label.hot{ fill:var(--pd-accent); }
.pdiag .pd-edge-label.pd-edge-label-side{ text-anchor:start; }
.pdiag .pd-graph.pd-dim .pd-edge-label:not(.hot){ opacity:.1; }
.pdiag .pd-graph.pd-dim .pd-node.pd-faded{ opacity:.34; }
.pdiag .pd-graph.pd-dim .pd-edge:not(.hot),.pdiag .pd-graph.pd-dim .pd-edge-flow:not(.hot){ opacity:.1; }
.pdiag .pd-node.pd-hot{ border-color:var(--pd-accent); box-shadow:0 0 0 2px rgba(224,121,43,.16); }
.pdiag .pd-clickable{ cursor:pointer; }
.pdiag .pd-graph .pd-node:focus-visible{ outline:2px solid var(--pd-accent); outline-offset:2px; }
.pdiag .pd-dot{ position:absolute; top:8px; right:8px; width:8px; height:8px; border-radius:50%; box-shadow:0 0 0 3px var(--pd-card); }
.pdiag .pd-dot.s-ok{ background:var(--pd-green); }
.pdiag .pd-dot.s-warn{ background:var(--pd-amber); }
.pdiag .pd-dot.s-down{ background:var(--pd-red); }
.pdiag .pd-detail{ display:grid; align-items:center; margin-top:14px; font-size:13px; color:var(--pd-muted); background:var(--pd-card); border:1px solid var(--pd-line2); border-radius:10px; padding:10px 14px; }
.pdiag .pd-detail-item{ grid-area:1/1; visibility:hidden; }
.pdiag .pd-detail-item.is-on{ visibility:visible; animation:pd-pop .2s ease; }
.pdiag .pd-detail-hint{ font-style:italic; opacity:.8; }
.pdiag .pd-hint-touch{ display:none; }
@media (hover:none){ .pdiag .pd-hint-hover{ display:none; } .pdiag .pd-hint-touch{ display:inline; } }
@keyframes pd-pop{ from{ opacity:0; transform:translateY(-3px); } }
.pdiag .pd-detail b{ color:var(--pd-ink); font-weight:650; }
.pdiag .pd-pkt{ fill:var(--pd-accent); }
.pdiag .pd-gscroll{ overflow-x:auto; overflow-y:hidden; padding:10px 18px 28px; margin:-10px -18px -28px; scroll-padding-inline:18px; }
.pdiag .pd-gscroll.pd-fade-r{ -webkit-mask-image:linear-gradient(to right,#000 calc(100% - 56px),transparent); mask-image:linear-gradient(to right,#000 calc(100% - 56px),transparent); }
.pdiag .pd-gscroll.pd-fade-l{ -webkit-mask-image:linear-gradient(to left,#000 calc(100% - 56px),transparent); mask-image:linear-gradient(to left,#000 calc(100% - 56px),transparent); }
.pdiag .pd-gscroll.pd-fade-l.pd-fade-r{ -webkit-mask-image:linear-gradient(to right,transparent,#000 56px,#000 calc(100% - 56px),transparent); mask-image:linear-gradient(to right,transparent,#000 56px,#000 calc(100% - 56px),transparent); }
@container (max-width:760px){
  .pdiag .pd-loopscroll{ overflow:visible; }
  .pdiag .pd-loopwrap{ width:100%; max-width:100%; min-width:0; }
  .pdiag .pd-loopwide{ display:none; }
  .pdiag .pd-loopcompact{ position:relative; display:block; padding-left:22px; }
  .pdiag .pd-loopcompact::before{ content:""; position:absolute; left:3px; top:18px; bottom:48px; width:2px; border-radius:2px; background:repeating-linear-gradient(to top,var(--pd-accent) 0 6px,transparent 6px 14px); background-size:2px 14px; opacity:.72; }
  .pdiag .pd-loopcompact::after{ content:"\\2191"; position:absolute; left:-2px; top:3px; color:var(--pd-accent); font-family:var(--pd-mono); font-size:15px; line-height:1; }
  .pdiag .pd-loopgrid{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); column-gap:58px; row-gap:52px; padding:8px 0 4px; }
  .pdiag .pd-loopcell{ position:relative; min-width:0; }
  .pdiag .pd-loopcell .pd-node{ width:100%; min-width:0; height:100%; }
  .pdiag .pd-loopcell .pd-conn{ position:absolute; display:block; width:44px; height:24px; margin:0; z-index:2; }
  .pdiag .pd-loopcell:nth-child(4n+1) .pd-conn{ left:calc(100% + 7px); top:50%; transform:translateY(-50%); }
  .pdiag .pd-loopcell:nth-child(4n+2) .pd-conn{ left:50%; top:calc(100% + 14px); transform:translateX(-50%) rotate(90deg); }
  .pdiag .pd-loopcell:nth-child(4n+3) .pd-conn{ right:calc(100% + 7px); top:50%; transform:translateY(-50%) rotate(180deg); }
  .pdiag .pd-loopcell:nth-child(4n) .pd-conn{ left:50%; top:calc(100% + 14px); transform:translateX(-50%) rotate(90deg); }
  .pdiag .pd-loopfeedback{ margin-top:18px; text-align:center; }
  .pdiag .pd-loopfeedback .pd-lb-label{ position:static; display:inline-block; transform:none; max-width:100%; white-space:normal; }
}
@media (prefers-reduced-motion:no-preference){
  .pdiag .pd-loopcompact::before{ animation:pd-loop-vertical 1s linear infinite; }
  .pdiag .pd-loopwrap .pd-lb-label{ animation:pd-feedback-pulse 2.2s ease-in-out infinite; }
}
@keyframes pd-loop-vertical{ to{ background-position-y:-14px; } }
@keyframes pd-feedback-pulse{ 50%{ border-color:color-mix(in srgb,var(--pd-accent) 58%,var(--pd-line)); box-shadow:0 0 0 3px color-mix(in srgb,var(--pd-accent) 10%,transparent); } }
@container (max-width:520px){
  .pdiag .pd-loopgrid{ grid-template-columns:minmax(0,1fr); row-gap:48px; column-gap:0; }
  .pdiag .pd-loopgrid .pd-loopcell{ grid-column:1!important; grid-row:auto!important; }
  .pdiag .pd-loopgrid .pd-loopcell .pd-conn{ left:50%; right:auto; top:calc(100% + 12px); transform:translateX(-50%) rotate(90deg); }
}
@media (max-width:760px){
  .pdiag .pd-toolbar{ align-items:flex-start; flex-wrap:wrap; }
  .pdiag .pd-flow-links{ display:none; }
  .pdiag .pd-flow-grid{ row-gap:12px; }
  .pdiag .pd-flow-step:not(:last-child)::after{ content:""; position:absolute; left:14px; top:40px; bottom:-12px; border-left:1px solid var(--pd-line2); }
  /* Simple flows stack; they read fine as a vertical list without arrows.
     display:contents flattens the segment so its node stacks like the rest. */
  .pdiag .pd-row{ flex-direction:column; }
  .pdiag .pd-flow-row{ overflow-x:visible; }
  .pdiag .pd-seg{ display:contents; }
  .pdiag .pd-conn{ display:none; }
  /* Complex graph diagrams keep their real layout and scroll sideways so
     their edges remain meaningful. Loop diagrams stack via the container rule. */
  .pdiag .pd-graph{ width:max-content; min-width:100%; gap:26px; }
  .pdiag .pd-col{ flex:none; }
  /* branch: connectors can't fan on a phone, so hide them and stack the
     color-coded cards with a colored edge instead. */
  .pdiag .pd-tree-links{ display:none; }
  .pdiag .pd-prow{ justify-content:flex-start; }
  .pdiag .pd-branch{ grid-auto-flow:row; grid-auto-columns:auto; gap:10px; margin-top:16px; }
  .pdiag .pd-leg{ border-top:1px solid var(--pd-line2); border-left:3px solid color-mix(in srgb,var(--pc) 65%,transparent); }
  .pdiag .pd-gscroll{ -webkit-overflow-scrolling:touch; scrollbar-width:thin; scroll-snap-type:x proximity; }
  .pdiag .pd-gscroll > *{ scroll-snap-align:start; }
}
`;
