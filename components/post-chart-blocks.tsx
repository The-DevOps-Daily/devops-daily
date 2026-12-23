'use client';

import React, { useId, useMemo, useRef, useState } from 'react';
import { useContainerWidth } from '@/components/use-container-width';
import {
  annotationIndex,
  type ChartSpec,
  type BarChartSpec,
  type LineChartSpec,
  type DotsChartSpec,
  type CdfChartSpec,
  CHART_MARK,
  paddedDomain,
  parseChartSpec,
  chartFormat,
  chartColor,
  barValueColumnWidth,
  chartSource,
  niceAxisTicks,
  logAxisTicks,
  logSubTicks,
  empiricalCdf,
  wrapChartLabel,
  median,
  percentile,
  barSeriesColors,
  beeswarmRow,
} from '@/lib/post-charts';
import { chartCsv, chartSummary, chartTable, csvFileName } from '@/lib/chart-data';
import { ChartFrame, type ChartPoint } from '@/components/chart-tooltip';
import { useHydrateBlocks } from '@/components/use-hydrate-blocks';
import {
  type ChartProps,
  type Shape,
  DASHES,
  LOG_LABEL,
  Mark,
  NARROW,
  SHAPES,
  horizontalAxis,
  textWidth,
  tickAnchor,
} from '@/components/chart-primitives';
import {
  FacetsChart,
  GroupedBarChart,
  IntervalChart,
  SlopeChart,
  StackedBarChart,
  facetColors,
} from '@/components/post-chart-benchmark';

/* ------------------------------------------------------------------ */
/* bar                                                                 */
/* ------------------------------------------------------------------ */

function BarChart({ spec, width, label, describedBy }: ChartProps<BarChartSpec>) {
  const rows = spec.rows;
  // Phone layout below NARROW, or when the value columns leave the bars too little room.
  let narrow = width < NARROW;
  // Bars and ticks are often different statistics (a count and a mean), so
  // each gets its own decimals; they share one display unit.
  const barValues = rows.map((r) => r.value);
  const tickValues = rows.flatMap((r) => (r.tick != null ? [r.tick] : []));
  const fmt = chartFormat(spec, barValues, [...barValues, ...tickValues]);
  const tickFmt = chartFormat(spec, tickValues, [...barValues, ...tickValues]);
  const exact = fmt.exact;
  const tickName = spec.tickLabel ?? 'tick';
  const valueLabels = rows.map((r) => fmt.value(r.value));
  const tickTexts = rows.map((r) => (r.tick != null ? `${tickName} ${tickFmt.value(r.tick)}` : ''));

  const colors = barSeriesColors(spec);
  const seriesNames = [...colors.keys()];
  const multi = seriesNames.length >= 2;
  const colorFor = (series?: string) => (series && colors.get(series)) || chartColor(undefined, 0);
  const shapeFor = (series?: string) =>
    SHAPES[Math.max(0, seriesNames.indexOf(series ?? '')) % SHAPES.length];
  const glyphW = multi ? 16 : 0;

  const refs = spec.refs ?? [];
  const top = refs.some((r) => r.label) ? 18 : 6;
  const rawValues = rows.flatMap((r) => (r.tick != null ? [r.value, r.tick] : [r.value]));
  const refValues = refs.map((r) => r.value);
  // Sign-safe domain with a zero baseline, so negative deltas extend left.
  const [domMin, domMax] = paddedDomain(
    Math.min(0, ...rawValues, ...refValues),
    Math.max(0, ...rawValues, ...refValues),
    0.08
  );

  let plotLeft: number;
  let plotEnd: number;
  let labels: string[][];
  const rowTop: number[] = [];
  const rowH: number[] = [];
  const barY: number[] = [];
  const wideMaxChars = Math.max(
    12,
    Math.min(28, Math.floor((Math.min(width * 0.34, 240) - glyphW - 12) / 7.5))
  );
  const wideLabels = rows.map((r) => wrapChartLabel(r.label, wideMaxChars));
  const longest = Math.max(...wideLabels.flatMap((l) => l.map((line) => Array.from(line).length)));
  const wideLeft = glyphW + Math.min(Math.round(width * 0.34), Math.max(110, longest * 7.5 + 18));
  const valueW = barValueColumnWidth(valueLabels, 13, 72);
  const tickLabels = tickTexts.filter(Boolean);
  const tickValueW = tickLabels.length ? barValueColumnWidth(tickLabels, 11.5, 64) : 0;
  if (width - valueW - tickValueW - wideLeft < Math.max(120, width * 0.3)) narrow = true;
  const barH = narrow ? 12 : 14;

  if (narrow) {
    // Phone: the label sits above its bar, the value right-aligned beside it.
    const rightW = Math.max(
      ...rows.map((_, i) => Math.max(textWidth(valueLabels[i], 13), textWidth(tickTexts[i], 11.5)))
    );
    const maxChars = Math.max(10, Math.floor((width - glyphW - rightW - 14) / (13 * 0.56)));
    labels = rows.map((r) => wrapChartLabel(r.label, maxChars));
    plotLeft = 0;
    plotEnd = width;
    let y = top;
    rows.forEach((r, i) => {
      const headerLines = Math.max(labels[i].length, r.tick != null ? 2 : 1);
      rowTop.push(y);
      barY.push(y + headerLines * 16 + 4);
      rowH.push(headerLines * 16 + 4 + barH + 14);
      y += rowH[i];
    });
  } else {
    labels = wideLabels;
    const wrapped = labels.some((l) => l.length > 1);
    plotLeft = wideLeft;
    plotEnd = width - valueW - tickValueW;
    const h = wrapped ? 50 : 42;
    rows.forEach((_, i) => {
      rowTop.push(top + i * h);
      rowH.push(h);
      barY.push(top + i * h + h / 2 - barH / 2);
    });
  }
  const height = rowTop[rows.length - 1] + rowH[rows.length - 1] + 6;
  const xPos = (v: number) => plotLeft + ((v - domMin) / (domMax - domMin)) * (plotEnd - plotLeft);
  const zeroX = xPos(0);
  const hasNegative = rawValues.some((v) => v < 0);

  const points: ChartPoint[] = rows.map((r, i) => ({
    x: xPos(r.value),
    y: barY[i],
    group: 0,
    title: r.label,
    lines: [
      { value: exact(r.value) },
      ...(r.tick != null ? [{ name: tickName, value: exact(r.tick) }] : []),
      ...(r.series ? [{ name: 'series', value: r.series, color: colorFor(r.series) }] : []),
    ],
    marks: [],
    band: { x: 0, y: rowTop[i] + 1, width, height: rowH[i] - 2 },
  }));

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="y"
      plot={{ left: plotLeft, right: plotEnd, top, bottom: height - 6 }}
      label={label}
      describedBy={describedBy}
    >
      {hasNegative && (
        <line
          x1={zeroX}
          y1={top}
          x2={zeroX}
          y2={height - 6}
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
              y2={height - 6}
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
      {rows.map((r, i) => {
        const lines = labels[i];
        const color = colorFor(r.series);
        const bx = Math.min(zeroX, xPos(r.value));
        const bw = Math.max(2, Math.abs(xPos(r.value) - zeroX));
        const tickLine = r.tick != null && (
          <g>
            <line
              x1={xPos(r.tick)}
              y1={barY[i] - 4}
              x2={xPos(r.tick)}
              y2={barY[i] + barH + 4}
              className="stroke-background"
              strokeWidth={5}
            />
            <line
              x1={xPos(r.tick)}
              y1={barY[i] - 4}
              x2={xPos(r.tick)}
              y2={barY[i] + barH + 4}
              style={{ stroke: CHART_MARK }}
              strokeWidth={2}
            />
          </g>
        );
        if (narrow) {
          const ty = rowTop[i] + 12;
          return (
            <g key={`${r.label}-${i}`}>
              {multi && <Mark shape={shapeFor(r.series)} x={5} y={ty - 4} size={4} color={color} />}
              <text x={glyphW} y={ty} fontSize={13} className="fill-foreground">
                {lines.map((line, li) => (
                  <tspan x={glyphW} dy={li === 0 ? 0 : 16} key={li}>
                    {line}
                  </tspan>
                ))}
              </text>
              <text
                x={width}
                y={ty}
                fontSize={13}
                fontWeight={600}
                textAnchor="end"
                className="fill-foreground"
              >
                {valueLabels[i]}
              </text>
              {r.tick != null && (
                <text
                  x={width}
                  y={ty + 16}
                  fontSize={11.5}
                  textAnchor="end"
                  className="fill-muted-foreground"
                >
                  {tickTexts[i]}
                </text>
              )}
              <line
                x1={0}
                y1={barY[i] + barH / 2}
                x2={width}
                y2={barY[i] + barH / 2}
                className="stroke-border"
                strokeOpacity={0.5}
              />
              <rect x={bx} y={barY[i]} width={bw} height={barH} rx={3} style={{ fill: color }} />
              {tickLine}
            </g>
          );
        }
        const cy = barY[i] + barH / 2;
        return (
          <g key={`${r.label}-${i}`}>
            {multi && <Mark shape={shapeFor(r.series)} x={6} y={cy} size={4} color={color} />}
            <text
              x={glyphW}
              y={lines.length > 1 ? cy - 3 : cy + 4}
              fontSize={13}
              className="fill-muted-foreground"
            >
              {lines.map((line, li) => (
                <tspan x={glyphW} dy={li === 0 ? 0 : 14} key={li}>
                  {line}
                </tspan>
              ))}
            </text>
            <line
              x1={plotLeft}
              y1={cy}
              x2={plotEnd}
              y2={cy}
              className="stroke-border"
              strokeOpacity={0.5}
            />
            <rect x={bx} y={barY[i]} width={bw} height={barH} rx={3} style={{ fill: color }} />
            {tickLine}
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
                {tickTexts[i]}
              </text>
            )}
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* line                                                                */
/* ------------------------------------------------------------------ */

function LineChart({ spec, width, label, describedBy }: ChartProps<LineChartSpec>) {
  const series = spec.series;
  const narrow = width < NARROW;
  const baseHeight = narrow ? 240 : 300;
  const padR = narrow ? 10 : 18;
  const padB = 34;
  const points = Math.max(...series.map((s) => s.data.length));
  const data = series.flatMap((s) => s.data.filter((v): v is number => v !== null));
  const multi = series.length > 1;
  const colorOf = (si: number) => chartColor(series[si].color, si);

  // Log axis (opt-in), falling back to linear when the values cannot sit on
  // one. Refs at or below 0 cannot be drawn on it.
  const logAxis = spec.log
    ? logAxisTicks([...data, ...(spec.refs ?? []).map((r) => r.value).filter((v) => v > 0)])
    : null;
  const refs = (spec.refs ?? []).filter((r) => !logAxis || r.value > 0);
  const annotations = (spec.annotations ?? [])
    .filter((a) => typeof a?.label === 'string')
    .map((a) => ({ ...a, i: annotationIndex(spec, a.x) }))
    .filter((a) => a.i >= 0 && a.i < points)
    .sort((a, b) => a.i - b.i);
  const annotationRows: number[] = [];
  const padTop = logAxis ? 26 : 12;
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
    yTicks = niceAxisTicks(dataMin, dataMax, narrow ? 3 : 4);
    const axisMin = yTicks[0] ?? dataMin;
    const axisMax = yTicks.at(-1) ?? dataMax;
    scaleY = (v: number) => (v - axisMin) / Math.max(Number.EPSILON, axisMax - axisMin);
  }
  const fmt = chartFormat(spec, data);
  const yLabels = fmt.ticks(yTicks, !!logAxis);
  const longestYLabel = Math.max(...yLabels.map((l) => l.length), 4);
  const padL = Math.min(108, Math.max(44, longestYLabel * 7 + 14));
  const plotW = width - padL - padR;
  const x = (i: number) => padL + (i / Math.max(1, points - 1)) * plotW;
  // Annotation labels sit above the plot, one row each until they stop overlapping.
  const annotationText = annotations.map((a) => {
    const w = a.label.length * 6.3 + 6;
    const cx = x(a.i);
    const anchor: 'start' | 'middle' | 'end' =
      cx - w / 2 < 0 ? 'start' : cx + w / 2 > width ? 'end' : 'middle';
    const left = anchor === 'start' ? cx - 3 : anchor === 'end' ? cx - w + 3 : cx - w / 2;
    return { anchor, left, right: left + w };
  });
  const rowEnds: number[] = [];
  annotationText.forEach((t) => {
    let row = rowEnds.findIndex((end) => t.left > end + 6);
    if (row < 0) row = rowEnds.length;
    rowEnds[row] = t.right;
    annotationRows.push(row);
  });
  // The plot keeps its height; the labels add rows above it.
  const padT = padTop + rowEnds.length * 15;
  const height = baseHeight + rowEnds.length * 15;
  const y = (v: number) => padT + (1 - scaleY(v)) * (height - padT - padB);
  const labels = (spec.x ?? [...Array(points).keys()].map((i) => i + 1)).slice(0, points);
  const slot = Math.max(44, Math.max(...labels.map((l) => String(l).length)) * 6.6 + 14);
  const labelStep = Math.ceil(labels.length / Math.max(2, Math.floor(plotW / slot)));

  // Above the line unless that is outside the plot or on top of the data at the right edge.
  const refLabelY = (value: number) => {
    const above = y(value) - 6;
    const below = y(value) + 15;
    const tail = Math.max(1, Math.round(points * 0.15));
    const hitsData = series.some((s) =>
      s.data.slice(-tail).some((v) => v !== null && Math.abs(y(v) - (above - 4)) < 10)
    );
    return (above < padT + 11 || hitsData) && below < height - padB ? below : above;
  };

  const chartPoints: ChartPoint[] = [];
  for (let i = 0; i < points; i++) {
    const present = series.flatMap((s, si) =>
      s.data[i] == null ? [] : [{ si, v: s.data[i] as number }]
    );
    const noted = annotations.some((a) => a.i === i);
    if (present.length === 0 && !noted) continue;
    chartPoints.push({
      x: x(i),
      y: present.length ? Math.min(...present.map((p) => y(p.v))) : height - padB,
      group: 0,
      title: String(labels[i] ?? i + 1),
      lines: [
        ...series.map((s, si) => ({
          name: s.name,
          value: s.data[i] == null ? 'no value' : fmt.exact(s.data[i] as number),
          color: colorOf(si),
        })),
        ...annotations.filter((a) => a.i === i).map((a) => ({ value: a.label })),
      ],
      marks: present.map((p) => ({ x: x(i), y: y(p.v) })),
      guide: 'x',
    });
  }

  return (
    <ChartFrame
      width={width}
      height={height}
      points={chartPoints}
      hit="x"
      plot={{ left: padL, right: width - padR, top: padT, bottom: height - padB }}
      label={label}
      describedBy={describedBy}
    >
      {logAxis && (
        <text x={4} y={12} fontSize={11} className="fill-muted-foreground">
          {LOG_LABEL}
        </text>
      )}
      {yTicks.map((v, i) => (
        <g key={v}>
          <line
            x1={padL}
            y1={y(v)}
            x2={width - padR}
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
      {annotations.map((a, k) => (
        <g key={`note-${a.i}`}>
          <line
            x1={x(a.i)}
            y1={padTop + annotationRows[k] * 15 + 4}
            x2={x(a.i)}
            y2={height - padB}
            className="stroke-muted-foreground"
            strokeOpacity={0.7}
            strokeDasharray="2 3"
          />
          <text
            x={
              annotationText[k].anchor === 'start'
                ? x(a.i) - 3
                : annotationText[k].anchor === 'end'
                  ? x(a.i) + 3
                  : x(a.i)
            }
            y={padTop + annotationRows[k] * 15}
            fontSize={11}
            textAnchor={annotationText[k].anchor}
            className="fill-muted-foreground"
          >
            {a.label}
          </text>
        </g>
      ))}
      {refs.map((ref) => (
        <g key={`ref-${ref.value}`}>
          <line
            x1={padL}
            y1={y(ref.value)}
            x2={width - padR}
            y2={y(ref.value)}
            style={{ stroke: ref.color ? chartColor(ref.color, 0) : CHART_MARK }}
            strokeDasharray={ref.dash ?? '4 5'}
            strokeWidth={1.5}
          />
          {ref.label && (
            <text
              x={width - padR}
              y={refLabelY(ref.value)}
              fontSize={11}
              textAnchor="end"
              className="fill-muted-foreground stroke-background"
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
          .map((v, i) =>
            v === null
              ? ''
              : `${i === 0 || s.data[i - 1] === null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
          )
          .filter(Boolean)
          .join(' ');
        const color = colorOf(si);
        return (
          <g key={`${si}-${s.name}`}>
            <path
              d={d}
              fill="none"
              style={{ stroke: color }}
              strokeWidth={2.5}
              strokeDasharray={s.dash}
              strokeLinejoin="round"
            />
            {s.data.map((v, i) =>
              v === null ? null : (
                <Mark
                  key={i}
                  shape={multi ? SHAPES[si % SHAPES.length] : 'circle'}
                  x={x(i)}
                  y={y(v)}
                  size={3.2}
                  color={color}
                />
              )
            )}
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* dots                                                                */
/* ------------------------------------------------------------------ */

function DotPlot({ spec, width, label, describedBy }: ChartProps<DotsChartSpec>) {
  const series = spec.series;
  const narrow = width < NARROW;
  const padX = 6;
  const all = series.flatMap((s) => s.samples);
  const axis = horizontalAxis(all, spec.log, 0.05, narrow ? 3 : 6);
  const scale = (v: number) => padX + axis.frac(v) * (width - padX * 2);
  const medians = series.map((s) => s.median ?? median(s.samples));
  const fmt = chartFormat(spec, [...all, ...medians]);
  const tickLabels = fmt.ticks(axis.ticks, axis.log);
  const showMedian = spec.showMedian !== false;

  // Beeswarm rows: dots never overlap, and dense series get smaller dots and taller rows.
  const head = showMedian ? 36 : 24;
  const rows = series.map((s) =>
    beeswarmRow(s.samples.map(scale), narrow ? 18 : 22, narrow ? 4 : undefined)
  );
  const rowTop: number[] = [];
  const rowH: number[] = [];
  let acc = 0;
  for (const row of rows) {
    rowTop.push(acc);
    rowH.push(Math.max(50, head + row.half * 2 + 8));
    acc += rowH[rowH.length - 1];
  }
  const plotBottom = acc;
  const height = plotBottom + (axis.log ? 40 : 26);
  const swarmY = (si: number) => rowTop[si] + head + rows[si].half;

  const points: ChartPoint[] = series.flatMap((s, si) =>
    s.samples
      .map((v, j) => ({ v, j }))
      .sort((a, b) => a.v - b.v || a.j - b.j)
      .map(({ v, j }) => ({
        x: scale(v),
        y: swarmY(si) + rows[si].offsets[j],
        group: si,
        title: s.name,
        lines: [
          { value: fmt.exact(v) },
          ...(showMedian ? [{ name: 'median', value: fmt.exact(medians[si]) }] : []),
          { name: 'samples', value: String(s.samples.length) },
        ],
      }))
  );

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="xy"
      plot={{ left: padX, right: width - padX, top: 0, bottom: plotBottom }}
      label={label}
      describedBy={describedBy}
    >
      {axis.ticks.map((v, ti) => (
        <g key={v}>
          <line
            x1={scale(v)}
            y1={0}
            x2={scale(v)}
            y2={plotBottom}
            className="stroke-border"
            strokeOpacity={0.6}
          />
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
        <text
          x={width / 2}
          y={height - 4}
          fontSize={11}
          textAnchor="middle"
          className="fill-muted-foreground"
        >
          {LOG_LABEL}
        </text>
      )}
      {series.map((s, si) => {
        const cy = swarmY(si);
        const { r, offsets, half } = rows[si];
        const med = medians[si];
        const mx = scale(med);
        const color = chartColor(s.color, si);
        const medLabel = fmt.value(med);
        // Flip to the left of the marker when the label would leave the SVG.
        const flip = mx + 8 + medLabel.length * 7.2 > width;
        return (
          <g key={`${si}-${s.name}`}>
            <text x={padX} y={rowTop[si] + 15} fontSize={13} className="fill-foreground">
              {s.name}
              {spec.showCount && (
                <tspan dx={s.name ? 8 : 0} fontSize={11.5} className="fill-muted-foreground">
                  n = {s.samples.length.toLocaleString('en-US')}
                </tspan>
              )}
            </text>
            {s.samples.map((v, j) => (
              <circle
                key={j}
                cx={scale(v)}
                cy={cy + offsets[j]}
                r={r}
                style={{ fill: color, stroke: color }}
                fillOpacity={0.4}
                strokeWidth={r > 2.5 ? 1.25 : 0.75}
              />
            ))}
            {showMedian && (
              <>
                <line
                  x1={mx}
                  y1={rowTop[si] + 20}
                  x2={mx}
                  y2={cy + half + 3}
                  style={{ stroke: CHART_MARK }}
                  strokeWidth={2.5}
                />
                <text
                  x={flip ? mx - 8 : mx + 8}
                  y={rowTop[si] + 30}
                  fontSize={12}
                  style={{ fill: CHART_MARK }}
                  fontWeight={600}
                  textAnchor={flip ? 'end' : 'start'}
                  className="stroke-background"
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {medLabel}
                </text>
              </>
            )}
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* cdf                                                                 */
/* ------------------------------------------------------------------ */

function CdfChart({ spec, width, label, describedBy }: ChartProps<CdfChartSpec>) {
  const series = spec.series;
  const narrow = width < NARROW;
  const padL = 46;
  const padR = narrow ? 10 : 14;
  const padT = 12;
  const all = series.flatMap((s) => s.samples);
  const axis = horizontalAxis(all, spec.log, 0.04, narrow ? 3 : 6);
  const padB = axis.log ? 46 : 32;
  const height = (narrow ? 240 : 300) + (axis.log ? 14 : 0);
  const x = (v: number) => padL + axis.frac(v) * (width - padL - padR);
  const y = (pct: number) => padT + (1 - pct / 100) * (height - padT - padB);
  const fmt = chartFormat(spec, all);
  const tickLabels = fmt.ticks(axis.ticks, axis.log);
  const multi = series.length > 1;
  // Compared curves get distinct dashes unless the author set their own.
  const autoDash = multi && !series.some((s) => s.dash);
  const dashOf = (si: number) =>
    series[si].dash ?? (autoDash ? DASHES[si % DASHES.length] : undefined);

  const points: ChartPoint[] = series.flatMap((s, si) => {
    const sorted = [...s.samples].sort((a, b) => a - b);
    const n = sorted.length;
    // Each distinct value up to 100 samples, else the value at each percentile;
    // the readout is the true share at or below it, so ties report once.
    const idx =
      n <= 100
        ? sorted.map((_, k) => k)
        : Array.from({ length: 100 }, (_, i) =>
            Math.min(n - 1, Math.ceil(((i + 1) / 100) * n) - 1)
          );
    const stops = [...new Set(idx.map((k) => sorted[k]))].map((v) => {
      const hi = sorted.lastIndexOf(v);
      return { v, pct: ((hi + 1) / n) * 100 };
    });
    return stops.map(({ v, pct }) => {
      const share = Number(pct.toFixed(1));
      return {
        x: x(v),
        y: y(pct),
        group: si,
        title: s.name,
        lines: [
          { value: fmt.exact(v) },
          { value: `${share}% of ${n.toLocaleString('en-US')} at or below` },
        ],
        guide: 'xy' as const,
      };
    });
  });

  return (
    <ChartFrame
      width={width}
      height={height}
      points={points}
      hit="xy"
      plot={{ left: padL, right: width - padR, top: padT, bottom: height - padB }}
      label={label}
      describedBy={describedBy}
    >
      {[50, 95].map((pct) => (
        <g key={pct}>
          <line
            x1={padL}
            y1={y(pct)}
            x2={width - padR}
            y2={y(pct)}
            style={pct === 95 ? { stroke: CHART_MARK } : undefined}
            className={pct === 95 ? undefined : 'stroke-border'}
            strokeOpacity={pct === 95 ? 0.6 : 1}
            strokeDasharray="4 5"
          />
          <text
            x={padL - 6}
            y={y(pct) + 4}
            fontSize={11}
            textAnchor="end"
            style={pct === 95 ? { fill: CHART_MARK } : undefined}
            className={pct === 95 ? undefined : 'fill-muted-foreground'}
          >
            p{pct}
          </text>
        </g>
      ))}
      {[0, 100].map((pct) => (
        <text
          key={pct}
          x={padL - 6}
          y={y(pct) + 4}
          fontSize={11}
          textAnchor="end"
          className="fill-muted-foreground"
        >
          {pct === 0 ? 'min' : 'max'}
        </text>
      ))}
      {axis.ticks.map((v, ti) => (
        <g key={v}>
          <line
            x1={x(v)}
            y1={padT}
            x2={x(v)}
            y2={height - padB}
            className="stroke-border"
            strokeOpacity={0.6}
          />
          <text
            x={x(v)}
            y={height - padB + 24}
            fontSize={11}
            textAnchor={tickAnchor(x(v), width)}
            className="fill-muted-foreground"
          >
            {tickLabels[ti]}
          </text>
        </g>
      ))}
      {axis.log && (
        <text
          x={(padL + width - padR) / 2}
          y={height - 6}
          fontSize={11}
          textAnchor="middle"
          className="fill-muted-foreground"
        >
          {LOG_LABEL}
        </text>
      )}
      {series.map((s, si) => {
        // Empirical step CDF; the nearest-rank p95 sits on its vertical step at 95%.
        const d = empiricalCdf(s.samples)
          .map(([v, f], i) => `${i === 0 ? 'M' : 'L'}${x(v).toFixed(1)},${y(f * 100).toFixed(1)}`)
          .join(' ');
        const color = chartColor(s.color, si);
        return (
          <g key={`${si}-${s.name}`}>
            <path
              d={d}
              fill="none"
              style={{ stroke: color }}
              strokeWidth={2.2}
              strokeDasharray={dashOf(si)}
              strokeLinejoin="round"
            />
            <Mark
              shape={multi ? SHAPES[si % SHAPES.length] : 'circle'}
              x={x(percentile(s.samples, 95))}
              y={y(95)}
              size={3.6}
              color={color}
            />
          </g>
        );
      })}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------------ */
/* legend, data table, footer                                          */
/* ------------------------------------------------------------------ */

interface LegendItem {
  name: string;
  color: string;
  dash?: string;
  shape?: Shape;
  /** 'line' for series and refs, 'tick' for a vertical marker, 'swatch' for bars */
  kind: 'line' | 'tick' | 'swatch';
  /** Light fill, as the p50 to p95 range of an interval */
  faint?: boolean;
  /** Drawn in the muted text color instead of `color` */
  muted?: boolean;
}

function legendItems(spec: ChartSpec): LegendItem[] {
  const items: LegendItem[] = [];
  if (spec.type === 'bar') {
    const colors = [...barSeriesColors(spec)];
    if (colors.length >= 2) {
      colors.forEach(([name, color], i) =>
        items.push({ name, color, shape: SHAPES[i % SHAPES.length], kind: 'swatch' })
      );
    }
  } else if ((spec.type === 'line' || spec.type === 'cdf') && spec.series.length >= 2) {
    const autoDash = spec.type === 'cdf' && !spec.series.some((s) => s.dash);
    spec.series.forEach((s, i) =>
      items.push({
        name: s.name,
        color: chartColor(s.color, i),
        dash: s.dash ?? (autoDash ? DASHES[i % DASHES.length] : undefined),
        shape: SHAPES[i % SHAPES.length],
        kind: 'line',
      })
    );
  }
  if (spec.type === 'bar' || spec.type === 'line') {
    for (const ref of spec.refs ?? []) {
      if (ref.label)
        items.push({
          name: ref.label,
          color: ref.color ? chartColor(ref.color, 0) : CHART_MARK,
          dash: ref.dash ?? '4 5',
          kind: 'line',
        });
    }
  }
  if (spec.type === 'bar' && spec.tickLabel)
    items.push({ name: spec.tickLabel, color: CHART_MARK, kind: 'tick' });
  if (spec.type === 'dots' && spec.showMedian !== false)
    items.push({ name: 'median', color: CHART_MARK, kind: 'tick' });
  if (spec.type === 'interval') {
    const color = chartColor(undefined, 0);
    items.push({ name: 'p50', color: CHART_MARK, kind: 'tick' });
    items.push({ name: 'p50 to p95', color, kind: 'swatch', faint: true });
    if (spec.rows.some((r) => typeof r.p99 === 'number'))
      items.push({ name: 'p99', color, kind: 'tick' });
    const ends = [
      spec.rows.some((r) => typeof r.min === 'number') && 'min',
      spec.rows.some((r) => typeof r.max === 'number') && 'max',
    ].filter(Boolean);
    if (ends.length) items.push({ name: ends.join(' and '), color: '', kind: 'line', muted: true });
  }
  if (spec.type === 'stacked-bar' && spec.series.length >= 2) {
    spec.series.forEach((s, i) =>
      items.push({ name: s.name, color: chartColor(s.color, i), kind: 'swatch' })
    );
  }
  if (spec.type === 'facets') {
    const colors = [...facetColors(spec)];
    const shapes = spec.chart === 'bar' && spec.log === true;
    if (colors.length >= 2) {
      colors.forEach(([name, color], i) =>
        items.push({
          name,
          color,
          kind: 'swatch',
          shape: shapes ? SHAPES[i % SHAPES.length] : undefined,
        })
      );
    }
    if (spec.chart === 'dots') items.push({ name: 'median', color: CHART_MARK, kind: 'tick' });
  }
  if (spec.type === 'slope' && spec.summaryStatistic) {
    items.push({ name: spec.summaryStatistic, color: CHART_MARK, kind: 'line' });
  }
  return items;
}

function Legend({ spec }: { spec: ChartSpec }) {
  const items = legendItems(spec);
  if (items.length === 0) return null;
  return (
    <ul
      className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground"
      aria-label="Legend"
    >
      {items.map((item) => (
        <li key={`${item.kind}-${item.name}`} className="inline-flex items-center gap-1.5">
          <svg
            width={item.kind === 'line' ? 22 : 12}
            height={12}
            aria-hidden="true"
            className="shrink-0"
          >
            {item.kind === 'line' && (
              <line
                x1={0}
                y1={6}
                x2={22}
                y2={6}
                style={item.muted ? undefined : { stroke: item.color }}
                className={item.muted ? 'stroke-muted-foreground' : undefined}
                strokeWidth={2}
                strokeDasharray={item.dash}
              />
            )}
            {item.kind === 'tick' && (
              <line x1={6} y1={0} x2={6} y2={12} style={{ stroke: item.color }} strokeWidth={2.5} />
            )}
            {item.shape && (
              <Mark
                shape={item.shape}
                x={item.kind === 'line' ? 11 : 6}
                y={6}
                size={item.kind === 'line' ? 3.2 : 4.2}
                color={item.color}
              />
            )}
            {item.kind === 'swatch' && !item.shape && (
              <rect
                x={1}
                y={1}
                width={10}
                height={10}
                rx={2}
                style={{ fill: item.color, stroke: item.color }}
                fillOpacity={item.faint ? 0.3 : 1}
              />
            )}
          </svg>
          {item.name}
        </li>
      ))}
    </ul>
  );
}

function DataTable({ spec, id }: { spec: ChartSpec; id: string }) {
  const table = useMemo(() => chartTable(spec), [spec]);
  return (
    <div id={id} className="mt-3">
      <div
        className="overflow-x-auto rounded-md border border-border"
        role="region"
        aria-label={`${spec.title ?? 'Chart'} data`}
        tabIndex={0}
      >
        <table className="w-full border-collapse text-xs tabular-nums">
          <caption className="sr-only">{spec.title ?? 'Chart data'}</caption>
          <thead className="bg-muted/50">
            <tr>
              {table.columns.map((c) => (
                <th
                  key={c.label}
                  scope="col"
                  className={`whitespace-nowrap border-b border-border px-3 py-2 font-semibold ${c.numeric ? 'text-right' : 'text-left'}`}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, ri) => (
              <tr key={ri} className="border-b border-border/60 last:border-0">
                {row.map((cell, ci) =>
                  ci === 0 ? (
                    <th key={ci} scope="row" className="px-3 py-1.5 text-left font-normal">
                      {cell}
                    </th>
                  ) : (
                    <td
                      key={ci}
                      className={`px-3 py-1.5 ${table.columns[ci].numeric ? 'whitespace-nowrap text-right' : 'min-w-[12rem] text-left'}`}
                    >
                      {cell}
                    </td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.notes.map((n) => (
        <p key={n} className="mt-2 text-xs text-muted-foreground">
          {n}
        </p>
      ))}
    </div>
  );
}

const FOOTER_LINK =
  'inline-flex min-h-8 items-center rounded-sm px-1 underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function ChartFooter({ spec, sourceRel }: { spec: ChartSpec; sourceRel?: string }) {
  const [showData, setShowData] = useState(false);
  const [showMethod, setShowMethod] = useState(false);
  const dataId = useId();
  const methodId = useId();
  const source = chartSource(spec);

  const download = () => {
    const blob = new Blob([chartCsv(spec)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = csvFileName(spec);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const links: React.ReactNode[] = [
    <button
      key="data"
      type="button"
      className={FOOTER_LINK}
      aria-expanded={showData}
      aria-controls={dataId}
      onClick={() => setShowData((v) => !v)}
    >
      {showData ? 'Hide data' : 'View data'}
    </button>,
    <button key="csv" type="button" className={FOOTER_LINK} onClick={download}>
      Download CSV
    </button>,
  ];
  if (spec.method) {
    links.push(
      <button
        key="method"
        type="button"
        className={FOOTER_LINK}
        aria-expanded={showMethod}
        aria-controls={methodId}
        onClick={() => setShowMethod((v) => !v)}
      >
        Method
      </button>
    );
  }
  if (source) {
    links.push(
      <a
        key="source"
        href={source.url}
        target="_blank"
        rel={sourceRel ?? 'noopener noreferrer'}
        className={FOOTER_LINK}
        title={source.label}
        aria-label={`Source: ${source.label}`}
      >
        Source
      </a>
    );
  }

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
        {links.map((link, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span aria-hidden="true">·</span>}
            {link}
          </React.Fragment>
        ))}
      </div>
      {showMethod && spec.method && (
        <p id={methodId} className="mt-1 text-xs text-muted-foreground">
          {spec.method}
        </p>
      )}
      {showData && <DataTable spec={spec} id={dataId} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* figure                                                              */
/* ------------------------------------------------------------------ */

const KIND_LABEL: Record<ChartSpec['type'], string> = {
  bar: 'Bar chart',
  line: 'Line chart',
  dots: 'Dot plot',
  cdf: 'Cumulative distribution chart',
  interval: 'Percentile interval chart',
  slope: 'Slope chart',
  'stacked-bar': 'Stacked bar chart',
  facets: 'Small multiples',
};

export function PostChart({
  spec,
  footer = true,
  initialWidth = 720,
  sourceRel,
}: {
  spec: ChartSpec;
  /** View data, CSV, Method and Source links; off where the page shows the tables itself */
  footer?: boolean;
  /** rel of the Source link; the markdown renderer's choice for sponsored and referral links */
  sourceRel?: string;
  /** Width before the container is measured (server render, tests) */
  initialWidth?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useContainerWidth(ref, initialWidth);
  const summaryId = useId();
  const summary = useMemo(() => chartSummary(spec), [spec]);
  const props = { width, label: spec.title ?? KIND_LABEL[spec.type], describedBy: summaryId };

  return (
    <figure className="my-8 rounded-lg border border-border/60 bg-muted/20 p-4 sm:p-5">
      {spec.title && (
        <figcaption className="mb-4 text-sm font-semibold text-foreground">{spec.title}</figcaption>
      )}
      <p id={summaryId} className="sr-only">
        {summary}
      </p>
      <div ref={ref} className="tabular-nums">
        {spec.type === 'bar' &&
          (spec.grouped ? (
            <GroupedBarChart spec={spec} {...props} />
          ) : (
            <BarChart spec={spec} {...props} />
          ))}
        {spec.type === 'interval' && <IntervalChart spec={spec} {...props} />}
        {spec.type === 'slope' && <SlopeChart spec={spec} {...props} />}
        {spec.type === 'stacked-bar' && <StackedBarChart spec={spec} {...props} />}
        {spec.type === 'facets' && <FacetsChart spec={spec} {...props} />}
        {spec.type === 'line' && <LineChart spec={spec} {...props} />}
        {spec.type === 'dots' && <DotPlot spec={spec} {...props} />}
        {spec.type === 'cdf' && <CdfChart spec={spec} {...props} />}
      </div>
      <Legend spec={spec} />
      {spec.caption && <p className="mt-3 text-xs text-muted-foreground">{spec.caption}</p>}
      {footer && <ChartFooter spec={spec} sourceRel={sourceRel} />}
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Hydration: mounts PostChart into .post-chart placeholders emitted   */
/* by the markdown renderer, replacing their static data table.        */
/* ------------------------------------------------------------------ */

export function ChartBlockWrapper({ children }: { children: React.ReactNode }) {
  useHydrateBlocks('.post-chart[data-chart]', (node) => {
    const spec = parseChartSpec(node.dataset.chart ?? '');
    const rel = node.querySelector('.post-chart-static a[rel]')?.getAttribute('rel') ?? undefined;
    return spec ? <PostChart spec={spec} sourceRel={rel} /> : null;
  });
  return <>{children}</>;
}
