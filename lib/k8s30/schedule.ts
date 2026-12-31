// 30 Days of Kubernetes: Fix the Cluster. Day N opens at 00:00 UTC on
// 18 Jan 2027 + N - 1, and stays playable after that. Safe for the browser:
// no scenario content here.

export const K8S30_DAYS = 30;
export const K8S30_TITLE = '30 Days of Kubernetes: Fix the Cluster';
export const K8S30_HUB = '/challenges/kubernetes-30';
export const K8S30_SIM = '/games/kubernetes-terminal-simulator';
const START = Date.UTC(2027, 0, 18);
const DAY_MS = 24 * 60 * 60 * 1000;

export const dayId = (day: number) => `day${String(day).padStart(2, '0')}`;

/** The id a solved day is saved and synced under ("sim" item k8s30-day01). */
export const simItemId = (day: number) => `k8s30-${dayId(day)}`;

/** "day07" -> 7; null for anything else. */
export function parseDayId(id: string | null | undefined): number | null {
  const m = /^day(\d{2})$/.exec(id ?? '');
  const day = m ? Number(m[1]) : NaN;
  return day >= 1 && day <= K8S30_DAYS ? day : null;
}

export const opensAt = (day: number) => START + (day - 1) * DAY_MS;
export const isOpen = (day: number, now = Date.now()) => now >= opensAt(day);

/** How many days are open at this time (0 before the start). */
export function openDayCount(now = Date.now()): number {
  if (now < START) return 0;
  return Math.min(K8S30_DAYS, Math.floor((now - START) / DAY_MS) + 1);
}

/** "Tue 19 Jan", in UTC like the schedule. */
export function dayDateLabel(day: number): string {
  return new Date(opensAt(day)).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export const playHref = (day: number) => `${K8S30_SIM}?scenario=${dayId(day)}`;
export const scenarioDataUrl = (day: number) => `${K8S30_HUB}/scenarios/${dayId(day)}.json`;

/**
 * Days solved in a row, counting back from the newest open day. Today's day
 * does not break the streak until it is over, so the count starts from
 * yesterday when today is not solved yet.
 */
export function streak(solved: ReadonlySet<number>, now = Date.now()): number {
  let day = openDayCount(now);
  if (day > 0 && !solved.has(day)) day -= 1;
  let count = 0;
  while (day > 0 && solved.has(day)) {
    count++;
    day--;
  }
  return count;
}

/** Set on <html> before paint when the simulator link names a day. */
export const K8S30_SCENARIO_ATTR = 'data-k8s-scenario';

/** Runs in the page before the simulator paints (see the simulator page). */
export const K8S30_SCENARIO_HINT = `try{if(/[?&]scenario=day(0[1-9]|[12][0-9]|30)(&|$)/.test(location.search))document.documentElement.setAttribute('${K8S30_SCENARIO_ATTR}','')}catch(e){}`;
