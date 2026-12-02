import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

export interface DatasetSource {
  repo: string;
  commit: string;
  commitDate: string;
  files: Record<string, string>;
}

export interface DatasetSnapshot {
  source: DatasetSource;
  json: <T = unknown>(file: string) => T;
  text: (file: string) => string;
}

const DATA_DIR = path.join(process.cwd(), 'content', 'data');

/**
 * Reads content/data/<slug>/, written by scripts/sync-dataset-snapshot.ts.
 * Every file must match the SHA-256 in source.json, so an edited copy fails
 * the build instead of publishing numbers the repo does not have.
 */
export function readDatasetSnapshot(slug: string, dataDir = DATA_DIR): DatasetSnapshot {
  const dir = path.join(dataDir, slug);
  const source = JSON.parse(
    fs.readFileSync(path.join(dir, 'source.json'), 'utf8')
  ) as DatasetSource;
  const contents = new Map<string, string>();
  for (const [file, expected] of Object.entries(source.files)) {
    const buffer = fs.readFileSync(path.join(dir, file));
    const actual = createHash('sha256').update(buffer).digest('hex');
    if (actual !== expected) {
      throw new Error(
        `content/data/${slug}/${file} does not match source.json; re-run scripts/sync-dataset-snapshot.ts`
      );
    }
    contents.set(file, buffer.toString('utf8'));
  }
  const text = (file: string): string => {
    const value = contents.get(file);
    if (value === undefined) throw new Error(`${slug}: ${file} is not in source.json`);
    return value;
  };
  return { source, text, json: <T>(file: string) => JSON.parse(text(file)) as T };
}
