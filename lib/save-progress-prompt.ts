// "Save your progress" under the progress on simulators, quizzes and learning
// paths, for visitors who are not signed in. It is in the static HTML and CSS
// hides it before paint for signed-in readers (html[data-signed-in], from the
// dd_s cookie) and after a dismissal (html[data-save-prompt-off], set by
// SAVE_PROMPT_HINT in the page head), so nothing moves when React starts.

import type { AccountState } from '@/lib/pro-sync/account';

export const SAVE_PROMPT_KEY = 'dd-save-prompt-dismissed';
export const SAVE_PROMPT_ATTR = 'data-save-prompt-off';
/** Fired on window after a dismissal, so other prompts on the page update. */
export const SAVE_PROMPT_EVENT = 'dd-save-prompt';

export const SAVE_PROMPT_HINT = `try{if(localStorage.getItem('${SAVE_PROMPT_KEY}')==='1')document.documentElement.setAttribute('${SAVE_PROMPT_ATTR}','')}catch(e){}`;

type Store = Pick<Storage, 'getItem' | 'setItem'> | null;

export function savePromptVisible({
  embedded,
  account,
  dismissed,
}: {
  embedded: boolean;
  account: AccountState['status'];
  dismissed: boolean;
}): boolean {
  return !embedded && account !== 'in' && !dismissed;
}

export function savePromptDismissed(store: Store): boolean {
  try {
    return store?.getItem(SAVE_PROMPT_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissSavePrompt(store: Store, root: Pick<Element, 'setAttribute'>) {
  root.setAttribute(SAVE_PROMPT_ATTR, '');
  try {
    store?.setItem(SAVE_PROMPT_KEY, '1');
  } catch {
    // Blocked storage: hidden for this page only.
  }
}
