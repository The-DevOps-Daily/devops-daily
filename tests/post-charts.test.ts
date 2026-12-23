import { describe, it, expect } from 'vitest';
import { parseMarkdown } from '@/lib/markdown';
import {
  parseChartSpec,
  paddedDomain,
  chartFormat,
  chartIssues,
  empiricalCdf,
  logSubTicks,
  barValueColumnWidth,
  niceAxisTicks,
  logAxisTicks,
  wrapChartLabel,
  median,
  percentile,
  barSeriesColors,
  seriesColor,
  type BarChartSpec,
} from '@/lib/post-charts';

const BAR_SPEC = {
  type: 'bar',
  title: 'Query latency',
  unit: 'ms',
  tickLabel: 'p95',
  rows: [
    { label: 'Neon pooler', value: 25.1, tick: 36, series: 'Neon' },
    { label: 'Supabase session', value: 29, tick: 37.2, series: 'Supabase' },
  ],
};

describe('post chart embeds', () => {
  it('turns a chart fence into a placeholder div', () => {
    const md = '# Title\n\n```chart\n' + JSON.stringify(BAR_SPEC, null, 2) + '\n```\n';
    const html = parseMarkdown(md);
    expect(html).toContain('class="post-chart not-prose"');
    expect(html).toContain('data-chart="');
    expect(html).not.toContain('<pre><code class="hljs language-chart">');
  });

  it('round-trips the spec through the data attribute', () => {
    const md = '```chart\n' + JSON.stringify(BAR_SPEC) + '\n```';
    const html = parseMarkdown(md);
    const match = html.match(/data-chart="([^"]+)"/);
    expect(match).toBeTruthy();
    const decoded = match![1]
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    const spec = parseChartSpec(decoded);
    expect(spec?.type).toBe('bar');
    expect(spec?.type === 'bar' && spec.rows).toHaveLength(2);
    expect(spec?.type === 'bar' && spec.rows[0].value).toBe(25.1);
  });

  it('renders malformed chart JSON as a visible code block instead of a blank hole', () => {
    const html = parseMarkdown('```chart\n{ not json\n```');
    expect(html).not.toContain('post-chart');
    expect(html).toContain('language-chart');
    expect(html).toContain('{ not json');
  });

  it('renders a chart spec the client parser rejects as a code block', () => {
    // Valid JSON with the right shape but bad values: the client would return
    // null and leave the placeholder blank.
    const html = parseMarkdown('```chart\n{"type":"line","series":[{"name":"x","data":["a"]}]}\n```');
    expect(html).not.toContain('post-chart');
    expect(html).toContain('language-chart');
  });

  it('leaves other code fences untouched', () => {
    const html = parseMarkdown('```bash\necho hi\n```');
    expect(html).toContain('language-bash');
    expect(html).not.toContain('post-chart');
  });

  it('rejects specs without a known shape', () => {
    expect(parseChartSpec('{"type":"bar"}')).toBeNull();
    expect(parseChartSpec('{"type":"pie","rows":[{"label":"a","value":1}]}')).toBeNull();
    expect(parseChartSpec('"just a string"')).toBeNull();
    expect(parseChartSpec('{"type":"dots","series":[{"name":"a","samples":[1,2]}]}')).not.toBeNull();
  });

  it('reserves enough width for bar values and their units', () => {
    const fmt = chartFormat({ unit: 'B commits' }, [1.4, 2.9]);
    const labels = [fmt.value(1.4), fmt.value(2.9)];
    expect(labels).toEqual(['1.4B commits', '2.9B commits']);
    expect(barValueColumnWidth(labels, 13, 90)).toBeGreaterThan(90);
  });

  it('generates rounded linear axis ticks', () => {
    expect(niceAxisTicks(0, 1655.08)).toEqual([0, 500, 1000, 1500, 2000]);
    expect(niceAxisTicks(-8, 12)).toEqual([-10, -5, 0, 5, 10, 15]);
    expect(niceAxisTicks(5, 5)).toEqual([5]);
  });

  it('wraps long chart labels without losing the full first words', () => {
    expect(wrapChartLabel('Cross-region to Postgres')).toEqual(['Cross-region to Postgres']);
    expect(wrapChartLabel('Function to co-located Postgres database')).toEqual([
      'Function to co-located',
      'Postgres database',
    ]);
    expect(wrapChartLabel('a'.repeat(70))).toEqual([
      'a'.repeat(28),
      `${'a'.repeat(25)}...`,
    ]);
  });

  it('accepts cdf specs and renders the fence placeholder', () => {
    const spec = {
      type: 'cdf',
      title: 'Latency percentiles',
      unit: 'ms',
      series: [
        { name: 'Neon pooler', samples: [21, 24, 25, 26, 36] },
        { name: 'Supabase session', dash: '6 5', samples: [24, 28, 29, 30, 37] },
      ],
    };
    expect(parseChartSpec(JSON.stringify(spec))?.type).toBe('cdf');
    const html = parseMarkdown('```chart\n' + JSON.stringify(spec) + '\n```');
    expect(html).toContain('post-chart');
  });

  it('computes percentiles', () => {
    const xs = [...Array(100).keys()].map((i) => i + 1);
    expect(percentile(xs, 50)).toBe(50);
    expect(percentile(xs, 95)).toBe(95);
    expect(percentile([5], 95)).toBe(5);
  });

  it('computes medians', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe('stricter spec validation (2026-08 upgrade)', () => {
  it('accepts negative values and refs', () => {
    const spec = parseChartSpec(
      JSON.stringify({
        type: 'bar',
        rows: [{ label: 'delta', value: -12 }],
        refs: [{ value: 0, label: 'baseline' }],
      })
    );
    expect(spec).not.toBeNull();
  });

  it('rejects rows with non-finite or missing values', () => {
    expect(parseChartSpec(JSON.stringify({ type: 'bar', rows: [{ label: 'a' }] }))).toBeNull();
    expect(
      parseChartSpec(JSON.stringify({ type: 'bar', rows: [{ label: 'a', value: 'x' }] }))
    ).toBeNull();
  });

  it('rejects line series with empty or malformed data', () => {
    expect(
      parseChartSpec(JSON.stringify({ type: 'line', series: [{ name: 's', data: [] }] }))
    ).toBeNull();
    expect(parseChartSpec(JSON.stringify({ type: 'line', series: [{ name: 's' }] }))).toBeNull();
    expect(
      parseChartSpec(JSON.stringify({ type: 'line', series: [{ name: 's', data: [1, 'x'] }] }))
    ).toBeNull();
  });

  it('rejects dots series with empty samples, accepts a single cdf sample', () => {
    expect(
      parseChartSpec(JSON.stringify({ type: 'dots', series: [{ name: 's', samples: [] }] }))
    ).toBeNull();
    expect(
      parseChartSpec(JSON.stringify({ type: 'cdf', series: [{ name: 's', samples: [1] }] }))
    ).not.toBeNull();
  });

  it('rejects refs without finite values', () => {
    expect(
      parseChartSpec(
        JSON.stringify({
          type: 'line',
          series: [{ name: 's', data: [1, 2] }],
          refs: [{ label: 'no value' }],
        })
      )
    ).toBeNull();
  });
});

describe('barSeriesColors', () => {
  it('uses the colors set in spec.series and the palette for the rest', () => {
    const spec = parseChartSpec(
      JSON.stringify({
        type: 'bar',
        rows: [
          { label: 'a', value: 1, series: 'Before' },
          { label: 'b', value: 2, series: 'After' },
          { label: 'c', value: 3, series: 'Other' },
        ],
        series: [
          { name: 'After', color: '#38bdf8' },
          { name: 'Before', color: '#f43f5e' },
        ],
      })
    ) as BarChartSpec;
    expect([...barSeriesColors(spec)]).toEqual([
      ['Before', '#f43f5e'],
      ['After', seriesColor(1)],
      ['Other', seriesColor(2)],
    ]);
  });
});

describe('paddedDomain', () => {
  it('pads a normal domain on both sides', () => {
    const [lo, hi] = paddedDomain(10, 110, 0.05);
    expect(lo).toBeLessThan(10);
    expect(hi).toBeGreaterThan(110);
  });

  it('handles negative domains without clipping', () => {
    const [lo, hi] = paddedDomain(-50, -10, 0.05);
    expect(lo).toBeLessThan(-50);
    expect(hi).toBeGreaterThan(-10);
  });

  it('handles degenerate all-equal and all-zero domains', () => {
    for (const v of [5, 0]) {
      const [lo, hi] = paddedDomain(v, v, 0.05);
      expect(hi).toBeGreaterThan(lo);
      expect(Number.isFinite(lo) && Number.isFinite(hi)).toBe(true);
    }
  });
});

describe('interactive fence validation', () => {
  it('renders a terminal step with a non-string cmd as a code block', () => {
    const html = parseMarkdown('```terminal\n{"steps":[{"cmd":123}]}\n```');
    expect(html).not.toContain('post-terminal');
    expect(html).toContain('language-terminal');
    expect(html).toContain('{"steps":[{"cmd":123}]}');
  });

  it('keeps a valid terminal spec as a placeholder', () => {
    const html = parseMarkdown('```terminal\n{"steps":[{"cmd":"pwd","output":"/app"}]}\n```');
    expect(html).toMatch(/<div class="post-terminal not-prose" data-terminal="[^"]+"><\/div>/);
  });

  it('renders tabs without a usable tab as a code block', () => {
    const html = parseMarkdown('```tabs\n{"tabs":[{"label":"a"}]}\n```');
    expect(html).not.toContain('post-tabs');
    expect(html).toContain('language-tabs');
  });

  it('renders a diagram with an unknown type as a code block', () => {
    const html = parseMarkdown('```diagram\n{"type":"pie","nodes":[{"label":"a"}]}\n```');
    expect(html).not.toContain('post-diagram');
    expect(html).toContain('language-diagram');
  });

  it('keeps a valid diagram spec as a placeholder', () => {
    const html = parseMarkdown('```diagram\n{"type":"flow","nodes":[{"label":"a"},{"label":"b"}]}\n```');
    expect(html).toMatch(/<div class="post-diagram not-prose" data-diagram="[^"]+"><figure class="post-chart-static"><ol><li>a<\/li><li>b<\/li><\/ol><\/figure><\/div>/);
  });
});

describe('logAxisTicks', () => {
  it('linear ticks stay finite for values near the float limit', () => {
    const ticks = niceAxisTicks(0, 1.7e308);
    expect(ticks.every(Number.isFinite)).toBe(true);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks.length).toBeLessThan(1002);
  });

  it('returns decade ticks spanning the data', () => {
    expect(logAxisTicks([3, 4000])).toEqual({ lo: 1, hi: 10000, ticks: [1, 10, 100, 1000, 10000] });
  });

  it('widens a single-decade range to one full decade', () => {
    expect(logAxisTicks([5, 7])?.ticks).toEqual([1, 10]);
  });

  it('refuses values that are not strictly positive', () => {
    expect(logAxisTicks([0, 10])).toBeNull();
    expect(logAxisTicks([-1, 10])).toBeNull();
    expect(logAxisTicks([])).toBeNull();
  });

  it('refuses a lower bound that underflows to zero', () => {
    // 10 ** -324 is 0; multiplying it by ten forever never reaches the top.
    expect(logAxisTicks([5e-324])).toBeNull();
    expect(logAxisTicks([5e-324, 1])).toBeNull();
  });

  it('refuses an upper bound that overflows and a span too wide to draw', () => {
    expect(logAxisTicks([1, 1.7e308])).toBeNull();
    expect(logAxisTicks([1e-30, 1e30])).toBeNull();
  });

  it('accepts a wide but drawable range', () => {
    expect(logAxisTicks([1e-3, 1e5])?.ticks).toHaveLength(9);
  });
});

describe('chartFormat', () => {
  it('keeps the precision of the data (neon backfill: 0.12 s stays 0.12 s)', () => {
    const fmt = chartFormat({ unit: 's' }, [0.12, 10.11, 3.13]);
    expect([0.12, 10.11, 3.13].map(fmt.value)).toEqual(['0.12s', '10.11s', '3.13s']);
  });

  it('uses fixed precision when the spec sets it', () => {
    expect(chartFormat({ unit: 's', precision: 1 }, [0.12]).value(0.12)).toBe('0.1s');
  });

  it('keeps small CPU differences apart', () => {
    const fmt = chartFormat({ unit: ' cores' }, [0.01, 0.04, 1.2]);
    expect([0.01, 0.04, 1.2].map(fmt.value)).toEqual(['0.01 cores', '0.04 cores', '1.20 cores']);
  });

  it('puts currency first with cents', () => {
    for (const unit of ['$', 'USD', ' USD']) {
      const fmt = chartFormat({ unit }, [19.9, 0.3]);
      expect(fmt.value(19.9)).toBe('$19.90');
      expect(fmt.value(-5)).toBe('-$5.00');
      expect(fmt.exact(19.9)).toBe('$19.90');
    }
    expect(chartFormat({ unit: '$' }, [46, 63]).value(1213)).toBe('$1,213');
    expect(chartFormat({ unit: 'USD', precision: 2 }, [1]).value(-0.001)).toBe('$0.00');
    expect(chartFormat({ unit: '$' }, [2.4451, 0.06]).value(2.4451)).toBe('$2.45');
    expect(chartFormat({ unit: '$' }, [0.005, 0.062]).value(0.062)).toBe('$0.062');
    expect(chartFormat({ unit: '$', precision: 4 }, [0.0407]).value(0.0407)).toBe('$0.0407');
    expect(chartFormat({ unit: 'USD' }, []).exact(12345678.01)).toBe('$12,345,678.01');
  });

  it('shows one time unit per chart, stepping up only when every value stays >= 1', () => {
    const mixed = chartFormat({ unit: 'ms' }, [25.14, 2176]);
    expect([mixed.value(25.14), mixed.value(2176)]).toEqual(['25.14ms', '2,176.00ms']);
    const slow = chartFormat({ unit: 'ms' }, [1200, 13558]);
    expect([slow.value(1200), slow.value(13558)]).toEqual(['1.200s', '13.558s']);
    expect(slow.ticks([0, 5000, 10000, 15000])).toEqual(['0s', '5s', '10s', '15s']);
    expect(slow.exact(13558)).toBe('13,558ms');
    expect(chartFormat({ unit: 'us' }, [1500, 2500]).value(1500)).toBe('1.5ms');
    expect(chartFormat({ unit: 'min' }, [30, 500]).ticks([0, 250, 500])).toEqual(['0min', '250min', '500min']);
  });

  it('caps automatic decimals at 3 for other units', () => {
    expect(chartFormat({ unit: 's' }, [1.12345]).value(1.12345)).toBe('1.123s');
    expect(chartFormat({ unit: 's', precision: 5 }, [1.12345]).value(1.12345)).toBe('1.12345s');
    expect(chartFormat({ unit: 's' }, [1.12345]).exact(1.12345)).toBe('1.12345s');
  });

  it('picks the axis unit from the round tick values', () => {
    const fmt = chartFormat({ unit: 'ms' }, [8045.1, 181673.65]);
    expect(fmt.value(181673.65)).toBe('181,673.65ms');
    expect(fmt.ticks([0, 50000, 100000, 150000])).toEqual(['0s', '50s', '100s', '150s']);
    expect(fmt.ticks([0, 500, 1000])).toEqual(['0ms', '500ms', '1,000ms']);
  });

  it('converts to an explicit display unit', () => {
    const fmt = chartFormat({ unit: 's', displayUnit: 'min' }, [90, 300]);
    expect([fmt.value(90), fmt.value(300)]).toEqual(['1.5min', '5.0min']);
  });

  it('formats percent and free-form suffixes', () => {
    expect(chartFormat({ unit: '%' }, [42]).value(42)).toBe('42%');
    expect(chartFormat({ unit: '%' }, [0.5, 42]).value(42)).toBe('42.0%');
    expect(chartFormat({ unit: ' MB/s' }, [1234]).value(1234)).toBe('1,234 MB/s');
    expect(chartFormat({}, [3]).value(3)).toBe('3');
  });

  it('chooses tick decimals from the ticks, not the data', () => {
    expect(chartFormat({ unit: 's' }, [0.123]).ticks([0, 0.05, 0.1, 0.15])).toEqual(['0.00s', '0.05s', '0.10s', '0.15s']);
  });
});

describe('logSubTicks', () => {
  it('adds 2x and 5x ticks to short log axes only', () => {
    expect(logSubTicks([1, 10])).toEqual([1, 2, 5, 10]);
    expect(logSubTicks([0.1, 1, 10])).toEqual([0.1, 0.2, 0.5, 1, 2, 5, 10]);
    expect(logSubTicks([1, 10, 100, 1000])).toEqual([1, 10, 100, 1000]);
  });
});

describe('empirical CDF', () => {
  // falco-vs-tetragon-runtime-security-measured.md, kernel event to disk (ms)
  const tetragon = [0.21, 0.26, 0.32, 0.34, 0.37, 0.38, 0.39, 0.4, 0.42, 0.42, 0.44, 0.45, 0.46, 0.46, 0.47, 0.47, 0.52, 0.52, 0.52, 0.53, 0.54, 0.55, 0.56, 0.59, 0.6, 0.6, 0.62, 0.63, 0.63, 0.63, 0.66, 0.67, 0.69, 0.69, 0.72, 0.73, 0.76, 0.83, 0.84, 0.87, 0.88, 0.88, 0.88, 0.89, 0.91, 0.94, 0.97, 0.97, 0.97, 0.98, 1.0, 1.02, 1.05, 1.06, 1.06, 1.09, 1.11, 1.17, 1.2, 1.23, 1.26, 1.31, 1.31, 1.33, 1.34, 1.38, 1.4, 1.41, 2.12, 2.98];
  const falco = [0.51, 0.57, 0.74, 0.76, 0.77, 0.78, 0.8, 0.81, 0.83, 0.88, 0.89, 0.91, 0.98, 0.99, 1.04, 1.15, 1.15, 1.2, 1.35, 1.41, 1.63, 1.78, 1.79, 1.88, 1.93, 1.94, 1.95, 2.18, 2.44, 3.01, 3.13, 4.49, 5.96, 8.83, 9.59, 12.58, 20.95, 21.04, 21.23, 24.35];

  const stepAt = (samples: number[], v: number) => {
    const ys = empiricalCdf(samples).filter(([x]) => x === v).map(([, y]) => y);
    return [Math.min(...ys), Math.max(...ys)];
  };

  it('draws the p95 marker on the curve for the falco-vs-tetragon data', () => {
    for (const [samples, p95] of [[tetragon, 1.4], [falco, 21.04]] as const) {
      expect(percentile([...samples], 95)).toBe(p95);
      const [lower, upper] = stepAt([...samples], p95);
      expect(lower).toBeLessThan(0.95);
      expect(upper).toBeGreaterThanOrEqual(0.95);
    }
  });

  it('uses nearest rank for every percentile the chart can mark', () => {
    for (const p of [50, 90, 95, 99]) {
      const v = percentile(tetragon, p);
      const [lower, upper] = stepAt(tetragon, v);
      expect(lower).toBeLessThan(p / 100);
      expect(upper).toBeGreaterThanOrEqual(p / 100);
    }
  });

  it('rises from 0 to 1 without going down', () => {
    const pts = empiricalCdf([3, 1, 2, 2]);
    expect(pts[0]).toEqual([1, 0]);
    expect(pts.at(-1)).toEqual([3, 1]);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i][0]).toBeGreaterThanOrEqual(pts[i - 1][0]);
      expect(pts[i][1]).toBeGreaterThanOrEqual(pts[i - 1][1]);
    }
  });
});

describe('chartIssues', () => {
  const messages = (spec: unknown) => chartIssues(spec).map((i) => `${i.path}: ${i.message}`);

  it('reports series that do not match x', () => {
    expect(messages({ type: 'line', x: [25, 50, 100], series: [{ name: 'p95', data: [11, 18.1] }] })).toEqual([
      'series[0].data: has 2 values, expected 3 to match x; use null where the series has no value',
    ]);
    expect(messages({ type: 'line', series: [{ name: 'a', data: [1, 2] }, { name: 'b', data: [1] }] })[0]).toMatch(
      /^series\[1\]\.data: has 1 values, expected 2 to match series\[0\]/
    );
  });

  it('accepts null gaps that keep a line aligned with x', () => {
    expect(chartIssues({ type: 'line', x: ['a', 'b', 'c'], series: [{ name: 's', data: [1, 2, null] }] })).toEqual([]);
    expect(parseChartSpec('{"type":"line","series":[{"name":"s","data":[null]}]}')).toBeNull();
  });

  it('reports unknown fields, bad colors and duplicate names', () => {
    const out = messages({
      type: 'dots',
      refs: [],
      series: [
        { name: 'a', samples: [1], colour: 'red' },
        { name: 'a', samples: [2], color: 'not a color!' },
      ],
    });
    expect(out).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^refs: unknown field/),
        expect.stringMatching(/^series\[0\]\.colour: unknown field/),
        expect.stringMatching(/^series\[1\]\.color: must be a CSS color/),
        expect.stringMatching(/^series\[1\]\.name: duplicates series\[0\]\.name/),
      ])
    );
  });

  it('rejects an invalid median override and flags one outside the samples', () => {
    expect(parseChartSpec('{"type":"dots","series":[{"name":"a","samples":[1,2],"median":"x"}]}')).toBeNull();
    expect(messages({ type: 'dots', series: [{ name: 'a', samples: [1, 2], median: 9 }] })).toEqual([
      'series[0].median: 9 is outside the samples (1 to 2)',
    ]);
  });

  it('reports values a log scale cannot show', () => {
    expect(messages({ type: 'line', log: true, series: [{ name: 'a', data: [1, 0] }], refs: [{ value: -1 }] })).toEqual([
      'refs[0].value: is -1; a log scale needs values above 0',
      'series[0].data[1]: is 0; a log scale needs values above 0',
    ]);
    expect(messages({ type: 'cdf', log: true, series: [{ name: 'a', samples: [-2, 3] }] })).toHaveLength(1);
  });

  it('reports a percentile tick below its bar and bar series that match no row', () => {
    expect(
      messages({
        type: 'bar',
        tickLabel: 'p95',
        rows: [{ label: 'a', value: 10, tick: 8, series: 'x' }],
        series: [{ name: 'y', color: '#fff' }],
      })
    ).toEqual(['rows[0].tick: p95 8 is below the bar value 10', 'series[0].name: "y" matches no rows[].series']);
  });

  it('rejects shapes the renderer would crash on', () => {
    expect(parseChartSpec('{"type":"bar","rows":[{"label":"a","value":1}],"series":{}}')).toBeNull();
    expect(parseChartSpec('{"type":"line","x":3,"series":[{"name":"a","data":[1]}]}')).toBeNull();
    expect(parseChartSpec('{"type":"line","title":{},"series":[{"name":"a","data":[1]}]}')).toBeNull();
    expect(parseChartSpec('{"type":"line","series":[{"name":"a","data":[-1e308,1e308]}]}')).toBeNull();
    expect(parseChartSpec('{"type":"line","series":[{"data":[1]}]}')).not.toBeNull();
  });

  it('checks precision and displayUnit', () => {
    expect(messages({ type: 'bar', unit: '%', precision: 1.5, displayUnit: 's', rows: [{ label: 'a', value: 1 }] })).toEqual([
      'precision: must be an integer from 0 to 6',
      'displayUnit: needs a time unit (us, ms, s, min, h)',
    ]);
  });
});

describe('line chart annotations', () => {
  const LINE = {
    type: 'line',
    unit: 's',
    x: ['2026-05-05', '2026-05-06', '2026-05-07', '2026-05-08'],
    series: [{ name: 'lag', data: [1, 2, 9, 3] }],
    annotations: [
      { x: '2026-05-07', label: 'Public disclosure' },
      { x: '2026-05-08', label: 'Fix merged' },
    ],
  };

  it('accepts annotations on x entries or point numbers', () => {
    expect(chartIssues(LINE)).toEqual([]);
    const { x: _x, ...noX } = LINE;
    expect(chartIssues({ ...noX, annotations: [{ x: 3, label: 'deploy' }] })).toEqual([]);
  });

  it('reports annotations that mark no point or the same point twice', () => {
    expect(
      chartIssues({
        ...LINE,
        annotations: [
          { x: '2026-06-01', label: 'later' },
          { x: '2026-05-07', label: 'a' },
          { x: '2026-05-07', label: 'b', color: 'red' },
          { x: true, label: '' },
        ],
      }).map((i) => `${i.path}: ${i.message}`)
    ).toEqual([
      'annotations[0].x: "2026-06-01" is not in x',
      'annotations[2].color: unknown field "color"; allowed: x, label',
      'annotations[2].x: marks the same point as annotations[1]; join the labels',
      'annotations[3].label: must be a non-empty string',
      'annotations[3].x: must be an entry of x (or a point number when there is no x)',
    ]);
    expect(chartIssues({ ...LINE, annotations: 'x' })[0].fatal).toBe(true);
    expect(chartIssues({ type: 'bar', rows: [{ label: 'a', value: 1 }], annotations: [] })[0].message).toMatch(/unknown field/);
  });

  it('falls back to a code block instead of throwing on broken annotations', () => {
    expect(() => chartIssues({ ...LINE, x: 'bad' })).not.toThrow();
    expect(parseChartSpec(JSON.stringify({ ...LINE, x: 'bad' }))).toBeNull();
    expect(parseChartSpec(JSON.stringify({ ...LINE, annotations: [{ x: '2026-05-07' }] }))).toBeNull();
  });

  it('grows the chart for label rows instead of squeezing the plot', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { PostChart } = await import('@/components/post-chart-blocks');
    const n = 16;
    const spec = parseChartSpec(
      JSON.stringify({
        type: 'line',
        series: [{ name: 'v', data: [...Array(n).keys()] }],
        annotations: [...Array(n).keys()].map((i) => ({ x: i + 1, label: `Service deployment ${i}` })),
      })
    )!;
    const svg = renderToStaticMarkup(createElement(PostChart, { spec, initialWidth: 240 }));
    const cys = [...svg.matchAll(/<circle cx="[^"]+" cy="([^"]+)"/g)].map((m) => Number(m[1]));
    // Higher values sit higher: y falls as the data rises.
    expect(cys[0]).toBeGreaterThan(cys[n - 1]);
  });

  it('draws the marks and keeps the labels in the static table notes', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { PostChart } = await import('@/components/post-chart-blocks');
    const spec = parseChartSpec(JSON.stringify(LINE))!;
    for (const width of [720, 340]) {
      const svg = renderToStaticMarkup(createElement(PostChart, { spec, initialWidth: width }));
      expect(svg).toContain('>Public disclosure</text>');
      expect(svg).toContain('>Fix merged</text>');
      expect(svg.match(/stroke-dasharray="2 3"/g)).toHaveLength(2);
    }
    const html = parseMarkdown('```chart\n' + JSON.stringify(LINE) + '\n```');
    expect(html).toContain('<p>At 2026-05-07: Public disclosure</p>');
  });
});
