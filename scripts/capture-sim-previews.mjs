#!/usr/bin/env node
/**
 * Screenshots each simulator for its landing page preview, in the light and
 * dark theme: public/images/games/previews/<slug>-{light,dark}.jpg
 * (lib/games/sim-preview.ts). Point it at a running site, a dev server or a
 * preview deploy:
 *
 *   node scripts/capture-sim-previews.mjs --base=http://localhost:3000 [--only=a,b] [--force]
 */
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  })
);
const base = String(args.base ?? 'http://localhost:3000').replace(/\/$/, '');
const outDir = join(process.cwd(), 'public/images/games/previews');
const slugs = args.only
  ? String(args.only).split(',')
  : readdirSync(join(process.cwd(), 'app/games'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('['))
      .map((d) => d.name);

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
let failed = 0;
for (const slug of slugs) {
  for (const theme of ['light', 'dark']) {
    const file = join(outDir, `${slug}-${theme}.jpg`);
    if (existsSync(file) && !args.force) continue;
    // 52px more than the picture: the focus bar and its gap sit above the game.
    const context = await browser.newContext({ viewport: { width: 1280, height: 852 } });
    await context.addInitScript((t) => {
      localStorage.setItem('theme', t);
      localStorage.setItem('cookie-consent', 'rejected');
    }, theme);
    const page = await context.newPage();
    try {
      await page.goto(`${base}/games/${slug}#play`, { waitUntil: 'load', timeout: 120000 });
      await page.waitForFunction(
        () => {
          const area = document.querySelector('[data-sim-play]');
          return area && !area.textContent?.startsWith('Loading the simulator');
        },
        null,
        { timeout: 60000 }
      );
      // Let entry animations settle, then drop the caret and any focus ring.
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        // The dev server's Next.js badge.
        document.querySelectorAll('nextjs-portal').forEach((el) => el.remove());
      });
      const area = page.locator('[data-sim-play]');
      const box = await area.boundingBox();
      const shot = await page.screenshot({
        // The whole window under the bar, even when the game is shorter.
        clip: { x: 0, y: box.y, width: 1280, height: Math.min(800, 852 - box.y) },
      });
      await sharp(shot)
        .resize(1280, 800, { fit: 'cover', position: 'top' })
        .jpeg({ quality: 72, mozjpeg: true })
        .toFile(file);
      console.log(`ok ${slug} ${theme}`);
    } catch (error) {
      failed++;
      console.error(`FAILED ${slug} ${theme}: ${error.message.split('\n')[0]}`);
    }
    await context.close();
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
