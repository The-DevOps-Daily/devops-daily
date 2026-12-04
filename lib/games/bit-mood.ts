/**
 * Bit's mood in the simulator focus bar (components/games/sim-focus.tsx).
 * The sim kit reports what happens (SimFeedback, SimComplete) and the focus
 * bar reports the player's input; the bar sits outside the game's React tree,
 * so this is a small external store rather than context.
 */

export type SimBitMood = 'idle' | 'running' | 'passed' | 'failed' | 'asleep' | 'celebrate';

export type SimBitEvent =
  | { type: 'interact'; at: number }
  | { type: 'pass'; at: number }
  | { type: 'fail'; at: number }
  /** SimComplete showed: a won or lost game. */
  | { type: 'complete'; at: number; won: boolean }
  /** SimComplete went away: the player is playing again. */
  | { type: 'resume'; at: number }
  | { type: 'tick'; at: number }
  | { type: 'reset' };

export interface SimBitState {
  mood: SimBitMood;
  /** When the mood was set. */
  since: number;
  /** The player's last input, 0 before the first. */
  lastInput: number;
  /** The game is over; the mood stays until the player plays again. */
  ended: boolean;
}

/** A pass or fail shows this long, then Bit goes back to running. */
export const FLASH_MS = 2500;
/** No input for this long and Bit falls asleep. */
export const ASLEEP_MS = 120_000;

export const INITIAL_BIT_STATE: SimBitState = {
  mood: 'idle',
  since: 0,
  lastInput: 0,
  ended: false,
};

export function nextSimBitState(state: SimBitState, event: SimBitEvent): SimBitState {
  switch (event.type) {
    case 'reset':
      return INITIAL_BIT_STATE;
    case 'interact':
      if (!state.ended && (state.mood === 'idle' || state.mood === 'asleep')) {
        return { ...state, mood: 'running', since: event.at, lastInput: event.at };
      }
      return { ...state, lastInput: event.at };
    case 'pass':
    case 'fail':
      // Feedback that renders before the player has done anything is not a result.
      if (state.ended || state.lastInput === 0) return state;
      return { ...state, mood: event.type === 'pass' ? 'passed' : 'failed', since: event.at };
    case 'complete':
      return { ...state, mood: event.won ? 'celebrate' : 'failed', since: event.at, ended: true };
    case 'resume':
      return state.ended ? { ...state, mood: 'running', since: event.at, ended: false } : state;
    case 'tick': {
      if (state.ended) return state;
      if (
        (state.mood === 'passed' || state.mood === 'failed') &&
        event.at - state.since >= FLASH_MS
      ) {
        return { ...state, mood: 'running', since: event.at };
      }
      const quiet = event.at - Math.max(state.lastInput, state.since);
      if (state.mood === 'running' && quiet >= ASLEEP_MS) {
        return { ...state, mood: 'asleep', since: event.at };
      }
      return state;
    }
  }
}

let current: SimBitState = INITIAL_BIT_STATE;
const listeners = new Set<() => void>();

export function dispatchSimBit(event: SimBitEvent): void {
  const next = nextSimBitState(current, event);
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
}

export function subscribeSimBit(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSimBitState(): SimBitState {
  return current;
}

export function getInitialSimBitState(): SimBitState {
  return INITIAL_BIT_STATE;
}
