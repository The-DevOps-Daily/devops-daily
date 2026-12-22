import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ArrowRight, Database, Download, GitCommit } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { PostChart } from '@/components/post-chart-blocks';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { DatasetTableView } from '@/components/data/dataset-table';
import {
  datasetDownloads,
  datasetJsonLd,
  datasetPath,
  getAllDatasets,
  getDataset,
} from '@/lib/datasets';
import { getSocialImagePath } from '@/lib/image-utils';
import { toJsonLd } from '@/lib/json-ld';
import { truncateMetaDescription } from '@/lib/meta-description';
import { detailPageMetadata } from '@/lib/metadata-utils';

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllDatasets().map((dataset) => ({ slug: dataset.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const dataset = getDataset(slug);
  if (!dataset) return {};
  return detailPageMetadata({
    path: datasetPath(dataset),
    title: `${dataset.title} | DevOps Daily Data`,
    description: truncateMetaDescription(dataset.description),
    image: getSocialImagePath(dataset.slug, 'data'),
    imageAlt: dataset.title,
    ogType: 'website',
  });
}

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

export default async function DatasetPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const dataset = getDataset(slug);
  if (!dataset) notFound();

  const path = datasetPath(dataset);
  const downloads = datasetDownloads(dataset);
  const rowCount = dataset.tables.reduce((sum, table) => sum + table.rows.length, 0);
  const shortCommit = dataset.repo.commit.slice(0, 7);
  const measured = DATE.format(new Date(`${dataset.measuredOn}T00:00:00Z`));
  const committed = DATE.format(new Date(dataset.repo.commitDate));
  const tableTitle = new Map(dataset.tables.map((table) => [table.id, table.title]));

  return (
    <div className="min-h-screen">
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Data', url: '/data' },
          { name: dataset.title, url: path },
        ]}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: toJsonLd(datasetJsonLd(dataset, getSocialImagePath(dataset.slug, 'data'))),
        }}
      />

      <PageHero
        title={dataset.title}
        description={dataset.description}
        icon={Database}
        badge="Dataset"
        breadcrumbs={[{ label: 'Data', href: '/data' }, { label: dataset.title }]}
        stats={[
          { label: 'tables', value: dataset.tables.length },
          { label: 'rows', value: rowCount },
          { label: 'measured', value: measured },
        ]}
      />

      <div className="container mx-auto grid grid-cols-1 gap-10 px-4 py-8 lg:grid-cols-12">
        <div className="min-w-0 space-y-12 lg:col-span-9">
          <section aria-labelledby="findings">
            <h2 id="findings" className="mb-3 text-2xl font-bold">
              Key results
            </h2>
            <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed">
              {dataset.findings.map((finding) => (
                <li key={finding}>{finding}</li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">
              The full write-up is in the post{' '}
              <Link href={dataset.post.path} className="font-medium text-primary hover:underline">
                {dataset.post.title}
              </Link>
              .
            </p>
          </section>

          {dataset.charts.length > 0 && (
            <section aria-labelledby="charts">
              <h2 id="charts" className="mb-1 text-2xl font-bold">
                Charts
              </h2>
              <p className="text-sm text-muted-foreground">
                Each chart is drawn from one of the tables below, which hold the exact values.
              </p>
              {dataset.charts.map((chart) => (
                <div key={chart.spec.title}>
                  <PostChart spec={chart.spec} footer={false} />
                  <p className="-mt-6 mb-8 text-xs text-muted-foreground">
                    Data:{' '}
                    <a href={`#${chart.tableId}`} className="underline underline-offset-2">
                      {tableTitle.get(chart.tableId)}
                    </a>
                  </p>
                </div>
              ))}
            </section>
          )}

          <section aria-labelledby="results" className="space-y-10">
            <h2 id="results" className="text-2xl font-bold">
              Results
            </h2>
            {dataset.tables.map((table) => (
              <DatasetTableView key={table.id} table={table} csvPath={`${path}/${table.id}.csv`} />
            ))}
          </section>

          <section aria-labelledby="method">
            <h2 id="method" className="mb-3 text-2xl font-bold">
              How it was measured
            </h2>
            <ol className="list-decimal space-y-2 pl-5 leading-relaxed">
              {dataset.method.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <h3 className="mb-2 mt-8 text-lg font-semibold">Environment</h3>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-border p-4 text-sm sm:grid-cols-[max-content_1fr]">
              <dt className="font-medium text-muted-foreground">Measured on</dt>
              <dd>{measured}</dd>
              {dataset.environment.map((fact) => (
                <div key={fact.label} className="contents">
                  <dt className="font-medium text-muted-foreground">{fact.label}</dt>
                  <dd className="break-words">{fact.value}</dd>
                </div>
              ))}
              <dt className="font-medium text-muted-foreground">Results commit</dt>
              <dd>
                <a href={dataset.repo.commitUrl} className="font-mono text-primary hover:underline">
                  {dataset.repo.name}@{shortCommit}
                </a>
              </dd>
            </dl>
          </section>

          <section aria-labelledby="limits">
            <h2 id="limits" className="mb-3 text-2xl font-bold">
              Limits
            </h2>
            <ul className="list-disc space-y-2 pl-5 leading-relaxed">
              {dataset.limits.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="reuse"
            className="rounded-lg border border-border bg-muted/30 p-5"
          >
            <h2 id="reuse" className="mb-2 text-xl font-bold">
              Reuse and citation
            </h2>
            <p className="text-sm leading-relaxed">
              The data is released under the{' '}
              <a href={dataset.license.file} className="text-primary hover:underline">
                {dataset.license.name} license
              </a>{' '}
              of its repository. Cite it as: DevOps Daily, &ldquo;{dataset.title}&rdquo;, {measured}
              , https://devops-daily.com{path}. The scripts that produced it are in{' '}
              <a href={dataset.repo.url} className="text-primary hover:underline">
                {dataset.repo.name}
              </a>
              , so you can run the same tests on your own account.
            </p>
          </section>
        </div>

        <aside className="lg:col-span-3">
          <div className="space-y-6 lg:sticky lg:top-24">
            <div className="rounded-lg border border-border p-4">
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                <Download className="h-4 w-4" aria-hidden="true" />
                Download
              </h2>
              <ul className="space-y-2 text-sm">
                {downloads.map((download) => (
                  <li key={download.file}>
                    <a
                      href={download.path}
                      download
                      className="font-mono text-primary hover:underline"
                    >
                      {download.file}
                    </a>
                    <span className="block text-xs text-muted-foreground">{download.title}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-border p-4 text-sm">
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                <GitCommit className="h-4 w-4" aria-hidden="true" />
                Source
              </h2>
              <p>
                <a href={dataset.repo.url} className="text-primary hover:underline">
                  {dataset.repo.name}
                </a>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Commit {shortCommit}, {committed}. {dataset.license.name} license.
              </p>
              <Link
                href={dataset.post.path}
                className="mt-4 inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Read the post
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
