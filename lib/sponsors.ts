/**
 * Centralized sponsor data for the entire site (single source of truth).
 * Add, update, or remove sponsors here and changes will be reflected everywhere.
 */

export interface Sponsor {
  name: string;
  logo: string;
  /** Optional logo variant for dark mode. */
  darkLogo?: string;
  url: string;
  tagline?: string;
  /** Two to four words for the sidebar tile, where the tagline does not fit on one line. */
  shortTagline?: string;
  description?: string;
  /** Base className for logo (colors, fill, etc.) - used everywhere */
  className?: string;
  /** Additional className for sidebar context (sizing, positioning) */
  sidebarClassName?: string;
  /** Give this sponsor highlighted styling in sponsor placements. */
  featured?: boolean;
  /** Border and background tint for a featured sponsor, in its own brand color. */
  accentClassName?: string;
  /**
   * Slug on go.devops-daily.com, our click tracker. When set, sponsor
   * placements link through it so we can count clicks per placement. The slug
   * must exist in the sponsor-links worker first, or the link returns 404.
   */
  goSlug?: string;
  /**
   * One of our own products. It links direct and without rel="sponsored",
   * so the link counts for search; paid sponsors keep both.
   */
  ownProduct?: boolean;
  /**
   * Keep the entry but leave it out of every placement on the site and in the
   * README. Placements read `visibleSponsors`.
   */
  hidden?: boolean;
}

export const GO_LINKS_ORIGIN = 'https://go.devops-daily.com';

/**
 * The link a placement should use for a sponsor. `placement` names where the
 * link sits (sidebar, inline, simulator, readme); GoLinkPageTag adds the page
 * path when a reader clicks it.
 */
export function sponsorHref(sponsor: Sponsor, placement: string): string {
  if (!sponsor.goSlug || sponsor.ownProduct) return sponsor.url;
  return `${GO_LINKS_ORIGIN}/${sponsor.goSlug}?p=${encodeURIComponent(placement)}`;
}

/** The rel for a sponsor link: our own products are plain links. */
export function sponsorRel(sponsor: Pick<Sponsor, 'ownProduct'>): string {
  return sponsor.ownProduct ? 'noopener' : 'noopener noreferrer sponsored';
}

/**
 * The data-go value for a placement of one of our own products: the go link's
 * placement and slug, as "placement:slug". Their links go direct, so the
 * impression beacon reads this to count their impressions and clicks.
 */
export function sponsorGoKey(
  sponsor: Pick<Sponsor, 'goSlug' | 'ownProduct'>,
  placement: string
): string | undefined {
  return sponsor.ownProduct && sponsor.goSlug ? `${placement}:${sponsor.goSlug}` : undefined;
}

export const sponsors: Sponsor[] = [
  {
    name: 'Bitrise',
    logo: '/bitrise-brand.svg',
    darkLogo: '/bitrise-brand-light.svg',
    url: 'https://bitrise.io/platform/build-hub',
    goSlug: 'bitrise',
    tagline: 'Managed runners for GitHub Actions',
    shortTagline: 'Managed CI runners',
    description:
      'Bitrise Build Hub runs your GitHub Actions jobs on M4 Macs and AMD Linux machines. Change runs-on and keep your workflows, secrets and logs on GitHub.',
  },
  {
    name: 'Plakar',
    logo: '/plakar-brand.svg',
    darkLogo: '/plakar-brand-light.svg',
    url: 'https://plakar.io/',
    goSlug: 'plakar',
    tagline: 'Open-source backup and restore',
    shortTagline: 'Open-source backups',
    description:
      'Encrypted, deduplicated snapshots with instant browsing and restore, across clouds and on-prem. Open source, with developer-friendly tooling.',
  },
  {
    name: 'Svix',
    logo: '/svix-brand.svg',
    darkLogo: '/svix-brand-light.svg',
    url: 'https://link.svix.com/devopsdaily',
    goSlug: 'svix',
    tagline: 'Webhooks as a service',
    shortTagline: 'Webhooks as a service',
    description:
      'Svix Dispatch sends your webhooks for you: retries with exponential backoff, signed payloads, idempotency keys, and a delivery log your customers can see.',
  },
  {
    name: 'Atomsized',
    logo: '/atomsized.svg',
    darkLogo: '/atomsized-light.svg',
    url: 'https://atomsized.com/',
    goSlug: 'atomsized',
    tagline: 'AWS platform engineering and GitOps',
    shortTagline: 'AWS platform engineering',
    description:
      'Design and automation for reliable AWS and Kubernetes platforms, safer delivery workflows, and preview and UAT environments your engineers can understand and own.',
  },
  {
    name: 'DigitalOcean',
    logo: 'https://web-platforms.sfo2.cdn.digitaloceanspaces.com/WWW/Badge%202.svg',
    url: 'https://m.do.co/c/2a9bba940f39',
    goSlug: 'digitalocean',
    tagline: 'Cloud infrastructure for developers',
    shortTagline: 'Cloud infrastructure',
    description: 'Simple, reliable cloud computing designed for developers',
  },
  {
    name: 'DevDojo',
    logo: '/devdojo-brand.svg',
    darkLogo: '/devdojo-brand-light.svg',
    url: 'https://devdojo.com',
    goSlug: 'devdojo',
    ownProduct: true,
    tagline: 'Developer community & tools',
    shortTagline: 'Developer community',
    description: 'Join a community of developers sharing knowledge and tools',
  },
  {
    name: 'SMTPfast',
    logo: '/smtpfast.svg',
    url: 'https://smtpfa.st',
    goSlug: 'smtpfast',
    ownProduct: true,
    tagline: 'Developer-first email API',
    shortTagline: 'Email API for developers',
    description:
      'Send transactional and marketing email through a clean REST API. Detailed logs, webhooks, and embeddable signup forms in one dashboard.',
    sidebarClassName: 'translate-x-2',
  },
  {
    name: 'QuizAPI',
    logo: '/quizapi.svg',
    url: 'https://quizapi.io?ref=devops-daily',
    goSlug: 'quizapi',
    ownProduct: true,
    // Hidden to keep the sponsor grids even (2026-11-24).
    hidden: true,
    tagline: 'Developer-first quiz platform',
    shortTagline: 'Quiz API',
    description:
      'Build, generate, and embed quizzes with a powerful REST API. AI-powered question generation and live multiplayer.',
    sidebarClassName: 'translate-x-2',
  },
];

/** The sponsors that placements show: every entry above except the hidden ones. */
export const visibleSponsors: Sponsor[] = sponsors.filter((s) => !s.hidden);

export function getSponsors(): Sponsor[] {
  return visibleSponsors;
}

/**
 * Every brand that has sponsored DevOps Daily, current and past, for the
 * "brands we have worked with" row on the sponsorship page. Add a sponsor
 * here once a deal has actually run, and keep them after it ends.
 */
export const sponsorHistory: Pick<
  Sponsor,
  'name' | 'logo' | 'darkLogo' | 'className' | 'url' | 'goSlug' | 'ownProduct'
>[] = [
  // className sets each logo's height so the wordmarks look the same size.
  {
    name: 'Bitrise',
    logo: '/bitrise-brand.svg',
    darkLogo: '/bitrise-brand-light.svg',
    className: 'h-[30px]',
    url: 'https://bitrise.io/platform/build-hub',
    goSlug: 'bitrise',
  },
  {
    name: 'Plakar',
    logo: '/plakar-brand.svg',
    darkLogo: '/plakar-brand-light.svg',
    className: 'h-[24px]',
    url: 'https://plakar.io/',
    goSlug: 'plakar',
  },
  {
    name: 'DigitalOcean',
    logo: '/digitalocean-brand.svg',
    darkLogo: '/digitalocean-brand-light.svg',
    className: 'h-[23px]',
    url: 'https://m.do.co/c/2a9bba940f39',
    goSlug: 'digitalocean',
  },
  {
    name: 'Neon',
    logo: '/neon-brand.svg',
    darkLogo: '/neon-brand-light.svg',
    className: 'h-[29px]',
    url: 'https://neon.com/',
  },
  {
    name: 'Svix',
    logo: '/svix-brand.svg',
    darkLogo: '/svix-brand-light.svg',
    className: 'h-[30px]',
    url: 'https://www.svix.com/',
  },
  {
    name: 'Pluralsight',
    logo: '/pluralsight-brand.svg',
    darkLogo: '/pluralsight-brand-light.svg',
    className: 'h-[30px]',
    url: 'https://www.pluralsight.com/',
  },
  {
    name: 'Acronis',
    logo: '/acronis-wordmark.svg',
    darkLogo: '/acronis-wordmark-light.svg',
    className: 'h-[21px]',
    url: 'https://www.acronis.com/',
  },
  {
    name: 'Atomsized',
    logo: '/atomsized.svg',
    darkLogo: '/atomsized-light.svg',
    className: 'h-[29px]',
    url: 'https://atomsized.com/',
    goSlug: 'atomsized',
  },
  {
    name: 'DevDojo',
    logo: '/devdojo-brand.svg',
    darkLogo: '/devdojo-brand-light.svg',
    className: 'h-[24px]',
    url: 'https://devdojo.com',
    goSlug: 'devdojo',
    ownProduct: true,
  },
  {
    name: 'SMTPfast',
    logo: '/smtpfast-brand.svg',
    darkLogo: '/smtpfast-brand-light.svg',
    className: 'h-[26px]',
    url: 'https://smtpfa.st',
    goSlug: 'smtpfast',
    ownProduct: true,
  },
];
