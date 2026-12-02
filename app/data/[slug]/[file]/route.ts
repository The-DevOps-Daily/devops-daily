import {
  DATASET_JSON_FILE,
  datasetDownloads,
  datasetToJson,
  getAllDatasets,
  getDataset,
  tableToCsv,
} from '@/lib/datasets';

// Written to out/data/<slug>/<file> at build time, from the same snapshot as
// the page.
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return getAllDatasets().flatMap((dataset) =>
    datasetDownloads(dataset).map((download) => ({ slug: dataset.slug, file: download.file }))
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; file: string }> }
) {
  const { slug, file } = await params;
  const dataset = getDataset(slug);
  if (!dataset) return new Response('Not found', { status: 404 });

  if (file === DATASET_JSON_FILE) {
    return new Response(`${JSON.stringify(datasetToJson(dataset), null, 2)}\n`, {
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  const table = dataset.tables.find((candidate) => `${candidate.id}.csv` === file);
  if (!table) return new Response('Not found', { status: 404 });
  return new Response(tableToCsv(table), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8' },
  });
}
