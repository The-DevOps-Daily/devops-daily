'use client';

import { useRef } from 'react';
import { ChartFrame, type ChartPoint } from '@/components/chart-tooltip';
import { useContainerWidth } from '@/components/use-container-width';
import { formatDate } from '@/lib/security/format';
import type { KevDay } from '@/lib/security/types';

const HEIGHT = 64;

/** "05:12 UTC" from an ISO time. */
function utcTime(iso: string): string {
  return `${new Date(iso).toISOString().slice(11, 16)} UTC`;
}

/**
 * CVEs CISA added to KEV per day, as small bars with a total. Hover, tap or
 * the arrow keys read out one day; the same numbers are in a table below.
 * `asOf` is when the counts were taken: that day is only counted up to then.
 */
export function KevSparkline({ days, asOf }: { days: KevDay[]; asOf?: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useContainerWidth(ref, 600, 160);
  const total = days.reduce((n, d) => n + d.count, 0);
  const max = Math.max(1, ...days.map((d) => d.count));
  const busiest = days.reduce((a, b) => (b.count > a.count ? b : a), days[0]!);
  const last = days.at(-1)!;
  // A static page outlives the day it was built, so the partial day is named by its date.
  const asOfTime = asOf ? Date.parse(asOf) : NaN;
  const partial =
    !Number.isNaN(asOfTime) && new Date(asOfTime).toISOString().slice(0, 10) === last.date
      ? utcTime(asOf!)
      : null;
  const dayLabel = (d: KevDay) =>
    d === last && partial ? `${formatDate(d.date)} (to ${partial})` : formatDate(d.date);

  const slot = width / days.length;
  const bar = Math.max(2, Math.min(14, slot * 0.72));
  const points: ChartPoint[] = days.map((d, i) => {
    const h = d.count ? Math.max(3, (d.count / max) * (HEIGHT - 2)) : 1;
    return {
      x: i * slot + slot / 2,
      y: HEIGHT - h,
      group: 0,
      title: dayLabel(d),
      lines: [{ value: `${d.count} added` }],
      band: { x: i * slot, y: 0, width: slot, height: HEIGHT },
    };
  });

  return (
    <figure className="mb-4 rounded-lg border bg-card p-5">
      <figcaption className="flex items-baseline gap-1.5">
        <span className="text-xl font-bold tabular-nums text-primary">
          {total.toLocaleString('en-US')}
        </span>
        <span className="text-sm text-muted-foreground">added to KEV in 30 days</span>
      </figcaption>
      <div ref={ref} className="mt-4">
        <ChartFrame
          width={width}
          height={HEIGHT}
          points={points}
          hit="x"
          plot={{ left: 0, right: width, top: 0, bottom: HEIGHT }}
          label={`CVEs added to the CISA KEV catalog per day from ${formatDate(days[0]!.date)} to ${dayLabel(last)}: ${total} in all, most on ${formatDate(busiest.date)} (${busiest.count}).`}
        >
          {days.map((d, i) => {
            const p = points[i]!;
            const isPartial = d === last && partial;
            return (
              <rect
                key={d.date}
                x={p.x - bar / 2}
                y={p.y}
                width={bar}
                height={HEIGHT - p.y}
                rx={d.count ? 1 : 0}
                className={
                  !d.count
                    ? 'fill-border'
                    : isPartial
                      ? 'fill-primary/45 stroke-primary'
                      : 'fill-primary'
                }
                strokeDasharray={isPartial && d.count ? '2 2' : undefined}
                strokeWidth={isPartial && d.count ? 1 : undefined}
              />
            );
          })}
        </ChartFrame>
      </div>
      <div className="mt-1 flex justify-between gap-3 text-[11px] text-muted-foreground">
        <span>{formatDate(days[0]!.date)}</span>
        <span>{dayLabel(last)}</span>
      </div>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Daily numbers
        </summary>
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full border-collapse tabular-nums">
            <caption className="sr-only">CVEs added to the CISA KEV catalog per day</caption>
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th scope="col" className="py-1 pr-3 font-medium">
                  Day (UTC)
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  Added
                </th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.date} className="border-b border-border/60">
                  <th scope="row" className="py-1 pr-3 text-left font-normal">
                    <time dateTime={d.date}>{dayLabel(d)}</time>
                  </th>
                  <td className="py-1 text-right">{d.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
