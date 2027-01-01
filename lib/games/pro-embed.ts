// Simulators inside DevOps Daily Pro. The learning app frames
// /games/<slug>/embed?embed=pro on https://learning.devops-daily.com (its
// src/lib/library/embed.ts). The frame is same-site, so this page's own
// progress sync runs with the learner's session. Once sync has saved the
// game's result, the page tells Pro to read its progress again:
// {type: 'dd-progress', kind, id}, posted to the Pro origin only. Pro checks
// the origin and the frame, and only re-reads; the message is never a write.

import { QUIZ_GAMES } from '@/lib/learning-path-progress';
import { LEARN_URL } from '@/lib/pro-sync/account';

export const PRO_ORIGIN = new URL(LEARN_URL).origin;
export const PRO_PROGRESS = 'dd-progress';

export interface ProProgressMessage {
  type: typeof PRO_PROGRESS;
  kind: 'sim' | 'quiz';
  id: string;
}

/**
 * Messages for this game's own results among the outbox ids sync saved: the
 * simulator ("sim|<slug>") or the quiz the game shows ("quiz|<quiz id>"),
 * the same result the catalog lists for it (lib/catalog.ts).
 */
export function proProgressMessages(saved: unknown, slug: string): ProProgressMessage[] {
  if (!Array.isArray(saved)) return [];
  const own: [ProProgressMessage['kind'], string | undefined][] = [
    ['sim', slug],
    ['quiz', QUIZ_GAMES[slug]],
  ];
  return own
    .filter(([kind, id]) => id && saved.includes(`${kind}|${id}`))
    .map(([kind, id]) => ({ type: PRO_PROGRESS, kind, id: id! }));
}

interface PageLike {
  location: { ancestorOrigins?: ArrayLike<string> };
  document: { referrer: string };
}

/**
 * True when the page that frames this one is Pro: the parent's origin where
 * the browser has ancestorOrigins (Chrome, Safari), the referrer's origin
 * elsewhere (Firefox). Only decides whether the site's title bar and badge
 * show; messages go to the Pro origin whoever frames the page.
 */
export function framedByPro(page: PageLike): boolean {
  const ancestors = page.location.ancestorOrigins;
  if (ancestors && ancestors.length > 0) return ancestors[0] === PRO_ORIGIN;
  try {
    return new URL(page.document.referrer).origin === PRO_ORIGIN;
  } catch {
    return false;
  }
}

/** Posts to the frame's parent, for the Pro origin only; never from a top-level page. */
export function tellPro(win: Window, messages: ProProgressMessage[]): void {
  if (win.parent === win) return;
  for (const message of messages) win.parent.postMessage(message, PRO_ORIGIN);
}
