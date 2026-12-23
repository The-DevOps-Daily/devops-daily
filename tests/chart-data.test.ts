import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseMarkdown } from '@/lib/markdown';
import { toPortableMarkdown } from '@/lib/portable-markdown';
import { findBlocks } from '@/lib/post-blocks';
import {
  CHART_TYPES,
  chartIssues,
  chartColor,
  contrastRatio,
  parseChartSpec,
  type ChartSpec,
} from '@/lib/post-charts';
import { graphNodes, parseDiagramSpec } from '@/lib/post-diagram';
import { chartCsv, chartStaticHtml, chartSummary, chartTable, csvFileName } from '@/lib/chart-data';
import { stepPoint, type ChartPoint } from '@/components/chart-tooltip';
import { PostChart } from '@/components/post-chart-blocks';
import { DiagramBlock } from '@/components/post-diagram-blocks';

// One rule per line with no optional whitespace, however the file is formatted.
const DIAGRAM_STYLES = readFileSync(join(process.cwd(), 'app/post-diagrams.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/\s*([:;{},>])\s*/g, '$1')
  .replace(/}/g, '}\n');
import { BENCHMARK_FIXTURES } from './fixtures/benchmark-charts';

const BAR: ChartSpec = {
  type: 'bar',
  title: 'Ingest throughput',
  unit: ' lines/s',
  rows: [
    { label: 'OpenObserve', value: 219307, tick: 230000 },
    { label: 'Loki', value: 111732 },
  ],
  tickLabel: 'p95',
  refs: [{ value: 150000, label: 'target' }],
  method: '30M lines, 8 concurrent requests',
  source: {
    label: 'Benchmark repository',
    url: 'https://github.com/The-DevOps-Daily/log-engine-benchmark',
  },
};

const DOTS: ChartSpec = {
  type: 'dots',
  unit: 's',
  series: [
    { name: 'No agent', samples: [4.26, 3.12, 3.17] },
    { name: 'Beyla, =cmd', samples: [5.1, 5.3] },
  ],
};

describe('chart data', () => {
  it('builds a table with exact values, units and markers', () => {
    const t = chartTable(BAR);
    expect(t.columns.map((c) => c.label)).toEqual(['Label', 'Value', 'p95']);
    expect(t.rows[0]).toEqual(['OpenObserve', '219,307 lines/s', '230,000 lines/s']);
    expect(t.rows[1]).toEqual(['Loki', '111,732 lines/s', '']);
    expect(t.notes).toEqual(['target: 150,000 lines/s']);
  });

  it('summarises samples with counts, median and p95, and lists short sample sets', () => {
    const t = chartTable(DOTS);
    expect(t.columns.map((c) => c.label)).toEqual([
      'Series',
      'Samples',
      'Min',
      'Median',
      'p95',
      'Max',
      'Values',
    ]);
    expect(t.rows[0]).toEqual([
      'No agent',
      '3',
      '3.12s',
      '3.17s',
      '4.26s',
      '4.26s',
      '4.26s, 3.12s, 3.17s',
    ]);
  });

  it('writes raw samples to CSV, quoting commas and defusing formulas', () => {
    const csv = chartCsv(DOTS).split('\r\n');
    expect(csv[0]).toBe('series,sample,value,unit');
    expect(csv[1]).toBe('No agent,1,4.26,s');
    expect(csv).toContain(`"Beyla, =cmd",1,5.1,s`);
    expect(chartCsv({ type: 'bar', rows: [{ label: '=SUM(A1)', value: -2 }] })).toBe(
      "label,value\r\n'=SUM(A1),-2\r\n"
    );
  });

  it('writes one CSV row per line point, keeping gaps empty', () => {
    const csv = chartCsv({ type: 'line', x: ['a', 'b'], series: [{ name: 's', data: [1, null] }] });
    expect(csv).toBe('x,series,value\r\na,s,1\r\nb,s,\r\n');
  });

  it('names the CSV after the title', () => {
    expect(csvFileName(BAR)).toBe('ingest-throughput.csv');
    expect(csvFileName(DOTS)).toBe('chart-data.csv');
  });

  it('generates a summary unless the author wrote one', () => {
    expect(chartSummary(BAR)).toBe(
      'Bar chart. 2 bars. Highest: OpenObserve, 219,307 lines/s. Lowest: Loki, 111,732 lines/s.'
    );
    expect(chartSummary(DOTS)).toContain('No agent: 3 samples from 3.12s to 4.26s, median 3.17s.');
    expect(chartSummary({ ...BAR, summary: 'OpenObserve ingests twice as fast.' })).toBe(
      'OpenObserve ingests twice as fast.'
    );
  });

  it('puts the escaped table, method and source into the static HTML', () => {
    const html = chartStaticHtml({ ...BAR, title: 'A <b>bold</b> title' });
    expect(html).toContain('<caption>A &lt;b&gt;bold&lt;/b&gt; title</caption>');
    expect(html).toContain('<th scope="row">OpenObserve</th><td class="num">219,307 lines/s</td>');
    expect(html).toContain('<p>Method: 30M lines, 8 concurrent requests</p>');
    expect(html).toContain('href="https://github.com/The-DevOps-Daily/log-engine-benchmark"');
  });

  it('keeps the static table through the markdown sanitizer', () => {
    const html = parseMarkdown('```chart\n' + JSON.stringify(BAR) + '\n```');
    expect(html).toMatch(/data-chart="[^"]+"><figure class="post-chart-static">/);
    expect(html).toContain('<td class="num">111,732 lines/s</td>');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});

describe('robustness', () => {
  it('builds static HTML for specs with non-fatal gaps', () => {
    const spec = {
      type: 'line',
      series: [{ data: [1, 2] }],
      source: { url: 'https://example.com' },
    } as unknown as ChartSpec;
    expect(() => chartStaticHtml(spec)).not.toThrow();
    expect(chartStaticHtml(spec)).not.toContain('example.com');
    expect(parseMarkdown('```chart\n' + JSON.stringify(spec) + '\n```')).toContain(
      'post-chart-static'
    );
  });

  it('defuses formulas in any non-number CSV cell', () => {
    const spec = {
      type: 'line',
      x: [['=1+1']],
      series: [{ name: 's', data: [1] }],
    } as unknown as ChartSpec;
    expect(chartCsv(spec)).toContain("'=1+1");
  });

  it('ignores a stale index after the points change', () => {
    const pts: ChartPoint[] = [0, 1].map((x) => ({ x, y: 0, group: x, title: '', lines: [] }));
    expect(stepPoint(pts, 7, 'ArrowUp')).toBe(1);
    expect(stepPoint(pts, 7, 'ArrowDown')).toBe(0);
  });

  it('escapes brackets and parentheses in portable source links', () => {
    const md = toPortableMarkdown(
      '```chart\n' +
        JSON.stringify({
          ...BAR,
          source: { label: 'Data [v2]', url: 'https://example.com/data)2026' },
        }) +
        '\n```'
    );
    expect(md).toContain('Source: [Data \\[v2\\]](https://example.com/data%292026)');
  });
});

describe('method, source and summary fields', () => {
  it('carry over to the portable markdown', () => {
    const md = toPortableMarkdown('```chart\n' + JSON.stringify(BAR) + '\n```');
    expect(md).toContain('*Method: 30M lines, 8 concurrent requests*');
    expect(md).toContain(
      'Source: [Benchmark repository](https://github.com/The-DevOps-Daily/log-engine-benchmark)'
    );
  });

  const msgs = (spec: unknown) =>
    chartIssues(spec).map((i) => `${i.path}: ${i.message}${i.fatal ? ' (fatal)' : ''}`);

  it('accepts them', () => {
    expect(chartIssues({ ...BAR, summary: 'x' })).toEqual([]);
  });

  it('reports a bad source and empty strings', () => {
    expect(
      msgs({ ...BAR, method: '', source: { label: 'Repo', url: 'javascript:alert(1)', extra: 1 } })
    ).toEqual([
      'method: must be a non-empty string',
      'source.extra: unknown field "extra"; allowed: label, url',
      'source.url: must be an http(s) URL',
    ]);
    expect(msgs({ ...BAR, source: 'https://example.com' })).toEqual([
      'source: must be an object { label, url } (fatal)',
    ]);
    expect(msgs({ ...BAR, source: { url: 'https://example.com' } })).toEqual([
      'source.label: must be a non-empty string',
    ]);
  });
});

describe('chart colors', () => {
  it('maps the old palette to theme tokens', () => {
    expect(chartColor('#F59E0B', 0)).toBe('var(--chart-3, #d97706)');
    expect(chartColor(undefined, 1)).toBe('var(--chart-2, #0284c7)');
  });

  it('keeps author colors at 3:1 against both themes', () => {
    for (const c of [
      '#94a3b8',
      '#ffffff',
      '#181717',
      '#ff9900',
      '#ef4444',
      '#fdba74',
      '#c0c0c0',
      '#fff8',
      '#fdba74cc',
    ]) {
      const out = chartColor(c, 0);
      expect(out).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastRatio(out, '#fdfdfd'), `${c} -> ${out} on white`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(out, '#09090b'), `${c} -> ${out} on black`).toBeGreaterThanOrEqual(3);
    }
    expect(chartColor('#0080ff', 0)).toBe('#0080ff');
  });

  it('meets AA for the marker text and diagram muted text', () => {
    expect(contrastRatio('#b45309', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#fbbf24', '#09090b')).toBeGreaterThanOrEqual(4.5);
    const muted = /--pd-muted:(#[0-9a-f]{6})/.exec(DIAGRAM_STYLES)![1];
    for (const bg of ['#fbfaf7', '#ffffff', '#efeae0'])
      expect(contrastRatio(muted, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps diagram text in accent and tone colors at 4.5:1 in both themes', () => {
    const [light, dark] = DIAGRAM_STYLES.split('.dark .pdiag{');
    const token = (css: string, name: string) =>
      new RegExp(`--pd-${name}:(#[0-9a-f]{6})`).exec(css)![1];
    // Tinted step-number and fill backgrounds: the tone mixed 16% into the card.
    const tint = (tone: string, card: string, p = 0.16) =>
      '#' +
      [1, 3, 5]
        .map((i) =>
          Math.round(
            parseInt(tone.slice(i, i + 2), 16) * p + parseInt(card.slice(i, i + 2), 16) * (1 - p)
          )
            .toString(16)
            .padStart(2, '0')
        )
        .join('');
    for (const [css, card, bg] of [
      [light, '#ffffff', '#fbfaf7'],
      [dark, '#131a24', '#0f141d'],
    ]) {
      for (const [ink, tone] of [
        ['accent-ink', 'accent'],
        ['green-ink', 'green'],
        ['red-ink', 'red'],
        ['amber-ink', 'amber'],
      ]) {
        const c = token(css, ink);
        for (const b of [card, bg, tint(token(css, tone), card)])
          expect(contrastRatio(c, b), `${ink} ${c} on ${b}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // The accent itself never colors text.
    expect(DIAGRAM_STYLES).not.toMatch(
      /\.pd-(step-number|edge-label|seq-num|seq-label)[^{]*\{[^}]*(?:[^-]color|fill):var\(--pd-accent\)/
    );
  });
});

describe('tooltip keyboard navigation', () => {
  const pt = (x: number, group: number): ChartPoint => ({ x, y: 0, group, title: '', lines: [] });
  const pts = [pt(1, 0), pt(5, 0), pt(9, 0), pt(2, 1), pt(8, 1)];

  it('steps, jumps between groups and clamps at the ends', () => {
    expect(stepPoint(pts, null, 'ArrowRight')).toBe(0);
    expect(stepPoint(pts, null, 'ArrowLeft')).toBe(4);
    expect(stepPoint(pts, 2, 'ArrowRight')).toBe(3);
    expect(stepPoint(pts, 4, 'ArrowRight')).toBe(4);
    expect(stepPoint(pts, 2, 'ArrowDown')).toBe(4);
    expect(stepPoint(pts, 3, 'ArrowUp')).toBe(0);
    expect(stepPoint(pts, 0, 'ArrowUp')).toBe(0);
    expect(stepPoint(pts, 1, 'End')).toBe(4);
  });

  it('treats Up and Down as previous and next with one group', () => {
    const one = [pt(1, 0), pt(2, 0)];
    expect(stepPoint(one, 0, 'ArrowDown')).toBe(1);
    expect(stepPoint(one, 1, 'ArrowUp')).toBe(0);
  });
});

function contentFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return contentFiles(full);
    return /\.mdx?$/.test(e.name) ? [full] : [];
  });
}

const BROKEN = /="[^"]*\b(NaN|undefined|Infinity)\b[^"]*"|>[^<]*\b(NaN|undefined)\b[^<]*</;

const VARIANTS: Record<string, object> = {
  interval: { log: true },
  slope: {
    x: ['a', 'b', 'c'],
    series: [{ name: 's', data: [1, 3, 2] }],
    showDelta: false,
    summaryStatistic: 'median',
  },
  'stacked-bar': { normalized: true, showTotals: false },
  bar: { refs: [{ value: 100, label: 'budget' }] },
  facets: { sharedScale: false },
};

describe('every chart and diagram in content/', () => {
  const blocks = contentFiles(join(process.cwd(), 'content')).flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    return /```(chart|diagram)/.test(text) ? findBlocks(text).map((b) => ({ ...b, file })) : [];
  });
  const charts = [
    ...blocks.flatMap((b) => {
      const spec = b.kind === 'chart' ? parseChartSpec(b.body) : null;
      return spec ? [{ ...b, spec }] : [];
    }),
    // Every chart type renders here even before a post uses it.
    ...Object.entries(BENCHMARK_FIXTURES).flatMap(([name, fixture]) =>
      [fixture, { ...fixture, title: `${name} variant`, ...VARIANTS[fixture.type] }].map((f) => ({
        file: `fixture ${name}`,
        line: 0,
        spec: parseChartSpec(JSON.stringify(f)) as ChartSpec,
      }))
    ),
  ];

  it('finds the published charts and covers every chart type', () => {
    expect(charts.length).toBeGreaterThan(100);
    expect(charts.every((c) => c.spec)).toBe(true);
    expect(new Set(charts.map((c) => c.spec.type))).toEqual(new Set(CHART_TYPES));
  });

  it('renders each chart on desktop and phone widths without NaN or undefined', () => {
    for (const { file, line, spec } of charts) {
      for (const width of [720, 500, 340]) {
        const html = renderToStaticMarkup(createElement(PostChart, { spec, initialWidth: width }));
        expect(html, `${file}:${line} at ${width}px`).not.toMatch(BROKEN);
        if (spec.type === 'bar' && spec.rows.every((r) => r.value >= 0 && (r.tick ?? 0) >= 0)) {
          // Positive bars all start at the zero baseline, right of their labels.
          const starts = new Set(
            [...html.matchAll(/<rect x="([^"]+)"[^>]*rx="3"/g)].map((m) => m[1])
          );
          expect(starts.size, `${file}:${line} bar starts at ${width}px`).toBe(1);
        }
      }
      const statics = chartStaticHtml(spec) + chartCsv(spec) + chartSummary(spec);
      expect(statics, `${file}:${line} static`).not.toMatch(/\b(NaN|undefined|Infinity)\b/);
    }
  }, 300_000);

  it('renders each diagram at desktop and phone widths, with every graph node focusable', () => {
    for (const b of blocks.filter((x) => x.kind === 'diagram')) {
      const spec = parseDiagramSpec(b.body);
      expect(spec, `${b.file}:${b.line}`).not.toBeNull();
      if (!spec) continue;
      for (const width of [720, 500, 340]) {
        const html = renderToStaticMarkup(
          createElement(DiagramBlock, { spec, initialWidth: width })
        );
        expect(html, `${b.file}:${b.line} at ${width}px`).not.toMatch(BROKEN);
      }
      const html = renderToStaticMarkup(createElement(DiagramBlock, { spec }));
      if (spec.type === 'graph') {
        const nodes = graphNodes(spec).length;
        expect(
          html.match(/class="pd-node pd-clickable[^"]*"[^>]*tabindex="0"[^>]*role="button"/g)
            ?.length,
          `${b.file}:${b.line}`
        ).toBe(nodes);
      }
    }
  }, 120_000);
});

describe('diagram motion', () => {
  it('runs no endless animation except on a selected graph path', () => {
    const endless = DIAGRAM_STYLES.split('\n').filter((l) => /infinite/.test(l));
    expect(endless).toEqual([expect.stringContaining('.pd-edge-flow.hot{')]);
  });

  it('has a static highlight for graph and branch traces under reduced motion', () => {
    expect(DIAGRAM_STYLES).toContain('.pdiag.pd-static-trace .pd-edge,');
    expect(DIAGRAM_STYLES).toContain('.pdiag.pd-static-trace .pd-tlink-flow{');
  });
});
