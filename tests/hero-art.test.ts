import { statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HERO_ART } from '../components/hero-art';

const HERO_DIR = path.join(process.cwd(), 'public/images/hero');

describe('hero art', () => {
  it.each(HERO_ART)('%s has a dark and a light WebP under 120 KB', (name) => {
    for (const file of [`${name}.webp`, `${name}-light.webp`]) {
      expect(statSync(path.join(HERO_DIR, file)).size).toBeLessThan(120 * 1024);
    }
  });
});
