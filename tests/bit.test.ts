import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Bit } from '@/components/bit';
import {
  BIT_ACCESSORIES,
  BIT_LOST_POSES,
  BIT_STATES,
  isSantaSeason,
  pickLostPose,
} from '@/lib/bit';
import {
  ASLEEP_MS,
  FLASH_MS,
  INITIAL_BIT_STATE,
  nextSimBitState,
  type SimBitEvent,
  type SimBitState,
} from '@/lib/games/bit-mood';

const run = (events: SimBitEvent[], from: SimBitState = INITIAL_BIT_STATE) =>
  events.reduce(nextSimBitState, from);

describe('Bit', () => {
  it('draws every state and accessory as small inline SVG', () => {
    for (const state of BIT_STATES) {
      for (const size of [24, 48]) {
        const svg = renderToStaticMarkup(createElement(Bit, { state, size }));
        expect(svg).toContain(`data-bit="${state}"`);
        expect(svg.length).toBeLessThan(2500);
      }
    }
    for (const accessory of BIT_ACCESSORIES) {
      expect(renderToStaticMarkup(createElement(Bit, { accessory }))).toMatch(
        /<svg[^>]*>.*<\/svg>/
      );
    }
  });

  it('is decorative unless labelled, and drops extras at the compact size', () => {
    expect(renderToStaticMarkup(createElement(Bit))).toContain('aria-hidden="true"');
    const labelled = renderToStaticMarkup(createElement(Bit, { label: 'Bit is lost' }));
    expect(labelled).toContain('role="img"');
    expect(labelled).toContain('aria-label="Bit is lost"');
    expect(renderToStaticMarkup(createElement(Bit, { state: 'asleep', size: 48 }))).toContain(
      'bit-z'
    );
    expect(renderToStaticMarkup(createElement(Bit, { state: 'asleep', size: 24 }))).not.toContain(
      'bit-z'
    );
    expect(renderToStaticMarkup(createElement(Bit, { animate: false }))).not.toContain('bit-anim');
  });

  it('picks one of the three 404 poses, and the Santa hat keeps the map clear', () => {
    expect(pickLostPose(0)).toBe('lost');
    expect(pickLostPose(0.5)).toBe('unplugged');
    expect(pickLostPose(0.999)).toBe('scratch');
    expect(pickLostPose(1)).toBe('scratch');
    for (const pose of BIT_LOST_POSES) {
      const svg = renderToStaticMarkup(
        createElement(Bit, { state: pose, size: 96, accessory: 'santa' })
      );
      expect(svg).toContain('#ef4444');
    }
    expect(renderToStaticMarkup(createElement(Bit, { state: 'lost', size: 96 }))).toContain(
      'bit-q'
    );
    expect(
      renderToStaticMarkup(createElement(Bit, { state: 'lost', size: 96, accessory: 'santa' }))
    ).not.toContain('bit-q');
    expect(renderToStaticMarkup(createElement(Bit, { state: 'unplugged' }))).toContain('404');
  });

  it('wears the Santa hat from 1 to 26 December', () => {
    expect(isSantaSeason(new Date('2026-12-01T00:00:00Z'))).toBe(true);
    expect(isSantaSeason(new Date('2026-12-26T23:00:00Z'))).toBe(true);
    expect(isSantaSeason(new Date('2026-12-27T00:00:00Z'))).toBe(false);
    expect(isSantaSeason(new Date('2026-11-30T12:00:00Z'))).toBe(false);
  });
});

describe('nextSimBitState', () => {
  it('starts idle and runs on the first input', () => {
    expect(INITIAL_BIT_STATE.mood).toBe('idle');
    expect(run([{ type: 'interact', at: 10 }]).mood).toBe('running');
  });

  it('ignores feedback before the player has done anything', () => {
    expect(run([{ type: 'pass', at: 5 }]).mood).toBe('idle');
  });

  it('flashes a pass or a fail, then goes back to running', () => {
    const passed = run([
      { type: 'interact', at: 10 },
      { type: 'pass', at: 20 },
    ]);
    expect(passed.mood).toBe('passed');
    expect(nextSimBitState(passed, { type: 'tick', at: 20 + FLASH_MS - 1 }).mood).toBe('passed');
    expect(nextSimBitState(passed, { type: 'tick', at: 20 + FLASH_MS }).mood).toBe('running');
    const failed = run([{ type: 'fail', at: 30 }], passed);
    expect(failed.mood).toBe('failed');
  });

  it('keeps the end result until the card goes away', () => {
    const won = run([
      { type: 'interact', at: 10 },
      { type: 'pass', at: 11 },
      { type: 'complete', at: 12, won: true },
      { type: 'tick', at: 100_000 },
      { type: 'fail', at: 100_001 },
      { type: 'interact', at: 100_002 },
    ]);
    expect(won.mood).toBe('celebrate');
    expect(run([{ type: 'resume', at: 200_000 }], won).mood).toBe('running');
    expect(run([{ type: 'complete', at: 5, won: false }]).mood).toBe('failed');
  });

  it('falls asleep after a quiet spell and wakes on input', () => {
    const asleep = run([
      { type: 'interact', at: 1000 },
      { type: 'tick', at: 1000 + ASLEEP_MS },
    ]);
    expect(asleep.mood).toBe('asleep');
    expect(run([{ type: 'interact', at: 1000 + ASLEEP_MS + 5 }], asleep).mood).toBe('running');
    expect(run([{ type: 'tick', at: ASLEEP_MS * 3 }]).mood).toBe('idle');
  });
});
