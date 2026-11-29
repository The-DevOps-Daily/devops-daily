import { Metadata } from 'next';
import Link from 'next/link';
import { Briefcase, ArrowRight, Users, TrendingUp, Award, Shuffle, RotateCcw } from 'lucide-react';
import {
  interviewQuestions,
  getQuestionCountsByTier,
  getAllTopics,
} from '@/content/interview-questions';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { QuestionBrowser } from '@/components/interview-questions/question-browser';
import { toQuestionSummary, type ExperienceTier } from '@/lib/interview-utils';

export const metadata: Metadata = {
  title: 'DevOps Interview Questions | The DevOps Daily',
  description:
    'Practice 110+ real DevOps interview questions with hidden answers, code examples, and explanations. Search by topic, drill by experience level, and share any question. Kubernetes, Terraform, CI/CD, GitOps, SRE and more.',
  keywords: [
    'devops interview questions',
    'kubernetes interview',
    'docker interview',
    'terraform interview',
    'cicd interview',
    'aws interview',
  ],
  authors: [{ name: 'The DevOps Daily' }],
  creator: 'The DevOps Daily',
  publisher: 'The DevOps Daily',
  applicationName: 'The DevOps Daily',
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  alternates: {
    canonical: '/interview-questions',
  },
  openGraph: {
    title: 'DevOps Interview Questions - The DevOps Daily',
    description:
      'Practice real DevOps interview questions with hidden answers, code examples, and explanations. Search by topic, drill by level, share any question.',
    type: 'website',
    url: '/interview-questions',
    siteName: 'The DevOps Daily',
    locale: 'en_US',
    images: [
      {
        url: '/images/pages/interview-questions.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Interview Questions',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    site: '@TheDevOpsDaily',
    creator: '@TheDevOpsDaily',
    title: 'DevOps Interview Questions - The DevOps Daily',
    description:
      'Practice real DevOps interview questions with hidden answers, code examples, and explanations.',
    images: ['/images/pages/interview-questions.jpg'],
  },
};

const tierConfig = {
  junior: {
    title: 'Junior',
    range: '0-2 years',
    description: 'Linux, Git, Docker basics, and CI/CD fundamentals.',
    icon: Users,
    dot: 'bg-emerald-500',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
  },
  mid: {
    title: 'Mid-Level',
    range: '2-5 years',
    description: 'Kubernetes, Terraform, monitoring, and architecture.',
    icon: TrendingUp,
    dot: 'bg-primary',
    iconColor: 'text-primary',
  },
  senior: {
    title: 'Senior',
    range: '5+ years',
    description: 'System design, incident response, and technical leadership.',
    icon: Award,
    dot: 'bg-violet-500',
    iconColor: 'text-violet-600 dark:text-violet-400',
  },
} as const;

export default function InterviewQuestionsPage() {
  const questionsByTier = getQuestionCountsByTier();
  const topics = getAllTopics();
  const tiers = ['junior', 'mid', 'senior'] as ExperienceTier[];

  return (
    <div className="min-h-screen">
      <PageHero
        icon={Briefcase}
        title="DevOps Interview Questions"
        accentWord="Interview"
        description={`Practice ${interviewQuestions.length} real interview questions with hidden answers. Think through each one, reveal the model answer, and share the tricky ones.`}
        breadcrumbs={[{ label: 'Interview Questions' }]}
        badge="Mock Interview Practice"
        stats={[
          { label: 'questions', value: interviewQuestions.length },
          { label: 'topics', value: topics.length },
          { label: 'levels', value: 3 },
        ]}
        aside={<HeroArt name="interview-questions" />}
      />

      <div className="container mx-auto px-4 max-w-4xl py-10">
        {/* Browse by level — the first decision most people make */}
        <section className="mb-12">
          <p className="text-xs font-mono text-muted-foreground mb-3">// pick your level</p>
          <div className="grid gap-px grid-cols-1 sm:grid-cols-3 bg-border border rounded-md overflow-hidden">
            {tiers.map((tier) => {
              const config = tierConfig[tier];
              const Icon = config.icon;
              const count = questionsByTier[tier] || 0;
              return (
                <Link
                  key={tier}
                  href={`/interview-questions/${tier}`}
                  className="group bg-card p-5 flex flex-col transition-colors hover:bg-muted/40"
                >
                  <div className="flex items-center justify-between mb-4">
                    <Icon className={`w-5 h-5 ${config.iconColor}`} strokeWidth={1.5} />
                    <span className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground/80 uppercase tracking-wider">
                      <span className={`w-1.5 h-1.5 rounded-full ${config.dot}`} />
                      {config.range}
                    </span>
                  </div>
                  <h3 className="font-semibold text-base mb-1 group-hover:text-primary transition-colors">
                    {config.title}
                  </h3>
                  <p className="text-muted-foreground text-sm leading-relaxed flex-1">
                    {config.description}
                  </p>
                  <div className="flex items-center justify-between mt-4 pt-3 border-t border-border/60">
                    <span className="text-xs font-mono text-muted-foreground">
                      {count} questions
                    </span>
                    <ArrowRight className="w-4 h-4 text-muted-foreground transition-all group-hover:text-primary group-hover:translate-x-1" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Browse / search all questions */}
        <section className="mb-12">
          <div className="flex items-center justify-between gap-3 mb-3">
            <p className="text-xs font-mono text-muted-foreground">// browse all questions</p>
            <div className="flex items-center gap-3 text-xs font-mono">
              <Link
                href="/interview-questions/practice?random=1"
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary"
              >
                <Shuffle className="w-3.5 h-3.5" strokeWidth={1.5} />
                random
              </Link>
              <Link
                href="/interview-questions/practice?mode=review"
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                review pile
              </Link>
            </div>
          </div>
          <QuestionBrowser questions={interviewQuestions.map(toQuestionSummary)} />
        </section>

        {/* Browse by topic */}
        <section className="mb-12">
          <p className="text-xs font-mono text-muted-foreground mb-3">// browse by topic</p>
          <div className="flex flex-wrap gap-2">
            {topics.map((topic) => (
              <Link
                key={topic.slug}
                href={`/interview-questions/topic/${topic.slug}`}
                className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 text-xs transition-colors hover:border-primary/40 hover:text-primary"
              >
                <span>{topic.name}</span>
                <span className="font-mono text-muted-foreground/70">{topic.count}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* Cross-links */}
        <section className="rounded-md border bg-muted/20 p-5 text-center">
          <p className="text-sm text-muted-foreground">
            Prefer scored assessments? Try the{' '}
            <Link href="/quizzes" className="text-primary hover:underline font-medium">
              DevOps quizzes
            </Link>{' '}
            or drill concepts with{' '}
            <Link href="/flashcards" className="text-primary hover:underline font-medium">
              flashcards
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
