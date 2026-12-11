import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { learnUrl } from '@/lib/pro-sync/account';
import { pathCta } from '@/lib/pro/path-cta';
import type { ProLink } from '@/lib/learning-path-types';
import { cn } from '@/lib/utils';

/** A quiet pointer to the labs and exam prep in the learning app that continue a path. */
export function PathProCard({ links }: { links: ProLink[] }) {
  if (links.length === 0) return null;
  const cta = pathCta();
  return (
    <section
      aria-labelledby="path-pro"
      className="rounded-md border border-primary/30 bg-primary/[0.06] p-5"
    >
      <p className="font-mono text-xs text-primary">{'// keep practicing'}</p>
      <h2 id="path-pro" className="mt-1 text-lg font-bold">
        Hands-on labs for this path
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{cta.body}</p>
      <ul className="mt-4 space-y-3">
        {links.map((link) => (
          <li key={link.path}>
            <a href={learnUrl(link.path)} className="group block">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1 text-sm font-medium group-hover:text-primary">
                  {link.title}
                  <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
                </span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-medium',
                    link.access === 'real'
                      ? 'bg-primary/15 text-primary'
                      : 'bg-muted text-muted-foreground'
                  )}
                >
                  {cta.badges[link.access]}
                </span>
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                {link.description}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <Link
        href="/pro"
        className="mt-4 inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Compare free and Pro
      </Link>
    </section>
  );
}
