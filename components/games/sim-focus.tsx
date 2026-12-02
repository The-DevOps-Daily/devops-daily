'use client';

import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { Focus, Maximize2, Minimize2, X } from 'lucide-react';
import { Bit } from '@/components/bit';
import { Button } from '@/components/ui/button';
import { dispatchSimBit, getSimBitState, subscribeSimBit } from '@/lib/games/bit-mood';
import {
  applySimFocus,
  focusStorage,
  isSimFocusExitKey,
  isSimFocusOn,
  readSimFocus,
  saveSimFocus,
} from '@/lib/games/sim-focus';

/**
 * Turns focus mode on or off and keeps the choice. What shows and hides is
 * all CSS on html[data-sim-focus] (app/globals.css), so the server HTML is
 * the same in both modes and the SEO content stays in the page.
 */
export function setSimFocus(on: boolean): void {
  const root = document.documentElement;
  applySimFocus(root, on);
  saveSimFocus(focusStorage(), on);
  if (on) {
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('[data-sim-focus-exit]')?.focus({ preventScroll: true });
  } else {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    document.querySelector<HTMLElement>('[data-sim-focus-open] button')?.focus();
  }
}

function onFullscreenChange(callback: () => void) {
  document.addEventListener('fullscreenchange', callback);
  return () => document.removeEventListener('fullscreenchange', callback);
}
const noChange = () => () => {};

/** The Focus button, top right of the simulator. Hidden in focus mode. */
export function SimFocusButton() {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-8 gap-1.5 px-2.5 text-xs"
      onClick={() => setSimFocus(true)}
      title="Hide the page around the simulator"
    >
      <Focus aria-hidden="true" />
      Focus
    </Button>
  );
}

/**
 * The slim bar shown in focus mode, in place of the site header. It also
 * owns focus mode for the page: it applies the saved choice on a client-side
 * navigation, drops it when the page goes, and exits on Escape.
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
    const root = document.documentElement;
    applySimFocus(root, readSimFocus(focusStorage()));
    return () => applySimFocus(root, false);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSimFocusOn(document.documentElement)) return;
      if (!isSimFocusExitKey(event, document)) return;
      event.preventDefault();
      setSimFocus(false);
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
      aria-label="Focus mode"
      className="sticky top-0 z-40 h-11 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-4"
    >
      <Bit state={mood} accessory={santa && mood === 'idle' ? 'santa' : undefined} size={24} />
      <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
      <p className="hidden shrink-0 text-xs text-muted-foreground md:block">
        <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px]">Esc</kbd> exits
        focus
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
        onClick={() => setSimFocus(false)}
        data-sim-focus-exit=""
      >
        <X aria-hidden="true" />
        Exit focus
      </Button>
    </div>
  );
}
