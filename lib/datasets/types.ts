import type { ChartSpec } from '../post-charts';
import type { DatasetSnapshot } from './snapshot';

export type DatasetCell = string | number | boolean | null;

export interface DatasetColumn {
  /** CSV header and JSON key; carries the unit, e.g. `p95_ms`. */
  key: string;
  /** Column header on the page. */
  label: string;
  numeric?: boolean;
  /** Long text that may wrap; other cells stay on one line. */
  wrap?: boolean;
}

export interface DatasetTable {
  /** File name of the CSV download: `/data/<slug>/<id>.csv`. */
  id: string;
  title: string;
  description: string;
  columns: DatasetColumn[];
  rows: Record<string, DatasetCell>[];
}

export interface DatasetChart {
  spec: ChartSpec;
  /** The table the chart is drawn from. */
  tableId: string;
}

export interface DatasetFact {
  label: string;
  value: string;
}

export interface Dataset {
  slug: string;
  title: string;
  /** One or two sentences for meta tags, the index card and JSON-LD. */
  description: string;
  keywords: string[];
  /** Topic used to pick the cover art. */
  coverCategory: string;
  /** Cover background, as in post frontmatter; defaults to 'blueprint'. */
  coverArt?: string;
  /** Day the measurements were taken (YYYY-MM-DD). */
  measuredOn: string;
  /** Day the page went public, the companion post's date (YYYY-MM-DD). */
  datePublished: string;
  /** The later of datePublished and the results commit date. */
  dateModified: string;
  /** From the repo's LICENSE file; `file` links to it at the snapshot commit. */
  license: { name: string; url: string; file: string };
  repo: { name: string; url: string; commit: string; commitDate: string; commitUrl: string };
  post: { title: string; path: string };
  /** Columns that JSON-LD lists as variablesMeasured. */
  variablesMeasured: string[];
  environment: DatasetFact[];
  method: string[];
  findings: string[];
  limits: string[];
  tables: DatasetTable[];
  charts: DatasetChart[];
}

/** What a dataset module provides before the snapshot is attached. */
export interface DatasetDefinition {
  slug: string;
  title: string;
  description: string;
  keywords: string[];
  coverCategory: string;
  datePublished: string;
  post: { title: string; path: string };
  build: (
    snapshot: DatasetSnapshot
  ) => Pick<
    Dataset,
    | 'measuredOn'
    | 'variablesMeasured'
    | 'environment'
    | 'method'
    | 'findings'
    | 'limits'
    | 'tables'
    | 'charts'
  >;
}
