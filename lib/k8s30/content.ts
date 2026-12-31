// Server side: the scenario files in content/k8s-fix-the-cluster/. A day goes
// into the built site only once it opens, so its answer cannot be read early.

import fs from 'fs';
import path from 'path';
import type { K8sScenario, LockedScenario } from './types';
import { K8S30_DAYS, dayId, opensAt } from './schedule';

const DIR = path.join(process.cwd(), 'content', 'k8s-fix-the-cluster');

let cache: K8sScenario[] | null = null;

export function getK8s30Scenarios(): K8sScenario[] {
  if (!cache) {
    cache = Array.from({ length: K8S30_DAYS }, (_, i) =>
      JSON.parse(fs.readFileSync(path.join(DIR, `${dayId(i + 1)}.json`), 'utf8'))
    );
  }
  return cache;
}

// Same rule as the Advent of Postgres days: a build up to 20 minutes before a
// day opens includes it (a rebuild just before 00:00 UTC publishes it on
// time; the browser still waits for 00:00). Preview builds of other branches
// include every day, for review.
const BUILD_LEAD_MS = 20 * 60 * 1000;

export function isPreviewBuild(): boolean {
  const branch = process.env.CF_PAGES_BRANCH;
  return process.env.K8S30_PREVIEW === '1' || (!!branch && branch !== 'main');
}

export function openAtBuild(day: number, now = Date.now()): boolean {
  return isPreviewBuild() || opensAt(day) - BUILD_LEAD_MS <= now;
}

/** What the day's JSON file holds in this build. */
export function scenarioFile(day: number, now = Date.now()): K8sScenario | LockedScenario {
  const scenario = getK8s30Scenarios()[day - 1];
  if (!openAtBuild(day, now)) return { id: scenario.id, day, date: scenario.date, locked: true };
  return scenario;
}

export interface HubDay {
  day: number;
  /** Only for days open when the site was built. */
  title?: string;
  difficulty?: string;
}

export function hubDays(now = Date.now()): HubDay[] {
  return getK8s30Scenarios().map((s) =>
    openAtBuild(s.day, now)
      ? { day: s.day, title: s.title, difficulty: s.difficulty }
      : { day: s.day }
  );
}
