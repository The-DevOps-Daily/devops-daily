#!/usr/bin/env tsx
// Refreshes lib/pro/practice.json from the learning app's public
// GET /api/public/practice/catalog, so the practice card on post pages lists
// the current labs. Runs at the start of every build. Any failure (network,
// timeout, unexpected shape) keeps the committed copy and the build goes on.
//
//   tsx scripts/fetch-pro-practice.ts           refresh the file
//   tsx scripts/fetch-pro-practice.ts --check   only report whether it is current

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parsePractice } from '../lib/pro/practice';

const LEARN = (process.env.NEXT_PUBLIC_LEARN_URL || 'https://learning.devops-daily.com').replace(
  /\/$/,
  ''
);
const FILE = path.join(process.cwd(), 'lib/pro/practice.json');
const check = process.argv.includes('--check');

async function main() {
  let raw: unknown;
  try {
    const res = await fetch(`${LEARN}/api/public/practice/catalog`, {
      signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    raw = await res.json();
  } catch (error) {
    console.warn(
      `Pro practice: could not read ${LEARN}/api/public/practice/catalog (${String(error)}), keeping the saved copy.`
    );
    return;
  }
  const catalog = parsePractice(raw);
  if (!catalog) {
    console.warn('Pro practice: unexpected answer, keeping the saved copy.');
    return;
  }
  const next = `${JSON.stringify(catalog, null, 2)}\n`;
  const current = readFileSync(FILE, 'utf8');
  if (current === next) {
    console.log('Pro practice: saved copy is current.');
    return;
  }
  if (check) {
    console.warn(
      'Pro practice: the learning app changed its labs; run this script without --check and commit lib/pro/practice.json.'
    );
    return;
  }
  writeFileSync(FILE, next);
  console.log(
    `Pro practice: updated lib/pro/practice.json (${Object.keys(catalog.topics).length} topics).`
  );
}

void main();
