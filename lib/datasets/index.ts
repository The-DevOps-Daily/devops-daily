import { memcgTcpThrottle } from './memcg-tcp-throttle';
import { oneServerDoneRight } from './one-server-done-right';
import { readDatasetSnapshot } from './snapshot';
import type { Dataset, DatasetCell, DatasetDefinition, DatasetTable } from './types';

export type { Dataset, DatasetTable } from './types';

const SITE_URL = 'https://devops-daily.com';
const ORGANIZATION = {
  '@type': 'Organization',
  '@id': `${SITE_URL}/#organization`,
  name: 'DevOps Daily',
  url: SITE_URL,
};

// Newest first. Add a dataset here only when its post is public.
const DEFINITIONS: DatasetDefinition[] = [memcgTcpThrottle, oneServerDoneRight];

function load(definition: DatasetDefinition): Dataset {
  const snapshot = readDatasetSnapshot(definition.slug);
  const { repo, commit, commitDate } = snapshot.source;
  const repoUrl = `https://github.com/${repo}`;
  const { build, ...meta } = definition;
  return {
    ...meta,
    ...build(snapshot),
    // Results can be committed before the page goes live.
    dateModified: commitDate > meta.datePublished ? commitDate : meta.datePublished,
    license: { ...licenseOf(snapshot.text('LICENSE')), file: `${repoUrl}/blob/${commit}/LICENSE` },
    repo: { name: repo, url: repoUrl, commit, commitDate, commitUrl: `${repoUrl}/tree/${commit}` },
  };
}

// The licence comes from the repo's own LICENSE file, so the page cannot
// claim a different one.
const LICENSES = [
  { pattern: /^MIT License\b/, name: 'MIT', url: 'https://opensource.org/license/mit' },
];

function licenseOf(text: string): { name: string; url: string } {
  const match = LICENSES.find((license) => license.pattern.test(text.trim()));
  if (!match) throw new Error(`Unknown LICENSE: ${text.trim().split('\n')[0]}`);
  return { name: match.name, url: match.url };
}

let cache: Dataset[] | null = null;

export function getAllDatasets(): Dataset[] {
  cache ??= DEFINITIONS.map(load).sort((a, b) => b.datePublished.localeCompare(a.datePublished));
  return cache;
}

export function getDataset(slug: string): Dataset | undefined {
  return getAllDatasets().find((dataset) => dataset.slug === slug);
}

export function datasetPath(dataset: Pick<Dataset, 'slug'>): string {
  return `/data/${dataset.slug}`;
}

export const DATASET_JSON_FILE = 'dataset.json';

export interface DatasetDownload {
  file: string;
  path: string;
  format: 'CSV' | 'JSON';
  encodingFormat: string;
  title: string;
}

export function datasetDownloads(dataset: Dataset): DatasetDownload[] {
  return [
    {
      file: DATASET_JSON_FILE,
      path: `${datasetPath(dataset)}/${DATASET_JSON_FILE}`,
      format: 'JSON',
      encodingFormat: 'application/json',
      title: 'All tables and metadata',
    },
    ...dataset.tables.map((table) => ({
      file: `${table.id}.csv`,
      path: `${datasetPath(dataset)}/${table.id}.csv`,
      format: 'CSV' as const,
      encodingFormat: 'text/csv',
      title: table.title,
    })),
  ];
}

function csvCell(value: DatasetCell): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV with the column keys as the header row. */
export function tableToCsv(table: DatasetTable): string {
  const keys = table.columns.map((column) => column.key);
  const lines = [
    keys.join(','),
    ...table.rows.map((row) => keys.map((k) => csvCell(row[k] ?? null)).join(',')),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

export function datasetToJson(dataset: Dataset) {
  return {
    name: dataset.title,
    description: dataset.description,
    url: `${SITE_URL}${datasetPath(dataset)}`,
    measuredOn: dataset.measuredOn,
    dateModified: dataset.dateModified,
    license: dataset.license,
    creator: { name: 'DevOps Daily', url: SITE_URL },
    source: { repository: dataset.repo.url, commit: dataset.repo.commit },
    article: `${SITE_URL}${dataset.post.path}`,
    environment: Object.fromEntries(dataset.environment.map((fact) => [fact.label, fact.value])),
    method: dataset.method,
    limits: dataset.limits,
    tables: dataset.tables.map((table) => ({
      id: table.id,
      title: table.title,
      description: table.description,
      csv: `${SITE_URL}${datasetPath(dataset)}/${table.id}.csv`,
      columns: table.columns.map(({ key, label }) => ({ key, label })),
      rows: table.rows,
    })),
  };
}

export function datasetJsonLd(dataset: Dataset, image: string) {
  const url = `${SITE_URL}${datasetPath(dataset)}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': `${url}#dataset`,
    name: dataset.title,
    description: dataset.description,
    url,
    image: image.startsWith('http') ? image : `${SITE_URL}${image}`,
    keywords: dataset.keywords,
    datePublished: dataset.datePublished,
    dateModified: dataset.dateModified,
    temporalCoverage: dataset.measuredOn,
    license: dataset.license.url,
    isAccessibleForFree: true,
    creator: ORGANIZATION,
    publisher: ORGANIZATION,
    variableMeasured: dataset.variablesMeasured,
    measurementTechnique: dataset.method,
    isBasedOn: dataset.repo.commitUrl,
    subjectOf: {
      '@type': 'BlogPosting',
      headline: dataset.post.title,
      url: `${SITE_URL}${dataset.post.path}`,
    },
    distribution: datasetDownloads(dataset).map((download) => ({
      '@type': 'DataDownload',
      name: download.title,
      encodingFormat: download.encodingFormat,
      contentUrl: `${SITE_URL}${download.path}`,
    })),
  };
}
