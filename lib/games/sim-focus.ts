/**
 * Focus mode for simulator pages (components/games/sim-focus.tsx).
 *
 * html[data-sim-focus] turns it on: app/globals.css then hides the site
 * chrome and shows the slim focus bar. The reader's choice is kept in
 * localStorage, and SIM_FOCUS_HINT sets the attribute in the page head
 * before the first paint, so a reload in focus mode shows no chrome.
 */
export const SIM_FOCUS_ATTR = 'data-sim-focus';
export const SIM_FOCUS_KEY = 'dd-sim-focus';

/** A simulator page: /games/<slug>, not the embed route or the hubs. */
export const SIM_FOCUS_PATH = /^\/games\/[^/]+\/?$/;

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem' | 'removeItem'>;

/** localStorage, or null where reading it throws (blocked site data). */
export function focusStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readSimFocus(storage: ReadStorage | null): boolean {
  try {
    return storage?.getItem(SIM_FOCUS_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSimFocus(storage: WriteStorage | null, on: boolean): void {
  try {
    if (on) storage?.setItem(SIM_FOCUS_KEY, '1');
    else storage?.removeItem(SIM_FOCUS_KEY);
  } catch {
    // Private window or full storage: focus mode still works for this page.
  }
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
 * Escape leaves focus mode, unless something else uses it first: a text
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
export const SIM_FOCUS_HINT = `try{if(${SIM_FOCUS_PATH}.test(location.pathname)&&localStorage.getItem('${SIM_FOCUS_KEY}')==='1')document.documentElement.setAttribute('${SIM_FOCUS_ATTR}','')}catch(e){}`;
