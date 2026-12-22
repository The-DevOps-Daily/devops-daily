'use client';

import React, { useEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  type ChartSpec,
  type BarChartSpec,
  type LineChartSpec,
  type DotsChartSpec,
  type CdfChartSpec,
  type BarRow,
  paddedDomain,
  parseChartSpec,
  chartFormat,
  barValueColumnWidth,
  niceAxisTicks,
  logAxisTicks,
  logSubTicks,
  empiricalCdf,
  wrapChartLabel,
  median,
  percentile,
  seriesColor,
  barSeriesColors,
} from '@/lib/post-charts';

/** A horizontal value axis: linear with round ticks inside the padded data
 *  range, or log10 when asked for and every value is above 0. */
function horizontalAxis(values: number[], log: boolean | undefined, pad: number) {
  const logAxis = log ? logAxisTicks(values) : null;
  if (logAxis) {
    const { lo, hi } = logAxis;
    const frac = (v: number) => (Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo));
    return { frac, ticks: logSubTicks(logAxis.ticks), log: true };
  }
  const [min, max] = paddedDomain(Math.min(...values), Math.max(...values), pad);
  const inside = niceAxisTicks(min, max, 6).filter((t) => t >= min && t <= max);
  return {
    frac: (v: number) => (v - min) / (max - min),
    ticks: inside.length >= 2 ? inside : [min, max],
    log: false,
  };
}

const LOG_LABEL = 'log scale';

/* ------------------------------------------------------------------ */
/* Chart primitives: hand-rolled SVG, theme-aware via currentColor     */
/* ------------------------------------------------------------------ */

function BarChart({ spec }: { spec: BarChartSpec }) {
  const rows = spec.rows;
  const width = 720;
  const labels = rows.map((row) => wrapChartLabel(row.label));
  const hasWrappedLabel = labels.some((lines) => lines.length > 1);
  const rowH = hasWrappedLabel ? 50 : 42;
  const longestLabelLine = Math.max(
    ...labels.flatMap((lines) => lines.map((line) => Array.from(line).length))
  );
  const labelW = Math.min(240, Math.max(150, longestLabelLine * 7.5 + 18));
  // Bars and ticks are often different statistics (a count and a mean), so
  // each gets its own decimals; they share one display unit.
  const barValues = rows.map((r) => r.value);
  const tickValues = rows.flatMap((r) => (r.tick != null ? [r.tick] : []));
  const fmt = chartFormat(spec, barValues, [...barValues, ...tickValues]);
  const tickFmt = chartFormat(spec, tickValues, [...barValues, ...tickValues]);
  const valueLabels = rows.map((row) => fmt.value(row.value));
  const valueW = barValueColumnWidth(valueLabels, 13, 90);
  const tickLabels = rows
    .filter((row) => row.tick != null)
    .map((row) => `${spec.tickLabel ?? 'tick'} ${tickFmt.value(row.tick!)}`);
  const tickValueW = tickLabels.length ? barValueColumnWidth(tickLabels, 11.5, 72) : 0;
  const valuesW = valueW + tickValueW;
  const plotEnd = width - valuesW;
  const pad = 6;
  const height = rows.length * rowH + pad * 2;
  // Sign-safe domain with a zero baseline, so negative deltas render as bars
  // extending left instead of being clamped to a sliver.
  const rawValues = rows.flatMap((r) => (r.tick != null ? [r.value, r.tick] : [r.value]));
  const refValues = (spec.refs ?? []).map((r) => r.value);
  const [domMin, domMax] = paddedDomain(
    Math.min(0, ...rawValues, ...refValues),
    Math.max(0, ...rawValues, ...refValues),
    0.08
  );
  const xPos = (v: number) =>
    labelW + ((v - domMin) / (domMax - domMin)) * (plotEnd - labelW);
  const zeroX = xPos(0);
  const hasNegative = rawValues.some((v) => v < 0);

  const colors = barSeriesColors(spec);
  const colorFor = (row: BarRow) => (row.series && colors.get(row.series)) || seriesColor(0);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      role="img"
      aria-label={spec.title ?? 'Bar chart'}
    >
      {hasNegative && (
        <line x1={zeroX} y1={pad} x2={zeroX} y2={height - pad} className="stroke-border" strokeOpacity={0.9} />
      )}
      {(spec.refs ?? []).map((ref) => (
        <g key={`ref-${ref.value}`}>
          <line
            x1={xPos(ref.value)} y1={pad} x2={xPos(ref.value)} y2={height - pad}
            stroke={ref.color ?? '#f59e0b'} strokeDasharray={ref.dash ?? '4 5'} strokeWidth={1.5}
          />
          {ref.label && (
            <text x={xPos(ref.value) + 5} y={pad + 10} fontSize={11} fill={ref.color ?? '#f59e0b'}>
              {ref.label}
            </text>
          )}
        </g>
      ))}
      {rows.map((r, i) => {
        const cy = pad + i * rowH + rowH / 2;
        const labelLines = labels[i];
        return (
          <g key={`${r.label}-${i}`}>
            <title>{`${r.label}: ${fmt.exact(r.value)}${r.tick != null ? `, ${spec.tickLabel ?? 'tick'} ${fmt.exact(r.tick)}` : ''}`}</title>
            <text
              x={0}
              y={labelLines.length > 1 ? cy - 3 : cy + 4}
              fontSize={13}
              className="fill-muted-foreground"
            >
              {labelLines.map((line, lineIndex) => (
                <tspan x={0} dy={lineIndex === 0 ? 0 : 14} key={line}>
                  {line}
                </tspan>
              ))}
            </text>
            <line
              x1={labelW}
              y1={cy}
              x2={plotEnd}
              y2={cy}
              className="stroke-border"
              strokeOpacity={0.5}
            />
            <rect
              x={Math.min(zeroX, xPos(r.value))}
              y={cy - 7}
              width={Math.max(2, Math.abs(xPos(r.value) - zeroX))}
              height={14}
              rx={4}
              fill={colorFor(r)}
              fillOpacity={0.85}
            />
            {r.tick != null && (
              <line
                x1={xPos(r.tick)}
                y1={cy - 11}
                x2={xPos(r.tick)}
                y2={cy + 11}
                stroke="#f59e0b"
                strokeWidth={2}
              />
            )}
            <text
              x={plotEnd + valueW - 6}
              y={cy + 4}
              fontSize={13}
              fontWeight={600}
              textAnchor="end"
              className="fill-foreground"
            >
              {valueLabels[i]}
            </text>
            {r.tick != null && (
              <text
                x={width - 6}
                y={cy + 4}
                fontSize={11.5}
                textAnchor="end"
                className="fill-muted-foreground"
              >
                {spec.tickLabel ?? 'tick'} {tickFmt.value(r.tick)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function LineChart({ spec }: { spec: LineChartSpec }) {
  const series = spec.series;
  const width = 720;
  const height = 300;
  const padR = 18;
  const padB = 34;
  const points = Math.max(...series.map((s) => s.data.length));
  const data = series.flatMap((s) => s.data.filter((v): v is number => v !== null));

  // Log axis (opt-in): spreads a squished low end next to a large spike. Falls
  // back to linear when the values cannot sit on a log scale (any <= 0, or
  // decade bounds that leave the finite range). Refs at or below 0 cannot be
  // drawn on it.
  const logAxis = spec.log
    ? logAxisTicks([...data, ...(spec.refs ?? []).map((r) => r.value).filter((v) => v > 0)])
    : null;
  const refs = (spec.refs ?? []).filter((r) => !logAxis || r.value > 0);
  const padT = logAxis ? 26 : 12;
  const all = [...data, ...refs.map((r) => r.value)];
  let yTicks: number[];
  let scaleY: (v: number) => number;
  if (logAxis) {
    const { lo: loB, hi: hiB, ticks } = logAxis;
    const lg = (v: number) => Math.log10(Math.max(v, loB));
    scaleY = (v: number) => (lg(v) - lg(loB)) / (lg(hiB) - lg(loB));
    yTicks = logSubTicks(ticks);
  } else {
    const dataMin = Math.min(0, Math.min(...all));
    const dataMax = Math.max(...all);
    yTicks = niceAxisTicks(dataMin, dataMax);
    const axisMin = yTicks[0] ?? dataMin;
    const axisMax = yTicks.at(-1) ?? dataMax;
    scaleY = (v: number) => (v - axisMin) / Math.max(Number.EPSILON, axisMax - axisMin);
  }
  const fmt = chartFormat(spec, data);
  const yLabels = fmt.ticks(yTicks);
  const longestYLabel = Math.max(...yLabels.map((label) => label.length), 4);
  const padL = Math.min(108, Math.max(52, longestYLabel * 7 + 14));
  const x = (i: number) => padL + (i / Math.max(1, points - 1)) * (width - padL - padR);
  const y = (v: number) => padT + (1 - scaleY(v)) * (height - padT - padB);
  // Clamp author-provided x labels to the data length so extras never render
  // beyond the plot.
  const labels = (spec.x ?? [...Array(points).keys()].map((i) => i + 1)).slice(0, points);
  const labelStep = Math.ceil(labels.length / 8);

  // Above the line unless that is outside the plot or on top of the data at the right edge.
  const refLabelY = (value: number) => {
    const above = y(value) - 6;
    const below = y(value) + 15;
    const tail = Math.max(1, Math.round(points * 0.15));
    const hitsData = series.some((s) =>
      s.data.slice(-tail).some((v) => v !== null && Math.abs(y(v) - (above - 4)) < 10),
    );
    return (above < padT + 11 || hitsData) && below < height - padB ? below : above;
  };

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={spec.title ?? 'Line chart'}>
      {logAxis && (
        <text x={4} y={12} fontSize={11} className="fill-muted-foreground">
          {LOG_LABEL}
        </text>
      )}
      {yTicks.map((v, i) => (
        <g key={v}>
          <line x1={padL} y1={y(v)} x2={width - padR} y2={y(v)} className="stroke-border" strokeOpacity={0.4} />
          <text x={padL - 8} y={y(v) + 4} fontSize={11.5} textAnchor="end" className="fill-muted-foreground">
            {yLabels[i]}
          </text>
        </g>
      ))}
      {labels.map((l, i) =>
        i === labels.length - 1 || (i % labelStep === 0 && labels.length - 1 - i >= labelStep) ? (
          <text
            key={`${l}-${i}`}
            x={x(i)}
            y={height - 12}
            fontSize={11.5}
            textAnchor={i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}
            className="fill-muted-foreground"
          >
            {String(l)}
          </text>
        ) : null
      )}
      {refs.map((ref) => (
        <g key={`ref-${ref.value}`}>
          <line
            x1={padL} y1={y(ref.value)} x2={width - padR} y2={y(ref.value)}
            stroke={ref.color ?? '#f59e0b'} strokeDasharray={ref.dash ?? '4 5'} strokeWidth={1.5}
          />
          {ref.label && (
            <text
              x={width - padR}
              y={refLabelY(ref.value)}
              fontSize={11}
              textAnchor="end"
              fill={ref.color ?? '#f59e0b'}
              className="stroke-background"
              strokeWidth={4}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {ref.label}
            </text>
          )}
        </g>
      ))}
      {series.map((s, si) => {
        // A null ends the current segment; the next value starts a new one.
        const d = s.data
          .map((v, i) => (v === null ? '' : `${i === 0 || s.data[i - 1] === null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`))
          .filter(Boolean)
          .join(' ');
        return (
          <g key={`${si}-${s.name}`}>
            <path
              d={d}
              fill="none"
              stroke={s.color ?? seriesColor(si)}
              strokeWidth={2.5}
              strokeDasharray={s.dash}
              strokeLinejoin="round"
            />
            {s.data.map((v, i) => v === null ? null : (
              <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={s.color ?? seriesColor(si)}>
                <title>{`${s.name ?? ''}${labels[i] !== undefined ? ` · ${String(labels[i])}` : ''}: ${fmt.exact(v)}`}</title>
              </circle>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** Keeps edge tick labels inside the SVG. */
function tickAnchor(px: number, width: number): 'start' | 'middle' | 'end' {
  return px < 28 ? 'start' : px > width - 28 ? 'end' : 'middle';
}

function DotPlot({ spec }: { spec: DotsChartSpec }) {
  const series = spec.series;
  const width = 720;
  const rowH = 58;
  const padX = 6;
  const all = series.flatMap((s) => s.samples);
  const axis = horizontalAxis(all, spec.log, 0.05);
  const labelH = axis.log ? 40 : 26;
  const height = series.length * rowH + labelH;
  const scale = (v: number) => padX + axis.frac(v) * (width - padX * 2);
  const medians = series.map((s) => s.median ?? median(s.samples));
  const fmt = chartFormat(spec, [...all, ...medians]);
  const tickLabels = fmt.ticks(axis.ticks);
  // Deterministic vertical stagger so overlapping samples read as density
  // instead of a single dot; index-based, so the render is reproducible.
  const jitter = (j: number) => ((j * 7) % 5) * 3.5 - 7;
  const plotBottom = series.length * rowH;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={spec.title ?? 'Distribution plot'}>
      {axis.ticks.map((v, ti) => (
        <g key={v}>
          <line x1={scale(v)} y1={0} x2={scale(v)} y2={plotBottom} className="stroke-border" strokeOpacity={0.35} />
          <text
            x={scale(v)}
            y={plotBottom + 18}
            fontSize={11.5}
            textAnchor={tickAnchor(scale(v), width)}
            className="fill-muted-foreground"
          >
            {tickLabels[ti]}
          </text>
        </g>
      ))}
      {axis.log && (
        <text x={width / 2} y={height - 4} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
          {LOG_LABEL}
        </text>
      )}
      {series.map((s, si) => {
        const cy = si * rowH + rowH / 2;
        const med = medians[si];
        const mx = scale(med);
        return (
          <g key={`${si}-${s.name}`}>
            {s.name && (
              <text x={padX} y={si * rowH + 15} fontSize={13} className="fill-muted-foreground">{s.name}</text>
            )}
            {s.samples.map((v, j) => (
              <circle key={j} cx={scale(v)} cy={cy + 8 + jitter(j)} r={4.5} fill={s.color ?? seriesColor(si)} fillOpacity={0.55}>
                <title>{`${s.name ?? ''}: ${fmt.exact(v)}`}</title>
              </circle>
            ))}
            <line x1={mx} y1={cy - 7} x2={mx} y2={cy + 23} stroke="#f59e0b" strokeWidth={2.5} />
            {(() => {
              const label = fmt.value(med);
              // Flip to the left of the marker when the label would leave the SVG.
              const flip = mx + 8 + label.length * 7.2 > width;
              return (
                <text x={flip ? mx - 8 : mx + 8} y={cy} fontSize={12} fill="#f59e0b" fontWeight={600} textAnchor={flip ? 'end' : 'start'}>
                  {label}
                </text>
              );
            })()}
          </g>
        );
      })}
    </svg>
  );
}

function CdfChart({ spec }: { spec: CdfChartSpec }) {
  const series = spec.series;
  const width = 720;
  const padL = 46;
  const padR = 14;
  const padT = 12;
  const all = series.flatMap((s) => s.samples);
  const axis = horizontalAxis(all, spec.log, 0.04);
  const padB = axis.log ? 46 : 32;
  const height = 300 + (axis.log ? 14 : 0);
  const x = (v: number) => padL + axis.frac(v) * (width - padL - padR);
  const y = (pct: number) => padT + (1 - pct / 100) * (height - padT - padB);
  const fmt = chartFormat(spec, all);
  const tickLabels = fmt.ticks(axis.ticks);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={spec.title ?? 'Percentile chart'}>
      {[50, 95].map((pct) => (
        <g key={pct}>
          <line
            x1={padL} y1={y(pct)} x2={width - padR} y2={y(pct)}
            stroke={pct === 95 ? '#f59e0b' : 'currentColor'}
            strokeOpacity={pct === 95 ? 0.4 : 0.12}
            strokeDasharray="4 5"
          />
          <text
            x={padL - 6} y={y(pct) + 4} fontSize={11} textAnchor="end"
            fill={pct === 95 ? '#f59e0b' : undefined}
            className={pct === 95 ? undefined : 'fill-muted-foreground'}
          >
            p{pct}
          </text>
        </g>
      ))}
      {[0, 100].map((pct) => (
        <text key={pct} x={padL - 6} y={y(pct) + 4} fontSize={11} textAnchor="end" className="fill-muted-foreground">
          {pct === 0 ? 'min' : 'max'}
        </text>
      ))}
      {axis.ticks.map((v, ti) => (
        <g key={v}>
          <line x1={x(v)} y1={padT} x2={x(v)} y2={height - padB} className="stroke-border" strokeOpacity={0.3} />
          <text x={x(v)} y={height - padB + 24} fontSize={11} textAnchor={tickAnchor(x(v), width)} className="fill-muted-foreground">
            {tickLabels[ti]}
          </text>
        </g>
      ))}
      {axis.log && (
        <text x={(padL + width - padR) / 2} y={height - 6} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
          {LOG_LABEL}
        </text>
      )}
      {series.map((s, si) => {
        // Empirical step CDF; the nearest-rank p95 sits on its vertical step at 95%.
        const d = empiricalCdf(s.samples)
          .map(([v, f], i) => `${i === 0 ? 'M' : 'L'}${x(v).toFixed(1)},${y(f * 100).toFixed(1)}`)
          .join(' ');
        const p95 = percentile(s.samples, 95);
        return (
          <g key={`${si}-${s.name}`}>
            <path
              d={d} fill="none" stroke={s.color ?? seriesColor(si)} strokeWidth={2.2}
              strokeDasharray={s.dash} strokeLinejoin="round"
            />
            <circle cx={x(p95)} cy={y(95)} r={3.5} fill={s.color ?? seriesColor(si)}>
              <title>{`${s.name ?? ''} p95: ${fmt.exact(p95)}`}</title>
            </circle>
          </g>
        );
      })}
    </svg>
  );
}

function Legend({ spec }: { spec: ChartSpec }) {
  // Colors must come from renderer indices (position in the series array),
  // not from a name-filtered list, or unnamed series shift every color after
  // them.
  let items: Array<{ name: string; color: string; dash?: string }> = [];
  if (spec.type === 'bar') {
    items = [...barSeriesColors(spec)].map(([name, color]) => ({ name, color }));
  } else {
    const series = spec.series as Array<{ name?: string; color?: string; dash?: string }>;
    items = series
      .map((s, i) => ({ name: s.name ?? '', color: s.color ?? seriesColor(i), dash: s.dash }))
      .filter((item) => item.name);
  }
  if (spec.type === 'bar' || spec.type === 'line') {
    for (const ref of spec.refs ?? []) {
      if (ref.label) items.push({ name: ref.label, color: ref.color ?? '#f59e0b', dash: ref.dash ?? '4 5' });
    }
  }
  if (spec.type === 'bar' && spec.tickLabel) items.push({ name: spec.tickLabel, color: '#f59e0b' });
  if (spec.type === 'dots') items.push({ name: 'median', color: '#f59e0b' });
  if (spec.type === 'cdf') items.push({ name: 'p95', color: '#f59e0b' });
  if (items.length < 2) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
      {items.map((item) => (
        <span key={item.name} className="inline-flex items-center gap-1.5">
          {item.dash ? (
            <svg width={14} height={6} aria-hidden="true">
              <line x1={0} y1={3} x2={14} y2={3} stroke={item.color} strokeWidth={2} strokeDasharray={item.dash} />
            </svg>
          ) : (
            <span className="h-2 w-2 rounded-sm" style={{ background: item.color }} />
          )}
          {item.name}
        </span>
      ))}
    </div>
  );
}

export function PostChart({ spec }: { spec: ChartSpec }) {
  return (
    <figure className="my-8 rounded-lg border border-border/60 bg-muted/20 p-4 sm:p-5">
      {spec.title && (
        <figcaption className="mb-4 text-sm font-semibold text-foreground">{spec.title}</figcaption>
      )}
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="min-w-[34rem]">
          {spec.type === 'bar' && <BarChart spec={spec} />}
          {spec.type === 'line' && <LineChart spec={spec} />}
          {spec.type === 'dots' && <DotPlot spec={spec} />}
          {spec.type === 'cdf' && <CdfChart spec={spec} />}
        </div>
      </div>
      <Legend spec={spec} />
      {spec.caption && <p className="mt-3 text-xs text-muted-foreground">{spec.caption}</p>}
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Hydration: mounts PostChart into .post-chart placeholders emitted   */
/* by the markdown renderer (same pattern as the code copy buttons).   */
/* ------------------------------------------------------------------ */

export function ChartBlockWrapper({ children }: { children: React.ReactNode }) {
  const rootsRef = useRef<Root[]>([]);

  useEffect(() => {
    const nodes = document.querySelectorAll<HTMLElement>('.post-chart[data-chart]:not([data-mounted])');
    nodes.forEach((node) => {
      const spec = parseChartSpec(node.dataset.chart ?? '');
      if (!spec) return;
      node.setAttribute('data-mounted', 'true');
      const root = createRoot(node);
      root.render(<PostChart spec={spec} />);
      rootsRef.current.push(root);
    });
    const roots = rootsRef.current;
    return () => {
      // Deferred so React isn't unmounting roots mid-render pass
      setTimeout(() => roots.forEach((root) => root.unmount()), 0);
      rootsRef.current = [];
    };
  }, []);

  return <>{children}</>;
}
