'use client';

import Link from 'next/link';
import { useSyncExternalStore, type ReactNode } from 'react';
import { CircleCheck, Download, Flame, Lock, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { HubDay } from '@/lib/k8s30/content';
import { useSolvedDays } from '@/lib/k8s30/progress';
import {
  K8S30_DAYS,
  K8S30_HUB,
  K8S30_TITLE,
  dayDateLabel,
  openDayCount,
  playHref,
  streak,
} from '@/lib/k8s30/schedule';
import { cn } from '@/lib/utils';
import { K8s30Badge, badgeSvg } from './badge';

// Re-read the clock when the tab comes back, so a day that opened meanwhile shows.
function subscribe(onChange: () => void) {
  const onVisible = () => document.visibilityState === 'visible' && onChange();
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(onChange, 60_000);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(timer);
  };
}

export function K8s30Hub({ days }: { days: HubDay[] }) {
  // The HTML shows the days that were open when the site was built.
  const builtOpen = days.filter((d) => d.title).length;
  const open = useSyncExternalStore(
    subscribe,
    () => openDayCount(),
    () => builtOpen
  );
  const solved = useSolvedDays();
  const solvedCount = solved?.size ?? 0;
  const current = solved ? streak(solved) : 0;
  const complete = solvedCount === K8S30_DAYS;

  return (
    <div className="space-y-8">
      <div className="grid gap-3 sm:grid-cols-3" aria-live="polite">
        <Stat label="Solved" value={solved ? `${solvedCount}/${K8S30_DAYS}` : '–'} />
        <Stat
          label="Streak"
          value={solved ? `${current} ${current === 1 ? 'day' : 'days'}` : '–'}
          icon={<Flame className="h-4 w-4 text-partial-foreground" aria-hidden="true" />}
        />
        <Stat label="Open" value={`${open}/${K8S30_DAYS}`} />
      </div>

      {complete && <BadgeCard />}

      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="The 30 days">
        {days.map((d) => {
          const isOpen = d.day <= open;
          const done = !!solved?.has(d.day);
          return (
            <li key={d.day}>
              <DayCard day={d} open={isOpen} done={done} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="font-mono text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function DayCard({ day, open, done }: { day: HubDay; open: boolean; done: boolean }) {
  const title = day.title ?? (open ? `Day ${day.day}` : null);
  const body = (
    <>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-mono tabular-nums">
          Day {day.day} · {dayDateLabel(day.day)}
        </span>
        {done ? (
          <CircleCheck className="h-4 w-4 text-correct-foreground" aria-label="Solved" />
        ) : open ? (
          <Play className="h-4 w-4 text-primary" aria-hidden="true" />
        ) : (
          <Lock className="h-4 w-4" aria-hidden="true" />
        )}
      </div>
      <p
        className={cn(
          'mt-1.5 line-clamp-2 min-h-10 text-sm font-medium',
          !open && 'text-muted-foreground'
        )}
      >
        {title ?? `Opens ${dayDateLabel(day.day)}, 00:00 UTC`}
      </p>
      {day.difficulty && open && (
        <p className="mt-1 text-xs text-muted-foreground">{day.difficulty}</p>
      )}
    </>
  );
  const box = cn(
    'block h-full min-h-28 rounded-lg border p-4',
    done ? 'border-correct/50 bg-correct/5' : open ? 'bg-card' : 'border-dashed bg-muted/30'
  );
  if (!open) {
    return (
      <div className={box} aria-label={`Day ${day.day}, opens ${dayDateLabel(day.day)}`}>
        {body}
      </div>
    );
  }
  return (
    <Link
      href={playHref(day.day)}
      className={cn(
        box,
        'transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      )}
    >
      {body}
    </Link>
  );
}

function BadgeCard() {
  const url = `https://devops-daily.com${K8S30_HUB}`;
  const text = `I fixed all 30 broken clusters in ${K8S30_TITLE}.`;
  const download = () => {
    const blob = new Blob([badgeSvg()], { type: 'image/svg+xml' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = 'kubernetes-30-badge.svg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <section
      aria-labelledby="k8s30-badge"
      className="grid items-center gap-6 rounded-xl border-2 border-correct/50 bg-correct/5 p-5 md:grid-cols-[minmax(0,26rem)_1fr]"
    >
      <K8s30Badge className="w-full [&>svg]:h-auto [&>svg]:w-full" />
      <div className="space-y-3">
        <h2 id="k8s30-badge" className="text-xl font-semibold">
          30 of 30
        </h2>
        <p className="text-sm text-muted-foreground">
          Every cluster fixed. The badge is yours to share.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={download}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Download the badge
          </Button>
          <Button asChild variant="outline">
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Share on LinkedIn
            </a>
          </Button>
          <Button asChild variant="outline">
            <a
              href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Share on X
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
}
