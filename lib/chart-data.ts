/**
 * The data behind a chart spec as a table, a CSV file, a one-paragraph
 * summary and static HTML. The table and summary use the exact values as
 * authored; the CSV holds raw numbers (every sample for dots and cdf).
 */
import {
  type ChartSpec,
  type DotsChartSpec,
  type CdfChartSpec,
  chartFormat,
  isHttpUrl,
  median,
  percentile,
} from './post-charts';

export interface ChartTable {
  columns: Array<{ label: string; numeric: boolean }>;
  /** The first cell of each row labels it (a bar, an x value or a series). */
  rows: string[][];
  /** Reference lines, as "label: value". */
  notes: string[];
}

export interface SampleStats {
  name: string;
  n: number;
  min: number;
  max: number;
  median: number;
  p90: number;
  p95: number;
  p99: number;
}

export function sampleStats(spec: DotsChartSpec | CdfChartSpec): SampleStats[] {
  return spec.series.map((s) => ({
    name: s.name,
    n: s.samples.length,
    min: Math.min(...s.samples),
    max: Math.max(...s.samples),
    median: 'median' in s && typeof s.median === 'number' ? s.median : median(s.samples),
    p90: percentile(s.samples, 90),
    p95: percentile(s.samples, 95),
    p99: percentile(s.samples, 99),
  }));
}

/** Sample lists longer than this stay out of the table; the CSV has them all. */
const MAX_LISTED_SAMPLES = 30;

function allValues(spec: ChartSpec): number[] {
  if (spec.type === 'bar')
    return spec.rows.flatMap((r) => (r.tick != null ? [r.value, r.tick] : [r.value]));
  if (spec.type === 'line')
    return spec.series.flatMap((s) => s.data.filter((v): v is number => v !== null));
  return spec.series.flatMap((s) => s.samples);
}

function exactFormatter(spec: ChartSpec) {
  return chartFormat(spec, allValues(spec)).exact;
}

function refNotes(spec: ChartSpec, exact: (v: number) => string): string[] {
  if (spec.type !== 'bar' && spec.type !== 'line') return [];
  return (spec.refs ?? []).map((r) => `${r.label ?? 'Reference'}: ${exact(r.value)}`);
}

export function chartTable(spec: ChartSpec): ChartTable {
  const exact = exactFormatter(spec);
  const notes = refNotes(spec, exact);
  const num = (label: string) => ({ label, numeric: true });
  const text = (label: string) => ({ label, numeric: false });

  if (spec.type === 'bar') {
    const hasSeries = spec.rows.some((r) => r.series);
    const hasTick = spec.rows.some((r) => r.tick != null);
    return {
      columns: [
        text('Label'),
        ...(hasSeries ? [text('Series')] : []),
        num('Value'),
        ...(hasTick ? [num(spec.tickLabel ?? 'Tick')] : []),
      ],
      rows: spec.rows.map((r) => [
        r.label,
        ...(hasSeries ? [r.series ?? ''] : []),
        exact(r.value),
        ...(hasTick ? [r.tick != null ? exact(r.tick) : ''] : []),
      ]),
      notes,
    };
  }

  if (spec.type === 'line') {
    const points = Math.max(...spec.series.map((s) => s.data.length));
    const x = Array.from({ length: points }, (_, i) => String(spec.x?.[i] ?? i + 1));
    return {
      columns: [text(spec.x ? 'X' : 'Point'), ...spec.series.map((s) => num(s.name))],
      rows: x.map((label, i) => [
        label,
        ...spec.series.map((s) => (s.data[i] == null ? '' : exact(s.data[i] as number))),
      ]),
      notes,
    };
  }

  const stats = sampleStats(spec);
  const listSamples =
    spec.type === 'dots' && Math.max(...stats.map((s) => s.n)) <= MAX_LISTED_SAMPLES;
  const pcts = spec.type === 'cdf' ? (['p90', 'p95', 'p99'] as const) : (['p95'] as const);
  return {
    columns: [
      text('Series'),
      num('Samples'),
      num('Min'),
      num('Median'),
      ...pcts.map((p) => num(p)),
      num('Max'),
      ...(listSamples ? [text('Values')] : []),
    ],
    rows: stats.map((s, i) => [
      s.name,
      String(s.n),
      exact(s.min),
      exact(s.median),
      ...pcts.map((p) => exact(s[p])),
      exact(s.max),
      ...(listSamples ? [spec.series[i].samples.map(exact).join(', ')] : []),
    ]),
    notes,
  };
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // A text cell that starts like a formula opens as one in a spreadsheet.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV of the raw numbers, one row per bar, point or sample. */
export function chartCsv(spec: ChartSpec): string {
  const unit = typeof spec.unit === 'string' && spec.unit.trim() ? spec.unit.trim() : '';
  const withUnit = (cells: Array<string | number | null | undefined>, value = unit) =>
    unit ? [...cells, value] : cells;
  let header: string[];
  let rows: Array<Array<string | number | null | undefined>>;
  if (spec.type === 'bar') {
    const hasSeries = spec.rows.some((r) => r.series);
    const hasTick = spec.rows.some((r) => r.tick != null);
    header = [
      'label',
      ...(hasSeries ? ['series'] : []),
      'value',
      ...(hasTick ? [spec.tickLabel ?? 'tick'] : []),
    ];
    rows = spec.rows.map((r) => [
      r.label,
      ...(hasSeries ? [r.series ?? ''] : []),
      r.value,
      ...(hasTick ? [r.tick] : []),
    ]);
  } else if (spec.type === 'line') {
    header = ['x', 'series', 'value'];
    rows = spec.series.flatMap((s) => s.data.map((v, i) => [spec.x?.[i] ?? i + 1, s.name, v]));
  } else {
    header = ['series', 'sample', 'value'];
    rows = spec.series.flatMap((s) => s.samples.map((v, i) => [s.name, i + 1, v]));
  }
  const lines = [
    withUnit(header, 'unit').map(csvCell).join(','),
    ...rows.map((r) => withUnit(r).map(csvCell).join(',')),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

export function csvFileName(spec: ChartSpec): string {
  const slug = (spec.title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return `${slug || 'chart-data'}.csv`;
}

const KIND: Record<ChartSpec['type'], string> = {
  bar: 'Bar chart',
  line: 'Line chart',
  dots: 'Dot plot',
  cdf: 'Cumulative distribution',
};

/** The author's `summary`, or one generated from the data. */
export function chartSummary(spec: ChartSpec): string {
  if (typeof spec.summary === 'string' && spec.summary.trim()) return spec.summary.trim();
  const exact = exactFormatter(spec);
  const parts: string[] = [];
  if (spec.type === 'bar') {
    if (spec.rows.length === 1) {
      parts.push(`${spec.rows[0].label}: ${exact(spec.rows[0].value)}.`);
    } else {
      const sorted = [...spec.rows].sort((a, b) => b.value - a.value);
      const hi = sorted[0];
      const lo = sorted[sorted.length - 1];
      parts.push(
        `${spec.rows.length} bars.`,
        `Highest: ${hi.label}, ${exact(hi.value)}.`,
        `Lowest: ${lo.label}, ${exact(lo.value)}.`
      );
    }
  } else if (spec.type === 'line') {
    const points = Math.max(...spec.series.map((s) => s.data.length));
    const xAt = (i: number) => String(spec.x?.[i] ?? i + 1);
    parts.push(
      `${spec.series.length} series over ${points} points, ${xAt(0)} to ${xAt(points - 1)}.`
    );
    for (const s of spec.series) {
      const idx = s.data.flatMap((v, i) => (v === null ? [] : [i]));
      if (idx.length === 0) continue;
      const first = idx[0];
      const last = idx[idx.length - 1];
      const peak = idx.reduce(
        (best, i) => ((s.data[i] as number) > (s.data[best] as number) ? i : best),
        first
      );
      parts.push(
        `${s.name}: ${exact(s.data[first] as number)} at ${xAt(first)} to ${exact(s.data[last] as number)} at ${xAt(last)}, peak ${exact(s.data[peak] as number)} at ${xAt(peak)}.`
      );
    }
  } else {
    for (const s of sampleStats(spec)) {
      parts.push(
        spec.type === 'dots'
          ? `${s.name}: ${s.n} ${s.n === 1 ? 'sample' : 'samples'} from ${exact(s.min)} to ${exact(s.max)}, median ${exact(s.median)}.`
          : `${s.name}: ${s.n} ${s.n === 1 ? 'sample' : 'samples'}, median ${exact(s.median)}, p95 ${exact(s.p95)}, max ${exact(s.max)}.`
      );
    }
  }
  return `${KIND[spec.type]}${'log' in spec && spec.log ? ', log scale' : ''}. ${parts.join(' ')}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build-time HTML inside a chart placeholder: the summary, the data table,
 * caption, method and source. Readable without JavaScript; the chart replaces
 * it when it mounts.
 */
export function chartStaticHtml(spec: ChartSpec): string {
  const table = chartTable(spec);
  const e = escapeHtml;
  const head = table.columns
    .map((c) => `<th scope="col"${c.numeric ? ' class="num"' : ''}>${e(c.label)}</th>`)
    .join('');
  const body = table.rows
    .map(
      (row) =>
        `<tr>${row
          .map((cell, i) =>
            i === 0
              ? `<th scope="row">${e(cell)}</th>`
              : `<td${table.columns[i].numeric ? ' class="num"' : ''}>${e(cell)}</td>`
          )
          .join('')}</tr>`
    )
    .join('');
  const out = [
    '<figure class="post-chart-static">',
    `<p>${e(chartSummary(spec))}</p>`,
    `<div class="post-chart-static-scroll"><table>${spec.title ? `<caption>${e(spec.title)}</caption>` : ''}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`,
    ...table.notes.map((n) => `<p>${e(n)}</p>`),
    spec.caption ? `<p>${e(spec.caption)}</p>` : '',
    spec.method ? `<p>Method: ${e(spec.method)}</p>` : '',
    spec.source && isHttpUrl(spec.source.url)
      ? `<p>Source: <a href="${e(spec.source.url.trim())}">${e(spec.source.label)}</a></p>`
      : '',
    '</figure>',
  ];
  return out.filter(Boolean).join('');
}
