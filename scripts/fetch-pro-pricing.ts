#!/usr/bin/env tsx
// Refreshes lib/pro/pricing.json from the learning app's public GET /api/pricing,
// so /pro and the "Pro" menu badge show the current prices and launch offer.
// Runs first in `pnpm build`. Any failure (network, timeout, unexpected shape)
// keeps the committed copy and the build goes on.
//
//   tsx scripts/fetch-pro-pricing.ts           refresh the file
//   tsx scripts/fetch-pro-pricing.ts --check   only report whether it is current

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parsePricing } from '../lib/pro/pricing';

const LEARN = (process.env.NEXT_PUBLIC_LEARN_URL || 'https://learning.devops-daily.com').replace(
  /\/$/,
  ''
);
const FILE = path.join(process.cwd(), 'lib/pro/pricing.json');
const check = process.argv.includes('--check');

async function main() {
  let raw: unknown;
  try {
    const res = await fetch(`${LEARN}/api/pricing`, {
      signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    raw = await res.json();
  } catch (error) {
    console.warn(
      `Pro pricing: could not read ${LEARN}/api/pricing (${String(error)}), keeping the saved copy.`
    );
    return;
  }
  const pricing = parsePricing(raw);
  if (!pricing) {
    console.warn('Pro pricing: unexpected answer, keeping the saved copy.');
    return;
  }
  const next = `${JSON.stringify(pricing, null, 2)}\n`;
  const current = readFileSync(FILE, 'utf8');
  if (current === next) {
    console.log('Pro pricing: saved copy is current.');
    return;
  }
  if (check) {
    console.warn(
      'Pro pricing: the learning app changed its prices; run this script without --check and commit lib/pro/pricing.json.'
    );
    return;
  }
  writeFileSync(FILE, next);
  console.log(
    `Pro pricing: updated lib/pro/pricing.json (offer: ${pricing.offer?.label ?? 'none'}).`
  );
}

void main();
