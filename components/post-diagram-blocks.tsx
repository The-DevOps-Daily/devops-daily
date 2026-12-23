'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useHydrateBlocks } from '@/components/use-hydrate-blocks';
import { useContainerWidth } from '@/components/use-container-width';
import {
  graphNodes,
  formatTimelineDate,
  parseDiagramSpec,
  type AutoGraphSpec,
  type ColumnsGraphSpec,
  type DiagramSpec,
  type BranchDiagramSpec,
  type FlowDiagramSpec,
  type GraphDiagramSpec,
  type InfraDiagramSpec,
  type LoopDiagramSpec,
  type DiagramLegendItem,
  type DiagramNode,
  type DiagramGroup,
  type DiagramTone,
  type TimelineDiagramSpec,
} from '@/lib/post-diagram';
import '@/app/post-diagrams.css';
import { PdIcon } from '@/components/diagram-icons';
import { AutoGraph } from '@/components/post-graph-auto';
import { SequenceDiagram } from '@/components/post-sequence-diagram';
import { Timeline, type TimelineTone } from '@/components/timeline';

const STATUS_TEXT = { ok: 'OK', warn: 'Warning', down: 'Down' } as const;

/** Status dots used by the nodes, and the tone meanings the author gave. */
function DiagramLegend({ nodes, legend }: { nodes: Array<{ status?: DiagramNode['status'] }>; legend?: DiagramLegendItem[] }) {
  const statuses = (['ok', 'warn', 'down'] as const).filter((s) => nodes.some((n) => n.status === s));
  if (statuses.length === 0 && !legend?.length) return null;
  return (
    <ul className="pd-legend" aria-label="Legend">
      {(legend ?? []).map((item) => (
        <li key={item.tone}>
          <span className={'pd-swatch t-' + item.tone} aria-hidden="true" />
          {item.label}
        </li>
      ))}
      {statuses.map((s) => (
        <li key={s}>
          <span className={'pd-dot pd-dot-inline s-' + s} aria-hidden="true" />
          {STATUS_TEXT[s]}
        </li>
      ))}
    </ul>
  );
}

function groupNodes(groups: DiagramGroup[]): DiagramNode[] {
  return groups.flatMap((g) => [...(g.nodes ?? []), ...groupNodes(g.groups ?? [])]);
}

/** Every edge as text, for readers who cannot follow the lines. */
function ConnectionList({ spec }: { spec: GraphDiagramSpec }) {
  const label = new Map(graphNodes(spec).map((n) => [n.id, n.label]));
  if (spec.edges.length === 0) return null;
  return (
    <details className="pd-connections">
      <summary>Connections</summary>
      <ul>
        {spec.edges.map(([from, to, text], i) => (
          <li key={i}>
            {label.get(from) ?? from}
            <span aria-hidden="true"> &#8594; </span>
            <span className="pd-sr"> to </span>
            {label.get(to) ?? to}
            {text && <span className="pd-conn-label">{text}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function DetailStrip({ nodes, active, id }: { nodes: DiagramNode[]; active: string | null; id: string }) {
  const withDetail = nodes.filter((n) => n.id && n.detail);
  if (withDetail.length === 0) return null;
  const current = withDetail.find((n) => n.id === active);
  return (
    <div className="pd-detail" id={id} aria-live="polite">
      {withDetail.map((n) => (
        <div key={n.id} className={'pd-detail-item' + (n === current ? ' is-on' : '')}>
          <b>{n.label}</b> {n.detail}
        </div>
      ))}
      <div className={'pd-detail-item pd-detail-hint' + (current ? '' : ' is-on')}>
        <span className="pd-hint-hover">Hover over or tap a node to see what it does.</span>
        <span className="pd-hint-touch">Tap a node to see what it does.</span>
      </div>
    </div>
  );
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

/** Reduced-motion stand-in for a trace animation: highlight every path for a moment. */
function useStaticTrace(): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = () => {
    clearTimeout(timer.current);
    setOn(true);
    timer.current = setTimeout(() => setOn(false), 1600);
  };
  return [on, flash];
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
  const [staticTrace, flashTrace] = useStaticTrace();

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
    if (prefersReducedMotion()) {
      flashTrace();
      return;
    }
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
    <div className={'pdiag' + (staticTrace ? ' pd-static-trace' : '')}>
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
      <DiagramLegend nodes={[...parents, ...legs]} legend={spec.legend} />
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
      <DiagramLegend nodes={nodes} legend={spec.type === 'flow' ? spec.legend : undefined} />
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
      <DiagramLegend nodes={[...(spec.flow ?? []), ...groupNodes(spec.groups ?? [])]} legend={spec.legend} />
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

function ColumnsGraph({ spec }: { spec: ColumnsGraphSpec }) {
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
  const [staticTrace, flashTrace] = useStaticTrace();
  const active = pinned ?? hovered;
  const layer: Record<string, number> = {};
  columns.forEach((col, ci) =>
    col.forEach((n) => {
      if (n.id) layer[n.id] = ci;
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
    if (prefersReducedMotion()) {
      flashTrace();
      return;
    }
    paths.forEach((p) => {
      const el = flowRefs.current[p.id];
      // A link inside a column starts once the packet before it has arrived.
      if (el) firePacket(el, (layer[p.from] ?? 0) * 520 + (p.sameCol ? 640 : 0));
    });
  };

  return (
    <div className={'pdiag' + (staticTrace ? ' pd-static-trace' : '')}>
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
            const hot = hi && (hi.has(p.from) && hi.has(p.to) && (p.from === active || p.to === active));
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
                  tabIndex={0}
                  role="button"
                  aria-pressed={pinned === id}
                  aria-describedby={n.detail ? detailDomId : undefined}
                  onFocus={() => setHovered(id)}
                  onBlur={() => setHovered(null)}
                  onKeyDown={(ev: React.KeyboardEvent) => {
                    if (ev.key === 'Escape' && pinned) {
                      setPinned(null);
                      return;
                    }
                    if (ev.key !== 'Enter' && ev.key !== ' ') return;
                    ev.preventDefault();
                    setPinned((p) => (p === id ? null : id));
                  }}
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
      <DetailStrip nodes={columns.flat()} active={active} id={detailDomId} />
      <DiagramLegend nodes={columns.flat()} legend={spec.legend} />
      <ConnectionList spec={spec} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* dispatch + styles + hydration                                       */
/* ------------------------------------------------------------------ */

function AutoGraphDiagram({ spec, width }: { spec: AutoGraphSpec; width: number }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [staticTrace, flashTrace] = useStaticTrace();
  const [traceSignal, setTraceSignal] = useState(0);
  const [full, setFull] = useState(false);
  const detailId = 'pd-detail-' + useId().replace(/:/g, '');
  const active = pinned ?? hovered;
  return (
    <div className={'pdiag' + (staticTrace ? ' pd-static-trace' : '')}>
      <div className="pd-toolbar">
        {spec.title && <span className="pd-title pd-title-inline">{spec.title}</span>}
        <div className="pd-stepper">
          {spec.trace !== false && spec.edges.length > 0 && (
            <button
              type="button"
              className="pd-btn"
              onClick={() => (prefersReducedMotion() ? flashTrace() : setTraceSignal((n) => n + 1))}
            >
              &#9654; Trace requests
            </button>
          )}
          <button type="button" className="pd-btn" onClick={() => setFull(true)}>
            Full screen
          </button>
        </div>
      </div>
      <AutoGraph
        key={width < 520 ? 'narrow' : 'wide'}
        nodeMax={width < 520 ? 150 : 210}
        spec={spec}
        width={width}
        active={active}
        pinned={pinned}
        detailId={detailId}
        onHover={setHovered}
        onPin={setPinned}
        staticTrace={staticTrace}
        traceSignal={traceSignal}
        full={full}
        onFullClose={() => setFull(false)}
      />
      <DetailStrip nodes={spec.nodes} active={active} id={detailId} />
      <DiagramLegend nodes={spec.nodes} legend={spec.legend} />
      <ConnectionList spec={spec} />
    </div>
  );
}

const TIMELINE_TONE: Record<DiagramTone, TimelineTone> = {
  slate: 'neutral',
  blue: 'blue',
  green: 'green',
  violet: 'violet',
  red: 'red',
  amber: 'amber',
  accent: 'orange',
};

function TimelineDiagram({ spec }: { spec: TimelineDiagramSpec }) {
  return (
    <figure className="m-0 rounded-lg border border-border/60 bg-muted/20 p-4 sm:p-5">
      {spec.title && <figcaption className="mb-4 text-sm font-semibold text-foreground">{spec.title}</figcaption>}
      <Timeline
        label={spec.title ?? 'Timeline'}
        emphasis="label"
        horizontal={spec.events.length <= 5}
        items={spec.events.map((e, i) => ({
          key: String(i),
          label: e.label,
          date: e.date,
          dateLabel: formatTimelineDate(e.date),
          note: e.note,
          tone: e.tone ? TIMELINE_TONE[e.tone] : 'neutral',
          filled: Boolean(e.tone),
        }))}
      />
    </figure>
  );
}

export function DiagramBlock({ spec, initialWidth = 720 }: { spec: DiagramSpec; initialWidth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useContainerWidth(ref, initialWidth, 200);
  let inner: React.ReactElement;
  if (spec.type === 'graph') {
    inner = spec.layout === 'auto' ? <AutoGraphDiagram spec={spec} width={width - 46} /> : <ColumnsGraph spec={spec} />;
  } else if (spec.type === 'sequence') inner = <SequenceDiagram spec={spec} width={width - 46} />;
  else if (spec.type === 'timeline') inner = <TimelineDiagram spec={spec} />;
  else if (spec.type === 'infra') inner = <InfraDiagram spec={spec} />;
  else if (spec.type === 'branch') inner = <BranchDiagram spec={spec} />;
  else inner = <RowDiagram spec={spec} />;
  return (
    <div className="not-prose pd-card" ref={ref}>
      {inner}
    </div>
  );
}

export function DiagramBlockWrapper({ children }: { children: React.ReactNode }) {
  useHydrateBlocks('.post-diagram[data-diagram]', (node) => {
    const spec = parseDiagramSpec(node.dataset.diagram ?? '');
    return spec ? <DiagramBlock spec={spec} /> : null;
  });
  return <>{children}</>;
}
