import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, Database, ExternalLink } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { datasetDownloads, datasetPath, getAllDatasets } from '@/lib/datasets';
import { toJsonLd } from '@/lib/json-ld';

const TITLE = 'Measured Data from DevOps Daily Benchmarks and Experiments';
const DESCRIPTION =
  "Results tables from the experiments behind our measured posts, with the method, environment and versions, and CSV and JSON downloads built from each demo repo's committed result files.";
const IMAGE = '/images/data/index.jpg';
const SITE_URL = 'https://devops-daily.com';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | DevOps Daily` },
  description: DESCRIPTION,
  alternates: { canonical: '/data' },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/data',
    type: 'website',
    images: [{ url: IMAGE, width: 1200, height: 630, alt: TITLE }],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: [IMAGE],
  },
};

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

// Data we publish on its own site rather than under /data.
const ELSEWHERE = [
  {
    title: 'Neon vs Supabase Benchmarks',
    url: 'https://postgres-benchmarks.devops-daily.com/',
    description:
      'Project creation, branching, cold starts and query latency on two managed Postgres platforms, with raw results in the repo.',
  },
];

export default function DataIndexPage() {
  const datasets = getAllDatasets();
  const catalog = {
    '@context': 'https://schema.org',
    '@type': 'DataCatalog',
    name: TITLE,
    description: DESCRIPTION,
    url: `${SITE_URL}/data`,
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'DevOps Daily',
      url: SITE_URL,
    },
    dataset: datasets.map((dataset) => ({
      '@type': 'Dataset',
      name: dataset.title,
      description: dataset.description,
      url: `${SITE_URL}${datasetPath(dataset)}`,
    })),
  };

  return (
    <div className="min-h-screen">
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Data', url: '/data' },
        ]}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(catalog) }} />

      <PageHero
        title="Measured data"
        accentWord="data"
        description="The numbers behind our measured posts: what we ran, where, on which versions, and every result table as CSV and JSON. Each dataset comes from the demo repo's committed results, and the scripts are there so you can run the same tests."
        icon={Database}
        breadcrumbs={[{ label: 'Data' }]}
        stats={[{ label: 'datasets', value: datasets.length }]}
      />

      <div className="container mx-auto space-y-12 px-4 py-8">
        <section aria-labelledby="datasets">
          <h2 id="datasets" className="sr-only">
            Datasets
          </h2>
          <ul className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {datasets.map((dataset) => (
              <li key={dataset.slug} className="flex flex-col rounded-lg border border-border p-5">
                <h3 className="text-lg font-semibold leading-snug">
                  <Link href={datasetPath(dataset)} className="hover:text-primary">
                    {dataset.title}
                  </Link>
                </h3>
                <p className="mt-2 flex-1 text-sm text-muted-foreground">{dataset.description}</p>
                <p className="mt-3 text-xs text-muted-foreground">
                  Measured {DATE.format(new Date(`${dataset.measuredOn}T00:00:00Z`))} ·{' '}
                  {dataset.tables.length} tables · {dataset.license.name} license ·{' '}
                  {datasetDownloads(dataset)
                    .map((download) => download.format)
                    .filter((format, index, all) => all.indexOf(format) === index)
                    .join(' and ')}
                </p>
                <div className="mt-4 flex flex-wrap gap-4 text-sm font-medium">
                  <Link
                    href={datasetPath(dataset)}
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    View the data
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link href={dataset.post.path} className="text-muted-foreground hover:underline">
                    Read the post
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="elsewhere">
          <h2 id="elsewhere" className="mb-4 text-xl font-bold">
            Also published
          </h2>
          <ul className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {ELSEWHERE.map((item) => (
              <li key={item.url} className="rounded-lg border border-border p-5">
                <a
                  href={item.url}
                  className="inline-flex items-center gap-1 text-lg font-semibold hover:text-primary"
                >
                  {item.title}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
                <p className="mt-2 text-sm text-muted-foreground">{item.description}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
