'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { money, type ProPricing } from '@/lib/pro/pricing';
import { learnUrl } from '@/lib/pro-sync/account';
import { useAccount } from '@/hooks/use-account';

type Cycle = 'monthly' | 'annual';

const BUTTON =
  'mt-6 inline-flex h-10 w-full items-center justify-center rounded-md px-4 text-sm font-medium transition-colors';
const OUTLINE = cn(
  BUTTON,
  'border border-input bg-background hover:bg-accent hover:text-accent-foreground'
);
const PRIMARY = cn(BUTTON, 'bg-primary text-primary-foreground hover:bg-primary/90');

function Plan({
  name,
  tagline,
  price,
  was,
  unit,
  note,
  cta,
  href,
  features,
  primary = false,
  badge,
}: {
  name: string;
  tagline: string;
  price: string;
  was?: string;
  unit: string;
  note: React.ReactNode;
  cta: string;
  href: string;
  features: string[];
  primary?: boolean;
  badge?: string;
}) {
  return (
    <div
      className={cn(
        'relative flex flex-col rounded-xl border bg-card p-7',
        primary ? 'border-primary/50 ring-1 ring-primary/20' : 'border-border'
      )}
    >
      {badge && (
        <span className="absolute right-5 top-5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-bold text-primary">
          {badge}
        </span>
      )}
      <h3 className="text-lg font-semibold">{name}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{tagline}</p>
      <div className="mt-5 flex items-baseline gap-2">
        {was && (
          <span className="text-xl font-medium text-muted-foreground line-through">
            <span className="sr-only">Was </span>
            {was}
          </span>
        )}
        <span className="text-4xl font-bold tabular-nums">{price}</span>
        <span className="text-sm text-muted-foreground">{unit}</span>
      </div>
      <p className="mt-1 min-h-8 text-xs text-muted-foreground">{note}</p>
      <a href={href} className={primary ? PRIMARY : OUTLINE}>
        {cta}
      </a>
      <ul className="mt-6 space-y-2.5">
        {features.map((feature) => (
          <li key={feature} className="flex gap-2.5 text-sm">
            <Check
              aria-hidden="true"
              className={cn(
                'mt-0.5 h-4 w-4 shrink-0',
                name === 'Free' ? 'text-correct-foreground' : 'text-primary'
              )}
            />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Free, Pro and Team, with a monthly or annual switch. Every button goes to the learning app. */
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
    <div>
      <div className="mt-6 flex items-center justify-center gap-3 text-sm">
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
              'absolute top-0.5 h-4 w-4 rounded-full bg-primary transition-all motion-reduce:transition-none',
              annual ? 'left-6' : 'left-0.5'
            )}
          />
        </button>
        <span className={annual ? 'font-medium' : 'text-muted-foreground'}>
          Annual
          <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-xs font-medium text-primary">
            {pro.annualNote}
          </span>
        </span>
      </div>
      {offer && (
        <p className="mt-3 text-center text-sm text-muted-foreground">
          {offer.note}: {offer.label} Pro and Team
          {offer.whileSubscribed ? ' for as long as you stay subscribed' : ''}.
        </p>
      )}

      <div className="mx-auto mt-8 grid max-w-6xl gap-5 md:grid-cols-3">
        <Plan
          name="Free"
          tagline="Learn the commands. No card needed."
          price={money(free.price)}
          unit="forever"
          note="Free forever, not a trial"
          cta={account ? 'Go to your dashboard' : 'Start free'}
          href={learnUrl(account ? '/dashboard' : '/signup')}
          features={free.features}
        />
        <Plan
          name="Pro"
          tagline="Prove it: interviews, exams and every lab."
          price={money(proPrice.price)}
          was={offer ? money(proPrice.full) : undefined}
          unit="/ month"
          note={
            annual
              ? `Billed ${money(pro.annual.perYear.price)} a year.`
              : `Billed monthly, cancel any time. Annual: ${money(pro.annual.perMonth.price)} a month.`
          }
          {...proCta}
          features={pro.features}
          primary
          badge={offer?.label}
        />
        <Plan
          name="Team"
          tagline="For companies upskilling or screening hires."
          price={money(team.perSeatMonth.price)}
          was={offer ? money(team.perSeatMonth.full) : undefined}
          unit="/ seat / month"
          note={
            <>
              Billed monthly. Over 10 seats?{' '}
              <a href="mailto:info@devops-daily.com" className="underline hover:text-foreground">
                Email us
              </a>
            </>
          }
          cta="Start a team"
          href={learnUrl('/team')}
          features={team.features}
        />
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">
        Checkout and your account live on learning.devops-daily.com, our learning app. Every button
        here takes you there.
      </p>
    </div>
  );
}
