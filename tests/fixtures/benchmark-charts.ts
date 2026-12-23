/** One spec of each chart type added for benchmark data, shared by the chart tests. */

export const INTERVAL = {
  type: 'interval',
  title: 'Per-client lag',
  unit: 's',
  rows: [
    { label: '15 s', n: 3000, p50: 7.94, p95: 14.84, p99: 15.43, max: 16.02 },
    { label: '1 s', n: 6000, p50: 1.05, p95: 1.69, p99: 1.89, max: 2.01 },
  ],
} as const;

export const SLOPE = {
  type: 'slope',
  unit: ' cores',
  precision: 3,
  x: ['Before', 'After'],
  series: [
    { name: 'Rep 1', data: [1.040599, 0.387958] },
    { name: 'Rep 2', data: [0.916231, 0.388663] },
  ],
  showDelta: true,
  summaryStatistic: 'mean',
} as const;

export const STACKED = {
  type: 'stacked-bar',
  unit: '$',
  precision: 2,
  x: ['20/day', '2,000/day'],
  series: [
    { name: 'OpenSearch', data: [19.6, 19.6] },
    { name: 'Tokens', data: [0.3, 29.91] },
  ],
  showPercentages: true,
} as const;

export const GROUPED = {
  type: 'bar',
  grouped: true,
  unit: '$',
  rows: [
    { label: '20 branches', series: 'A', value: 19 },
    { label: '20 branches', series: 'B', value: 35 },
    { label: '100 branches', series: 'A', value: 69 },
    { label: '100 branches', series: 'B', value: 160 },
  ],
} as const;

export const FACETS = {
  type: 'facets',
  chart: 'bar',
  unit: 'ms',
  log: true,
  panels: [
    {
      title: 'Exact match',
      rows: [
        { label: 'Elasticsearch', value: 11.8 },
        { label: 'Loki', value: 20121 },
      ],
    },
    {
      title: 'Full text',
      rows: [
        { label: 'Elasticsearch', value: 9.4 },
        { label: 'Loki', value: 20799 },
      ],
    },
  ],
} as const;

export const FACETS_DOTS = {
  type: 'facets',
  chart: 'dots',
  unit: 's',
  sharedScale: false,
  panels: [
    { title: 'A', series: [{ name: 'x', samples: [1, 2, 2, 2, 3] }] },
    { title: 'B', series: [{ name: 'x', samples: [5, 6, 7] }] },
  ],
} as const;

export const BENCHMARK_FIXTURES = { INTERVAL, SLOPE, STACKED, GROUPED, FACETS, FACETS_DOTS };
