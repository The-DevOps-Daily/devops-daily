// Shapes of the devops-daily-security Worker's /api/v1 answers.

export type Tier = 'A' | 'B';
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type ScaryLevel = 'low' | 'routine' | 'patch-soon' | 'act-now';

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low'];

export const SCARY_LEVELS: { id: ScaryLevel; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'routine', label: 'Routine' },
  { id: 'patch-soon', label: 'Patch soon' },
  { id: 'act-now', label: 'Act now' },
];

export interface CveListItem {
  id: string;
  published: string;
  title: string;
  cvss: number | null;
  severity: string | null;
  /** Date the CVE was added to the CISA KEV catalog. */
  kev: string | null;
  epss: number | null;
  tier: Tier;
  products: string[];
  tldr: string | null;
  /** When the write-up was last generated, or null without one. */
  written: string | null;
}

export interface CveList {
  items: CveListItem[];
  next: string | null;
}

export interface Claim {
  text: string;
  sources: number[];
}

export interface CheckStep {
  command: string;
  note: string | null;
  sources: number[];
}

export interface Writeup {
  tldr: Claim;
  how_scary: { level: ScaryLevel; reason: Claim | null; adjusted: boolean };
  affected: Claim[];
  how_to_check: CheckStep[];
  fix: Claim[];
  sources: { n: number; label: string; url: string }[];
}

export interface CveDetail {
  id: string;
  published: string;
  modified: string;
  status: string | null;
  title: string;
  description: string;
  cvss: number | null;
  cvss_version: string | null;
  cvss_vector: string | null;
  severity: string | null;
  cwes: string[];
  kev: {
    added: string;
    due: string | null;
    action: string | null;
    name: string | null;
    ransomware: boolean;
  } | null;
  epss: { score: number; percentile: number | null; date: string | null } | null;
  tier: Tier;
  /** Level from the facts alone; only in the single-CVE answer. */
  baseline?: ScaryLevel;
  products: string[];
  refs: { url: string; tags: string[] }[];
  advisories: {
    ghsa_id: string;
    summary: string;
    severity: string | null;
    url: string;
    packages: {
      ecosystem: string;
      name: string;
      vulnerable: string | null;
      patched: string | null;
    }[];
  }[];
  writeup: Writeup | null;
  written: string | null;
}

export interface SecurityProduct {
  slug: string;
  name: string;
  category: string;
  category_name: string;
  count: number;
}

export interface SecurityStats {
  cves: number;
  tier_a: number;
  written: number;
  kev: number;
  synced: string | null;
  kev_synced: string | null;
}

/** What the build reads: written by scripts/fetch-security-data.ts. */
export interface SecuritySnapshot {
  fetchedAt: string;
  /** Static write-up pages, KEV first, then the newest write-ups. */
  cves: CveDetail[];
  products: SecurityProduct[];
  /** null when the API did not answer during the build. */
  recentKev: CveListItem[] | null;
  latestCritical: CveListItem[] | null;
  stats: SecurityStats | null;
  /** CVEs CISA added to KEV per day, oldest first; null when not fully read. */
  kevDaily: KevDay[] | null;
  /** When kevDaily was counted (ISO time): its last day is partial up to here. */
  kevDailyAt?: string | null;
  /** The week's most urgent CVEs; null when neither source could be read. */
  patchFirst: PatchFirst | null;
}

export type PatchGroup = 'kev' | 'epss' | 'critical';

/** One row of /api/v1/patch-first. */
export interface PatchItem extends CveListItem {
  cvss_vector: string | null;
  kev_due: string | null;
  ransomware: boolean;
  epss_pct: number | null;
  group: PatchGroup;
}

export interface PatchFirst {
  /** First day of the 7-day window, YYYY-MM-DD (UTC). */
  since: string;
  generated: string;
  /** 'kev': the API had no patch list, so this is the week's KEV entries only. */
  source: 'api' | 'kev';
  items: PatchItem[];
}

export interface KevDay {
  /** YYYY-MM-DD (UTC). */
  date: string;
  count: number;
}
