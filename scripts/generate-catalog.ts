// Writes public/catalog.json, the content catalog the learning app reads
// (lib/catalog.ts). --ids also refreshes tests/fixtures/catalog-ids.json, the
// ids tests/catalog.test.ts keeps from disappearing.
import fs from 'fs/promises';
import path from 'path';
import { gzipSync } from 'zlib';
import { buildCatalog, catalogIds, readAliases } from '../lib/catalog';

const IDS_FILE = path.join(process.cwd(), 'tests', 'fixtures', 'catalog-ids.json');

async function main() {
  const catalog = await buildCatalog();
  const json = JSON.stringify(catalog);
  await fs.writeFile(path.join(process.cwd(), 'public', 'catalog.json'), json, 'utf-8');

  const counts: Record<string, number> = {};
  for (const item of catalog.items) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
  console.log(
    `catalog.json: ${catalog.items.length} items, ${kb(Buffer.byteLength(json))} (${kb(gzipSync(json).length)} gzip)`
  );
  console.log(
    Object.entries(counts)
      .map(([kind, n]) => `${kind} ${n}`)
      .join(', ')
  );

  if (process.argv.includes('--ids')) {
    // Keep ids that were removed without an alias entry, so the test still names them.
    const removed = new Set(Object.keys(readAliases()));
    const previous: string[] = JSON.parse(await fs.readFile(IDS_FILE, 'utf-8').catch(() => '[]'));
    const ids = [
      ...new Set([...previous.filter((id) => !removed.has(id)), ...catalogIds(catalog)]),
    ];
    await fs.writeFile(IDS_FILE, `${JSON.stringify(ids.sort(), null, 2)}\n`, 'utf-8');
    console.log(`catalog-ids.json: ${ids.length} ids`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
