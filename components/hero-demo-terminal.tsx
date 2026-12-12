import Link from 'next/link';
import { BookOpen, ChevronRight, Map, Newspaper, SquareTerminal } from 'lucide-react';
import type { Post } from '@/lib/posts';

interface HeroDemoTerminalProps {
  latestPost?: Pick<Post, 'slug' | 'title'>;
}

export function HeroDemoTerminal({ latestPost }: HeroDemoTerminalProps) {
  const links = [
    {
      href: '/roadmaps',
      title: 'Follow a roadmap',
      detail: 'Start with Linux and Git, then move on to CI/CD.',
      icon: Map,
    },
    {
      href: latestPost ? `/posts/${latestPost.slug}` : '/posts',
      title: latestPost ? 'Latest post' : 'Browse posts',
      detail: latestPost?.title ?? 'Read practical tutorials from the DevOps Daily team.',
      icon: BookOpen,
    },
    {
      href: '/news',
      title: 'Weekly news',
      detail: 'Catch up on releases and security fixes.',
      icon: Newspaper,
    },
    {
      href: '/pro',
      title: 'DevOps Daily Pro',
      detail: 'Try a mock interview or practice in a Linux lab.',
      icon: SquareTerminal,
    },
  ];

  return (
    <nav
      aria-label="Explore DevOps Daily"
      className="min-w-0 overflow-hidden rounded-xl border border-terminal-border bg-terminal text-terminal-foreground shadow-lg"
    >
      <div
        aria-hidden="true"
        className="flex items-center gap-2 border-b border-terminal-border bg-terminal-bar px-5 py-3 font-mono text-sm"
      >
        <span className="text-terminal-prompt">$</span>
        ls ~/devops-daily
        <span className="h-4 w-2 bg-primary" />
      </div>
      <div className="divide-y divide-terminal-border">
        {links.map(({ href, title, detail, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group flex items-center gap-3 px-4 py-4 transition-colors hover:bg-terminal-bar focus-visible:-outline-offset-2 sm:gap-4 sm:px-6 sm:py-5"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-terminal-input">{title}</span>
              <span className="mt-0.5 line-clamp-2 text-sm text-terminal-muted">{detail}</span>
            </div>
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-terminal-muted group-hover:text-primary"
            />
          </Link>
        ))}
      </div>
    </nav>
  );
}
