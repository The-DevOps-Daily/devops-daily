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
  'unplugged',
  'scratch',
] as const;
export type BitState = (typeof BIT_STATES)[number];

/** The 404 poses: reading a map (lost), an unplugged cable under a 404 sign, scratching his head. */
export const BIT_LOST_POSES = [
  'lost',
  'unplugged',
  'scratch',
] as const satisfies readonly BitState[];

export const BIT_ACCESSORIES = [
  'hardhat',
  'headset',
  'partyhat',
  'santa',
  'gradcap',
  'magnifier',
] as const;
export type BitAccessory = (typeof BIT_ACCESSORIES)[number];

/** The pose a 404 shows for a random number in [0, 1). */
export function pickLostPose(random: number): BitState {
  const i = Math.min(
    BIT_LOST_POSES.length - 1,
    Math.max(0, Math.floor(random * BIT_LOST_POSES.length))
  );
  return BIT_LOST_POSES[i];
}

/** At this size and below Bit draws the compact set: heavier lines, bigger eyes, no extras. */
export const BIT_COMPACT_MAX = 28;

/**
 * The Santa hat is worn from 1 to 26 December. Callers pass the build date
 * from a server component; the site rebuilds daily in December.
 */
export function isSantaSeason(date: Date): boolean {
  return date.getUTCMonth() === 11 && date.getUTCDate() <= 26;
}
