import { formatDate } from '@/lib/security/format';
import type { KevDay } from '@/lib/security/types';

const BAR = 6;
const GAP = 2;
const HEIGHT = 48;

/** CVEs CISA added to KEV per day, as small bars with a total. */
export function KevSparkline({ days }: { days: KevDay[] }) {
  const total = days.reduce((n, d) => n + d.count, 0);
  const max = Math.max(1, ...days.map((d) => d.count));
  const width = days.length * (BAR + GAP) - GAP;
  const busiest = days.reduce((a, b) => (b.count > a.count ? b : a), days[0]!);
  return (
    <figure className="w-full rounded-lg border bg-background/70 p-4 sm:w-72">
      <figcaption className="flex items-baseline gap-1.5">
        <span className="text-xl font-bold tabular-nums text-primary">
          {total.toLocaleString('en-US')}
        </span>
        <span className="text-sm text-muted-foreground">added to KEV in 30 days</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="mt-3 h-12 w-full"
        role="img"
        aria-label={`CVEs added to the CISA KEV catalog per day from ${formatDate(days[0]!.date)} to ${formatDate(days.at(-1)!.date)}: ${total} in all, most on ${formatDate(busiest.date)} (${busiest.count}).`}
      >
        {days.map((d, i) => {
          const x = i * (BAR + GAP);
          const h = d.count ? Math.max(3, (d.count / max) * HEIGHT) : 1;
          return (
            <g key={d.date}>
              <title>{`${formatDate(d.date)}: ${d.count}`}</title>
              <rect x={x} y={0} width={BAR + GAP} height={HEIGHT} fill="transparent" />
              <rect
                x={x}
                y={HEIGHT - h}
                width={BAR}
                height={h}
                rx={d.count ? 1 : 0}
                className={d.count ? 'fill-primary' : 'fill-border'}
              />
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>{formatDate(days[0]!.date)}</span>
        <span>{formatDate(days.at(-1)!.date)}</span>
      </div>
    </figure>
  );
}
