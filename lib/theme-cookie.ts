// One light/dark choice for this site and DevOps Daily Pro
// (learning.devops-daily.com). localStorage belongs to one origin, so the choice
// also goes in a cookie on the parent domain that both can read. Pro has the
// same code in src/lib/theme-choice.ts; name, values and attributes must match:
//
//   dd_theme=light|dark; Domain=devops-daily.com; Path=/; Max-Age=1 year; SameSite=Lax; Secure
//
// No cookie means "follow the system". The cookie wins over localStorage, which
// next-themes still writes and which is the fallback when there is no cookie.

export const THEME_COOKIE = 'dd_theme';
/** The next-themes storage key, the same in Pro. */
export const THEME_STORAGE_KEY = 'theme';

const MAX_AGE = 60 * 60 * 24 * 365;
const ATTRIBUTES = `; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax`;
const SHARED = '; Domain=devops-daily.com; Secure';

export type ThemeChoice = 'light' | 'dark';

/** The choice in a document.cookie string. Anything but light and dark is ignored. */
export function themeFromCookie(cookies: string): ThemeChoice | null {
  const match = new RegExp(`(?:^|;\\s*)${THEME_COOKIE}=(light|dark)(?:;|$)`).exec(cookies);
  return (match?.[1] as ThemeChoice | undefined) ?? null;
}

/** The document.cookie assignment for a choice. On other hosts (previews, localhost) it stays on that host. */
export function themeCookie(choice: ThemeChoice, hostname: string): string {
  return `${THEME_COOKIE}=${choice}${ATTRIBUTES}${/(^|\.)devops-daily\.com$/.test(hostname) ? SHARED : ''}`;
}

/**
 * Runs in <head>, before next-themes' own script: copies the cookie to
 * localStorage, which that script reads, so the first paint already has the
 * right theme. Without a cookie, a choice made before the cookie existed is
 * copied the other way. Writing the cookie on every load keeps it alive (Safari
 * keeps script cookies for 7 days).
 */
export const THEME_HINT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)},m=/(?:^|;\\s*)${THEME_COOKIE}=(light|dark)(?:;|$)/.exec(document.cookie),s=localStorage.getItem(k),t=m?m[1]:s;if(t!=="light"&&t!=="dark")return;if(t!==s)localStorage.setItem(k,t);document.cookie=${JSON.stringify(`${THEME_COOKIE}=`)}+t+${JSON.stringify(ATTRIBUTES)}+(/(^|\\.)devops-daily\\.com$/.test(location.hostname)?${JSON.stringify(SHARED)}:"")}catch(e){}})()`;
