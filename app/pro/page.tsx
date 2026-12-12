import type { Metadata } from 'next';
import { ArrowDown, ArrowRight, ClipboardList, Mic, Route, SquareTerminal } from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { ProPricingTable } from '@/components/pro/pro-pricing';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PRO_PRICING } from '@/lib/pro/pricing';
import { CERT_PATHS, CLAUDE_CODE_MODULES } from '@/lib/pro/catalog';
import { LEARN_URL } from '@/lib/pro-sync/account';

const TITLE = 'DevOps Daily Pro: AI mock interviews, exam paths and labs';
const DESCRIPTION =
  'AI mock interviews that grade your answers, certification paths with timed mock exams, hands-on labs and progress saved to one account. Start free, no card needed.';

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
    q: 'What progress can I save?',
    a: 'With sync on, your account saves progress on roadmaps, guides, checklists, exercises and interview questions. Simulator and quiz progress does not sync yet.',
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

const EXAMPLES = [
  { label: 'Interview', icon: Mic },
  { label: 'Exam', icon: ClipboardList },
  { label: 'Lab', icon: SquareTerminal },
];

// Stack the examples in one grid cell so switching tabs keeps the page in place.
const PANEL =
  'col-start-1 row-start-1 mt-0 min-w-0 space-y-4 p-5 focus-visible:ring-inset sm:p-6 data-[state=inactive]:invisible';
const FEEDBACK = 'border-t border-terminal-border pt-4 text-terminal-foreground';

function PracticePreview() {
  return (
    <Tabs
      defaultValue="Interview"
      className="overflow-hidden rounded-xl border border-terminal-border bg-terminal text-terminal-input shadow-lg lg:w-[45vw] lg:max-w-xl"
    >
      <TabsList
        aria-label="Practice examples"
        className="grid h-auto w-full grid-cols-3 rounded-none border-b border-terminal-border bg-terminal-bar p-0 text-terminal-muted"
      >
        {EXAMPLES.map(({ label, icon: Icon }) => (
          <TabsTrigger
            key={label}
            value={label}
            className="h-12 gap-1.5 rounded-none border-b-2 border-transparent px-1 hover:text-terminal-input focus-visible:ring-inset data-[state=active]:border-primary data-[state=active]:bg-terminal data-[state=active]:text-terminal-input"
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="grid font-mono text-[13px] leading-relaxed sm:text-sm sm:leading-relaxed">
        <TabsContent forceMount value="Interview" className={PANEL}>
          <p className="text-terminal-muted">Sample interview / Kubernetes</p>
          <p>
            <span className="text-terminal-prompt">interviewer&gt;</span> The api pod is in
            CrashLoopBackOff. How do you find the cause?
          </p>
          <p>
            <span className="text-terminal-muted">you&gt;</span> I check events with{' '}
            <code>kubectl describe pod api</code>, then read the last crash logs with{' '}
            <code>kubectl logs api --previous</code>.
          </p>
          <div className={FEEDBACK}>
            <p className="font-semibold text-terminal-warning">AI grade 4/5</p>
            <p className="mt-1">
              Check the last termination reason too. How would you tell an out-of-memory kill from
              an application crash?
            </p>
          </div>
        </TabsContent>
        <TabsContent forceMount value="Exam" className={PANEL}>
          <p className="text-terminal-muted">Sample exam / Terraform Associate</p>
          <p>Which command shows the changes Terraform proposes without applying them?</p>
          <ol className="list-inside list-[upper-alpha] space-y-1 marker:text-terminal-muted">
            <li>terraform validate</li>
            <li>terraform plan</li>
            <li>terraform fmt</li>
          </ol>
          <details className={FEEDBACK}>
            <summary className="cursor-pointer text-terminal-prompt">Show answer</summary>
            <p className="mt-2">
              B. terraform plan compares the configuration with the current state and shows what
              would change.
            </p>
          </details>
        </TabsContent>
        <TabsContent forceMount value="Lab" className={PANEL}>
          <p className="text-terminal-muted">Sample lab / Postgres</p>
          <p>
            <span className="text-terminal-prompt">task&gt;</span> List the names of all tables in
            the public schema. Sort them alphabetically.
          </p>
          <pre className="whitespace-pre-wrap text-terminal-input">
            <code>
              <span className="text-terminal-prompt">psql&gt; </span>
              {`SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename;`}
            </code>
          </pre>
          <p className={FEEDBACK}>
            <span className="text-terminal-success">check&gt;</span> The results include only tables
            in the public schema, sorted by name.
          </p>
        </TabsContent>
      </div>
    </Tabs>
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

export default function ProPage() {
  const pricing = PRO_PRICING;

  return (
    <div className="min-h-screen">
      <PageHero
        badge="DevOps Daily Pro"
        title="Prepare for DevOps interviews and certification exams"
        accentWord="interviews"
        description="AI mock interviews grade your answers and ask follow-up questions. Take timed mock exams and run commands in hands-on labs."
        breadcrumbs={[{ label: 'Pro' }]}
        aside={<PracticePreview />}
        asideOnPhones
      >
        <p className="max-w-lg text-base leading-relaxed">
          <strong>Your free account includes</strong> a mini mock interview, an exam preview and a
          Postgres session.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
          <StartFree />
          {pricing && (
            <a
              href="#pricing"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium hover:underline"
            >
              Compare plans <ArrowDown aria-hidden="true" className="size-4" />
            </a>
          )}
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          No card needed. Save your progress in one account.
        </p>
      </PageHero>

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
            Run commands on a machine set up for your session. Labs check your work as you go. Try
            Postgres for free or use Pro for all live labs.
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
              Upgrade for full exams, more interviews and spaced review. Pro brings back questions
              you missed so you can practice them again.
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
          <div className="hidden lg:block">
            <HeroArt name="pro" />
          </div>
        </div>
      </section>
    </div>
  );
}
