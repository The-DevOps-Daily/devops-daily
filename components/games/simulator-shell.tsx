import Link from 'next/link';
import { Facebook, Linkedin, Twitter } from '@/components/icons/social-icons';
import { ArrowLeft, Check } from 'lucide-react';
import { Breadcrumb } from '@/components/breadcrumb';
import { BreadcrumbSchema, FAQSchema, SoftwareApplicationSchema } from '@/components/schema-markup';
import { GameActions } from '@/components/games/game-actions';
import { GameSponsors } from '@/components/games/game-sponsors';
import { GameSeoContent } from '@/components/games/game-seo-content';
import { RealLabCard } from '@/components/games/real-lab-card';
import { SimulatorExplainer } from '@/components/games/simulator-explainer';
import { getSimulatorExplainer } from '@/lib/games-seo-content';
import { CarbonAds } from '@/components/carbon-ads';
import { getGameById, getActiveGames } from '@/lib/games';
import { pickRelatedGames, simGameInfo } from '@/lib/games/sim-game-info';
import { SimGameProvider } from '@/components/games/sim/sim-game';
import {
  SimFocusBar,
  SimPlayArea,
  SimPreviewFrame,
  SimStartButton,
} from '@/components/games/sim-focus';
import { isSantaSeason } from '@/lib/bit';
import { simPreviewImage } from '@/lib/games/sim-preview';
import { cn } from '@/lib/utils';
import { PathBanner } from '@/components/learning-paths/path-banner';

interface SimulatorShellProps {
  /** Game id that matches the games registry (lib/games.ts) */
  slug: string;
  /** Fallback title if the game registry lookup fails */
  fallbackTitle?: string;
  /** Fallback description if the game registry lookup fails */
  fallbackDescription?: string;
  /** The interactive simulator itself */
  children: React.ReactNode;
  /** Optional concept/background content rendered under the simulator */
  educational?: React.ReactNode;
  /** Custom share text for social links; defaults to a generic message */
  shareText?: string;
  /** Optional indexable learning points for the hidden SEO/no-JS content block */
  seoLearningPoints?: string[];
  /** Hide the CarbonAds block (use sparingly; e.g. for in-game pages that already embed ads) */
  hideAds?: boolean;
  /** Hide the social share footer */
  hideShare?: boolean;
  className?: string;
}

/**
 * Shared chrome for every simulator / game page. Encapsulates:
 * - Schemas (Breadcrumb + SoftwareApplication)
 * - Container + breadcrumb + GameActions
 * - Sponsors
 * - Educational content wrapper (styled consistently)
 * - CarbonAds
 * - Share footer + "Back to simulators" link
 * - The landing page and play mode (sim-focus.tsx): the page shows the hero
 *   (title, preview, what you practice, Start) and the indexable content;
 *   Start, or a /games/<slug>#play link, hides everything marked
 *   data-sim-chrome and shows the game full screen
 *
 * Game components are passed as `children` and rendered untouched, from the
 * first Start on.
 */
export async function SimulatorShell({
  slug,
  fallbackTitle,
  fallbackDescription,
  children,
  educational,
  shareText,
  seoLearningPoints,
  hideAds = false,
  hideShare = false,
  className,
}: SimulatorShellProps) {
  const game = await getGameById(slug);
  const explainer = getSimulatorExplainer(slug);
  const title = game?.title ?? fallbackTitle ?? 'Simulator';
  const description = game?.description ?? fallbackDescription ?? '';
  const href = game?.href ?? `/games/${slug}`;
  const category = game?.category ?? 'DevOps Simulator';
  const tags = game?.tags;
  const preview = simPreviewImage(slug);
  const practice = (explainer?.teaches ?? seoLearningPoints ?? []).slice(0, 4);

  // Pick up to 3 related games. Same category first, then fall back to any
  // active game so even niche categories have a "try next" list. Excludes
  // the current game and anything coming-soon.
  const allGames = await getActiveGames();
  const relatedGames = pickRelatedGames(allGames, game, slug);

  const shareUrl = `https://devops-daily.com${href}`;
  const defaultShareText = shareText ?? `Check out ${title} on DevOps Daily`;

  const hub =
    game?.type === 'game'
      ? { label: 'Games', href: '/games' }
      : { label: 'Simulators', href: '/simulators' };
  const breadcrumbItems = [
    { label: hub.label, href: hub.href },
    { label: title, href, isCurrent: true },
  ];
  const schemaItems = [
    { name: 'Home', url: '/' },
    { name: hub.label, url: hub.href },
    { name: title, url: href },
  ];

  return (
    <>
      <BreadcrumbSchema items={schemaItems} />
      <GameSeoContent
        title={title}
        description={description}
        category={category}
        tags={tags}
        learningPoints={seoLearningPoints}
      />
      {game && (
        <SoftwareApplicationSchema
          name={title}
          description={description}
          url={href}
          category={category}
          keywords={tags}
          teaches={explainer?.teaches}
          educationalLevel={explainer?.level}
        />
      )}
      {explainer && <FAQSchema questions={explainer.faq} />}

      <SimFocusBar title={title} santa={isSantaSeason(new Date())} />

      <div data-sim-shell="" className={cn('container px-4 pt-4 pb-8 mx-auto', className)}>
        {/* Breadcrumb + actions */}
        <div
          data-sim-chrome=""
          className="flex flex-wrap items-center justify-between mb-3 gap-x-4 gap-y-2"
        >
          <Breadcrumb items={breadcrumbItems} />
          <GameActions gameSlug={slug} gameTitle={title} />
        </div>

        <PathBanner type="simulator" slug={slug} simChrome wrapClassName="mx-auto mb-5 max-w-7xl" />

        <div data-sim-shell-inner="" className="flex flex-col mx-auto max-w-7xl">
          {/* The landing page's hero. */}
          <section
            data-sim-chrome=""
            aria-labelledby="sim-title"
            className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-10"
          >
            {/* On phones Start comes right after the description, above the fold. */}
            <div className="flex min-w-0 flex-col">
              <p className="text-xs font-mono text-muted-foreground mb-1">{'// simulator'}</p>
              <h1 id="sim-title" className="text-3xl sm:text-4xl font-bold tracking-tight mb-3">
                {title}
              </h1>
              {description && (
                <p className="text-base text-muted-foreground max-w-xl mb-5">{description}</p>
              )}
              {practice.length > 0 && (
                <div className="order-last mt-6 lg:order-none lg:mt-0 lg:mb-6">
                  <h2 className="text-sm font-semibold mb-2">What you&apos;ll practice</h2>
                  <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
                    {practice.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check
                          className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <SimStartButton />
                <p className="text-xs text-muted-foreground">
                  {explainer?.level ? `${explainer.level} · ` : ''}Opens full screen
                  <span className="hidden sm:inline">
                    {' '}
                    ·{' '}
                    <kbd className="rounded border bg-muted px-1 font-mono text-[11px] text-foreground">
                      Esc
                    </kbd>{' '}
                    comes back here
                  </span>
                </p>
              </div>
            </div>
            {preview && (
              <SimPreviewFrame>
                {/* eslint-disable @next/next/no-img-element */}
                <img
                  src={preview.light}
                  alt={`${title}: the simulator`}
                  width={preview.width}
                  height={preview.height}
                  fetchPriority="high"
                  className={cn('block h-auto w-full', preview.dark && 'dark:hidden')}
                />
                {preview.dark && (
                  <img
                    src={preview.dark}
                    alt={`${title}: the simulator`}
                    width={preview.width}
                    height={preview.height}
                    className="hidden h-auto w-full dark:block"
                  />
                )}
                {/* eslint-enable @next/next/no-img-element */}
              </SimPreviewFrame>
            )}
          </section>

          <div data-sim-chrome="" className="contents">
            <GameSponsors className="mt-6" />
          </div>

          {/* The simulator, shown full screen after Start. The provider gives
              the game its level, topics and the first "Try next" game for its
              completion card. */}
          <SimPlayArea title={title}>
            <SimGameProvider info={simGameInfo(slug, game, relatedGames)}>
              {children}
            </SimGameProvider>
          </SimPlayArea>

          <div data-sim-chrome="" className="contents">
            <RealLabCard />

            {/* Educational content */}
            {educational && (
              <section className="w-full my-10 rounded-md border bg-muted/20 p-6">
                {educational}
              </section>
            )}

            {/* Crawlable explainer: the simulator itself is a client app, so this
                is the text search engines can read. Its FAQ matches the
                FAQPage schema above word for word. */}
            {explainer && <SimulatorExplainer explainer={explainer} />}

            {/* Try next - related games. Server-rendered so each game has
                real internal inlinks from at least 3 sibling games (was 1
                link, from /games index, before this section existed). */}
            {relatedGames.length > 0 && (
              <section className="w-full my-10">
                <h2 className="text-lg font-semibold mb-4">Try next</h2>
                <ul className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {relatedGames.map((g) => (
                    <li key={g.id}>
                      <Link
                        href={g.href}
                        className="block rounded-lg border p-4 hover:border-primary/50 hover:bg-muted/30 transition-colors"
                      >
                        <p className="text-xs text-muted-foreground font-mono mb-2">
                          {g.type === 'simulator' ? '// simulator' : '// game'}
                        </p>
                        <p className="font-medium mb-1">{g.title}</p>
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {g.description}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Carbon ads */}
            {!hideAds && (
              <div className="w-full max-w-md mx-auto my-8">
                <CarbonAds />
              </div>
            )}

            {/* Share + back-to-games footer */}
            {!hideShare && (
              <div className="w-full border-t pt-8 mt-8 flex flex-col sm:flex-row items-center justify-between gap-6">
                <Link
                  href={hub.href}
                  className="inline-flex items-center gap-1.5 text-sm font-mono text-muted-foreground hover:text-primary transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="text-green-500/80">$</span> cd {hub.href}
                </Link>
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <span className="font-mono text-xs">{'// share'}</span>
                  <a
                    href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(defaultShareText)}&url=${encodeURIComponent(shareUrl)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Share on Twitter"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-border hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    <Twitter className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </a>
                  <a
                    href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Share on Facebook"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-border hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    <Facebook className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </a>
                  <a
                    href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Share on LinkedIn"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-border hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    <Linkedin className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
