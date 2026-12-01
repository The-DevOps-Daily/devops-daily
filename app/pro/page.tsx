import type { Metadata } from 'next';
import {
  ArrowRight,
  Award,
  Check,
  CloudCheck,
  GraduationCap,
  Mic,
  RotateCcw,
  Route,
  SquareTerminal,
} from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { ProPricingTable } from '@/components/pro/pro-pricing';
import { cn } from '@/lib/utils';
import { PRO_PRICING } from '@/lib/pro/pricing';
import { CERT_PATHS, CLAUDE_CODE_MODULES } from '@/lib/pro/catalog';
import { LEARN_URL } from '@/lib/pro-sync/account';

const TITLE = 'DevOps Daily Pro: AI mock interviews, exam paths and labs';
const DESCRIPTION =
  'AI mock interviews that grade your answers, certification paths with timed mock exams, real labs and your progress saved to one account. Start free, no card needed.';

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

const LABS: { name: string; status: 'live' | 'rolling' | 'next' }[] = [
  { name: 'Linux', status: 'live' },
  { name: 'Git', status: 'live' },
  { name: 'Git merge conflicts', status: 'live' },
  { name: 'Terraform', status: 'live' },
  { name: 'Postgres (psql and SQL)', status: 'live' },
  { name: 'PromQL', status: 'live' },
  { name: 'Docker', status: 'next' },
  { name: 'Kubernetes', status: 'next' },
];

const LAB_STATUS = {
  live: { label: 'Live', className: 'bg-correct/15 text-correct-foreground font-semibold' },
  rolling: { label: 'Rolling out', className: 'bg-primary/15 text-primary font-semibold' },
  next: { label: 'Coming next', className: 'bg-muted text-muted-foreground font-medium' },
};

const FAQ = [
  {
    q: 'Is devops-daily.com still free?',
    a: 'Yes. Every post, guide, quiz, checklist and simulator on this site stays free. Pro adds interviews, exams, labs and progress sync.',
  },
  {
    q: 'Do I need a second account?',
    a: 'No. One DevOps Daily account works here and in the learning app. Sign in on either site and you are signed in on both.',
  },
  {
    q: 'Can I cancel any time?',
    a: 'Yes. Cancel from your account settings. You keep your free account and your history.',
  },
];

function SectionHead({ kicker, title, text }: { kicker: string; title: string; text?: string }) {
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">{kicker}</p>
      <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      {text && <p className="mt-3 max-w-2xl text-muted-foreground">{text}</p>}
    </>
  );
}

function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('rounded-xl border border-border bg-card p-6', className)}>{children}</div>
  );
}

function CardTitle({
  icon: Icon,
  title,
  text,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  text: string;
}) {
  return (
    <>
      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-primary/20 bg-primary/10">
        <Icon aria-hidden="true" className="h-5 w-5 text-primary" />
      </div>
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{text}</p>
    </>
  );
}

export default function ProPage() {
  const pricing = PRO_PRICING;
  const claudeCode = CERT_PATHS.at(-1);

  return (
    <div className="min-h-screen">
      <PageHero
        badge="DevOps Daily Pro"
        title="Get ready for the interview, not just the reading"
        accentWord="interview"
        description="AI mock interviews that grade your answers, exam paths with timed mock exams, real labs and your progress saved to one account. Start free, no card needed."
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

      <section id="features" className="container mx-auto scroll-mt-24 px-4 py-16">
        <SectionHead
          kicker="What Pro adds"
          title="Everything you need to show you can do the job"
        />
        <div className="mt-8 grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardTitle
              icon={Mic}
              title="AI mock interviews"
              text="Pick a topic or a role. The interviewer asks a question, grades your answer from 1 to 5 and follows up on the gaps. Unlimited with Pro (fair use)."
            />
            <div className="mt-5 rounded-lg border border-terminal-border bg-terminal p-4 font-mono text-[13px] leading-relaxed text-terminal-foreground">
              <p>
                <span className="text-terminal-prompt">interviewer&gt;</span> A pod is stuck in
                CrashLoopBackOff. How do you find out why?
              </p>
              <p className="mt-2">
                <span className="text-terminal-muted">you&gt;</span> kubectl describe pod for the
                events, then kubectl logs --previous to see the last crash...
              </p>
              <p className="mt-2">
                <span className="text-terminal-warning">grade 4/5</span>{' '}
                <span className="text-terminal-muted">
                  Good order of checks. Follow-up: how do you tell an OOM kill from an app crash?
                </span>
              </p>
            </div>
          </Card>

          <Card>
            <CardTitle
              icon={Route}
              title="Certification paths"
              text="Practice each exam domain, then take a full timed mock exam with a score for every domain."
            />
            <ul className="mt-4 flex flex-wrap gap-1.5">
              {CERT_PATHS.map((path) => (
                <li
                  key={path}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs font-medium',
                    path === claudeCode
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border bg-muted/50'
                  )}
                >
                  {path}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardTitle
              icon={SquareTerminal}
              title="Real labs"
              text="Practice on real systems, checked by real commands. Linux, Git, merge conflicts, Terraform, psql and PromQL run on a real machine that starts just for you, and SQL labs on a real, disposable Postgres. Docker and Kubernetes come next."
            />
            <ul className="mt-4 space-y-1.5">
              {LABS.map((lab) => (
                <li
                  key={lab.name}
                  className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <SquareTerminal aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                    {lab.name}
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[11px]',
                      LAB_STATUS[lab.status].className
                    )}
                  >
                    {LAB_STATUS[lab.status].label}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardTitle
              icon={CloudCheck}
              title="Progress sync"
              text="Sign in once and your progress on devops-daily.com is saved to your account: roadmaps, guides, checklists, exercises and interview questions. Simulators and quizzes are next."
            />
            <div className="mt-4 flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2">
              <Check aria-hidden="true" className="h-4 w-4 text-correct-foreground" />
              <span className="text-sm">Saved to your account</span>
            </div>
          </Card>

          <div className="grid gap-4">
            <Card>
              <CardTitle
                icon={Award}
                title="Certificates"
                text="Pass a full mock exam and get a certificate with a link you can share."
              />
            </Card>
            <Card>
              <CardTitle
                icon={RotateCcw}
                title="Spaced review"
                text="Every question you miss comes back at the right time, until you get it right."
              />
            </Card>
          </div>
        </div>
      </section>

      <section className="border-y border-border/50 bg-muted/30">
        <div className="container mx-auto px-4 py-14 lg:flex lg:gap-12">
          <div className="lg:w-2/5">
            <SectionHead
              kicker="New path"
              title="Claude Code Certified Engineer"
              text={`${CLAUDE_CODE_MODULES.length} modules, from your first session in the CLI to running Claude Code in CI. Each module has reviewed questions, an AI interview and a part of the mock exam.`}
            />
            <a href={`${LEARN_URL}/paths/claude-code`} className={cn(PRIMARY, 'mt-6 h-10 px-4')}>
              Start the Claude Code path <ArrowRight aria-hidden="true" />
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
        <section id="pricing" className="container mx-auto scroll-mt-24 px-4 py-16">
          <div className="text-center">
            <SectionHead kicker="Pricing" title="Start free. Upgrade when you want more." />
          </div>
          <ProPricingTable pricing={pricing} />
        </section>
      )}

      <section className="container mx-auto px-4 pb-16">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-2xl font-bold tracking-tight">Questions</h2>
          <div className="mt-6 grid gap-3">
            {FAQ.map((item) => (
              <div key={item.q} className="rounded-lg border border-border bg-card p-5">
                <h3 className="font-semibold">{item.q}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border/50 bg-gradient-to-b from-primary/[0.06] to-transparent">
        <div className="container mx-auto px-4 py-14 text-center">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Your next interview is a practice run away
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
            Start with the free plan. One mini mock interview is on us.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <a href={START_FREE} className={PRIMARY}>
              Start free <ArrowRight aria-hidden="true" />
            </a>
            <a href={SIGN_IN} className={OUTLINE}>
              Sign in
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
