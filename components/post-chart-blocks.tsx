'use client';

import React, { useEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  type ChartSpec,
  type BarRow,
  type LineSeries,
  type DotSeries,
  type CdfSeries,
  type ChartRef,
  paddedDomain,
  parseChartSpec,
  formatValue,
  barValueColumnWidth,
  formatAxisValue,
  niceAxisTicks,
  logAxisTicks,
  wrapChartLabel,
  median,
  percentile,
  seriesColor,
  barSeriesColors,
} from '@/lib/post-charts';

/* ------------------------------------------------------------------ */
/* Chart primitives: hand-rolled SVG, theme-aware via currentColor     */
/* ------------------------------------------------------------------ */

function BarChart({ spec }: { spec: ChartSpec }) {
  const rows = spec.rows as BarRow[];
  const width = 720;
  const labels = rows.map((row) => wrapChartLabel(row.label));
  const hasWrappedLabel = labels.some((lines) => lines.length > 1);
  const rowH = hasWrappedLabel ? 50 : 42;
  const longestLabelLine = Math.max(
    ...labels.flatMap((lines) => lines.map((line) => Array.from(line).length))
  );
  const labelW = Math.min(240, Math.max(150, longestLabelLine * 7.5 + 18));
  const valueLabels = rows.map((row) => formatValue(row.value, spec.unit));
  const valueW = barValueColumnWidth(valueLabels, 13, 90);
  const tickLabels = rows
    .filter((row) => row.tick != null)
    .map((row) => `${spec.tickLabel ?? 'tick'} ${formatValue(row.tick!, spec.unit)}`);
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
            <title>{`${r.label}: ${formatValue(r.value, spec.unit)}`}</title>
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
                {spec.tickLabel ?? 'tick'} {formatValue(r.tick, spec.unit)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function LineChart({ spec }: { spec: ChartSpec }) {
  const series = spec.series as LineSeries[];
  const width = 720;
  const height = 300;
  const padR = 18;
  const padT = 12;
  const padB = 34;
  const points = Math.max(...series.map((s) => s.data.length));
  const refs = spec.refs ?? [];
  const data = series.flatMap((s) => s.data);

  // Log axis (opt-in): spreads a squished low end next to a large spike. Falls
  // back to linear when the values cannot sit on a log scale (any <= 0, or
  // decade bounds that leave the finite range).
  const logAxis = spec.log ? logAxisTicks(data) : null;
  const all = logAxis ? data : [...data, ...refs.map((r) => r.value)];
  let yTicks: number[];
  let scaleY: (v: number) => number;
  if (logAxis) {
    const { lo: loB, hi: hiB, ticks } = logAxis;
    const lg = (v: number) => Math.log10(Math.max(v, loB));
    scaleY = (v: number) => (lg(v) - lg(loB)) / (lg(hiB) - lg(loB));
    yTicks = ticks;
  } else {
    const dataMin = Math.min(0, Math.min(...all));
    const dataMax = Math.max(...all);
    yTicks = niceAxisTicks(dataMin, dataMax);
    const axisMin = yTicks[0] ?? dataMin;
    const axisMax = yTicks.at(-1) ?? dataMax;
    scaleY = (v: number) => (v - axisMin) / Math.max(Number.EPSILON, axisMax - axisMin);
  }
  const yLabels = yTicks.map((v) => formatAxisValue(v, spec.unit));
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
      s.data.slice(-tail).some((v) => Math.abs(y(v) - (above - 4)) < 10),
    );
    return (above < padT + 11 || hitsData) && below < height - padB ? below : above;
  };

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={spec.title ?? 'Line chart'}>
      {yTicks.map((v, i) => (
        <g key={v}>
          <line x1={padL} y1={y(v)} x2={width - padR} y2={y(v)} className="stroke-border" strokeOpacity={0.4} />
          <text x={padL - 8} y={y(v) + 4} fontSize={11.5} textAnchor="end" className="fill-muted-foreground">
            {yLabels[i]}
          </text>
        </g>
      ))}
      {labels.map((l, i) =>
        i % labelStep === 0 || i === labels.length - 1 ? (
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
        const d = s.data.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
        return (
          <g key={s.name}>
            <path
              d={d}
              fill="none"
              stroke={s.color ?? seriesColor(si)}
              strokeWidth={2.5}
              strokeDasharray={s.dash}
              strokeLinejoin="round"
            />
            {s.data.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={s.color ?? seriesColor(si)}>
                <title>{`${s.name}${labels[i] !== undefined ? ` · ${String(labels[i])}` : ''}: ${formatValue(v, spec.unit)}`}</title>
              </circle>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function DotPlot({ spec }: { spec: ChartSpec }) {
  const series = spec.series as DotSeries[];
  const width = 720;
  const rowH = 58;
  const labelH = 26;
  const padX = 6;
  const height = series.length * rowH + labelH;
  const all = series.flatMap((s) => s.samples);
  const [min, max] = paddedDomain(Math.min(...all), Math.max(...all), 0.05);
  const scale = (v: number) => padX + ((v - min) / (max - min)) * (width - padX * 2);
  const ticks = [...Array(6).keys()].map((t) => min + ((max - min) * t) / 5);
  // Deterministic vertical stagger so overlapping samples read as density
  // instead of a single dot; index-based, so the render is reproducible.
  const jitter = (j: number) => ((j * 7) % 5) * 3.5 - 7;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={spec.title ?? 'Distribution plot'}>
      {ticks.map((v, ti) => (
        <g key={v}>
          <line x1={scale(v)} y1={0} x2={scale(v)} y2={height - labelH} className="stroke-border" strokeOpacity={0.35} />
          <text
            x={scale(v)}
            y={height - 8}
            fontSize={11.5}
            textAnchor={ti === 0 ? 'start' : ti === ticks.length - 1 ? 'end' : 'middle'}
            className="fill-muted-foreground"
          >
            {formatValue(v, spec.unit)}
          </text>
        </g>
      ))}
      {series.map((s, si) => {
        const cy = si * rowH + rowH / 2;
        const med = s.median ?? median(s.samples);
        const mx = scale(med);
        return (
          <g key={s.name}>
            {s.name && (
              <text x={padX} y={si * rowH + 15} fontSize={13} className="fill-muted-foreground">{s.name}</text>
            )}
            {s.samples.map((v, j) => (
              <circle key={j} cx={scale(v)} cy={cy + 8 + jitter(j)} r={4.5} fill={s.color ?? seriesColor(si)} fillOpacity={0.55}>
                <title>{`${s.name}: ${formatValue(v, spec.unit)}`}</title>
              </circle>
            ))}
            <line x1={mx} y1={cy - 7} x2={mx} y2={cy + 23} stroke="#f59e0b" strokeWidth={2.5} />
            <text x={mx + 8} y={cy} fontSize={12} fill="#f59e0b" fontWeight={600}>
              {formatValue(med, spec.unit)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function CdfChart({ spec }: { spec: ChartSpec }) {
  const series = spec.series as CdfSeries[];
  const width = 720;
  const height = 300;
  const padL = 46;
  const padR = 14;
  const padT = 12;
  const padB = 32;
  const all = series.flatMap((s) => s.samples);
  const [minV, maxV] = paddedDomain(Math.min(...all), Math.max(...all), 0.04);
  const x = (v: number) => padL + ((v - minV) / (maxV - minV)) * (width - padL - padR);
  const y = (pct: number) => padT + (1 - pct / 100) * (height - padT - padB);
  const xTicks = [...Array(5).keys()].map((t) => minV + ((maxV - minV) * (t + 1)) / 5);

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
      {xTicks.map((v) => (
        <g key={v}>
          <line x1={x(v)} y1={padT} x2={x(v)} y2={height - padB} className="stroke-border" strokeOpacity={0.3} />
          <text x={x(v)} y={height - 8} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
            {formatValue(v, spec.unit)}
          </text>
        </g>
      ))}
      {series.map((s, si) => {
        const sorted = [...s.samples].sort((a, b) => a - b);
        const d = sorted
          .map((v, i) => {
            const pct = sorted.length === 1 ? 100 : (i / (sorted.length - 1)) * 100;
            return `${i === 0 ? 'M' : 'L'}${x(v).toFixed(1)},${y(pct).toFixed(1)}`;
          })
          .join(' ');
        const p95 = percentile(sorted, 95);
        return (
          <g key={s.name}>
            <path
              d={d} fill="none" stroke={s.color ?? seriesColor(si)} strokeWidth={2.2}
              strokeDasharray={s.dash} strokeLinejoin="round"
            />
            <circle cx={x(p95)} cy={y(95)} r={3.5} fill={s.color ?? seriesColor(si)} />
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
  } else if (spec.series) {
    const series = spec.series as Array<{ name?: string; color?: string; dash?: string }>;
    items = series
      .map((s, i) => ({ name: s.name ?? '', color: s.color ?? seriesColor(i), dash: s.dash }))
      .filter((item) => item.name);
  }
  for (const ref of spec.refs ?? []) {
    if (ref.label) items.push({ name: ref.label, color: ref.color ?? '#f59e0b', dash: ref.dash ?? '4 5' });
  }
  if (spec.type !== 'line' && spec.tickLabel) items.push({ name: spec.tickLabel, color: '#f59e0b' });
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
