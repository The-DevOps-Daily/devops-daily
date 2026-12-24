import Link from 'next/link';
import { ExercisesList } from '@/components/exercises-list';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { getAllExercises, getExerciseStats } from '@/lib/exercises';
import { Target } from 'lucide-react';
import type { Metadata } from 'next';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';

export const metadata: Metadata = {
  title: 'DevOps Exercises & Labs - Hands-On Learning',
  description:
    'Practice real-world DevOps skills with our comprehensive collection of hands-on exercises and labs. From Docker to Kubernetes, CI/CD to Infrastructure as Code.',
  alternates: {
    canonical: '/exercises',
  },
  openGraph: {
    title: 'DevOps Exercises & Labs - Hands-On Learning | DevOps Daily',
    description:
      'Practice real-world DevOps skills with our comprehensive collection of hands-on exercises and labs. From Docker to Kubernetes, CI/CD to Infrastructure as Code.',
    url: '/exercises',
    type: 'website',
    images: [
      {
        url: 'https://devops-daily.com/images/pages/exercises.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Exercises & Labs',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Exercises & Labs - Hands-On Learning | DevOps Daily',
    description:
      'Practice real-world DevOps skills with our comprehensive collection of hands-on exercises and labs.',
    images: ['https://devops-daily.com/images/pages/exercises.jpg'],
  },
};

export default async function ExercisesPage() {
  const [exercises, stats] = await Promise.all([getAllExercises(), getExerciseStats()]);

  return (
    <div className="min-h-screen">
      <PageHero
        title="Hands-On DevOps Exercises"
        accentWord="Exercises"
        description="Real tasks with a goal, the commands to run and a way to check each step. Run them on your machine, in a container or in the cloud."
        icon={Target}
        breadcrumbs={[{ label: 'Exercises' }]}
        stats={[
          { label: 'exercises', value: stats.total },
          { label: 'min avg. time', value: Math.round(stats.averageTime) },
        ]}
        aside={<HeroArt name="exercises" />}
      >
        <p className="ml-16 text-sm text-muted-foreground">
          The habits behind these labs are in{' '}
          <Link
            href="/posts/devops-practices"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            10 DevOps practices and how to check your team does them
          </Link>
          .
        </p>
      </PageHero>

      <div className="py-8 container mx-auto px-4 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Main Content */}
        <div className="lg:col-span-9">
          <ExercisesList exercises={exercises} />
        </div>

        {/* Sidebar */}
        <aside className="lg:col-span-3">
          <SponsorSidebar />
        </aside>
      </div>
    </div>
  );
}
