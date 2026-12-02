/** Bit, the terminal mascot (components/bit.tsx). Shared with the Pro app. */

export const BIT_STATES = [
  'idle',
  'running',
  'passed',
  'failed',
  'asleep',
  'celebrate',
  'lost',
  'busy',
  'wave',
  'typing',
] as const;
export type BitState = (typeof BIT_STATES)[number];

export const BIT_ACCESSORIES = [
  'hardhat',
  'headset',
  'partyhat',
  'santa',
  'gradcap',
  'magnifier',
] as const;
export type BitAccessory = (typeof BIT_ACCESSORIES)[number];

/** At this size and below Bit draws the compact set: heavier lines, bigger eyes, no extras. */
export const BIT_COMPACT_MAX = 28;

/**
 * The Santa hat is worn from 1 to 26 December. Callers pass the build date
 * from a server component; the site rebuilds daily in December.
 */
export function isSantaSeason(date: Date): boolean {
  return date.getUTCMonth() === 11 && date.getUTCDate() <= 26;
}
