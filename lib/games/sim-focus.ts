/**
 * Play mode for simulator pages (components/games/sim-focus.tsx).
 *
 * A game page opens as a landing page. Start (or a link to /games/<slug>#play)
 * turns on html[data-sim-focus]: app/globals.css then hides the landing and
 * the site chrome and shows the slim focus bar and the simulator.
 * SIM_FOCUS_HINT sets the attribute in the page head before the first paint,
 * so a #play link never shows the landing first.
 */
export const SIM_FOCUS_ATTR = 'data-sim-focus';

/** The hash that opens the simulator: /games/<slug>#play. */
export const SIM_PLAY_HASH = '#play';

/** A simulator page: /games/<slug>, not the embed route or the hubs. */
export const SIM_FOCUS_PATH = /^\/games\/[^/]+\/?$/;

export function isPlayHash(hash: string): boolean {
  return hash === SIM_PLAY_HASH;
}

export function isSimFocusOn(root: Element): boolean {
  return root.hasAttribute(SIM_FOCUS_ATTR);
}

export function applySimFocus(root: Element, on: boolean): void {
  if (on) root.setAttribute(SIM_FOCUS_ATTR, '');
  else root.removeAttribute(SIM_FOCUS_ATTR);
}

type ExitKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'defaultPrevented' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing'
> & { target: EventTarget | null };

/**
 * Escape leaves the simulator, unless something else uses it first: a text
 * field (the terminal's Escape leaves the prompt, so a second Escape exits),
 * or an open dialog or menu, which Escape closes.
 */
export function isSimFocusExitKey(event: ExitKeyEvent, doc: Document): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const target = event.target as HTMLElement | null;
  if (target && typeof target.closest === 'function') {
    if (target.isContentEditable) return false;
    if (target.closest('input, textarea, select')) return false;
  }
  return !doc.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], dialog[open]'
  );
}

/** Runs in <head> before the page paints (app/layout.tsx). */
export const SIM_FOCUS_HINT = `try{if(${SIM_FOCUS_PATH}.test(location.pathname)&&location.hash==='${SIM_PLAY_HASH}')document.documentElement.setAttribute('${SIM_FOCUS_ATTR}','')}catch(e){}`;
