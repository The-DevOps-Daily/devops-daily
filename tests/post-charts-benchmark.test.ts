import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  beeswarm,
  beeswarmRow,
  chartIssues,
  parseChartSpec,
  type ChartSpec,
} from '@/lib/post-charts';
import { chartCsv, chartStaticHtml, chartSummary, chartTable } from '@/lib/chart-data';
import { toPortableMarkdown } from '@/lib/portable-markdown';
import { PostChart } from '@/components/post-chart-blocks';
import { horizontalAxis } from '@/components/chart-primitives';
import { chartFormat } from '@/lib/post-charts';
import {
  FACETS,
  FACETS_DOTS,
  GROUPED,
  INTERVAL,
  SLOPE,
  STACKED,
} from './fixtures/benchmark-charts';

const msgs = (spec: unknown) =>
  chartIssues(spec).map((i) => `${i.path}: ${i.message}${i.fatal ? ' (fatal)' : ''}`);

describe('interval', () => {
  it('accepts published percentiles', () => {
    expect(chartIssues(INTERVAL)).toEqual([]);
  });

  it('enforces min <= p50 <= p95 <= p99 <= max and a sample count', () => {
    expect(
      msgs({
        ...INTERVAL,
        rows: [{ label: 'a', n: 0, min: 2, p50: 1, p95: 3, p99: 2.5, max: 4, p90: 1 }],
      })
    ).toEqual([
      'rows[0].p90: unknown field "p90"; allowed: label, n, min, p50, p95, p99, max',
      'rows[0].n: must be the sample count, a whole number above 0, got 0',
      'rows[0].p50: p50 1 is below min 2; expected min <= p50 <= p95 <= p99 <= max',
      'rows[0].p99: p99 2.5 is below p95 3; expected min <= p50 <= p95 <= p99 <= max',
    ]);
    expect(msgs({ ...INTERVAL, rows: [{ label: 'a', n: 5, p50: 1 }] })).toEqual([
      'rows[0].p95: must be a finite number, got undefined (fatal)',
    ]);
  });

  it('tabulates every percentile with its count', () => {
    const t = chartTable(INTERVAL as unknown as ChartSpec);
    expect(t.columns.map((c) => c.label)).toEqual(['Label', 'n', 'p50', 'p95', 'p99', 'Max']);
    expect(t.rows[0]).toEqual(['15 s', '3,000', '7.94s', '14.84s', '15.43s', '16.02s']);
    expect(chartCsv(INTERVAL as unknown as ChartSpec).split('\r\n')[1]).toBe(
      '15 s,3000,7.94,14.84,15.43,16.02,s'
    );
  });

  it('prints the exact values next to each row', () => {
    const html = renderToStaticMarkup(
      createElement(PostChart, { spec: INTERVAL as unknown as ChartSpec })
    );
    for (const text of ['p50 7.94s', 'p95 14.84s', 'p99 15.43s', 'max 16.02s', 'n = 3,000'])
      expect(html).toContain(text);
  });
});

describe('slope', () => {
  it('accepts verified pairs and rejects gaps, short x and mismatched data', () => {
    expect(chartIssues(SLOPE)).toEqual([]);
    expect(msgs({ ...SLOPE, x: ['Before'] })).toEqual([
      'x: must be an array of at least 2 strings or numbers (fatal)',
    ]);
    expect(msgs({ ...SLOPE, series: [{ name: 'a', data: [1, null] }] })).toEqual([
      'series[0].data[1]: must be a finite number, got null (fatal)',
    ]);
    expect(msgs({ ...SLOPE, series: [{ name: 'a', data: [1, 2, 3] }] })).toEqual([
      'series[0].data: has 3 values, expected 2 to match x (fatal)',
    ]);
    expect(msgs({ ...SLOPE, summaryStatistic: 'max' })).toEqual([
      'summaryStatistic: must be "mean" or "median"',
    ]);
  });

  it('shows each change and the mean line', () => {
    const t = chartTable(SLOPE as unknown as ChartSpec);
    expect(t.rows.map((r) => r[3])).toEqual([
      '-0.652641 cores (-62.7%)',
      '-0.527568 cores (-57.6%)',
      '-0.5901045 cores (-60.3%)',
    ]);
    const html = renderToStaticMarkup(
      createElement(PostChart, { spec: SLOPE as unknown as ChartSpec })
    );
    expect(html).toContain('-0.653 cores');
    expect(html).toContain('-0.528 cores');
    expect(chartSummary(SLOPE as unknown as ChartSpec)).toContain(
      '2 pairs from Before to After: 2 went down, 0 went up.'
    );
  });
});

describe('stacked-bar', () => {
  it('computes totals and shares from the segments', () => {
    expect(chartIssues(STACKED)).toEqual([]);
    const t = chartTable(STACKED as unknown as ChartSpec);
    expect(t.columns.map((c) => c.label)).toEqual(['Label', 'OpenSearch', 'Tokens', 'Total']);
    expect(t.rows[0]).toEqual(['20/day', '$19.60 (98.5%)', '$0.30 (1.5%)', '$19.90']);
    expect(t.rows[1][3]).toBe('$49.51');
    expect(
      chartCsv(STACKED as unknown as ChartSpec)
        .split('\r\n')
        .slice(0, 3)
    ).toEqual([
      'x,series,value,percent_of_total,unit',
      '20/day,OpenSearch,19.6,98.49,$',
      '20/day,Tokens,0.3,1.51,$',
    ]);
    const html = renderToStaticMarkup(
      createElement(PostChart, { spec: STACKED as unknown as ChartSpec })
    );
    expect(html).toContain('$49.51');
    expect(html).toContain('Tokens $29.91 · 60.4%');
  });

  it('rejects negative segments and data that does not match x', () => {
    expect(msgs({ ...STACKED, series: [{ name: 'a', data: [1, -2] }] })).toEqual([
      'series[0].data[1]: is -2; stacked segments must be 0 or more',
    ]);
    expect(msgs({ ...STACKED, series: [{ name: 'a', data: [1] }] })).toEqual([
      'series[0].data: has 1 values, expected 2 to match x (fatal)',
    ]);
  });

  it('draws a 100% bar when normalized', () => {
    const spec = { ...STACKED, normalized: true } as unknown as ChartSpec;
    expect(chartSummary(spec)).toMatch(/^100% stacked bar chart\. /);
    const html = renderToStaticMarkup(createElement(PostChart, { spec, initialWidth: 720 }));
    const ends = [
      ...html.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="16"/g),
    ].map((m) => Number(m[1]) + Number(m[2]));
    expect(new Set(ends.filter((_, i) => i % 2 === 1).map((v) => v.toFixed(3))).size).toBe(1);
  });
});

describe('grouped bars', () => {
  it('needs a series on every row, unique per label, and two series', () => {
    expect(chartIssues(GROUPED)).toEqual([]);
    expect(
      msgs({
        ...GROUPED,
        rows: [
          { label: 'a', series: 'A', value: 1 },
          { label: 'a', series: 'A', value: 2 },
          { label: 'b', value: 3 },
        ],
      })
    ).toEqual([
      'rows[1]: duplicates rows[0]: label "a" already has series "A"',
      'rows[2].series: is required on grouped bars',
      'grouped: needs at least one label with rows of 2 or more series',
    ]);
  });

  it('draws each label once with one bar per series', () => {
    const html = renderToStaticMarkup(
      createElement(PostChart, { spec: GROUPED as unknown as ChartSpec })
    );
    expect(html.match(/>20 branches</g)).toHaveLength(1);
    expect(html.match(/<rect [^>]*height="11" rx="3"/g)).toHaveLength(4);
    expect(chartSummary(GROUPED as unknown as ChartSpec)).toMatch(/^Grouped bar chart\./);
  });
});

describe('facets', () => {
  it('validates panels, colors and log values', () => {
    expect(chartIssues(FACETS)).toEqual([]);
    expect(chartIssues(FACETS_DOTS)).toEqual([]);
    expect(
      msgs({
        ...FACETS,
        panels: [
          {
            title: 'a',
            rows: [
              { label: 'x', value: 0 },
              { label: 'x', value: 1 },
            ],
          },
          { title: 'a', rows: [{ label: 'y', value: 1 }] },
        ],
        colors: [{ name: 'z', color: '#000' }],
      })
    ).toEqual([
      'panels[0].rows[0].value: is 0; a log scale needs values above 0',
      'panels[0].rows[1].label: duplicates panels[0].rows[0].label "x"',
      'panels[1].title: duplicates panels[0].title "a"',
      'colors[0].name: "z" matches no row label',
    ]);
    expect(msgs({ ...FACETS, chart: 'line' })).toEqual(['chart: must be "bar" or "dots" (fatal)']);
    expect(msgs({ ...FACETS_DOTS, panels: [{ title: 'a', series: [] }] })).toEqual([
      'panels[0].series: must be a non-empty array of { name, samples } (fatal)',
    ]);
  });

  it('draws positioned dots on a log scale and keeps one color per label', () => {
    const html = renderToStaticMarkup(
      createElement(PostChart, { spec: FACETS as unknown as ChartSpec })
    );
    expect(html).toContain('log scale');
    expect(html).not.toMatch(/<rect x="[^"]*" y="(?!1")[^"]*" width="[^"]*" height="10" rx="2"/);
    expect(html.match(/>Loki</g)?.length).toBeGreaterThanOrEqual(3);
    const linear = renderToStaticMarkup(
      createElement(PostChart, { spec: { ...FACETS, log: false } as unknown as ChartSpec })
    );
    expect(
      linear.match(/<rect x="[^"]*" y="(?!1")[^"]*" width="[^"]*" height="10" rx="2"/g)
    ).toHaveLength(4);
  });

  it('tabulates every panel', () => {
    expect(chartTable(FACETS as unknown as ChartSpec).rows[1]).toEqual([
      'Exact match',
      'Loki',
      '20,121ms',
    ]);
    expect(chartCsv(FACETS_DOTS as unknown as ChartSpec).split('\r\n')[1]).toBe('A,x,1,1,s');
    expect(chartTable(FACETS_DOTS as unknown as ChartSpec).rows[0]).toEqual([
      'A',
      'x',
      '5',
      '1s',
      '2s',
      '3s',
      '3s',
    ]);
  });
});

const render = (spec: unknown, width = 720) =>
  renderToStaticMarkup(createElement(PostChart, { spec: spec as ChartSpec, initialWidth: width }));

describe('edge cases from review', () => {
  it('makes names the renderers print required', () => {
    expect(msgs({ ...FACETS_DOTS, panels: [{ title: 'a', series: [{ samples: [1] }] }] })).toEqual([
      'panels[0].series[0].name: must be a non-empty string (fatal)',
    ]);
    expect(msgs({ ...FACETS, panels: [{ rows: [{ label: 'x', value: 1 }] }] })).toEqual([
      'panels[0].title: must be a non-empty string (fatal)',
    ]);
    expect(msgs({ ...STACKED, series: [{ data: [1, 2] }] })).toEqual([
      'series[0].name: must be a non-empty string (fatal)',
    ]);
  });

  it('draws a bar panel that also carries an unknown series field', () => {
    const spec = { ...FACETS, panels: [{ ...FACETS.panels[0], series: {} }] };
    expect(msgs(spec)).toEqual(['panels[0].series: unknown field "series"; allowed: title, rows']);
    expect(() => render(parseChartSpec(JSON.stringify(spec)))).not.toThrow();
  });

  it('prints interval values as written and small slope changes in full', () => {
    const interval = render({
      ...INTERVAL,
      rows: [{ label: 'a', n: 2, p50: 1.2345, p95: 1.2346 }],
    });
    expect(interval).toContain('p50 1.2345s');
    expect(interval).toContain('p95 1.2346s');
    const slope = render({ ...SLOPE, series: [{ name: 'a', data: [1, 1.0001] }] });
    expect(slope).toContain('+0.0001 cores');
  });

  it('keeps slope end labels inside the chart', () => {
    const html = render(
      {
        type: 'slope',
        x: ['a', 'b', 'c'],
        showDelta: true,
        series: [10, 0, 0, 0].map((v, i) => ({ name: `s${i}`, data: [5, 5, v] })),
      },
      340
    );
    const ys = [...html.matchAll(/<text x="[^"]+" y="([-\d.]+)" font-size="11.5">/g)].map((m) =>
      Number(m[1])
    );
    expect(ys).toHaveLength(4);
    expect(Math.min(...ys)).toBeGreaterThan(10);
  });

  it('adds stacked totals without losing small parts', () => {
    const spec = {
      ...STACKED,
      precision: 0,
      x: ['a'],
      series: [
        { name: 'a', data: [1e12] },
        { name: 'b', data: [1] },
      ],
    };
    expect(chartTable(spec as unknown as ChartSpec).rows[0][3]).toBe('$1,000,000,000,001');
  });
});

describe('log axes', () => {
  const tickTexts = (html: string) =>
    [...html.matchAll(/<text [^>]*font-size="(?:10\.5|11|11\.5)"[^>]*>([^<]+)<\/text>/g)].map(
      (m) => m[1]
    );

  it('puts a tick on every decade, or every other decade when narrow', () => {
    const values = [8.8, 40855];
    expect(horizontalAxis(values, true, 0.05, 6).ticks).toEqual([1, 10, 100, 1000, 10000, 100000]);
    expect(horizontalAxis(values, true, 0.05, 3).ticks).toEqual([10, 1000, 100000]);
  });

  it('lets each log tick pick a readable time unit', () => {
    const fmt = chartFormat({ unit: 'ms' }, [8.8, 40855]);
    expect(fmt.ticks([1, 10, 100, 1000, 10000, 100000], true)).toEqual([
      '1ms',
      '10ms',
      '100ms',
      '1s',
      '10s',
      '100s',
    ]);
    expect(fmt.ticks([0, 50000, 100000])).toEqual(['0s', '50s', '100s']);
    expect(chartFormat({ unit: ' ms' }, [1]).ticks([0.1, 1000], true)).toEqual(['0.1 ms', '1 s']);
  });

  it('never prints 100,000ms on the facets, dots and cdf log axes', () => {
    const dots = {
      type: 'dots',
      unit: 'ms',
      log: true,
      series: [{ name: 'a', samples: [9, 120, 40000] }],
    };
    const cdf = { ...dots, type: 'cdf' };
    for (const spec of [FACETS, dots, cdf]) {
      for (const width of [720, 340]) {
        const ticks = tickTexts(render(spec, width));
        expect(ticks.join(' ')).not.toMatch(/\d,\d{3}ms/);
        expect(ticks.filter((t) => /^\d+(ms|s)$/.test(t)).length).toBeGreaterThanOrEqual(3);
      }
    }
    expect(tickTexts(render(FACETS, 720))).toEqual(expect.arrayContaining(['10ms', '1s', '100s']));
  });
});

describe('chart footer', () => {
  it('separates every link with the same spaced dot', () => {
    const spec = {
      ...INTERVAL,
      method: 'm',
      source: { label: 'Repo', url: 'https://example.com' },
    };
    const html = render(spec);
    const footer = /<div class="mt-2 flex[^"]*">([\s\S]*?)<\/div>/.exec(html)![1];
    const items = [...footer.matchAll(/<(button|a) [^>]*class="([^"]+)"[^>]*>([^<]+)</g)];
    expect(items.map((m) => m[3])).toEqual(['View data', 'Download CSV', 'Method', 'Source']);
    expect(new Set(items.map((m) => m[2])).size).toBe(1);
    expect(items[0][2]).toContain('px-1');
    expect(footer.match(/<span aria-hidden="true">·<\/span>/g)).toHaveLength(3);
  });
});

describe('dots beeswarm', () => {
  it('never overlaps two dots and is deterministic', () => {
    const xs = Array.from({ length: 200 }, (_, i) => 100 + ((i * 37) % 50) + (i % 7) * 0.3);
    const r = 3;
    const ys = beeswarm(xs, r);
    expect(beeswarm(xs, r)).toEqual(ys);
    for (let i = 0; i < xs.length; i++)
      for (let j = i + 1; j < xs.length; j++)
        expect(Math.hypot(xs[i] - xs[j], ys[i] - ys[j])).toBeGreaterThanOrEqual(2 * r - 1e-6);
  });

  it('keeps separate dots on the axis and shrinks dense rows', () => {
    expect(beeswarm([0, 20, 40], 4)).toEqual([0, 0, 0]);
    const dense = beeswarmRow(
      Array.from({ length: 120 }, (_, i) => (i * 37) % 160),
      20
    );
    expect(dense.r).toBeLessThan(3.75);
    expect(dense.half).toBeLessThanOrEqual(20);
  });

  it('accepts showCount, showMedian and layout', () => {
    const spec = {
      type: 'dots',
      layout: 'beeswarm',
      showCount: true,
      showMedian: false,
      series: [{ name: 'a', samples: [1, 2, 3] }],
    };
    expect(chartIssues(spec)).toEqual([]);
    expect(msgs({ ...spec, layout: 'jitter' })).toEqual(['layout: must be "beeswarm"']);
    const html = renderToStaticMarkup(
      createElement(PostChart, { spec: spec as unknown as ChartSpec })
    );
    expect(html).toContain('n = 3');
    expect(html).not.toContain('>median<');
  });
});

describe('portable markdown and static HTML for the new types', () => {
  it('turns each into its data table', () => {
    const md = (spec: unknown) => toPortableMarkdown('```chart\n' + JSON.stringify(spec) + '\n```');
    expect(md(INTERVAL)).toContain('| 15 s | 3,000 | 7.94s | 14.84s | 15.43s | 16.02s |');
    expect(md(SLOPE)).toContain('| Mean |');
    expect(md(STACKED)).toContain('| 2,000/day | $19.60 (39.6%) | $29.91 (60.4%) | $49.51 |');
    expect(md(FACETS)).toContain('| Full text | Loki | 20,799ms |');
    for (const spec of [INTERVAL, SLOPE, STACKED, FACETS, FACETS_DOTS, GROUPED]) {
      expect(parseChartSpec(JSON.stringify(spec))).not.toBeNull();
      expect(chartStaticHtml(spec as unknown as ChartSpec)).toContain('<table>');
    }
  });
});
