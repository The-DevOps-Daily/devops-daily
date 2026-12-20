import { SCARY_LEVELS, type ScaryLevel } from './types';

/** EPSS probability as a percentage with sensible precision. */
export function formatEpss(e: number): string {
  const p = e * 100;
  if (p >= 10) return `${p.toFixed(0)}%`;
  if (p >= 1) return `${p.toFixed(1)}%`;
  return `${p.toFixed(2)}%`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function scaryIndex(level: string | null | undefined): number {
  return Math.max(
    0,
    SCARY_LEVELS.findIndex((l) => l.id === level)
  );
}

export function scaryLabel(level: ScaryLevel): string {
  return SCARY_LEVELS[scaryIndex(level)]!.label;
}

/** Tailwind classes per CVSS severity, light and dark. */
export const SEVERITY_CLASS: Record<string, string> = {
  critical: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
  high: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
  medium: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-800 dark:text-yellow-300',
  low: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
};

/** Meter colours, from Low to Act now. */
export const SCARY_CLASS: Record<ScaryLevel, string> = {
  low: 'bg-sky-500',
  routine: 'bg-yellow-500',
  'patch-soon': 'bg-orange-500',
  'act-now': 'bg-red-600',
};

/** The date `days` before `iso`, as YYYY-MM-DD (UTC). */
export function daysBefore(iso: string, days: number): string {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
