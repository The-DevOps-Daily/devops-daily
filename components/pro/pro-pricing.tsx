'use client';

import { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { freePlanFeatures } from '@/lib/pro/free-account';
import { money, type ProPricing } from '@/lib/pro/pricing';
import { learnUrl } from '@/lib/pro-sync/account';
import { useAccount } from '@/hooks/use-account';

type Cycle = 'monthly' | 'annual';

const BUTTON =
  'inline-flex h-12 items-center justify-center gap-2 rounded-md px-6 text-base font-semibold transition-colors';
const OUTLINE = cn(
  BUTTON,
  'border border-input bg-background hover:bg-accent hover:text-accent-foreground'
);
const PRIMARY = cn(BUTTON, 'bg-primary text-primary-foreground hover:bg-primary/90');

function Features({ features }: { features: string[] }) {
  return (
    <ul className="space-y-3">
      {features.map((feature) => (
        <li key={feature} className="flex gap-2.5 text-sm leading-relaxed">
          <Check aria-hidden="true" className="mt-1 size-4 shrink-0 text-correct-foreground" />
          <span>{feature}</span>
        </li>
      ))}
    </ul>
  );
}

function Plan({
  name,
  price,
  was,
  note,
  cta,
  href,
  features,
  primary,
  children,
}: {
  name: 'Free' | 'Pro';
  price: string;
  was?: string;
  note: string;
  cta: string;
  href: string;
  features: string[];
  primary: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border bg-card p-5 sm:p-7',
        primary ? 'border-primary/60 ring-1 ring-primary/20' : 'border-border'
      )}
    >
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl font-semibold">{name}</h3>
        {children}
      </div>
      <div className="mt-4 flex flex-wrap items-baseline gap-2" aria-live="polite">
        {was && (
          <span className="text-xl font-medium text-muted-foreground line-through">
            <span className="sr-only">Was </span>
            {was}
          </span>
        )}
        <span className="text-4xl font-bold tabular-nums">{price}</span>
        <span className="text-sm text-muted-foreground">
          {name === 'Free' ? 'forever' : '/ month'}
        </span>
        <p className="w-full text-sm text-muted-foreground">{note}</p>
      </div>
      <a href={href} className={cn(primary ? PRIMARY : OUTLINE, 'my-5 w-full')}>
        {cta}
        {primary && <ArrowRight aria-hidden="true" className="size-4" />}
      </a>
      <Features features={features} />
    </div>
  );
}

export function ProPricingTable({ pricing }: { pricing: ProPricing }) {
  const [cycle, setCycle] = useState<Cycle>('monthly');
  const state = useAccount();
  const account = state.status === 'in' ? state.account : null;
  const annual = cycle === 'annual';
  const { free, pro, team } = pricing.plans;
  const offer = pricing.offer;
  const proPrice = annual ? pro.annual.perMonth : pro.monthly;

  const proCta = account?.pro
    ? { cta: 'Go to your dashboard', href: learnUrl('/dashboard') }
    : account
      ? { cta: 'Upgrade to Pro', href: learnUrl(`/subscribe?cycle=${cycle}&from=site-pro`) }
      : { cta: 'Get Pro', href: learnUrl(`/signup?plan=pro&cycle=${cycle}`) };

  return (
    <div className="mx-auto max-w-5xl">
      {offer && (
        <p className="mt-4 text-center text-sm">
          <span className="font-semibold">
            {offer.note}: {offer.label}
          </span>{' '}
          Pro and Team
          {offer.whileSubscribed ? ' for as long as you stay subscribed' : ''}.
        </p>
      )}

      <div className="mt-8 grid gap-5 md:grid-cols-2">
        <Plan
          name="Free"
          price={money(free.price)}
          note="No card needed."
          cta={account ? 'Go to your dashboard' : 'Start free'}
          href={learnUrl(account ? '/dashboard' : '/signup')}
          features={freePlanFeatures(free.features)}
          primary={!account}
        />
        <Plan
          name="Pro"
          price={money(proPrice.price)}
          was={offer ? money(proPrice.full) : undefined}
          note={
            annual
              ? `Billed ${money(pro.annual.perYear.price)} a year.`
              : 'Billed monthly. Cancel any time.'
          }
          {...proCta}
          features={pro.features}
          primary={!!account}
        >
          <div className="flex flex-wrap items-center gap-1.5 text-xs lg:gap-2 lg:text-sm">
            <span className={annual ? 'text-muted-foreground' : 'font-medium'}>Monthly</span>
            <button
              type="button"
              role="switch"
              aria-checked={annual}
              aria-label="Annual billing"
              onClick={() => setCycle(annual ? 'monthly' : 'annual')}
              className="relative h-6 w-11 rounded-full border border-border bg-muted transition-colors"
            >
              <span
                className={cn(
                  'absolute top-0.5 size-4 rounded-full bg-primary transition-all motion-reduce:transition-none',
                  annual ? 'left-6' : 'left-0.5'
                )}
              />
            </button>
            <span className={annual ? 'font-medium' : 'text-muted-foreground'}>Annual</span>
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium">
              {pro.annualNote}
            </span>
          </div>
        </Plan>
      </div>

      <div className="mt-5 rounded-xl border border-border bg-card p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h3 className="text-xl font-semibold">Team</h3>
              <p className="text-sm text-muted-foreground">
                {offer && (
                  <span className="mr-2 line-through">
                    <span className="sr-only">Was </span>
                    {money(team.perSeatMonth.full)}
                  </span>
                )}
                <span className="text-lg font-semibold text-foreground">
                  {money(team.perSeatMonth.price)}
                </span>{' '}
                per seat per month
              </p>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Billed monthly. Over 10 seats?{' '}
              <a href="mailto:info@devops-daily.com" className="underline hover:text-foreground">
                Email us
              </a>
            </p>
          </div>
          <a href={learnUrl('/team')} className={OUTLINE}>
            Start a team
          </a>
        </div>
        <details className="mt-4 border-t border-border pt-4">
          <summary className="cursor-pointer text-sm font-medium">Team features</summary>
          <div className="mt-3">
            <Features features={team.features} />
          </div>
        </details>
      </div>
      <p className="mt-5 text-center text-sm text-muted-foreground">
        Sign up and manage your plan at learning.devops-daily.com with your DevOps Daily account.
      </p>
    </div>
  );
}
