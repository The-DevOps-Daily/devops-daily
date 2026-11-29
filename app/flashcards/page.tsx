import type { Metadata } from 'next';
import { getAllFlashCardSets, getFlashCardSetsWithCards } from '@/lib/flashcard-loader';
import { pickHeroFlashcardSample } from '@/lib/hero-samples';
import { HeroFlashcard } from '@/components/hero-asides/hero-flashcard';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  BookOpen,
  Clock,
  Layers,
  Sparkles,
  GitFork,
  Zap,
  ArrowRight,
  Target,
  Activity,
  Trophy,
} from 'lucide-react';
import Link from 'next/link';
import { FlashcardIcon } from '@/components/flashcard-icon';

export const metadata: Metadata = {
  title: 'DevOps Flashcards',
  description:
    'Interactive DevOps flashcards covering Kubernetes, Docker, Terraform, Git, Linux, and CI/CD. Useful for interview prep, certification study, and daily practice.',
  alternates: {
    canonical: '/flashcards',
  },
  openGraph: {
    title: 'DevOps Flashcards - DevOps Daily',
    description:
      'Master DevOps concepts with interactive flashcards covering Kubernetes, Docker, Terraform, Git, and more.',
    type: 'website',
    url: '/flashcards',
    images: [
      {
        url: '/images/pages/flashcards.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Flashcards',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Flashcards - DevOps Daily',
    description:
      'Master DevOps concepts with interactive flashcards covering Kubernetes, Docker, Terraform, Git, and more.',
    images: ['/images/pages/flashcards.jpg'],
  },
};

export default async function FlashcardsPage() {
  const [flashcardSets, fullSets] = await Promise.all([
    getAllFlashCardSets(),
    getFlashCardSetsWithCards(),
  ]);
  const sample = pickHeroFlashcardSample(fullSets);
  const cardCount = fullSets.reduce((sum, set) => sum + set.cards.length, 0);
  const topics = new Set(flashcardSets.map((set) => set.category)).size;

  return (
    <div className="min-h-screen">
      <PageHero
        title="Free DevOps Flashcards"
        accentWord="Flashcards"
        description="Read the question, recall the answer, then flip the card. Mark what you know and review the rest. Good for interview prep and a few minutes of daily practice."
        icon={Layers}
        breadcrumbs={[{ label: 'Flashcards' }]}
        stats={[
          { label: 'sets', value: flashcardSets.length },
          { label: 'cards', value: cardCount },
          { label: 'topics', value: topics },
        ]}
        aside={<HeroArt name="flashcards" />}
      />

      {sample && (
        <section aria-labelledby="try-card" className="container mx-auto px-4 pt-10">
          <div className="mx-auto flex max-w-4xl flex-col gap-6 rounded-md border border-border bg-muted/30 p-5 sm:p-6 md:flex-row md:items-center md:gap-10">
            <div className="md:flex-1">
              <h2 id="try-card" className="text-xl font-bold">
                Try one card
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                A real card from the {sample.setTitle} set. Answer it in your head, then flip it to
                check.
              </p>
            </div>
            <HeroFlashcard sample={sample} />
          </div>
        </section>
      )}

      {/* Flashcard Sets Grid */}
      {flashcardSets.length > 0 ? (
        <section className="py-12 container mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold mb-4">Available Flashcard Sets</h2>
            <p className="text-muted-foreground max-w-2xl mx-auto">
              Choose a topic to start learning. Track your progress and review cards you don't know.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-7xl mx-auto">
            {flashcardSets.map((set) => {
              const difficultyColors = {
                beginner: 'bg-green-500',
                intermediate: 'bg-yellow-500',
                advanced: 'bg-red-500',
              };
              return (
                <Link
                  key={set.id}
                  href={`/flashcards/${set.id}`}
                  className="group relative overflow-hidden rounded-md border border-border bg-card hover:border-primary/40 hover:bg-muted/30 transition-colors"
                >
                  <div className="p-6">
                    <div className="flex items-start justify-between mb-4">
                      <div
                        className="w-12 h-12 rounded-lg flex items-center justify-center text-white"
                        style={{
                          background: `linear-gradient(135deg, ${set.theme.gradientFrom}, ${set.theme.gradientTo})`,
                        }}
                      >
                        <FlashcardIcon name={set.icon} className="w-6 h-6" />
                      </div>
                      <Badge
                        variant="secondary"
                        className={`${difficultyColors[set.difficulty]} text-white`}
                      >
                        {set.difficulty}
                      </Badge>
                    </div>

                    <h3 className="text-xl font-semibold mb-2 group-hover:text-primary transition-colors">
                      {set.title}
                    </h3>
                    <p className="text-sm text-muted-foreground mb-4">{set.description}</p>

                    <div className="flex items-center gap-4 text-sm text-muted-foreground">
                      <div className="flex items-center gap-1">
                        <BookOpen className="w-4 h-4" />
                        <span>{set.cardCount} cards</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Clock className="w-4 h-4" />
                        <span>{set.estimatedTime}</span>
                      </div>
                    </div>
                  </div>

                  <div
                    className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                    style={{
                      background: `radial-gradient(circle at center, ${set.theme.primaryColor}15 0%, transparent 70%)`,
                    }}
                  />
                </Link>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="py-16 container mx-auto px-4">
          <div className="text-center">
            <BookOpen className="h-16 w-16 mx-auto mb-6 text-muted-foreground" />
            <h2 className="text-2xl font-bold mb-4">No Flashcard Sets Available</h2>
            <p className="text-muted-foreground mb-8">
              We're working on adding more flashcard sets. Check back soon!
            </p>
          </div>
        </section>
      )}

      {/* Features Section */}
      <section className="py-16 container mx-auto px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold mb-4">Why Use Flashcards?</h2>
            <p className="text-muted-foreground">
              Flashcards use spaced repetition to help you retain information longer
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="text-center p-6 rounded-md border border-border bg-card/50 backdrop-blur-sm">
              <div className="w-12 h-12 mx-auto mb-4 rounded-md bg-primary/10 flex items-center justify-center">
                <Target className="w-6 h-6 text-primary" strokeWidth={1.5} />
              </div>
              <h3 className="text-xl font-semibold mb-2">Active Recall</h3>
              <p className="text-muted-foreground">
                Test yourself by actively recalling information, which strengthens memory better
                than passive reading.
              </p>
            </div>

            <div className="text-center p-6 rounded-md border border-border bg-card/50 backdrop-blur-sm">
              <div className="w-12 h-12 mx-auto mb-4 rounded-md bg-primary/10 flex items-center justify-center">
                <Activity className="w-6 h-6 text-primary" strokeWidth={1.5} />
              </div>
              <h3 className="text-xl font-semibold mb-2">Track Progress</h3>
              <p className="text-muted-foreground">
                Mark cards as known or unknown and focus your study time on concepts you need to
                review.
              </p>
            </div>

            <div className="text-center p-6 rounded-md border border-border bg-card/50 backdrop-blur-sm">
              <div className="w-12 h-12 mx-auto mb-4 rounded-md bg-primary/10 flex items-center justify-center">
                <Trophy className="w-6 h-6 text-primary" strokeWidth={1.5} />
              </div>
              <h3 className="text-xl font-semibold mb-2">Quick Sessions</h3>
              <p className="text-muted-foreground">
                Study in bite-sized sessions perfect for breaks, commutes, or whenever you have a
                few minutes.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-16 container mx-auto px-4">
        <div className="bg-primary/5 backdrop-blur-sm border border-border/50 rounded-md p-8 md:p-12">
          <div className="max-w-3xl mx-auto text-center">
            <Sparkles className="h-12 w-12 mx-auto mb-6 text-primary" />
            <h2 className="text-2xl md:text-3xl font-bold mb-4">Want to contribute flashcards?</h2>
            <p className="text-lg text-muted-foreground mb-8">
              Help us expand our flashcard collection by contributing cards for technologies you
              know well. Share your knowledge with the DevOps community!
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button size="lg">
                <GitFork className="mr-2 h-4 w-4" />
                <Link href="https://github.com/The-DevOps-Daily/devops-daily/issues/new/choose">
                  Contribute Flashcards
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <Link href="/quizzes">
                  <Zap className="mr-2 h-4 w-4" />
                  Try DevOps Quizzes
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
