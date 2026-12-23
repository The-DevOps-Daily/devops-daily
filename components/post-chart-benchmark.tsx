'use client';

import React from 'react';
import {
  type BarChartSpec,
  type DotSeries,
  type FacetsChartSpec,
  type IntervalChartSpec,
  type SlopeChartSpec,
  type StackedBarChartSpec,
  CHART_MARK,
  barSeriesColors,
  barValueColumnWidth,
  beeswarmRow,
  chartColor,
  chartFormat,
  formatShare,
  logAxisTicks,
  logSubTicks,
  median,
  niceAxisTicks,
  paddedDomain,
  shareOf,
  wrapChartLabel,
} from '@/lib/post-charts';
import { intervalKeys, pairChange, slopeSummary, stackTotals } from '@/lib/chart-data';
import { ChartFrame, type ChartPoint } from '@/components/chart-tooltip';
import {
  type ChartProps,
  LOG_LABEL,
  Mark,
  NARROW,
  SHAPES,
  fitTickLabels,
  horizontalAxis,
  textWidth,
  tickAnchor,
} from '@/components/chart-primitives';

/** Items laid out left to right, wrapping at maxWidth; returns [x, line] per item. */
function flow(widths: number[], maxWidth: number, gap: number): Array<[number, number]> {
  let x = 0;
  let line = 0;
  return widths.map((w) => {
    if (x > 0 && x + w > maxWidth) {
      x = 0;
      line++;
    }
    const at: [number, number] = [x, line];
    x += w + gap;
    return at;
  });
}

const signed = (v: number, text: string) => (v > 0 ? `+${text}` : text);

/** A label column wide enough for the longest wrapped label, at most a third of the chart. */
function labelColumn(labels: string[], width: number, extra = 0) {
  const maxChars = Math.max(
    12,
    Math.min(28, Math.floor((Math.min(width * 0.34, 240) - extra - 12) / 7.5))
  );
  const lines = labels.map((l) => wrapChartLabel(l, maxChars));
  const longest = Math.max(...lines.flatMap((l) => l.map((x) => Array.from(x).length)));
  return {
    lines,
    left: extra + Math.min(Math.round(width * 0.34), Math.max(110, longest * 7.5 + 18)),
  };
}

function AxisTicks({
  ticks,
  labels,
  x,
  top,
  bottom,
  width,
  fontSize = 11.5,
}: {
  ticks: number[];
  labels: string[];
  x: (v: number) => number;
  top: number;
  bottom: number;
  width: number;
  fontSize?: number;
}) {
  return (
    <>
      {ticks.map((v, i) => (
        <g key={`${v}-${i}`}>
          <line
            x1={x(v)}
            y1={top}
            x2={x(v)}
            y2={bottom}
            className="stroke-border"
            strokeOpacity={0.6}
          />
          <text
            x={x(v)}
            y={bottom + fontSize + 5}
            fontSize={fontSize}
            textAnchor={tickAnchor(x(v), width)}
            className="fill-muted-foreground"
          >
            {labels[i]}
          </text>
        </g>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* interval                                                            */
/* ------------------------------------------------------------------ */

export function IntervalChart({ spec, width, label, describedBy }: ChartProps<IntervalChartSpec>) {
  const rows = spec.rows;
  const narrow = width < NARROW;
  const keys = intervalKeys(rows);
  const all = rows.flatMap((r) =>
    keys.flatMap((k) => (typeof r[k] === 'number' ? [r[k] as number] : []))
  );
  const fmt = chartFormat(spec, all);
  const color = chartColor(undefined, 0);
  const countText = (n: unknown) =>
    typeof n === 'number' ? `n = ${n.toLocaleString('en-US')}` : '';

  const wide = narrow
    ? null
    : labelColumn(
        rows.map((r) => r.label),
        width
      );
  const plotLeft = wide ? wide.left : 0;
  const plotRight = width - 4;
  const axis = horizontalAxis(all, spec.log, 0.04, narrow ? 3 : 5);
  const x = (v: number) => plotLeft + axis.frac(v) * (plotRight - plotLeft);
  const tickLabels = fmt.ticks(axis.ticks, axis.log);

  // Exact values under each interval, wrapped to the plot width.
  const valueItems = rows.map((r) =>
    intervalKeys([r]).map((k) => ({ key: k, text: `${k} ${fmt.exact(r[k] as number)}` }))
  );
  const valueFlows = valueItems.map((items) =>
    flow(
      items.map((it) => textWidth(it.text, 11.5)),
      plotRight - plotLeft,
      14
    )
  );

  // Phone: the label wraps beside its sample count.
  const narrowLabels = rows.map((r) =>
    wrapChartLabel(
      r.label,
      Math.max(8, Math.floor((width - textWidth(countText(r.n), 11.5) - 12) / (13 * 0.58)))
    )
  );
  const rowTop: number[] = [];
  const gy: number[] = [];
  const valuesY: number[] = [];
  let y = 4;
  rows.forEach((r, i) => {
    const lines = Math.max(...valueFlows[i].map(([, l]) => l)) + 1;
    const extra = (narrowLabels[i].length - 1) * 15;
    rowTop.push(y);
    if (wide) {
      const headH = Math.max(wide.lines[i].length * 15, 15) + 16;
      gy.push(y + 12);
      valuesY.push(y + 38);
      y += Math.max(headH, 32 + lines * 15) + 14;
    } else {
      gy.push(y + 30 + extra);
      valuesY.push(y + 56 + extra);
      y += 50 + extra + lines * 15 + 12;
    }
  });
  const plotBottom = y;
  const height = plotBottom + (axis.log ? 40 : 26);

  const points: ChartPoint[] = rows.map((r, i) => ({
    x: x(r.p50),
    // The middle of the row, so hovering its values picks this row.
    y: (rowTop[i] + (rowTop[i + 1] ?? plotBottom)) / 2,
    group: 0,
    title: r.label,
    lines: [
      ...(typeof r.n === 'number' ? [{ name: 'n', value: r.n.toLocaleString('en-US') }] : []),
      ...intervalKeys([r]).map((k) => ({ name: k, value: fmt.exact(r[k] as number) })),
    ],
    marks: [{ x: x(r.p50), y: gy[i] }],
    band: { x: 0, y: rowTop[i], width, height: (rowTop[i + 1] ?? plotBottom) - rowTop[i] - 4 },
  }));

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="y"
      plot={{ left: plotLeft, right: plotRight, top: 0, bottom: plotBottom }}
      label={label}
      describedBy={describedBy}
    >
      <AxisTicks
        ticks={axis.ticks}
        labels={tickLabels}
        x={x}
        top={0}
        bottom={plotBottom}
        width={width}
      />
      {axis.log && (
        <text
          x={(plotLeft + plotRight) / 2}
          y={height - 4}
          fontSize={11}
          textAnchor="middle"
          className="fill-muted-foreground"
        >
          {LOG_LABEL}
        </text>
      )}
      {rows.map((r, i) => {
        const cy = gy[i];
        const lo = r.min ?? r.p50;
        const hi = r.max ?? r.p99 ?? r.p95;
        return (
          <g key={`${r.label}-${i}`}>
            {wide ? (
              <>
                <text x={0} y={cy + 4} fontSize={13} className="fill-foreground">
                  {wide.lines[i].map((line, li) => (
                    <tspan x={0} dy={li === 0 ? 0 : 15} key={li}>
                      {line}
                    </tspan>
                  ))}
                </text>
                <text
                  x={0}
                  y={cy + 4 + wide.lines[i].length * 15}
                  fontSize={11.5}
                  className="fill-muted-foreground"
                >
                  {countText(r.n)}
                </text>
              </>
            ) : (
              <>
                <text x={0} y={rowTop[i] + 12} fontSize={13} className="fill-foreground">
                  {narrowLabels[i].map((line, li) => (
                    <tspan x={0} dy={li === 0 ? 0 : 15} key={li}>
                      {line}
                    </tspan>
                  ))}
                </text>
                <text
                  x={width}
                  y={rowTop[i] + 12}
                  fontSize={11.5}
                  textAnchor="end"
                  className="fill-muted-foreground"
                >
                  {countText(r.n)}
                </text>
              </>
            )}
            <line
              x1={x(lo)}
              y1={cy}
              x2={x(hi)}
              y2={cy}
              className="stroke-muted-foreground"
              strokeWidth={1.5}
            />
            {[r.min, r.max].map((v, k) =>
              typeof v === 'number' ? (
                <line
                  key={k}
                  x1={x(v)}
                  y1={cy - 5}
                  x2={x(v)}
                  y2={cy + 5}
                  className="stroke-muted-foreground"
                  strokeWidth={1.5}
                />
              ) : null
            )}
            <rect
              x={x(r.p50)}
              y={cy - 6}
              width={Math.max(1, x(r.p95) - x(r.p50))}
              height={12}
              style={{ fill: color, stroke: color }}
              fillOpacity={0.3}
              strokeWidth={1}
            />
            {typeof r.p99 === 'number' && (
              <line
                x1={x(r.p99)}
                y1={cy - 7}
                x2={x(r.p99)}
                y2={cy + 7}
                style={{ stroke: color }}
                strokeWidth={2.5}
              />
            )}
            <line
              x1={x(r.p50)}
              y1={cy - 11}
              x2={x(r.p50)}
              y2={cy + 11}
              className="stroke-background"
              strokeWidth={6}
            />
            <line
              x1={x(r.p50)}
              y1={cy - 11}
              x2={x(r.p50)}
              y2={cy + 11}
              style={{ stroke: CHART_MARK }}
              strokeWidth={3}
            />
            <text y={valuesY[i]} fontSize={11.5}>
              {valueItems[i].map((it, k) => {
                const [fx, line] = valueFlows[i][k];
                return (
                  <tspan
                    key={it.key}
                    x={plotLeft + fx}
                    y={valuesY[i] + line * 15}
                    className={it.key === 'p50' ? 'fill-foreground' : 'fill-muted-foreground'}
                    fontWeight={it.key === 'p50' ? 600 : undefined}
                  >
                    {it.text}
                  </tspan>
                );
              })}
            </text>
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* slope                                                               */
/* ------------------------------------------------------------------ */

export function SlopeChart({ spec, width, label, describedBy }: ChartProps<SlopeChartSpec>) {
  const narrow = width < NARROW;
  const cols = spec.x.length;
  const last = cols - 1;
  const data = spec.series.flatMap((s) => s.data);
  const stat = spec.summaryStatistic ? slopeSummary(spec, spec.summaryStatistic) : null;
  const statName = spec.summaryStatistic === 'median' ? 'median' : 'mean';
  const fmt = chartFormat(spec, data);
  const statChange = stat ? Number((stat[last] - stat[0]).toPrecision(12)) : 0;
  const changes = spec.series.map((s) => pairChange(s.data));
  const deltaFmt = chartFormat(spec, [...changes, ...(stat ? [statChange] : [])], data);
  // A change that rounds to zero at the display precision is printed in full.
  const deltaText = (d: number) => {
    const t = deltaFmt.value(d);
    return signed(d, d !== 0 && !/[1-9]/.test(t) ? deltaFmt.exact(d) : t);
  };

  const logAxis = spec.log ? logAxisTicks(data) : null;
  let yTicks: number[];
  let frac: (v: number) => number;
  if (logAxis) {
    const lg = (v: number) => Math.log10(Math.max(v, logAxis.lo));
    frac = (v) => (lg(v) - lg(logAxis.lo)) / (lg(logAxis.hi) - lg(logAxis.lo));
    yTicks = logSubTicks(logAxis.ticks);
  } else {
    yTicks = niceAxisTicks(Math.min(...data), Math.max(...data), narrow ? 3 : 4);
    const lo = yTicks[0] ?? Math.min(...data);
    const hi = yTicks.at(-1) ?? Math.max(...data);
    frac = (v) => (v - lo) / Math.max(Number.EPSILON, hi - lo);
  }
  const yLabels = fmt.ticks(yTicks, !!logAxis);
  const padL = Math.min(96, Math.max(40, Math.max(...yLabels.map((l) => l.length)) * 7 + 12));

  // End labels: series name and, with showDelta, its change.
  type EndLabel = { name: string; delta?: string; v: number; summary?: boolean; si: number };
  const ends: EndLabel[] = spec.series.map((s, si) => ({
    name: s.name,
    delta: spec.showDelta ? deltaText(changes[si]) : undefined,
    v: s.data[last],
    si,
  }));
  if (stat) {
    ends.push({
      name: statName,
      delta: spec.showDelta ? deltaText(statChange) : undefined,
      v: stat[last],
      summary: true,
      si: -1,
    });
  }
  const labelFont = narrow ? 11.5 : 12;
  const endW = Math.min(
    width * (narrow ? 0.42 : 0.34),
    Math.max(
      ...ends.map((e) => textWidth(`${e.name}${e.delta ? `  ${e.delta}` : ''}`, labelFont))
    ) + 14
  );
  const gap = narrow ? 13 : 14;
  const padT = 12;
  const padB = 30;
  const height = Math.max(narrow ? 250 : 300, ends.length * gap + padT + padB + 10);
  const plotTop = padT;
  const plotBottom = height - padB;
  const y = (v: number) => plotTop + (1 - frac(v)) * (plotBottom - plotTop);
  const colLeft = padL + 14;
  const colRight = width - endW - 14;
  const cx = (i: number) => colLeft + (i / Math.max(1, last)) * (colRight - colLeft);

  // Spread end labels so none overlap, keeping them inside the plot.
  const order = ends
    .map((e, i) => ({ i, want: y(e.v) }))
    .sort((a, b) => a.want - b.want || a.i - b.i);
  const placedY = new Array<number>(ends.length);
  const minY = plotTop + 4;
  const maxY = plotBottom + 4;
  let prev = -Infinity;
  for (const o of order) {
    prev = Math.max(o.want, prev + gap, minY);
    placedY[o.i] = prev;
  }
  // Too low: push back up from the bottom. The height leaves room for every label.
  let next = Infinity;
  for (const o of [...order].reverse()) {
    next = Math.min(placedY[o.i], next - gap, maxY);
    placedY[o.i] = next;
  }

  const lineColor = (si: number) => chartColor(spec.series[si].color, 0);
  const valueLines = (vals: number[], delta?: number) => [
    ...spec.x.map((xl, i) => ({ name: String(xl), value: fmt.exact(vals[i]) })),
    ...(delta !== undefined ? [{ name: 'change', value: signed(delta, fmt.exact(delta)) }] : []),
  ];

  const points: ChartPoint[] = [
    ...spec.series.flatMap((s, si) =>
      s.data.map((v, i) => ({
        x: cx(i),
        y: y(v),
        group: si,
        title: s.name,
        lines: valueLines(s.data, changes[si]),
        marks: s.data.map((w, k) => ({ x: cx(k), y: y(w) })),
      }))
    ),
    ...(stat
      ? stat.map((v, i) => ({
          x: cx(i),
          y: y(v),
          group: spec.series.length,
          title: statName,
          lines: valueLines(stat, statChange),
          marks: stat.map((w, k) => ({ x: cx(k), y: y(w) })),
        }))
      : []),
  ];

  const path = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${cx(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="xy"
      plot={{ left: padL, right: colRight, top: plotTop, bottom: plotBottom }}
      label={label}
      describedBy={describedBy}
    >
      {logAxis && (
        <text x={4} y={10} fontSize={11} className="fill-muted-foreground">
          {LOG_LABEL}
        </text>
      )}
      {yTicks.map((v, i) => (
        <g key={v}>
          <line
            x1={padL}
            y1={y(v)}
            x2={colRight}
            y2={y(v)}
            className="stroke-border"
            strokeOpacity={0.6}
          />
          <text
            x={padL - 8}
            y={y(v) + 4}
            fontSize={11.5}
            textAnchor="end"
            className="fill-muted-foreground"
          >
            {yLabels[i]}
          </text>
        </g>
      ))}
      {spec.x.map((xl, i) => {
        const text = String(xl);
        const half = textWidth(text, 12) / 2;
        const px = cx(i);
        const anchor = px - half < 0 ? 'start' : px + half > width ? 'end' : 'middle';
        return (
          <g key={`${text}-${i}`}>
            <line x1={px} y1={plotTop} x2={px} y2={plotBottom} className="stroke-border" />
            <text
              x={anchor === 'start' ? 0 : anchor === 'end' ? width : px}
              y={height - 8}
              fontSize={12}
              fontWeight={600}
              textAnchor={anchor}
              className="fill-foreground"
            >
              {text}
            </text>
          </g>
        );
      })}
      {spec.series.map((s, si) => (
        <g key={`${si}-${s.name}`}>
          <path
            d={path(s.data)}
            fill="none"
            style={{ stroke: lineColor(si) }}
            strokeWidth={1.75}
            strokeOpacity={0.75}
          />
          {s.data.map((v, i) => (
            <circle key={i} cx={cx(i)} cy={y(v)} r={3} style={{ fill: lineColor(si) }} />
          ))}
        </g>
      ))}
      {stat && (
        <g>
          <path d={path(stat)} fill="none" className="stroke-background" strokeWidth={7} />
          <path d={path(stat)} fill="none" style={{ stroke: CHART_MARK }} strokeWidth={3.5} />
          {stat.map((v, i) => (
            <circle key={i} cx={cx(i)} cy={y(v)} r={4} style={{ fill: CHART_MARK }} />
          ))}
        </g>
      )}
      {ends.map((e, k) => {
        const ly = placedY[k];
        const ey = y(e.v);
        const moved = Math.abs(ly - ey) > 3;
        return (
          <g key={`end-${k}`}>
            {moved && (
              <line
                x1={colRight + 4}
                y1={ey}
                x2={colRight + 10}
                y2={ly - 4}
                className="stroke-muted-foreground"
                strokeOpacity={0.6}
              />
            )}
            <text x={colRight + 12} y={ly} fontSize={labelFont}>
              <tspan
                className={e.summary ? undefined : 'fill-muted-foreground'}
                style={e.summary ? { fill: CHART_MARK } : undefined}
                fontWeight={e.summary ? 600 : undefined}
              >
                {e.name}
              </tspan>
              {e.delta && (
                <tspan dx={6} className="fill-foreground" fontWeight={600}>
                  {e.delta}
                </tspan>
              )}
            </text>
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* stacked-bar                                                         */
/* ------------------------------------------------------------------ */

export function StackedBarChart({
  spec,
  width,
  label,
  describedBy,
}: ChartProps<StackedBarChartSpec>) {
  const narrow = width < NARROW;
  const totals = stackTotals(spec);
  const labels = spec.x.map(String);
  const colors = spec.series.map((s, si) => chartColor(s.color, si));
  const values = spec.series.flatMap((s) => s.data);
  const fmt = chartFormat(spec, [...values, ...totals]);
  const showTotals = spec.showTotals !== false;
  const totalText = totals.map((t) => fmt.value(t));
  const valueW = showTotals ? barValueColumnWidth(totalText, 13, 64) : 8;
  const segValue = (si: number, i: number) => Math.max(0, spec.series[si].data[i]);
  const share = (si: number, i: number) => shareOf(segValue(si, i), totals[i]);

  const wide = narrow ? null : labelColumn(labels, width);
  const plotLeft = wide ? wide.left : 0;
  const plotRight = width - valueW;
  const barH = narrow ? 14 : 16;
  const maxTotal = Math.max(...totals, Number.EPSILON);
  const xPos = (v: number, i: number) =>
    plotLeft +
    (spec.normalized ? shareOf(v, totals[i]) / 100 : v / (maxTotal * 1.02)) *
      (plotRight - plotLeft);

  const breakdown = spec.x.map((_, i) =>
    spec.series.map(
      (s, si) => `${s.name} ${fmt.value(segValue(si, i))} · ${formatShare(share(si, i))}`
    )
  );
  const breakFlows = breakdown.map((items) =>
    flow(
      items.map((t) => textWidth(t, 11.5) + 12),
      (narrow ? width : width - plotLeft) - 4,
      14
    )
  );

  const rowTop: number[] = [];
  const barY: number[] = [];
  let y = 4;
  spec.x.forEach((_, i) => {
    const extra = spec.showPercentages
      ? (Math.max(...breakFlows[i].map(([, l]) => l)) + 1) * 16 + 4
      : 0;
    rowTop.push(y);
    if (wide) {
      const h = Math.max(wide.lines[i].length > 1 ? 40 : 30, barH + 14);
      barY.push(y + h / 2 - barH / 2);
      y += h + extra + 8;
    } else {
      barY.push(y + 20);
      y += 20 + barH + extra + 14;
    }
  });
  const height = y;

  const points: ChartPoint[] = spec.x.map((_, i) => ({
    x: xPos(totals[i], i),
    // The middle of the row, so hovering its breakdown picks this row.
    y: (rowTop[i] + (rowTop[i + 1] ?? height)) / 2,
    group: 0,
    title: labels[i],
    lines: [
      ...spec.series.map((s, si) => ({
        name: s.name,
        value: `${fmt.exact(s.data[i])} · ${formatShare(share(si, i))}`,
        color: colors[si],
      })),
      { name: 'total', value: fmt.exact(totals[i]) },
    ],
    marks: [],
    band: { x: 0, y: rowTop[i], width, height: (rowTop[i + 1] ?? height) - rowTop[i] - 4 },
  }));

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="y"
      plot={{ left: plotLeft, right: plotRight, top: 0, bottom: height }}
      label={label}
      describedBy={describedBy}
    >
      {spec.x.map((_, i) => {
        const by = barY[i];
        let acc = 0;
        const cy = by + barH / 2;
        return (
          <g key={`${labels[i]}-${i}`}>
            {wide ? (
              <text
                x={0}
                y={wide.lines[i].length > 1 ? cy - 3 : cy + 4}
                fontSize={13}
                className="fill-muted-foreground"
              >
                {wide.lines[i].map((line, li) => (
                  <tspan x={0} dy={li === 0 ? 0 : 14} key={li}>
                    {line}
                  </tspan>
                ))}
              </text>
            ) : (
              <text x={0} y={rowTop[i] + 12} fontSize={13} className="fill-foreground">
                {labels[i]}
              </text>
            )}
            {spec.series.map((s, si) => {
              const v = segValue(si, i);
              const x0 = xPos(acc, i);
              acc += v;
              const x1 = xPos(acc, i);
              if (v <= 0) return null;
              return (
                <rect
                  key={si}
                  x={x0}
                  y={by}
                  width={Math.max(1, x1 - x0)}
                  height={barH}
                  style={{ fill: colors[si] }}
                  className="stroke-background"
                  strokeWidth={1.5}
                />
              );
            })}
            {showTotals && (
              <text
                x={narrow ? width : width - 6}
                y={narrow ? rowTop[i] + 12 : cy + 4}
                fontSize={13}
                fontWeight={600}
                textAnchor="end"
                className="fill-foreground"
              >
                {totalText[i]}
              </text>
            )}
            {spec.showPercentages &&
              breakdown[i].map((t, si) => {
                const [fx, line] = breakFlows[i][si];
                const bx = (narrow ? 0 : plotLeft) + fx;
                const ty = by + barH + 16 + line * 16;
                return (
                  <g key={`b-${si}`}>
                    <rect
                      x={bx}
                      y={ty - 8}
                      width={8}
                      height={8}
                      rx={1.5}
                      style={{ fill: colors[si] }}
                    />
                    <text x={bx + 12} y={ty} fontSize={11.5} className="fill-muted-foreground">
                      {t}
                    </text>
                  </g>
                );
              })}
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* grouped bar                                                         */
/* ------------------------------------------------------------------ */

export function GroupedBarChart({ spec, width, label, describedBy }: ChartProps<BarChartSpec>) {
  const narrow = width < NARROW;
  const colors = barSeriesColors(spec);
  const names = [...colors.keys()];
  const groups: Array<{ label: string; rows: BarChartSpec['rows'] }> = [];
  for (const r of spec.rows) {
    const g = groups.find((x) => x.label === r.label);
    if (g) g.rows.push(r);
    else groups.push({ label: r.label, rows: [r] });
  }
  const values = spec.rows.map((r) => r.value);
  const fmt = chartFormat(spec, values);
  const valueW = barValueColumnWidth(values.map(fmt.value), 12.5, 64);
  const refs = spec.refs ?? [];
  const [domMin, domMax] = paddedDomain(
    Math.min(0, ...values, ...refs.map((r) => r.value)),
    Math.max(0, ...values, ...refs.map((r) => r.value)),
    0.06
  );
  const glyph = 14;
  const wide = narrow
    ? null
    : labelColumn(
        groups.map((g) => g.label),
        width,
        0
      );
  const plotLeft = (wide ? wide.left : 0) + glyph;
  const plotRight = width - valueW;
  const xPos = (v: number) =>
    plotLeft + ((v - domMin) / (domMax - domMin)) * (plotRight - plotLeft);
  const zeroX = xPos(0);
  const barH = 11;
  const step = 16;
  const top = refs.some((r) => r.label) ? 18 : 4;

  const groupTop: number[] = [];
  const barYs: number[][] = [];
  let y = top;
  groups.forEach((g) => {
    groupTop.push(y);
    const head = wide ? 0 : 20;
    barYs.push(g.rows.map((_, k) => y + head + 4 + k * step));
    y += head + 4 + g.rows.length * step + 14;
  });
  const height = y;

  const points: ChartPoint[] = groups.map((g, gi) => ({
    x: Math.max(...g.rows.map((r) => xPos(r.value))),
    y: (groupTop[gi] + (groupTop[gi + 1] ?? height)) / 2,
    group: 0,
    title: g.label,
    lines: g.rows.map((r) => ({
      name: r.series,
      value: fmt.exact(r.value),
      color: colors.get(r.series ?? ''),
    })),
    marks: [],
    band: { x: 0, y: groupTop[gi], width, height: (groupTop[gi + 1] ?? height) - groupTop[gi] - 6 },
  }));

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="y"
      plot={{ left: plotLeft, right: plotRight, top, bottom: height }}
      label={label}
      describedBy={describedBy}
    >
      {values.some((v) => v < 0) && (
        <line
          x1={zeroX}
          y1={top}
          x2={zeroX}
          y2={height - 8}
          className="stroke-border"
          strokeOpacity={0.9}
        />
      )}
      {refs.map((ref) => {
        const rx = xPos(ref.value);
        const right = rx > width - 80;
        return (
          <g key={`ref-${ref.value}`}>
            <line
              x1={rx}
              y1={top - 4}
              x2={rx}
              y2={height - 8}
              style={{ stroke: ref.color ? chartColor(ref.color, 0) : CHART_MARK }}
              strokeDasharray={ref.dash ?? '4 5'}
              strokeWidth={1.5}
            />
            {ref.label && (
              <text
                x={right ? rx - 5 : rx + 5}
                y={top - 6}
                fontSize={11}
                textAnchor={right ? 'end' : 'start'}
                className="fill-muted-foreground"
              >
                {ref.label}
              </text>
            )}
          </g>
        );
      })}
      {groups.map((g, gi) => {
        const ys = barYs[gi];
        const mid = (ys[0] + ys[ys.length - 1] + barH) / 2;
        return (
          <g key={`${g.label}-${gi}`}>
            {wide ? (
              <text
                x={0}
                y={wide.lines[gi].length > 1 ? mid - 3 : mid + 4}
                fontSize={13}
                className="fill-foreground"
              >
                {wide.lines[gi].map((line, li) => (
                  <tspan x={0} dy={li === 0 ? 0 : 14} key={li}>
                    {line}
                  </tspan>
                ))}
              </text>
            ) : (
              <text x={0} y={groupTop[gi] + 13} fontSize={13} className="fill-foreground">
                {g.label}
              </text>
            )}
            {g.rows.map((r, k) => {
              const by = ys[k];
              const color = colors.get(r.series ?? '') ?? chartColor(undefined, 0);
              const si = Math.max(0, names.indexOf(r.series ?? ''));
              return (
                <g key={`${r.series}-${k}`}>
                  <Mark
                    shape={SHAPES[si % SHAPES.length]}
                    x={plotLeft - 8}
                    y={by + barH / 2}
                    size={3.6}
                    color={color}
                  />
                  <rect
                    x={Math.min(zeroX, xPos(r.value))}
                    y={by}
                    width={Math.max(2, Math.abs(xPos(r.value) - zeroX))}
                    height={barH}
                    rx={3}
                    style={{ fill: color }}
                  />
                  <text
                    x={width - 6}
                    y={by + barH - 1}
                    fontSize={12.5}
                    fontWeight={600}
                    textAnchor="end"
                    className="fill-foreground"
                  >
                    {fmt.value(r.value)}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* facets                                                              */
/* ------------------------------------------------------------------ */

/** Row labels (bar) or series names (dots) in first-seen order, each with one color. */
export function facetColors(spec: FacetsChartSpec): Map<string, string> {
  const keys: string[] = [];
  for (const p of spec.panels) {
    const names =
      spec.chart === 'bar'
        ? (p.rows ?? []).map((r) => r.label)
        : (p.series ?? []).map((s) => s.name);
    for (const n of names) if (!keys.includes(n)) keys.push(n);
  }
  const overrides = new Map((spec.colors ?? []).map((c) => [c.name, c.color]));
  const sampleColor = (n: string) =>
    spec.chart === 'dots'
      ? spec.panels.flatMap((p) => p.series ?? []).find((s) => s.name === n)?.color
      : undefined;
  return new Map(keys.map((k, i) => [k, chartColor(overrides.get(k) ?? sampleColor(k), i)]));
}

interface FacetRowLayout {
  key: string;
  top: number;
  h: number;
  cy: number;
  value?: number;
  series?: DotSeries;
  swarm?: { r: number; offsets: number[] };
}

export function FacetsChart({ spec, width, label, describedBy }: ChartProps<FacetsChartSpec>) {
  const cols = width >= 600 ? 2 : 1;
  const gapX = 28;
  const panelW = (width - gapX * (cols - 1)) / cols;
  const isBar = spec.chart === 'bar';
  const colors = facetColors(spec);
  const keys = [...colors.keys()];
  const shared = spec.sharedScale !== false;
  const panelValues = spec.panels.map((p) =>
    isBar ? (p.rows ?? []).map((r) => r.value) : (p.series ?? []).flatMap((s) => s.samples)
  );
  const all = panelValues.flat();
  const fmt = chartFormat(spec, all);
  const valueText = (v: number) => (spec.precision !== undefined ? fmt.value(v) : fmt.exact(v));
  const medians = spec.panels.map((p) =>
    isBar ? [] : (p.series ?? []).map((s) => s.median ?? median(s.samples))
  );

  const rowLabels = spec.panels.flatMap((p) =>
    isBar ? (p.rows ?? []).map((r) => r.label) : (p.series ?? []).map((s) => s.name)
  );
  const labelW = Math.min(panelW * 0.38, Math.max(...rowLabels.map((l) => textWidth(l, 12))) + 12);
  const valueLabels = isBar ? all.map(valueText) : medians.flat().map(valueText);
  const valueW = barValueColumnWidth(valueLabels, 12, 52);
  const plotW = panelW - labelW - valueW;
  const target = spec.log ? Math.max(2, Math.floor(plotW / 45)) : plotW < 200 ? 2 : 3;

  const axisFor = (values: number[]) => {
    if (spec.log || !isBar) return horizontalAxis(values, spec.log, 0.05, target);
    const [min, max] = paddedDomain(Math.min(0, ...values), Math.max(0, ...values), 0.04);
    const ticks = niceAxisTicks(min, max, target).filter((t) => t >= min && t <= max);
    return {
      frac: (v: number) => (v - min) / (max - min),
      ticks: ticks.length >= 2 ? ticks : [min, max],
      log: false,
    };
  };
  const sharedAxis = shared ? axisFor(all) : null;
  const axes = spec.panels.map((_, i) => sharedAxis ?? axisFor(panelValues[i]));
  const asDots = isBar && axes[0].log;

  // Rows per panel; dot rows grow with their swarm.
  const titleH = 22;
  const layouts: FacetRowLayout[][] = spec.panels.map((p, pi) => {
    let y = titleH;
    const out: FacetRowLayout[] = [];
    const sx = (v: number) => axes[pi].frac(v) * plotW;
    if (isBar) {
      for (const r of p.rows ?? []) {
        out.push({ key: r.label, top: y, h: 26, cy: y + 13, value: r.value });
        y += 26;
      }
    } else {
      for (const s of p.series ?? []) {
        const sw = beeswarmRow(s.samples.map(sx), 12, s.samples.length <= 30 ? 3.5 : undefined);
        const h = Math.max(26, sw.half * 2 + 10);
        out.push({ key: s.name, top: y, h, cy: y + h / 2, series: s, swarm: sw });
        y += h;
      }
    }
    return out;
  });
  const panelH = layouts.map(
    (rows) => (rows.at(-1) ? rows.at(-1)!.top + rows.at(-1)!.h : titleH) + 24
  );
  const panelPos = spec.panels.map((_, i) => ({ col: i % cols, row: Math.floor(i / cols) }));
  const gridRows = Math.ceil(spec.panels.length / cols);
  const rowY: number[] = [];
  let acc = 0;
  for (let r = 0; r < gridRows; r++) {
    rowY.push(acc);
    const hs = panelH.filter((_, i) => panelPos[i].row === r);
    acc += Math.max(...hs) + 18;
  }
  const height = acc - 18 + (axes[0].log ? 18 : 0);
  const px = (i: number) => panelPos[i].col * (panelW + gapX);
  const py = (i: number) => rowY[panelPos[i].row];

  const points: ChartPoint[] = spec.panels.flatMap((p, pi) => {
    const ox = px(pi) + labelW;
    const oy = py(pi);
    const sx = (v: number) => ox + axes[pi].frac(v) * plotW;
    return layouts[pi].flatMap((row) => {
      if (isBar) {
        return [
          {
            x: sx(row.value as number),
            y: oy + row.cy,
            group: pi,
            title: p.title,
            lines: [
              { name: row.key, value: fmt.exact(row.value as number), color: colors.get(row.key) },
            ],
            band: { x: px(pi), y: oy + row.top, width: panelW, height: row.h },
          },
        ];
      }
      const s = row.series as DotSeries;
      const med = s.median ?? median(s.samples);
      return s.samples.map((v, j) => ({
        x: sx(v),
        y: oy + row.cy + (row.swarm as { offsets: number[] }).offsets[j],
        group: pi,
        title: `${p.title}: ${s.name}`,
        lines: [
          { value: fmt.exact(v) },
          { name: 'median', value: fmt.exact(med) },
          { name: 'samples', value: String(s.samples.length) },
        ],
      }));
    });
  });

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="xy"
      plot={{ left: 0, right: width, top: 0, bottom: height }}
      label={label}
      describedBy={describedBy}
    >
      {spec.panels.map((p, pi) => {
        const ox = px(pi);
        const oy = py(pi);
        const axis = axes[pi];
        const sx = (v: number) => ox + labelW + axis.frac(v) * plotW;
        const rows = layouts[pi];
        const bottom = oy + (rows.at(-1) ? rows.at(-1)!.top + rows.at(-1)!.h : titleH) + 2;
        const zero = !axis.log ? sx(0) : ox + labelW;
        const tickText = fmt.ticks(axis.ticks, axis.log);
        const fit = fitTickLabels(
          axis.ticks.map(sx),
          tickText,
          10.5,
          ox + labelW,
          ox + labelW + plotW
        );
        return (
          <g key={`${p.title}-${pi}`}>
            <text x={ox} y={oy + 14} fontSize={12.5} fontWeight={600} className="fill-foreground">
              {p.title}
            </text>
            {axis.ticks.map((t, ti) => {
              const tx = sx(t);
              return (
                <g key={`${t}-${ti}`}>
                  <line
                    x1={tx}
                    y1={oy + titleH}
                    x2={tx}
                    y2={bottom}
                    className="stroke-border"
                    strokeOpacity={0.6}
                  />
                  {fit.show[ti] && (
                    <text
                      x={tx}
                      y={bottom + 13}
                      fontSize={10.5}
                      textAnchor={fit.anchors[ti]}
                      className="fill-muted-foreground"
                    >
                      {tickText[ti]}
                    </text>
                  )}
                </g>
              );
            })}
            {rows.map((row, ri) => {
              const color = colors.get(row.key) ?? chartColor(undefined, 0);
              const shape = SHAPES[Math.max(0, keys.indexOf(row.key)) % SHAPES.length];
              const cy = oy + row.cy;
              if (isBar) {
                const v = row.value as number;
                return (
                  <g key={`${row.key}-${ri}`}>
                    <text x={ox} y={cy + 4} fontSize={12} className="fill-muted-foreground">
                      {row.key}
                    </text>
                    {asDots ? (
                      <>
                        <line
                          x1={ox + labelW}
                          y1={cy}
                          x2={ox + labelW + plotW}
                          y2={cy}
                          className="stroke-border"
                        />
                        <Mark shape={shape} x={sx(v)} y={cy} size={4.5} color={color} />
                      </>
                    ) : (
                      <rect
                        x={Math.min(zero, sx(v))}
                        y={cy - 5}
                        width={Math.max(2, Math.abs(sx(v) - zero))}
                        height={10}
                        rx={2}
                        style={{ fill: color }}
                      />
                    )}
                    <text
                      x={ox + panelW}
                      y={cy + 4}
                      fontSize={12}
                      fontWeight={600}
                      textAnchor="end"
                      className="fill-foreground"
                    >
                      {valueText(v)}
                    </text>
                  </g>
                );
              }
              const s = row.series as DotSeries;
              const sw = row.swarm as { r: number; offsets: number[] };
              const med = medians[pi][ri];
              return (
                <g key={`${row.key}-${ri}`}>
                  <text x={ox} y={cy + 4} fontSize={12} className="fill-muted-foreground">
                    {row.key}
                  </text>
                  {s.samples.map((v, j) => (
                    <circle
                      key={j}
                      cx={sx(v)}
                      cy={cy + sw.offsets[j]}
                      r={sw.r}
                      style={{ fill: color, stroke: color }}
                      fillOpacity={0.45}
                      strokeWidth={1}
                    />
                  ))}
                  <line
                    x1={sx(med)}
                    y1={cy - row.h / 2 + 3}
                    x2={sx(med)}
                    y2={cy + row.h / 2 - 3}
                    style={{ stroke: CHART_MARK }}
                    strokeWidth={2.5}
                  />
                  <text
                    x={ox + panelW}
                    y={cy + 4}
                    fontSize={12}
                    fontWeight={600}
                    textAnchor="end"
                    style={{ fill: CHART_MARK }}
                  >
                    {valueText(med)}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
      {axes[0].log && (
        <text
          x={width / 2}
          y={height - 3}
          fontSize={11}
          textAnchor="middle"
          className="fill-muted-foreground"
        >
          {LOG_LABEL}
        </text>
      )}
    </ChartFrame>
  );
}
