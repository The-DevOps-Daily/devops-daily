import fs from 'fs';
import os from 'os';
import path from 'path';
import matter from 'gray-matter';
import { describe, expect, it } from 'vitest';
import {
  datasetDownloads,
  datasetJsonLd,
  datasetToJson,
  getAllDatasets,
  tableToCsv,
} from '@/lib/datasets';
import { readDatasetSnapshot } from '@/lib/datasets/snapshot';

const datasets = getAllDatasets();

describe('datasets', () => {
  it('has at least one dataset', () => {
    expect(datasets.length).toBeGreaterThan(0);
  });

  it.each(datasets.map((d) => [d.slug, d] as const))('%s: links a published post', (_, d) => {
    // A data page goes live with its post, never before it.
    const file = path.join(process.cwd(), 'content', 'posts', `${path.basename(d.post.path)}.md`);
    expect(fs.existsSync(file), `${d.post.path} is not in content/posts`).toBe(true);
    const { data } = matter(fs.readFileSync(file, 'utf8'));
    expect(String(data.date).slice(0, 10)).toBe(d.datePublished);
    expect(data.title).toBe(d.post.title);
  });

  it.each(datasets.map((d) => [d.slug, d] as const))('%s: has a JPEG cover', (_, d) => {
    expect(
      fs.existsSync(path.join(process.cwd(), 'public', 'images', 'data', `${d.slug}.jpg`))
    ).toBe(true);
  });

  it.each(datasets.map((d) => [d.slug, d] as const))('%s: tables are complete', (_, d) => {
    const ids = d.tables.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const table of d.tables) {
      expect(table.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(table.rows.length, table.id).toBeGreaterThan(0);
      const keys = table.columns.map((c) => c.key);
      for (const key of keys) expect(key).toMatch(/^[a-z0-9_]+$/);
      for (const row of table.rows) expect(Object.keys(row).sort()).toEqual([...keys].sort());
      for (const column of table.columns.filter((c) => c.numeric)) {
        for (const row of table.rows) {
          const value = row[column.key];
          expect(value === null || Number.isFinite(value), `${table.id}.${column.key}`).toBe(true);
        }
      }
    }
    for (const chart of d.charts) expect(ids).toContain(chart.tableId);
    expect(d.findings.length).toBeGreaterThan(0);
  });

  it.each(datasets.map((d) => [d.slug, d] as const))('%s: CSV matches the table', (_, d) => {
    for (const table of d.tables) {
      const lines = tableToCsv(table).split('\r\n');
      expect(lines.pop()).toBe('');
      expect(lines[0]).toBe(table.columns.map((c) => c.key).join(','));
      expect(lines.length - 1).toBe(table.rows.length);
    }
  });

  it.each(datasets.map((d) => [d.slug, d] as const))(
    '%s: JSON-LD describes the downloads',
    (_, d) => {
      const ld = datasetJsonLd(d, `/images/data/${d.slug}.jpg`);
      expect(ld['@type']).toBe('Dataset');
      expect(ld.name).toBeTruthy();
      expect(ld.description.length).toBeGreaterThanOrEqual(50);
      expect(ld.license).toMatch(/^https:\/\//);
      expect(ld.creator.name).toBe('DevOps Daily');
      expect(ld.distribution.map((x) => x.contentUrl)).toEqual(
        datasetDownloads(d).map((x) => `https://devops-daily.com${x.path}`)
      );
      expect(ld.dateModified).toBe(d.dateModified);
    }
  );

  it.each(datasets.map((d) => [d.slug, d] as const))('%s: downloads leak no hosts', (_, d) => {
    // Result files can hold droplet IPs and IDs; the published aggregates must not.
    const text = JSON.stringify(datasetToJson(d)) + d.tables.map(tableToCsv).join('');
    expect(text).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(text).not.toMatch(/sslip\.io|droplet_id/);
  });

  it('rejects a snapshot file that does not match source.json', () => {
    const slug = datasets[0].slug;
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'dataset-'));
    try {
      fs.cpSync(path.join(process.cwd(), 'content', 'data', slug), path.join(copy, slug), {
        recursive: true,
      });
      const sourcePath = path.join(copy, slug, 'source.json');
      const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
      const file = Object.keys(source.files)[0];
      fs.appendFileSync(path.join(copy, slug, file), ' ');
      expect(() => readDatasetSnapshot(slug, copy)).toThrow(/does not match source\.json/);
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });
});
