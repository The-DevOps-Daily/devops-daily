import { scenarioFile } from '@/lib/k8s30/content';
import { K8S30_DAYS, dayId, parseDayId } from '@/lib/k8s30/schedule';

// Written to out/challenges/kubernetes-30/scenarios/dayNN.json at build time.
// A day that has not opened yet holds only its number and date.
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return Array.from({ length: K8S30_DAYS }, (_, i) => ({ file: `${dayId(i + 1)}.json` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const day = parseDayId(file.replace(/\.json$/, ''));
  if (!day) return new Response('Not found', { status: 404 });
  return new Response(`${JSON.stringify(scenarioFile(day))}\n`, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
