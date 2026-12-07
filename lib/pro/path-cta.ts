// What the learning path pages promise about the learning app. Free accounts
// get the guided labs; with LABS_FREE on in the learning app they also get one
// 20-minute session on a real machine. Real machines and full exam prep are Pro.

import { PRO_PRICING, type ProPricing } from './pricing';

/**
 * 'auto' follows the free plan the learning app reports at build time
 * (lib/pro/pricing.json from /api/pricing lists the free lab session once
 * LABS_FREE is on for everyone). true or false overrides it.
 */
export const LABS_FREE: 'auto' | boolean = 'auto';

export function freeRealLab(
  setting: 'auto' | boolean = LABS_FREE,
  pricing: ProPricing | null = PRO_PRICING
): boolean {
  if (setting !== 'auto') return setting;
  return !!pricing?.plans.free.features.some((line) => /free lab session/i.test(line));
}

export type LinkAccess = 'free' | 'real' | 'preview';

export interface PathCta {
  body: string;
  badges: Record<LinkAccess, string>;
}

export function pathCta(labsFree = freeRealLab()): PathCta {
  return labsFree
    ? {
        body: 'A free account gets the guided labs with every step checked, one 20-minute session on a real machine after you verify your email, and your progress on every device. Pro opens every real lab and the full exam prep.',
        badges: { free: 'Free account', real: 'Free session or Pro', preview: 'Free preview' },
      }
    : {
        body: 'A free account gets the guided labs with every step checked, and your progress on every device. Pro adds labs on real machines and the full exam prep.',
        badges: { free: 'Free account', real: 'Pro', preview: 'Free preview' },
      };
}
