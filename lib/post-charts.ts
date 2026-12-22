/**
 * Spec for charts embedded in post markdown via ```chart fences.
 * The fence body is JSON. `parseChartSpec` rejects only specs the renderer
 * cannot draw (they fall back to a code block); `chartIssues` also reports the
 * semantic mistakes that `pnpm validate:blocks` fails CI on.
 */

export type ChartType = 'bar' | 'line' | 'dots' | 'cdf';
export const CHART_TYPES: ChartType[] = ['bar', 'line', 'dots', 'cdf'];

export const TIME_UNITS = ['us', 'ms', 's', 'min', 'h'] as const;
export type TimeUnit = (typeof TIME_UNITS)[number];

export interface BarRow {
  label: string;
  value: number;
  /** Optional secondary marker (e.g. p95) rendered as a tick */
  tick?: number;
  /** Series name used for color + legend grouping */
  series?: string;
}

/** Color override for a bar series, matched by name. */
export interface BarSeriesStyle {
  name: string;
  color?: string;
}

export interface LineSeries {
  name: string;
  /** One value per x label; null where the series has no value (e.g. a line that stops early) */
  data: Array<number | null>;
  /** Dash pattern to distinguish same-colored paths, e.g. "6 5" */
  dash?: string;
  color?: string;
}

/** A labeled reference line (SLO threshold, capacity limit, incident marker). */
export interface ChartRef {
  value: number;
  label?: string;
  color?: string;
  /** Dash pattern; defaults to "4 5" */
  dash?: string;
}

export interface DotSeries {
  name: string;
  samples: number[];
  /** Optional median override; computed from samples when omitted */
  median?: number;
  color?: string;
}

export interface CdfSeries {
  name: string;
  samples: number[];
  dash?: string;
  color?: string;
}

export interface ChartFormatOptions {
  /** '$' or 'USD' (prefix), '%', a time unit (us, ms, s, min, h) or a free-form suffix */
  unit?: string;
  /** Fixed decimal places for displayed values; chosen from the data when omitted */
  precision?: number;
  /** Time units only: 'auto' (default) or the unit to show values in */
  displayUnit?: 'auto' | TimeUnit;
}

export interface ChartSource {
  label: string;
  url: string;
}

interface ChartBase extends ChartFormatOptions {
  title?: string;
  caption?: string;
  /** Screen-reader summary; generated from the data when omitted */
  summary?: string;
  /** How the numbers were measured, shown behind the Method link */
  method?: string;
  source?: ChartSource;
}

export interface BarChartSpec extends ChartBase {
  type: 'bar';
  rows: BarRow[];
  /** Legend label for the tick marker, e.g. "p95" */
  tickLabel?: string;
  /** Vertical reference lines on the value axis (e.g. a budget) */
  refs?: ChartRef[];
  series?: BarSeriesStyle[];
}

export interface LineChartSpec extends ChartBase {
  type: 'line';
  x?: Array<string | number>;
  series: LineSeries[];
  /** log10 y-axis; every value must be above 0 */
  log?: boolean;
  /** Horizontal reference lines on the value axis (e.g. an SLO) */
  refs?: ChartRef[];
}

export interface DotsChartSpec extends ChartBase {
  type: 'dots';
  series: DotSeries[];
  log?: boolean;
}

export interface CdfChartSpec extends ChartBase {
  type: 'cdf';
  series: CdfSeries[];
  log?: boolean;
}

export type ChartSpec = BarChartSpec | LineChartSpec | DotsChartSpec | CdfChartSpec;

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export interface BlockIssue {
  /** Property path inside the block, e.g. "series[0].data" ("" for the root) */
  path: string;
  message: string;
  /** The renderer cannot draw the block; it falls back to a code block. */
  fatal?: boolean;
}

type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
/** Finite and small enough that axis spans and padding stay finite. */
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e15;

export function joinPath(base: string, key: string | number): string {
  if (typeof key === 'number') return `${base}[${key}]`;
  return base ? `${base}.${key}` : key;
}

export class IssueList {
  readonly items: BlockIssue[] = [];
  error(path: string, message: string) {
    this.items.push({ path, message });
  }
  fatal(path: string, message: string) {
    this.items.push({ path, message, fatal: true });
  }
  known(o: Obj, allowed: readonly string[], path: string) {
    for (const key of Object.keys(o)) {
      if (!allowed.includes(key)) {
        this.error(joinPath(path, key), `unknown field "${key}"; allowed: ${allowed.join(', ')}`);
      }
    }
  }
  /** A present non-string is fatal: the renderer would put it into SVG text. A missing required one is not. */
  string(o: Obj, key: string, path: string, required = false) {
    const v = o[key];
    if (v === undefined && !required) return;
    if (v !== undefined && typeof v !== 'string') this.fatal(joinPath(path, key), 'must be a string');
    else if (typeof v !== 'string' || (required && v.trim() === '')) {
      this.error(joinPath(path, key), 'must be a non-empty string');
    }
  }
}

const COLOR_RE = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|[a-z]+|(rgb|rgba|hsl|hsla)\([^()]*\))$/i;
const DASH_RE = /^\d+(\.\d+)?([ ,]+\d+(\.\d+)?)*$/;

function checkStyle(o: Obj, path: string, list: IssueList) {
  if (o.color !== undefined && !(typeof o.color === 'string' && COLOR_RE.test(o.color.trim()))) {
    list.error(joinPath(path, 'color'), 'must be a CSS color such as "#10b981"');
  }
  if (o.dash !== undefined && !(typeof o.dash === 'string' && DASH_RE.test(o.dash.trim()))) {
    list.error(joinPath(path, 'dash'), 'must be a dash pattern such as "6 5"');
  }
}

/** Fatal unless a non-empty array of finite numbers (null gaps allowed when `gaps`); also flags values <= 0 on a log scale. */
function checkNumbers(v: unknown, path: string, list: IssueList, log: boolean, gaps = false): boolean {
  if (!Array.isArray(v) || v.length === 0 || (gaps && !v.some(isNum))) {
    list.fatal(path, 'must be a non-empty array of numbers');
    return false;
  }
  const bad = v.findIndex((n) => !isNum(n) && !(gaps && n === null));
  if (bad >= 0) {
    list.fatal(joinPath(path, bad), `must be a finite number${gaps ? ' or null' : ''}, got ${JSON.stringify(v[bad])}`);
    return false;
  }
  if (log) {
    const i = v.findIndex((n) => n !== null && (n as number) <= 0);
    if (i >= 0) list.error(joinPath(path, i), `is ${v[i]}; a log scale needs values above 0`);
  }
  return true;
}

function checkNames(series: unknown[], list: IssueList) {
  const seen = new Map<string, number>();
  series.forEach((s, i) => {
    if (!isObj(s)) return;
    const path = joinPath(joinPath('', 'series'), i);
    list.string(s, 'name', path, true);
    if (typeof s.name !== 'string' || !s.name) return;
    if (seen.has(s.name)) {
      list.error(joinPath(path, 'name'), `duplicates series[${seen.get(s.name)}].name "${s.name}"`);
    } else seen.set(s.name, i);
  });
}

function checkRefs(o: Obj, list: IssueList, log: boolean) {
  if (o.refs === undefined) return;
  if (!Array.isArray(o.refs)) {
    list.fatal('refs', 'must be an array');
    return;
  }
  o.refs.forEach((r, i) => {
    const path = joinPath('refs', i);
    if (!isObj(r) || !isNum(r.value)) {
      list.fatal(joinPath(path, 'value'), 'must be a finite number');
      return;
    }
    list.known(r, ['value', 'label', 'color', 'dash'], path);
    list.string(r, 'label', path);
    checkStyle(r, path, list);
    if (log && r.value <= 0) list.error(joinPath(path, 'value'), `is ${r.value}; a log scale needs values above 0`);
  });
}

function checkSource(source: unknown, list: IssueList) {
  if (source === undefined) return;
  if (!isObj(source)) {
    list.fatal('source', 'must be an object { label, url }');
    return;
  }
  list.known(source, ['label', 'url'], 'source');
  list.string(source, 'label', 'source', true);
  list.string(source, 'url', 'source', true);
  if (typeof source.url === 'string' && !isHttpUrl(source.url)) {
    list.error('source.url', 'must be an http(s) URL');
  }
}

/** The spec's source when it has a label and an http(s) url, trimmed. */
export function chartSource(spec: { source?: unknown }): ChartSource | undefined {
  const src = spec.source;
  if (!isObj(src) || typeof src.label !== 'string' || !src.label.trim() || !isHttpUrl(src.url)) return undefined;
  return { label: src.label.trim(), url: src.url.trim() };
}

export function isHttpUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url.trim())) return false;
  try {
    return Boolean(new URL(url.trim()).host);
  } catch {
    return false;
  }
}

const COMMON_FIELDS = ['type', 'title', 'caption', 'summary', 'method', 'source', 'unit', 'precision', 'displayUnit'];
const CHART_FIELDS: Record<ChartType, string[]> = {
  bar: [...COMMON_FIELDS, 'rows', 'tickLabel', 'refs', 'series'],
  line: [...COMMON_FIELDS, 'x', 'series', 'log', 'refs'],
  dots: [...COMMON_FIELDS, 'series', 'log'],
  cdf: [...COMMON_FIELDS, 'series', 'log'],
};

function checkBar(o: Obj, list: IssueList) {
  const rows = o.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    list.fatal('rows', 'must be a non-empty array of { label, value }');
    return;
  }
  const pct = typeof o.tickLabel === 'string' ? /^p(\d+(\.\d+)?)$/i.exec(o.tickLabel.trim()) : null;
  const rowSeries = new Set<string>();
  rows.forEach((r, i) => {
    const path = joinPath('rows', i);
    if (!isObj(r)) {
      list.fatal(path, 'must be an object { label, value }');
      return;
    }
    list.known(r, ['label', 'value', 'tick', 'series'], path);
    if (typeof r.label !== 'string') list.fatal(joinPath(path, 'label'), 'must be a string');
    if (!isNum(r.value)) list.fatal(joinPath(path, 'value'), `must be a finite number up to 1e15, got ${JSON.stringify(r.value)}`);
    if (r.tick !== undefined && !isNum(r.tick)) list.fatal(joinPath(path, 'tick'), 'must be a finite number');
    list.string(r, 'series', path);
    if (typeof r.series === 'string') rowSeries.add(r.series);
    // A high percentile marker cannot sit below the bar it summarises.
    if (pct && Number(pct[1]) > 50 && isNum(r.value) && isNum(r.tick) && r.tick < r.value) {
      list.error(joinPath(path, 'tick'), `${o.tickLabel} ${r.tick} is below the bar value ${r.value}`);
    }
  });
  if (o.series !== undefined) {
    if (!Array.isArray(o.series)) {
      list.fatal('series', 'must be an array of { name, color }');
      return;
    }
    o.series.forEach((s, i) => {
      const path = joinPath('series', i);
      if (!isObj(s)) return list.fatal(path, 'must be an object { name, color }');
      list.known(s, ['name', 'color'], path);
      checkStyle(s, path, list);
      if (typeof s.name === 'string' && !rowSeries.has(s.name)) {
        list.error(joinPath(path, 'name'), `"${s.name}" matches no rows[].series`);
      }
    });
    checkNames(o.series, list);
  }
  if (o.tickLabel !== undefined && !rows.some((r) => isObj(r) && r.tick !== undefined)) {
    list.error('tickLabel', 'is set but no row has a tick');
  }
}

function checkLine(o: Obj, list: IssueList, log: boolean) {
  const series = o.series;
  if (!Array.isArray(series) || series.length === 0) {
    list.fatal('series', 'must be a non-empty array of { name, data }');
    return;
  }
  let expected: number | undefined;
  let expectedFrom = '';
  if (o.x !== undefined) {
    if (!Array.isArray(o.x)) {
      list.fatal('x', 'must be an array of strings or numbers');
    } else if (!o.x.every((v) => typeof v === 'string' || isNum(v))) {
      list.error('x', 'must be an array of strings or numbers');
    } else {
      expected = o.x.length;
      expectedFrom = 'x';
    }
  }
  series.forEach((s, i) => {
    const path = joinPath('series', i);
    if (!isObj(s)) {
      list.fatal(path, 'must be an object { name, data }');
      return;
    }
    list.known(s, ['name', 'data', 'dash', 'color'], path);
    checkStyle(s, path, list);
    if (!checkNumbers(s.data, joinPath(path, 'data'), list, log, true)) return;
    const n = (s.data as number[]).length;
    if (expected === undefined) {
      expected = n;
      expectedFrom = 'series[0]';
    } else if (n !== expected) {
      list.error(
        joinPath(path, 'data'),
        `has ${n} values, expected ${expected} to match ${expectedFrom}; use null where the series has no value`
      );
    }
  });
  checkNames(series, list);
}

function checkSamples(o: Obj, list: IssueList, log: boolean, dots: boolean) {
  const series = o.series;
  if (!Array.isArray(series) || series.length === 0) {
    list.fatal('series', 'must be a non-empty array of { name, samples }');
    return;
  }
  series.forEach((s, i) => {
    const path = joinPath('series', i);
    if (!isObj(s)) {
      list.fatal(path, 'must be an object { name, samples }');
      return;
    }
    list.known(s, dots ? ['name', 'samples', 'median', 'color'] : ['name', 'samples', 'dash', 'color'], path);
    checkStyle(s, path, list);
    const ok = checkNumbers(s.samples, joinPath(path, 'samples'), list, log);
    if (dots && s.median !== undefined) {
      if (!isNum(s.median)) {
        list.fatal(joinPath(path, 'median'), 'must be a finite number');
      } else if (ok) {
        const xs = s.samples as number[];
        const lo = Math.min(...xs);
        const hi = Math.max(...xs);
        if (s.median < lo || s.median > hi) {
          list.error(joinPath(path, 'median'), `${s.median} is outside the samples (${lo} to ${hi})`);
        }
      }
    }
  });
  checkNames(series, list);
}

/** Every problem with a parsed chart spec; an empty list means valid. */
export function chartIssues(data: unknown): BlockIssue[] {
  const list = new IssueList();
  if (!isObj(data)) {
    list.fatal('', 'must be a JSON object');
    return list.items;
  }
  const type = data.type as ChartType;
  if (!CHART_TYPES.includes(type)) {
    list.fatal('type', `must be one of ${CHART_TYPES.join(', ')}`);
    return list.items;
  }
  list.known(data, CHART_FIELDS[type], '');
  for (const key of ['title', 'caption', 'unit', 'tickLabel']) list.string(data, key, '');
  for (const key of ['summary', 'method']) list.string(data, key, '', data[key] !== undefined);
  checkSource(data.source, list);
  if (data.precision !== undefined && !(Number.isInteger(data.precision) && (data.precision as number) >= 0 && (data.precision as number) <= 6)) {
    list.error('precision', 'must be an integer from 0 to 6');
  }
  if (data.displayUnit !== undefined) {
    if (!timeUnitOf(data.unit as string)) list.error('displayUnit', 'needs a time unit (us, ms, s, min, h)');
    else if (data.displayUnit !== 'auto' && !TIME_UNITS.includes(data.displayUnit as TimeUnit)) {
      list.error('displayUnit', `must be auto or one of ${TIME_UNITS.join(', ')}`);
    }
  }
  if (data.log !== undefined && typeof data.log !== 'boolean') list.error('log', 'must be true or false');
  const log = data.log === true;
  checkRefs(data, list, log);
  if (type === 'bar') checkBar(data, list);
  else if (type === 'line') checkLine(data, list, log);
  else checkSamples(data, list, log, type === 'dots');
  return list.items;
}

export function parseChartSpec(raw: string): ChartSpec | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  return chartIssues(data).some((i) => i.fatal) ? null : (data as ChartSpec);
}

/* ------------------------------------------------------------------ */
/* Number formatting                                                   */
/* ------------------------------------------------------------------ */

const SECONDS: Record<TimeUnit, number> = { us: 1e-6, ms: 1e-3, s: 1, min: 60, h: 3600 };
const TIME_ALIASES: Record<string, TimeUnit> = { us: 'us', 'µs': 'us', 'μs': 'us', ms: 'ms', s: 's', min: 'min', h: 'h' };
const CURRENCIES: Record<string, string> = { $: '$', USD: '$', '€': '€', EUR: '€', '£': '£', GBP: '£' };

export function timeUnitOf(unit?: string): TimeUnit | undefined {
  if (typeof unit !== 'string') return undefined;
  const key = unit.trim();
  return Object.hasOwn(TIME_ALIASES, key) ? TIME_ALIASES[key] : undefined;
}

/** Fewest decimals that reproduce v; float noise past 1e-12 relative is ignored. */
export function decimalsOf(v: number, cap = 6): number {
  if (!Number.isFinite(v)) return 0;
  for (let d = 0; d < cap; d++) {
    if (Math.abs(Number(v.toFixed(d)) - v) <= Math.abs(v) * 1e-12) return d;
  }
  return cap;
}

function formatNumber(v: number, decimals: number): string {
  const s = v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s;
}

/** Converts between time units by an integer ratio, so 13558 ms is 13.558 s, not 13.558000000000001. */
function convertTime(v: number, from: TimeUnit, to: TimeUnit): number {
  const up = SECONDS[to] / SECONDS[from];
  return up >= 1 ? v / Math.round(up) : v * Math.round(1 / up);
}

/** Steps us -> ms -> s while every non-zero value stays at 1 or more and
 *  needs at most 3 decimals, so 2383.9 ms stays ms instead of 2.3839 s.
 *  Never auto-converts to min or h. */
function autoTimeUnit(unit: TimeUnit, values: number[]): TimeUnit {
  const ladder: TimeUnit[] = ['us', 'ms', 's'];
  let i = ladder.indexOf(unit);
  const nonzero = values.filter((v) => v !== 0);
  if (i < 0 || nonzero.length === 0) return unit;
  const fits = (to: TimeUnit) =>
    nonzero.every((v) => Math.abs(convertTime(v, unit, to)) >= 1 && decimalsOf(convertTime(v, unit, to), 4) <= 3);
  while (i < ladder.length - 1 && fits(ladder[i + 1])) i++;
  return ladder[i];
}

export interface ChartFormat {
  /** Bar values, medians: one unit for all values, precision from the data or `precision`. */
  value(v: number): string;
  /** Axis tick labels: one unit for the axis, chosen from the ticks. */
  ticks(ticks: number[]): string[];
  /** Tooltips and tables: the measurement as authored, in the source unit. */
  exact(v: number): string;
}

/**
 * Formats numbers of one chart. `values` pick the decimals unless `precision`
 * is set (0.12 stays 0.12, $19.9 becomes $19.90, $2.4451 becomes $2.45);
 * `unitValues` (default: `values`) pick the display unit, so formatters for
 * different statistics of one chart can share a unit.
 */
export function chartFormat(opts: ChartFormatOptions, values: number[], unitValues: number[] = values): ChartFormat {
  const raw = typeof opts.unit === 'string' ? opts.unit : '';
  const key = raw.trim();
  const space = raw.startsWith(' ') ? ' ' : '';
  const symbol = Object.hasOwn(CURRENCIES, key) ? CURRENCIES[key] : undefined;
  const source = timeUnitOf(raw);
  const forced =
    opts.displayUnit && opts.displayUnit !== 'auto' && TIME_UNITS.includes(opts.displayUnit) ? opts.displayUnit : undefined;
  const unitFor = (xs: number[]) => source && (forced ?? autoTimeUnit(source, xs.filter(Number.isFinite)));
  const scaleTo = (unit: TimeUnit | undefined) => (v: number) => (source && unit ? convertTime(v, source, unit) : v);
  const nameOf = (unit: TimeUnit | undefined) => (unit === source ? key : (unit ?? ''));
  // Currency: cents, or up to 4 decimals when a value is below one cent. Other units: the data's decimals, at most 3.
  const autoDecimals = (xs: number[]) => {
    const d = Math.max(0, ...xs.map((v) => decimalsOf(v, symbol ? 4 : 3)));
    if (!symbol || d === 0) return d;
    return xs.some((v) => v !== 0 && Math.abs(v) < 0.01) ? Math.max(2, d) : 2;
  };

  const affix = (v: number, decimals: number, unitName: string) => {
    if (symbol) {
      const num = formatNumber(Math.abs(v), decimals);
      return `${v < 0 && /[1-9]/.test(num) ? '-' : ''}${symbol}${num}`;
    }
    const num = formatNumber(v, decimals);
    if (source) return `${num}${space}${unitName}`;
    return `${num}${raw}`;
  };
  const valueUnit = unitFor(unitValues);
  const scaleValue = scaleTo(valueUnit);
  const precision =
    Number.isInteger(opts.precision) && (opts.precision as number) >= 0 && (opts.precision as number) <= 6
      ? (opts.precision as number)
      : autoDecimals(values.filter(Number.isFinite).map(scaleValue));

  return {
    value: (v) => affix(scaleValue(v), precision, nameOf(valueUnit)),
    ticks: (ticks) => {
      // Ticks are round numbers, so the axis picks its own unit: 150,000 ms reads as 150 s.
      const unit = unitFor(ticks);
      const scaled = ticks.map(scaleTo(unit));
      const d = autoDecimals(scaled);
      return scaled.map((t) => affix(t, d, nameOf(unit)));
    },
    exact: (v) => affix(v, symbol && decimalsOf(v, 10) > 0 ? Math.max(2, decimalsOf(v, 10)) : decimalsOf(v, 10), key),
  };
}

/** Pad a [min, max] domain by a fraction of its span; sign-safe (works for
 *  negative and all-equal domains, unlike multiplying the endpoints). */
export function paddedDomain(min: number, max: number, frac = 0.05): [number, number] {
  const span = max - min || Math.abs(max) || 1;
  return [min - span * frac, max + span * frac];
}

/** Reserve enough SVG space for formatted bar values, including their unit. */
export function barValueColumnWidth(labels: string[], fontSize: number, minWidth: number): number {
  const widest = labels.reduce(
    (maxWidth, label) => Math.max(maxWidth, Array.from(label).length * fontSize * 0.58),
    0
  );
  return Math.max(minWidth, Math.ceil(widest + 18));
}

/** Generate readable linear ticks rather than floating-point interpolation artifacts. */
export function niceAxisTicks(min: number, max: number, targetIntervals = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) return [min];

  const rawStep = Math.abs(max - min) / Math.max(1, targetIntervals);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = factor * magnitude;
  const first = Math.floor(min / step) * step;
  const last = Math.ceil(max / step) * step;
  const count = Math.round((last - first) / step);
  // Values near the float limit overflow the rounded bounds; a two-tick axis
  // keeps the chart drawable instead of asking for an infinite array.
  if (![step, first, last, count].every(Number.isFinite) || count > 1000) return [min, max];

  return Array.from({ length: count + 1 }, (_, i) => Number((first + i * step).toPrecision(12)));
}

export interface LogAxis {
  lo: number;
  hi: number;
  ticks: number[];
}

/** Decade bounds and ticks for a log10 axis. Returns null when the values
 *  cannot sit on one: any value <= 0, a decade bound that underflows to 0 or
 *  overflows to Infinity, or more decades than fit on a chart. Callers fall
 *  back to a linear axis in that case. */
export function logAxisTicks(values: number[], maxDecades = 24): LogAxis | null {
  if (values.length === 0 || !values.every((v) => Number.isFinite(v) && v > 0)) return null;
  const e0 = Math.floor(Math.log10(Math.min(...values)));
  let e1 = Math.ceil(Math.log10(Math.max(...values)));
  if (e1 === e0) e1 += 1;
  if (e1 - e0 > maxDecades) return null;
  const lo = 10 ** e0;
  const hi = 10 ** e1;
  if (!(lo > 0) || !Number.isFinite(hi)) return null;
  const ticks: number[] = [];
  for (let e = e0; e <= e1; e++) ticks.push(10 ** e);
  return { lo, hi, ticks };
}

/** Wrap a chart label at a word boundary and cap the second line so labels can
 * never spill into the plot area. */
export function wrapChartLabel(label: string, maxChars = 28): string[] {
  const text = label.trim();
  const chars = Array.from(text);
  if (chars.length <= maxChars) return [text];

  const candidate = chars.slice(0, maxChars + 1);
  const whitespaceIndex = candidate.reduce(
    (last, char, index) => (/\s/.test(char) ? index : last),
    -1
  );
  const breakAt = whitespaceIndex >= Math.floor(maxChars * 0.55) ? whitespaceIndex : maxChars;
  const first = chars.slice(0, breakAt).join('').trim();
  const remainder = chars.slice(breakAt).join('').trim();
  const remainderChars = Array.from(remainder);
  const second =
    remainderChars.length > maxChars
      ? `${remainderChars.slice(0, Math.max(1, maxChars - 3)).join('').trimEnd()}...`
      : remainder;

  return second ? [first, second] : [first];
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Nearest-rank percentile: the smallest sample with at least p% of the samples at or below it. */
export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

/**
 * Vertices of the empirical step CDF, F(x) = share of samples <= x, as
 * [value, fraction] pairs. It rises by 1/n at each sample, so the
 * nearest-rank percentile p always sits on the curve at height p/100.
 */
export function empiricalCdf(samples: number[]): Array<[number, number]> {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  return sorted.flatMap((v, i): Array<[number, number]> => [
    [v, i / n],
    [v, (i + 1) / n],
  ]);
}

/** Adds 2x and 5x ticks inside a log axis that spans at most two decades, so it keeps enough labels. */
export function logSubTicks(ticks: number[]): number[] {
  if (ticks.length > 3) return ticks;
  const hi = ticks[ticks.length - 1];
  const out = ticks.flatMap((t) => [t, ...[2, 5].map((m) => Number((t * m).toPrecision(12))).filter((v) => v < hi)]);
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * Theme tokens for the series palette (app/globals.css): darker shades on the
 * light theme, lighter on the dark one, each at least 3:1 against the page.
 * The hex fallbacks are the light values, for pages without the tokens.
 */
export const CHART_COLORS = [
  'var(--chart-1, #059669)',
  'var(--chart-2, #0284c7)',
  'var(--chart-3, #d97706)',
  'var(--chart-4, #db2777)',
  'var(--chart-5, #7c3aed)',
  'var(--chart-6, #ea580c)',
];
/** Medians, percentile ticks and default reference lines; 4.5:1 so its labels pass as text. */
export const CHART_MARK = 'var(--chart-mark, #b45309)';
/** The old fixed palette: author colors that match it follow the theme tokens instead. */
const LEGACY_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#f472b6', '#a78bfa', '#fb923c'];

export function seriesColor(index: number): string {
  return CHART_COLORS[index % CHART_COLORS.length];
}

function relativeLuminance([r, g, b]: number[]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(hexRgb(a) ?? [0, 0, 0]);
  const lb = relativeLuminance(hexRgb(b) ?? [0, 0, 0]);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** RGB of a 3, 4, 6 or 8 digit hex color; any alpha is dropped. */
function hexRgb(hex: string): number[] | null {
  const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length <= 4 ? [...m[1].slice(0, 3)].map((c) => c + c).join('') : m[1].slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

const toHex = (rgb: number[]) => '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');

/**
 * An author color that keeps 3:1 against both the light and the dark page:
 * hex colors are darkened or lightened until their luminance sits between
 * 0.12 and 0.28, which leaves room for rounding and the tinted chart
 * background. Old palette colors map to the theme tokens.
 */
export function chartColor(color: string | undefined, index: number): string {
  if (typeof color !== 'string' || !color.trim()) return seriesColor(index);
  const legacy = LEGACY_COLORS.indexOf(color.trim().toLowerCase());
  if (legacy >= 0) return CHART_COLORS[legacy];
  const rgb = hexRgb(color);
  if (!rgb) return color;
  let out = rgb;
  for (let i = 0; i < 60 && relativeLuminance(out) > 0.28; i++) out = out.map((c) => c * 0.95);
  for (let i = 0; i < 60 && relativeLuminance(out) < 0.12; i++) out = out.map((c) => c + (255 - c) * 0.06);
  if (out === rgb && /^#[0-9a-f]{6}$/i.test(color.trim())) return color;
  return toHex(out.map((c) => Math.round(c)));
}

/**
 * Bar colors by series name, in the order the series first appear in the
 * rows. A color set in `spec.series` wins; the palette fills the rest.
 */
export function barSeriesColors(spec: BarChartSpec): Map<string, string> {
  const overrides = new Map<string, string>();
  for (const s of spec.series ?? []) {
    if (s?.name && typeof s.color === 'string') overrides.set(s.name, s.color);
  }
  const names = [...new Set((spec.rows ?? []).map((r) => r.series).filter(Boolean))] as string[];
  return new Map(names.map((name, i) => [name, chartColor(overrides.get(name), i)]));
}
