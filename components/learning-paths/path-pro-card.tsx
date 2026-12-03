import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { learnUrl } from '@/lib/pro-sync/account';
import type { ProLink } from '@/lib/learning-path-types';

/** A quiet pointer to the Pro labs and exam prep that continue a path. */
export function PathProCard({ links }: { links: ProLink[] }) {
  if (links.length === 0) return null;
  return (
    <section
      aria-labelledby="path-pro"
      className="rounded-md border border-primary/30 bg-primary/[0.06] p-5"
    >
      <p className="font-mono text-xs text-primary">{'// go further with pro'}</p>
      <h2 id="path-pro" className="mt-1 text-lg font-bold">
        Practice on a real machine
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        DevOps Daily Pro adds labs that check every task, break-fix missions and exam prep that pick
        up where this path ends. A free account saves your progress; Pro opens every lab.
      </p>
      <ul className="mt-4 space-y-3">
        {links.map((link) => (
          <li key={link.path}>
            <a href={learnUrl(link.path)} className="group block">
              <span className="inline-flex items-center gap-1 text-sm font-medium group-hover:text-primary">
                {link.title}
                <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
              </span>
              <span className="block text-xs leading-relaxed text-muted-foreground">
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
        See what Pro includes
      </Link>
    </section>
  );
}
