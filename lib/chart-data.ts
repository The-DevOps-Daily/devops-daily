/**
 * The data behind a chart spec as a table, a CSV file, a one-paragraph
 * summary and static HTML. The table and summary use the exact values as
 * authored; the CSV holds raw numbers (every sample for dots and cdf).
 */
import {
  type ChartSpec,
  type DotSeries,
  type IntervalRow,
  type StackedBarChartSpec,
  annotationIndex,
  chartFormat,
  chartSource,
  decimalsOf,
  formatShare,
  mean,
  median,
  percentile,
  shareOf,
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

export function sampleStats(spec: {
  series: Array<Pick<DotSeries, 'name' | 'samples' | 'median'>>;
}): SampleStats[] {
  return spec.series.map((s) => ({
    name: s.name ?? '',
    n: s.samples.length,
    min: Math.min(...s.samples),
    max: Math.max(...s.samples),
    median: typeof s.median === 'number' ? s.median : median(s.samples),
    p90: percentile(s.samples, 90),
    p95: percentile(s.samples, 95),
    p99: percentile(s.samples, 99),
  }));
}

/** Sample lists longer than this stay out of the table; the CSV has them all. */
const MAX_LISTED_SAMPLES = 30;

export const INTERVAL_KEYS = ['min', 'p50', 'p95', 'p99', 'max'] as const;

/** The percentile keys any interval row has, in order. */
export function intervalKeys(rows: IntervalRow[]) {
  return INTERVAL_KEYS.filter((k) => rows.some((r) => typeof r[k] === 'number'));
}

/** a + b or a - b without float noise: rounded to the decimals of the inputs. */
export function exactSum(values: number[], sign: 1 | -1 = 1): number {
  const d = Math.max(0, ...values.map((v) => decimalsOf(v, 10)));
  const sum = values.reduce((acc, v, i) => acc + (i === 0 ? v : sign * v), 0);
  return Number(sum.toFixed(d));
}

/** Totals per x of a stacked bar, from its segments. */
export function stackTotals(spec: StackedBarChartSpec): number[] {
  return spec.x.map((_, i) => exactSum(spec.series.map((s) => Math.max(0, s.data[i] ?? 0))));
}

/** Last value minus first, without float noise. */
export function pairChange(data: number[]): number {
  return exactSum([data[data.length - 1], data[0]], -1);
}

/** The summary line of a slope chart at each x: mean or median of the series. */
export function slopeSummary(
  spec: { series: Array<{ data: number[] }>; x: unknown[] },
  stat: 'mean' | 'median'
): number[] {
  return spec.x.map((_, i) => {
    const col = spec.series.map((s) => s.data[i]);
    return stat === 'mean' ? mean(col) : median(col);
  });
}

function allValues(spec: ChartSpec): number[] {
  switch (spec.type) {
    case 'bar':
      return spec.rows.flatMap((r) => (r.tick != null ? [r.value, r.tick] : [r.value]));
    case 'line':
      return spec.series.flatMap((s) => s.data.filter((v): v is number => v !== null));
    case 'interval':
      return spec.rows.flatMap((r) =>
        INTERVAL_KEYS.flatMap((k) => (typeof r[k] === 'number' ? [r[k] as number] : []))
      );
    case 'slope':
    case 'stacked-bar':
      return spec.series.flatMap((s) => s.data);
    case 'facets':
      return spec.panels.flatMap((p) =>
        spec.chart === 'bar'
          ? (p.rows ?? []).map((r) => r.value)
          : (p.series ?? []).flatMap((s) => s.samples)
      );
    default:
      return spec.series.flatMap((s) => s.samples);
  }
}

function exactFormatter(spec: ChartSpec) {
  return chartFormat(spec, allValues(spec)).exact;
}

function refNotes(spec: ChartSpec, exact: (v: number) => string): string[] {
  if (spec.type !== 'bar' && spec.type !== 'line') return [];
  const refs = (spec.refs ?? []).map((r) => `${r.label ?? 'Reference'}: ${exact(r.value)}`);
  if (spec.type !== 'line') return refs;
  const notes = (spec.annotations ?? [])
    .filter((a) => annotationIndex(spec, a.x) >= 0)
    .map((a) => `At ${String(a.x)}: ${a.label}`);
  return [...refs, ...notes];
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
      columns: [text(spec.x ? 'X' : 'Point'), ...spec.series.map((s) => num(s.name ?? ''))],
      rows: x.map((label, i) => [
        label,
        ...spec.series.map((s) => (s.data[i] == null ? '' : exact(s.data[i] as number))),
      ]),
      notes,
    };
  }

  if (spec.type === 'interval') {
    const keys = intervalKeys(spec.rows);
    return {
      columns: [
        text('Label'),
        num('n'),
        ...keys.map((k) => num(k === 'min' ? 'Min' : k === 'max' ? 'Max' : k)),
      ],
      rows: spec.rows.map((r) => [
        r.label,
        typeof r.n === 'number' ? r.n.toLocaleString('en-US') : '',
        ...keys.map((k) => (typeof r[k] === 'number' ? exact(r[k] as number) : '')),
      ]),
      notes,
    };
  }

  if (spec.type === 'slope') {
    const change = (data: number[]) => {
      const d = pairChange(data);
      const pct =
        data[0] !== 0
          ? ` (${d > 0 ? '+' : ''}${formatShare((d / Math.abs(data[0])) * 100)})`
          : '';
      return `${d > 0 ? '+' : ''}${exact(d)}${pct}`;
    };
    const rows = spec.series.map((s) => [s.name, ...s.data.map(exact), change(s.data)]);
    if (spec.summaryStatistic) {
      const stat = slopeSummary(spec, spec.summaryStatistic).map((v) => Number(v.toPrecision(12)));
      const label = spec.summaryStatistic === 'mean' ? 'Mean' : 'Median';
      rows.push([label, ...stat.map(exact), change(stat)]);
    }
    return {
      columns: [text('Series'), ...spec.x.map((x) => num(String(x))), num('Change')],
      rows,
      notes,
    };
  }

  if (spec.type === 'stacked-bar') {
    const totals = stackTotals(spec);
    return {
      columns: [text('Label'), ...spec.series.map((s) => num(s.name)), num('Total')],
      rows: spec.x.map((x, i) => [
        String(x),
        ...spec.series.map(
          (s) => `${exact(s.data[i])} (${formatShare(shareOf(s.data[i], totals[i]))})`
        ),
        exact(totals[i]),
      ]),
      notes,
    };
  }

  if (spec.type === 'facets') {
    if (spec.chart === 'bar') {
      return {
        columns: [text('Panel'), text('Label'), num('Value')],
        rows: spec.panels.flatMap((p) =>
          (p.rows ?? []).map((r) => [p.title, r.label, exact(r.value)])
        ),
        notes,
      };
    }
    return {
      columns: [
        text('Panel'),
        text('Series'),
        num('Samples'),
        num('Min'),
        num('Median'),
        num('p95'),
        num('Max'),
      ],
      rows: spec.panels.flatMap((p) =>
        sampleStats({ series: p.series ?? [] }).map((s) => [
          p.title,
          s.name,
          String(s.n),
          exact(s.min),
          exact(s.median),
          exact(s.p95),
          exact(s.max),
        ])
      ),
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

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // A text cell that starts like a formula opens as one in a spreadsheet.
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV of the raw numbers, one row per bar, point or sample. */
export function chartCsv(spec: ChartSpec): string {
  const unit = typeof spec.unit === 'string' && spec.unit.trim() ? spec.unit.trim() : '';
  const withUnit = (cells: unknown[], value = unit) => (unit ? [...cells, value] : cells);
  let header: string[];
  let rows: unknown[][];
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
  } else if (spec.type === 'line' || spec.type === 'slope') {
    header = ['x', 'series', 'value'];
    rows = spec.series.flatMap((s) => s.data.map((v, i) => [spec.x?.[i] ?? i + 1, s.name, v]));
  } else if (spec.type === 'interval') {
    const keys = intervalKeys(spec.rows);
    header = ['label', 'n', ...keys];
    rows = spec.rows.map((r) => [r.label, r.n, ...keys.map((k) => r[k])]);
  } else if (spec.type === 'stacked-bar') {
    const totals = stackTotals(spec);
    header = ['x', 'series', 'value', 'percent_of_total'];
    rows = spec.x.flatMap((x, i) =>
      spec.series.map((s) => [
        x,
        s.name,
        s.data[i],
        Number(shareOf(s.data[i], totals[i]).toFixed(2)),
      ])
    );
  } else if (spec.type === 'facets') {
    if (spec.chart === 'bar') {
      header = ['panel', 'label', 'value'];
      rows = spec.panels.flatMap((p) => (p.rows ?? []).map((r) => [p.title, r.label, r.value]));
    } else {
      header = ['panel', 'series', 'sample', 'value'];
      rows = spec.panels.flatMap((p) =>
        (p.series ?? []).flatMap((s) => s.samples.map((v, i) => [p.title, s.name, i + 1, v]))
      );
    }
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
  interval: 'Percentile intervals',
  slope: 'Slope chart',
  'stacked-bar': 'Stacked bar chart',
  facets: 'Small multiples',
};

/** The author's `summary`, or one generated from the data. */
export function chartSummary(spec: ChartSpec): string {
  if (typeof spec.summary === 'string' && spec.summary.trim()) return spec.summary.trim();
  const exact = exactFormatter(spec);
  const parts: string[] = [];
  const kind =
    spec.type === 'bar' && spec.grouped
      ? 'Grouped bar chart'
      : spec.type === 'stacked-bar' && spec.normalized
        ? '100% stacked bar chart'
        : KIND[spec.type];
  if (spec.type === 'interval') {
    for (const r of spec.rows) {
      const stats = intervalKeys([r]).map((k) => `${k} ${exact(r[k] as number)}`);
      parts.push(
        `${r.label}: ${typeof r.n === 'number' ? `${r.n.toLocaleString('en-US')} samples, ` : ''}${stats.join(', ')}.`
      );
    }
  } else if (spec.type === 'slope') {
    const last = spec.x.length - 1;
    const down = spec.series.filter((s) => s.data[last] < s.data[0]).length;
    const up = spec.series.filter((s) => s.data[last] > s.data[0]).length;
    parts.push(
      `${spec.series.length} pairs from ${spec.x[0]} to ${spec.x[last]}: ${down} went down, ${up} went up.`
    );
    if (spec.summaryStatistic) {
      const stat = slopeSummary(spec, spec.summaryStatistic);
      parts.push(
        `${spec.summaryStatistic === 'mean' ? 'Mean' : 'Median'} ${exact(Number(stat[0].toPrecision(12)))} to ${exact(Number(stat[last].toPrecision(12)))}.`
      );
    }
  } else if (spec.type === 'stacked-bar') {
    const totals = stackTotals(spec);
    spec.x.forEach((x, i) => {
      const segs = spec.series.map(
        (s) => `${s.name} ${exact(s.data[i])} (${formatShare(shareOf(s.data[i], totals[i]))})`
      );
      parts.push(`${x}: total ${exact(totals[i])}; ${segs.join(', ')}.`);
    });
  } else if (spec.type === 'facets') {
    parts.push(`${spec.panels.length} panels${spec.sharedScale === false ? '' : ' on one scale'}.`);
    for (const p of spec.panels) {
      if (spec.chart === 'bar') {
        parts.push(
          `${p.title}: ${(p.rows ?? []).map((r) => `${r.label} ${exact(r.value)}`).join(', ')}.`
        );
      } else {
        parts.push(
          `${p.title}: ${sampleStats({ series: p.series ?? [] })
            .map((s) => `${s.name} median ${exact(s.median)}`)
            .join(', ')}.`
        );
      }
    }
  } else if (spec.type === 'bar') {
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
        `${s.name ?? 'Series'}: ${exact(s.data[first] as number)} at ${xAt(first)} to ${exact(s.data[last] as number)} at ${xAt(last)}, peak ${exact(s.data[peak] as number)} at ${xAt(peak)}.`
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
  return `${kind}${'log' in spec && spec.log ? ', log scale' : ''}. ${parts.join(' ')}`;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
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
  const source = chartSource(spec);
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
    source ? `<p>Source: <a href="${e(source.url)}">${e(source.label)}</a></p>` : '',
    '</figure>',
  ];
  return out.filter(Boolean).join('');
}
