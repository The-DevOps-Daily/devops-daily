/**
 * Fails when a ```chart or ```diagram fence anywhere in content/ has invalid
 * JSON or a semantic error (series length vs x, unknown fields, graph edges to
 * unknown nodes, ...). The site would still render a code block for some of
 * these; CI should catch them first.
 *
 *   pnpm validate:blocks [files or directories...]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { validateBlocks } from '../lib/post-blocks';

function markdownFiles(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name);
    if (entry.isDirectory()) return markdownFiles(full);
    return /\.mdx?$/.test(entry.name) ? [full] : [];
  });
}

const roots = process.argv.slice(2);
const files = (roots.length ? roots : ['content']).flatMap(markdownFiles).sort();
let errors = 0;
let blocks = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  if (!text.includes('```chart') && !text.includes('```diagram') && !text.includes('~~~')) continue;
  blocks += (text.match(/^\s*(```|~~~)(chart|diagram)\b/gm) ?? []).length;
  for (const d of validateBlocks(text)) {
    errors++;
    const where = d.path ? ` ${d.path}` : '';
    console.error(`${relative(process.cwd(), file)}:${d.line}: ${d.kind}${where}: ${d.message}`);
  }
}
if (errors > 0) {
  console.error(`\n${errors} problem(s) in chart and diagram blocks.`);
  process.exit(1);
}
console.log(`${blocks} chart and diagram blocks in ${files.length} files are valid.`);
