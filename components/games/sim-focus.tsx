'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Maximize2, Minimize2, Play, X } from 'lucide-react';
import { Bit } from '@/components/bit';
import { Button } from '@/components/ui/button';
import { dispatchSimBit, getSimBitState, subscribeSimBit } from '@/lib/games/bit-mood';
import {
  applySimFocus,
  isPlayHash,
  isSimFocusExitKey,
  isSimFocusOn,
  SIM_PLAY_HASH,
} from '@/lib/games/sim-focus';
import { cn } from '@/lib/utils';

/**
 * Play mode: the game page is a landing page, and Start opens the simulator
 * full screen (html[data-sim-focus]). What shows and hides is all CSS
 * (app/globals.css), so the server HTML of the landing page is the same
 * either way. Start adds a #play history entry, so Back, Exit and Escape all
 * return to the landing page where the player left it.
 */
const listeners = new Set<() => void>();
const subscribePlaying = (callback: () => void) => {
  listeners.add(callback);
  return () => listeners.delete(callback);
};
const getPlaying = () => isSimFocusOn(document.documentElement);
const getServerPlaying = () => false;

/** Where the landing page was scrolled to when the simulator opened. */
let landingY = 0;
/** The #play entry has a landing entry under it, so Exit can go back to it. */
let canGoBack = false;

function setPlaying(on: boolean) {
  applySimFocus(document.documentElement, on);
  listeners.forEach((callback) => callback());
}

function enter() {
  if (getPlaying()) return;
  landingY = window.scrollY;
  setPlaying(true);
  window.scrollTo(0, 0);
}

function leave() {
  canGoBack = false;
  if (!getPlaying()) return;
  setPlaying(false);
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  // After the landing page is laid out again.
  requestAnimationFrame(() => {
    window.scrollTo(0, landingY);
    document.querySelector<HTMLElement>('[data-sim-start]')?.focus({ preventScroll: true });
  });
}

/** Start: opens the simulator and adds the #play history entry. */
export function startSim(): void {
  if (getPlaying()) return;
  if (!isPlayHash(window.location.hash)) {
    window.history.pushState(null, '', SIM_PLAY_HASH);
    canGoBack = true;
  }
  enter();
}

/** Exit and Escape: back to the landing page, without a second history entry. */
export function exitSim(): void {
  if (canGoBack && isPlayHash(window.location.hash)) {
    // popstate then leaves play mode.
    window.history.back();
    return;
  }
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, '', pathname + search);
  leave();
}

function followLocation() {
  if (isPlayHash(window.location.hash)) {
    // Forward into #play: the landing entry is under it.
    if (!getPlaying()) canGoBack = true;
    enter();
  } else {
    leave();
  }
}

function onFullscreenChange(callback: () => void) {
  document.addEventListener('fullscreenchange', callback);
  return () => document.removeEventListener('fullscreenchange', callback);
}
const noChange = () => () => {};

/** True while the simulator is open. */
export function useSimPlaying(): boolean {
  return useSyncExternalStore(subscribePlaying, getPlaying, getServerPlaying);
}

/** The Start button on the landing page. */
export function SimStartButton({ className }: { className?: string }) {
  return (
    <Button
      type="button"
      size="lg"
      className={cn('h-12 gap-2 px-6 text-base font-semibold', className)}
      onClick={startSim}
      data-sim-start=""
    >
      <Play aria-hidden="true" className="fill-current" />
      Start simulator
    </Button>
  );
}

/**
 * The preview on the landing page. A click starts the game too; the Start
 * button is the control keyboards and screen readers use.
 */
export function SimPreviewFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      onClick={startSim}
      className={cn(
        'group relative cursor-pointer overflow-hidden rounded-xl border bg-muted shadow-sm',
        className
      )}
    >
      {children}
      <span
        aria-hidden="true"
        className="absolute inset-0 grid place-items-center bg-background/0 transition-colors duration-200 group-hover:bg-background/20 motion-reduce:transition-none"
      >
        <span className="grid h-16 w-16 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform duration-200 group-hover:scale-110 motion-reduce:transition-none motion-reduce:group-hover:scale-100">
          <Play className="h-7 w-7 translate-x-0.5 fill-current" />
        </span>
      </span>
    </div>
  );
}

/**
 * The simulator. Nothing renders until the first Start, so the landing page
 * does not run the game; after that it stays mounted, hidden on the landing
 * page, so a player who exits and starts again keeps their progress.
 */
export function SimPlayArea({ title, children }: { title: string; children: ReactNode }) {
  const playing = useSimPlaying();
  const [started, setStarted] = useState(false);
  if (playing && !started) setStarted(true);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playing) return;
    // Focus moves into the game: the terminal prompt with a mouse, else the
    // game itself, so a phone keyboard does not open by itself.
    const frame = requestAnimationFrame(() => {
      const area = ref.current;
      if (!area || area.contains(document.activeElement)) return;
      const coarse = window.matchMedia?.('(pointer: coarse)').matches;
      const prompt = coarse
        ? null
        : area.querySelector<HTMLElement>('input[aria-label="Terminal command"]');
      (prompt ?? area).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, started]);

  return (
    <div
      ref={ref}
      data-sim-play=""
      role="region"
      aria-label={title}
      tabIndex={-1}
      className="w-full focus:outline-none"
    >
      {started ? (
        children
      ) : (
        <p className="py-20 text-center text-sm text-muted-foreground">Loading the simulator…</p>
      )}
    </div>
  );
}

/**
 * The slim bar shown while playing, in place of the site header. It also
 * owns play mode for the page: it follows #play on load and on Back and
 * Forward, drops play mode when the page goes, and exits on Escape.
 */
const TICK_MS = 1000;

/** Bit's mood, fed by the sim kit and by the player's input in the shell. */
function useSimBitMood() {
  const mood = useSyncExternalStore(
    subscribeSimBit,
    () => getSimBitState().mood,
    () => 'idle' as const
  );
  useEffect(() => {
    const onInput = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest?.('[data-sim-shell]'))
        dispatchSimBit({ type: 'interact', at: Date.now() });
    };
    document.addEventListener('pointerdown', onInput, true);
    document.addEventListener('keydown', onInput, true);
    const timer = window.setInterval(
      () => dispatchSimBit({ type: 'tick', at: Date.now() }),
      TICK_MS
    );
    return () => {
      document.removeEventListener('pointerdown', onInput, true);
      document.removeEventListener('keydown', onInput, true);
      window.clearInterval(timer);
      dispatchSimBit({ type: 'reset' });
    };
  }, []);
  return mood;
}

/**
 * `santa` is the build date's season (lib/bit.ts), passed from the server so
 * the hat matches the static HTML.
 */
export function SimFocusBar({ title, santa = false }: { title: string; santa?: boolean }) {
  // Not on iPhone Safari, which has no full screen for pages.
  const canFullscreen = useSyncExternalStore(
    noChange,
    () => Boolean(document.fullscreenEnabled),
    () => false
  );
  const fullscreen = useSyncExternalStore(
    onFullscreenChange,
    () => Boolean(document.fullscreenElement),
    () => false
  );

  useLayoutEffect(() => {
    // The head script sets play mode on a full load; a client-side navigation
    // to a #play link lands here without it.
    canGoBack = false;
    landingY = 0;
    setPlaying(isPlayHash(window.location.hash));
    window.addEventListener('popstate', followLocation);
    window.addEventListener('hashchange', followLocation);
    return () => {
      window.removeEventListener('popstate', followLocation);
      window.removeEventListener('hashchange', followLocation);
      canGoBack = false;
      setPlaying(false);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSimFocusOn(document.documentElement)) return;
      if (!isSimFocusExitKey(event, document)) return;
      event.preventDefault();
      exitSim();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const mood = useSimBitMood();

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  };

  return (
    <div
      data-sim-focus-bar=""
      role="region"
      aria-label="Simulator"
      className="sticky top-0 z-40 h-11 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-4"
    >
      <Bit state={mood} accessory={santa && mood === 'idle' ? 'santa' : undefined} size={24} />
      <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
      <p className="hidden shrink-0 text-xs text-muted-foreground md:block">
        <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px]">Esc</kbd> back
        to the overview
      </p>
      {canFullscreen && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 w-8 shrink-0 p-0"
          onClick={toggleFullscreen}
          aria-label={fullscreen ? 'Leave full screen' : 'Full screen'}
          title={fullscreen ? 'Leave full screen' : 'Full screen'}
        >
          {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
        onClick={exitSim}
        data-sim-focus-exit=""
      >
        <X aria-hidden="true" />
        Exit
      </Button>
    </div>
  );
}
