import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The picture on a simulator's landing page: a screenshot of the game in the
 * light and dark theme (public/images/games/previews, made by
 * scripts/capture-sim-previews.mjs), or the game's cover when there is none.
 */
export interface SimPreviewImage {
  light: string;
  dark?: string;
  width: number;
  height: number;
  /** False for the cover fallback. */
  screenshot: boolean;
}

export const SIM_PREVIEW_DIR = '/images/games/previews';
export const SIM_PREVIEW_SIZE = { width: 1280, height: 800 };

export function simPreviewImage(
  slug: string,
  publicDir = join(process.cwd(), 'public')
): SimPreviewImage | undefined {
  const has = (src: string) => existsSync(join(publicDir, src));
  const light = `${SIM_PREVIEW_DIR}/${slug}-light.jpg`;
  const dark = `${SIM_PREVIEW_DIR}/${slug}-dark.jpg`;
  if (has(light)) {
    return { light, dark: has(dark) ? dark : undefined, ...SIM_PREVIEW_SIZE, screenshot: true };
  }
  const cover = `/images/games/${slug}-og.jpg`;
  if (has(cover)) return { light: cover, width: 1200, height: 630, screenshot: false };
  return undefined;
}
