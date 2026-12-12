import Link from 'next/link';
import { ArrowRight, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HeroDemoTerminal } from '@/components/hero-demo-terminal';
import { getAllPosts } from '@/lib/posts';
import { getAllGuides } from '@/lib/guides';
import { getActiveGames } from '@/lib/games';
import { getAllQuizzes } from '@/lib/quiz-loader';
import { getAllExercises } from '@/lib/exercises';
import { getAllChecklists } from '@/lib/checklists';
import { TOOLS } from '@/lib/tools';

export async function Hero() {
  const [posts, guides, games, quizzes, exercises, checklists] = await Promise.all([
    getAllPosts(),
    getAllGuides(),
    getActiveGames(),
    getAllQuizzes(),
    getAllExercises(),
    getAllChecklists(),
  ]);

  const resources = [
    {
      href: '/simulators',
      label: 'Simulators',
      count: games.filter((g) => g.type === 'simulator').length,
    },
    { href: '/games', label: 'Games', count: games.filter((g) => g.type === 'game').length },
    { href: '/exercises', label: 'Exercises', count: exercises.length },
    { href: '/quizzes', label: 'Quizzes', count: quizzes.length },
    { href: '/posts', label: 'Posts', count: posts.length },
    { href: '/guides', label: 'Guides', count: guides.length },
    { href: '/checklists', label: 'Checklists', count: checklists.length },
    { href: '/tools', label: 'Tools', count: TOOLS.length },
  ];

  return (
    <section aria-label="About DevOps Daily">
      <div className="grid items-center gap-8 py-8 sm:py-12 lg:grid-cols-2 lg:gap-12 lg:py-16">
        <div>
          <p className="flex items-center gap-2 font-mono text-sm font-medium">
            <span aria-hidden="true" className="h-0.5 w-7 bg-primary" />
            DevOps Daily
          </p>
          <h1 className="mt-4 text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl xl:text-7xl">
            Learn DevOps <span className="block text-primary">by doing.</span>
          </h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">
            Free tutorials and interactive simulators for DevOps engineers. Trace a DNS lookup or
            schedule Kubernetes pods in your browser.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 sm:mt-8">
            <Button asChild size="lg" className="w-full sm:w-auto">
              <Link href="/games/dns-simulator">
                Try the DNS simulator
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            <a
              href="#newsletter"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 text-sm font-medium underline-offset-4 hover:underline sm:w-auto"
            >
              <Mail className="size-4" aria-hidden="true" />
              Get the newsletter
            </a>
          </div>
        </div>

        <HeroDemoTerminal latestPost={posts[0]} />
      </div>

      <nav
        aria-label="Free DevOps resources"
        className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-8"
      >
        {resources.map(({ href, label, count }) => (
          <Link
            key={href}
            href={href}
            className="group flex flex-col items-center gap-1 bg-card py-3 transition-colors hover:bg-muted focus-visible:-outline-offset-2 sm:py-4"
          >
            <span className="font-mono text-lg font-semibold tabular-nums sm:text-xl">
              {count.toLocaleString('en-US')}
            </span>
            <span className="text-xs text-muted-foreground group-hover:text-foreground sm:text-sm">
              {label}
            </span>
          </Link>
        ))}
      </nav>
    </section>
  );
}
