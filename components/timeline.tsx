import { cn } from '@/lib/utils';

export type TimelineTone =
  'neutral' | 'primary' | 'red' | 'green' | 'amber' | 'orange' | 'blue' | 'violet';

export interface TimelineItem {
  key: string;
  label: string;
  /** ISO date or time for <time datetime>; null when unknown */
  date: string | null;
  /** The date as shown */
  dateLabel: string;
  /** Shown in place of the date, which then belongs in the note */
  value?: string;
  note?: string;
  tone?: TimelineTone;
  /** A filled dot instead of a ring */
  filled?: boolean;
}

// Literal class names, so Tailwind finds them.
const RING: Record<TimelineTone, string> = {
  neutral: 'border-muted-foreground',
  primary: 'border-primary',
  red: 'border-red-600',
  green: 'border-green-600',
  amber: 'border-amber-500',
  orange: 'border-orange-500',
  blue: 'border-blue-600',
  violet: 'border-violet-500',
};
const FILL: Record<TimelineTone, string> = {
  neutral: 'bg-muted-foreground',
  primary: 'bg-primary',
  red: 'bg-red-600',
  green: 'bg-green-600',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  blue: 'bg-blue-600',
  violet: 'bg-violet-500',
};

/**
 * Dated events as an ordered list: a vertical line of dots on narrow
 * containers, a row with a connecting rule once its container is wide enough
 * (and `horizontal` allows it). `emphasis` picks what reads first: the date
 * (exploit timelines, where the event names repeat) or the event label.
 */
export function Timeline({
  items,
  label = 'Timeline',
  emphasis = 'date',
  horizontal = true,
  className,
}: {
  items: TimelineItem[];
  label?: string;
  emphasis?: 'date' | 'label';
  horizontal?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('@container', className)}>
      <ol
        aria-label={label}
        className={cn(
          'm-0 flex list-none! flex-col gap-3 border-l pl-5!',
          horizontal && '@xl:flex-row @xl:gap-0 @xl:border-l-0 @xl:pl-0!'
        )}
      >
        {items.map((e, n) => {
          const date = e.value ? (
            <p className="text-sm font-medium tabular-nums">{e.value}</p>
          ) : (
            <time
              dateTime={e.date ?? undefined}
              className={cn(
                'block tabular-nums',
                emphasis === 'date' ? 'text-sm font-medium' : 'text-xs text-muted-foreground'
              )}
            >
              {e.dateLabel}
            </time>
          );
          const name = (
            <p
              className={cn(
                'm-0',
                emphasis === 'date'
                  ? 'text-xs text-muted-foreground'
                  : 'text-sm font-medium text-foreground'
              )}
            >
              {e.label}
            </p>
          );
          return (
            <li
              key={e.key}
              className={cn('relative m-0', horizontal && '@xl:flex-1 @xl:pr-3 @xl:pt-5')}
            >
              {horizontal && n < items.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute left-3 right-0 top-[5px] hidden h-px bg-border @xl:block"
                />
              )}
              <span
                aria-hidden="true"
                className={cn(
                  'absolute -left-[26px] top-1 h-[11px] w-[11px] rounded-full border-2 bg-background',
                  horizontal && '@xl:left-0 @xl:top-0',
                  RING[e.tone ?? 'neutral'],
                  e.filled && FILL[e.tone ?? 'neutral']
                )}
              />
              {emphasis === 'date' ? (
                <>
                  {name}
                  {date}
                </>
              ) : (
                <>
                  {date}
                  {name}
                </>
              )}
              {e.note && <p className="m-0 text-xs text-muted-foreground">{e.note}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
