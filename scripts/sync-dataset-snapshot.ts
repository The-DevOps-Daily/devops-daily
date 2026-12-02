#!/usr/bin/env tsx
/**
 * Copies result files from a demo repo into content/data/<slug>/, exactly as
 * they are committed at <ref>, and records the commit and a SHA-256 of each
 * file in source.json. The /data pages and their CSV and JSON downloads are
 * built from these copies, so no number on them is typed by hand.
 *
 *   npx tsx scripts/sync-dataset-snapshot.ts <slug> <local clone> [ref] [file ...]
 *
 * Without files, the list in the existing source.json is used again.
 */
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

const [slug, cloneDir, ref = 'HEAD', ...fileArgs] = process.argv.slice(2);
if (!slug || !cloneDir || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
  console.error('Usage: sync-dataset-snapshot.ts <slug> <local clone> [ref] [file ...]');
  process.exit(1);
}

const git = (...args: string[]) =>
  execFileSync('git', ['-C', cloneDir, ...args], { maxBuffer: 64 * 1024 * 1024 });

const targetDir = path.join(process.cwd(), 'content', 'data', slug);
const sourcePath = path.join(targetDir, 'source.json');
const previous = fs.existsSync(sourcePath)
  ? (JSON.parse(fs.readFileSync(sourcePath, 'utf8')) as { files: Record<string, string> })
  : null;
const files = fileArgs.length > 0 ? fileArgs : Object.keys(previous?.files ?? {});
if (files.length === 0) throw new Error('No files given and no existing source.json');

const commit = git('rev-parse', `${ref}^{commit}`).toString().trim();
const commitDate = new Date(
  git('show', '-s', '--format=%cI', commit).toString().trim()
).toISOString();
const remote = git('remote', 'get-url', 'origin').toString().trim();
const repo = remote.replace(/^.*github\.com[:/]/, '').replace(/\.git$/, '');

const hashes: Record<string, string> = {};
for (const file of files.sort()) {
  if (path.isAbsolute(file) || file.split('/').includes('..')) {
    throw new Error(`Not a repo-relative path: ${file}`);
  }
  const content = git('show', `${commit}:${file}`);
  const out = path.join(targetDir, file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, content);
  hashes[file] = createHash('sha256').update(content).digest('hex');
}

fs.writeFileSync(
  sourcePath,
  `${JSON.stringify({ repo, commit, commitDate, files: hashes }, null, 2)}\n`
);
console.log(`${slug}: ${files.length} file(s) from ${repo}@${commit.slice(0, 7)}`);
