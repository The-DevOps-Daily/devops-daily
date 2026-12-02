// What the /pro page lists from the learning app's catalog
// (devops-daily-learn src/data/paths.ts). Update it when a path or a
// Claude Code module is added there.

/** Short names of the certification paths, Claude Code last. */
export const CERT_PATHS = [
  'AWS SAA',
  'AWS DevOps Pro',
  'Azure AZ-104',
  'Azure AZ-400',
  'GCP ACE',
  'Terraform Associate',
  'CKA',
  'CKAD',
  'CKS',
  'Claude Code',
] as const;

export const CLAUDE_CODE_MODULES = [
  'Claude CLI',
  'CLAUDE.md',
  'Plan & Loop Modes',
  'MCP Servers',
  'Parallel Subagents',
  'Git Integration',
  'Skills',
  'Hooks & Permissions',
  'Headless & CI',
  'Plugins & Marketplaces',
  'Routines & Background Work',
  'Codebase Onboarding',
] as const;
