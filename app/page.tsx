import { CategoryGrid } from '@/components/category-grid';
import { Hero } from '@/components/hero';
import LatestPosts from '@/components/latest-posts';
import LatestGuides from '@/components/latest-guides';
import FeaturedExercises from '@/components/featured-exercises';
import FeaturedQuizzes from '@/components/featured-quizzes';
import { FeaturedTools } from '@/components/featured-tools';
import { HomeSponsors } from '@/components/home-sponsors';
import { SectionHeader } from '@/components/section-header';
import { ArrowRight, Globe, ShipWheel, Scale, GitBranch, Database, Shield } from 'lucide-react';
import { TerminalNewsletterSignup } from '@/components/newsletter/terminal-newsletter-signup';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getActiveGames } from '@/lib/games';

export const metadata: Metadata = {
  title: 'DevOps Daily - Tutorials, Guides, Simulators & News for DevOps Engineers',
  description:
    'Learn DevOps with hands-on tutorials, interactive simulators, quizzes, exercises, and weekly news. Covering Docker, Kubernetes, Terraform, CI/CD, and more.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'DevOps Daily - Tutorials, Guides, Simulators & News for DevOps Engineers',
    description:
      'Learn DevOps with hands-on tutorials, interactive simulators, quizzes, exercises, and weekly news. Covering Docker, Kubernetes, Terraform, CI/CD, and more.',
    url: '/',
    type: 'website',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Daily',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Daily - Tutorials, Guides, Simulators & News for DevOps Engineers',
    description:
      'Learn DevOps with free tutorials, guides, interactive simulators, quizzes, exercises, and weekly news.',
    images: ['/og-image.jpg'],
  },
};

const FEATURED_ACTIVITIES = [
  {
    title: 'DNS resolution',
    description: 'Trace a DNS query from your browser to the authoritative server.',
    href: '/games/dns-simulator',
    icon: Globe,
  },
  {
    title: 'Kubernetes scheduler',
    description: 'Place pods on nodes that meet their resource requests.',
    href: '/games/k8s-scheduler',
    icon: ShipWheel,
  },
  {
    title: 'Load balancing',
    description: 'Compare how round robin and least connections route traffic.',
    href: '/games/load-balancer-simulator',
    icon: Scale,
  },
  {
    title: 'Caching strategies',
    description: 'Change the eviction policy and watch the cache hit rate.',
    href: '/games/caching-simulator',
    icon: Database,
  },
  {
    title: 'DDoS defense',
    description: 'See how different defenses handle simulated traffic spikes.',
    href: '/games/ddos-simulator',
    icon: Shield,
  },
  {
    title: 'CI/CD stack generator',
    description: 'Spin the reels to pick a random set of CI/CD tools.',
    href: '/games/cicd-stack-generator',
    icon: GitBranch,
  },
];

export default async function Home() {
  const activeToolCount = (await getActiveGames()).length;

  return (
    <div className="wrap-anywhere">
      <div className="relative isolate">
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 opacity-[0.07] dark:opacity-[0.09]"
          style={{
            backgroundImage: 'radial-gradient(circle, currentColor 1px, transparent 1px)',
            backgroundSize: '24px 24px',
            maskImage: 'linear-gradient(to bottom, black 60%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, black 60%, transparent 100%)',
          }}
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-primary/[0.04] via-transparent to-transparent" />
        <div className="container mx-auto max-w-7xl px-4">
          <Hero />
        </div>
      </div>

      <div className="container mx-auto my-12 max-w-7xl space-y-12 px-4 sm:my-16 sm:space-y-16">
        <section>
          <SectionHeader
            label="in your browser"
            title="Interactive simulators and games"
            viewAllHref="/simulators"
            viewAllLabel="All simulators"
            className="mb-5"
          />
          <div className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {FEATURED_ACTIVITIES.map(({ title, href, description, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="group flex gap-4 bg-card p-4 transition-colors hover:bg-muted focus-visible:-outline-offset-2 sm:p-5"
              >
                <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
                <div>
                  <h3 className="font-semibold underline-offset-4 group-hover:underline">
                    {title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {description}
                  </p>
                </div>
              </Link>
            ))}
          </div>
          <Link
            href="/simulators"
            className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium sm:hidden"
          >
            All simulators
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>

        <section
          id="newsletter"
          aria-labelledby="newsletter-title"
          className="grid scroll-mt-24 items-center gap-5 rounded-lg border border-primary/30 bg-primary/5 p-5 sm:p-8 lg:grid-cols-2 lg:gap-10"
        >
          <div>
            <h2 id="newsletter-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
              The DevOps Daily newsletter
            </h2>
            <p className="mt-2 max-w-lg text-base leading-relaxed">
              Join nearly 1,500 DevOps engineers. Get new posts, simulators, and tools in your inbox
              every Monday.
            </p>
          </div>
          <div>
            <div className="-ml-4">
              <TerminalNewsletterSignup />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Unsubscribe anytime.</p>
          </div>
        </section>

        <LatestPosts />
        <LatestGuides limit={3} />

        <div className="grid gap-12 lg:grid-cols-2 lg:gap-8">
          <FeaturedExercises />
          <FeaturedQuizzes />
        </div>

        <div>
          <CategoryGrid
            limit={8}
            showHeader
            title="Browse by topic"
            description=""
            showViewAll
            gridClassName="grid-cols-2 lg:grid-cols-4"
          />
          <Link
            href="/categories"
            className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium sm:hidden"
          >
            All categories
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <FeaturedTools limit={6} />
        {/* About: editorial identity block, citable for AI search */}
        <section className="mx-auto max-w-4xl" aria-label="About DevOps Daily">
          <p className="mb-3 font-mono text-xs text-muted-foreground">{'// about'}</p>
          <p className="text-xl leading-relaxed tracking-tight sm:text-2xl">
            <span className="font-semibold text-foreground">DevOps Daily</span>{' '}
            <span className="text-muted-foreground">
              is a free, independent education platform for engineers who want to learn by running
              things, not by reading pitch decks. Kubernetes, Docker, Terraform, CI/CD,
              observability, and security, through
            </span>{' '}
            <span className="text-foreground">
              hands-on simulators, quizzes, exercises, and a weekly newsletter.
            </span>
          </p>
          <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border font-mono sm:grid-cols-4">
            {[
              { label: 'Free', value: '$0', note: 'forever' },
              { label: 'Tools', value: String(activeToolCount), note: 'interactive' },
              { label: 'Subscribers', value: '~1.5k', note: 'engineers' },
              { label: 'Cadence', value: 'Weekly', note: 'no spam' },
            ].map(({ label, value, note }) => (
              <div key={label} className="bg-card p-4">
                <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
                <dd className="mt-0.5 text-xs text-muted-foreground">{note}</dd>
              </div>
            ))}
          </dl>
        </section>

        <HomeSponsors />
      </div>
    </div>
  );
}
