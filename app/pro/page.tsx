import type { Metadata } from 'next';
import { ArrowRight, Check, GraduationCap, Route, SquareTerminal } from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { ProPricingTable } from '@/components/pro/pro-pricing';
import { PRO_PRICING } from '@/lib/pro/pricing';
import { CERT_PATHS, CLAUDE_CODE_MODULES } from '@/lib/pro/catalog';
import { FREE_ACCOUNT, PRO_ADDS } from '@/lib/pro/free-account';
import { LEARN_URL } from '@/lib/pro-sync/account';
import { cn } from '@/lib/utils';

const TITLE = 'DevOps Daily Pro: AI mock interviews, exam paths and labs';
const DESCRIPTION =
  'Free account: the Library of devops-daily.com content, skill paths and progress on every device. Pro adds real labs, mock exams and certificates.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/pro' },
  openGraph: {
    title: `${TITLE} - DevOps Daily`,
    description: DESCRIPTION,
    type: 'website',
    url: '/pro',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'DevOps Daily Pro' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${TITLE} - DevOps Daily`,
    description: DESCRIPTION,
    images: ['/og-image.jpg'],
  },
};

const BUTTON =
  'inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-md px-6 text-sm font-medium transition-colors [&_svg]:size-4 [&_svg]:shrink-0';
const PRIMARY = cn(BUTTON, 'bg-primary text-primary-foreground hover:bg-primary/90');
const OUTLINE = cn(
  BUTTON,
  'border border-input bg-background hover:bg-accent hover:text-accent-foreground'
);

const START_FREE = `${LEARN_URL}/signup`;
const SIGN_IN = `${LEARN_URL}/auth/sign-in?next=${encodeURIComponent('https://devops-daily.com/pro')}`;

const LIVE_LABS = [
  'Linux',
  'Git',
  'Git merge conflicts',
  'Terraform',
  'Postgres (psql and SQL)',
  'PromQL',
];
const PLANNED_LABS = ['Docker', 'Kubernetes'];

const FAQ = [
  {
    q: 'Is devops-daily.com still free?',
    a: 'Yes. All posts, guides, quizzes, checklists and simulators on this site stay free.',
  },
  {
    q: 'Do I need a separate account for the learning app?',
    a: 'No. Your DevOps Daily account works on both sites. Sign in on either site to use both.',
  },
  {
    q: 'Are the Library and skill paths free?',
    a: 'Yes. Sign in to learning.devops-daily.com with a free account to open both. Your ticks and stage progress come from what you finish on devops-daily.com.',
  },
  {
    q: 'What progress can I save?',
    a: 'Your account saves progress on roadmaps, guides, checklists, exercises, interview questions and learning path steps, plus the simulators you finish and your best score on each quiz. A free account keeps up to 500 items.',
  },
  {
    q: 'Can I cancel Pro?',
    a: 'Yes. Cancel any time in your account settings. You keep your free account and your history.',
  },
];

function StartFree() {
  return (
    <a
      href={START_FREE}
      className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-primary px-6 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
    >
      Start free <ArrowRight aria-hidden="true" className="size-4" />
    </a>
  );
}

function TopicList({ topics }: { topics: readonly string[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {topics.map((topic) => (
        <li key={topic} className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-sm">
          {topic}
        </li>
      ))}
    </ul>
  );
}

function InterviewSnippet() {
  return (
    <div
      aria-hidden="true"
      className="rounded-xl border border-terminal-border bg-terminal font-mono text-[13px] leading-relaxed text-terminal-foreground shadow-lg"
    >
      <div className="flex items-center gap-1.5 border-b border-terminal-border px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-terminal-muted opacity-40" />
        <span className="size-2.5 rounded-full bg-terminal-muted opacity-40" />
        <span className="size-2.5 rounded-full bg-terminal-muted opacity-40" />
        <span className="ml-2 text-xs text-terminal-muted">mock interview · Kubernetes</span>
      </div>
      <div className="space-y-2.5 p-4">
        <p>
          <span className="text-terminal-prompt">interviewer&gt;</span> A pod is stuck in
          CrashLoopBackOff. How do you find out why?
        </p>
        <p>
          <span className="text-terminal-muted">you&gt;</span> kubectl describe pod for the events,
          then kubectl logs --previous for the last crash.
        </p>
        <p>
          <span className="text-terminal-warning">grade 4/5</span>{' '}
          <span className="text-terminal-muted">Good order of checks.</span>
        </p>
        <p>
          <span className="text-terminal-prompt">interviewer&gt;</span> How do you tell an OOM kill
          from an app crash?
          <span className="ml-1 inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-terminal-foreground opacity-70 motion-reduce:animate-none" />
        </p>
      </div>
    </div>
  );
}

export default function ProPage() {
  const pricing = PRO_PRICING;

  return (
    <div className="min-h-screen">
      <PageHero
        badge="DevOps Daily Pro"
        title="Get ready for the interview, not just the reading"
        accentWord="interview"
        description="AI mock interviews that grade your answers, exam paths with timed mock exams and real labs. A free account already gets the Library, skill paths and your progress on every device. No card needed."
        icon={GraduationCap}
        breadcrumbs={[{ label: 'Pro' }]}
        stats={[
          { label: 'certification paths', value: CERT_PATHS.length },
          { label: 'Claude Code modules', value: CLAUDE_CODE_MODULES.length },
          { label: 'to start', value: '$0' },
        ]}
        aside={<HeroArt name="pro" />}
      >
        <div className="flex flex-wrap items-center gap-3">
          <a href={START_FREE} className={PRIMARY}>
            Start free <ArrowRight aria-hidden="true" />
          </a>
          <a href="#pricing" className={OUTLINE}>
            See pricing
          </a>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          You sign up on learning.devops-daily.com, our learning app. Same account on both sites.
        </p>
      </PageHero>

      <section id="free" className="scroll-mt-24 border-b border-border/50">
        <div className="container mx-auto grid items-start gap-8 px-4 py-12 lg:grid-cols-[3fr_2fr] lg:gap-16 lg:py-16">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">What a free account gets</h2>
            <dl className="mt-6 grid gap-6 sm:grid-cols-2">
              {FREE_ACCOUNT.map((item) => (
                <div key={item.title}>
                  <dt className="font-semibold">{item.title}</dt>
                  <dd className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {item.text}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="rounded-xl border border-border bg-card p-5 sm:p-7">
            <h2 className="text-xl font-semibold">What Pro adds</h2>
            <ul className="mt-4 space-y-3">
              {PRO_ADDS.map((line) => (
                <li key={line} className="flex gap-2.5 text-sm leading-relaxed">
                  <Check
                    aria-hidden="true"
                    className="mt-1 size-4 shrink-0 text-correct-foreground"
                  />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section
        id="features"
        className="container mx-auto grid scroll-mt-24 items-start gap-8 px-4 py-12 lg:grid-cols-2 lg:gap-16 lg:py-16"
      >
        <div>
          <h2 className="flex items-center gap-3 text-2xl font-bold tracking-tight">
            <Route aria-hidden="true" className="size-6 text-primary" />
            {CERT_PATHS.length} certification paths
          </h2>
          <p className="mb-5 mt-3 leading-relaxed text-muted-foreground">
            With Pro, practice each domain and take a full timed mock exam. See your score by domain
            and earn a shareable certificate when you pass.
          </p>
          <TopicList topics={CERT_PATHS} />
        </div>

        <div>
          <h2 className="flex items-center gap-3 text-2xl font-bold tracking-tight">
            <SquareTerminal aria-hidden="true" className="size-6 text-primary" />
            Hands-on labs
          </h2>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            Run commands on a machine set up for your session. Labs check your work as you go. Every
            free account gets one 20-minute session on a real machine. Pro opens every live lab.
          </p>
          <h3 className="mb-2 mt-5 flex items-center gap-2 text-sm font-semibold">
            <span className="size-2 rounded-full bg-correct" aria-hidden="true" /> Live labs
          </h3>
          <TopicList topics={LIVE_LABS} />
          <h3 className="mb-2 mt-4 text-sm font-medium text-muted-foreground">Planned labs</h3>
          <TopicList topics={PLANNED_LABS} />
        </div>
      </section>

      <section className="border-t border-border/50">
        <div className="container mx-auto px-4 py-12 lg:flex lg:gap-12 lg:py-16">
          <div className="lg:w-2/5">
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">New path</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight">
              Claude Code Certified Engineer
            </h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              {CLAUDE_CODE_MODULES.length} modules, from your first session in the CLI to running
              Claude Code in CI. Each module has reviewed questions, an AI interview and a part of
              the mock exam.
            </p>
            <a
              href={`${LEARN_URL}/paths/claude-code`}
              className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Start the Claude Code path <ArrowRight aria-hidden="true" className="size-4" />
            </a>
          </div>
          <ol className="mt-8 grid gap-2 sm:grid-cols-2 lg:mt-0 lg:flex-1">
            {CLAUDE_CODE_MODULES.map((name, index) => (
              <li
                key={name}
                className="flex items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm"
              >
                <span className="font-mono text-xs tabular-nums text-primary">
                  {String(index + 1).padStart(2, '0')}
                </span>
                {name}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {pricing && (
        <section id="pricing" className="scroll-mt-24 border-y border-border/50 bg-muted/30">
          <div className="container mx-auto px-4 py-12 lg:py-16">
            <h2 className="text-center text-2xl font-bold tracking-tight sm:text-3xl">
              Compare Free and Pro
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-center leading-relaxed text-muted-foreground">
              Free keeps the Library, skill paths and your synced progress. Pro adds real labs, full
              exams with certificates, more interviews and spaced review.
            </p>
            <ProPricingTable pricing={pricing} />
          </div>
        </section>
      )}

      <section className="container mx-auto px-4 py-12 lg:py-16">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-2xl font-bold tracking-tight">Common questions</h2>
          <div className="mt-4 divide-y divide-border">
            {FAQ.map((item) => (
              <div key={item.q} className="py-4">
                <h3 className="font-semibold">{item.q}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border/50 bg-gradient-to-b from-primary/[0.06] to-transparent">
        <div className="container mx-auto flex items-center justify-center gap-10 px-4 py-12 lg:py-6">
          <div className="max-w-lg">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Try a free mock interview
            </h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Pick a role or topic. Get a grade for each answer and a follow-up question on what you
              missed. No card needed.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-6">
              <StartFree />
              <a
                href={SIGN_IN}
                className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
              >
                Sign in
              </a>
            </div>
          </div>
          <div className="hidden w-full max-w-md lg:block">
            <InterviewSnippet />
          </div>
        </div>
      </section>
    </div>
  );
}
