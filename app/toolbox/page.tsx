import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, Calculator, Lightbulb, PencilRuler } from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { ToolboxList } from '@/components/toolbox/toolbox-list';
import { Button } from '@/components/ui/button';
import { TOOLBOX, TOOLBOX_CATEGORIES } from '@/lib/toolbox';

export const metadata: Metadata = {
  title: 'DevOps Toolbox - Essential Tools & Resources',
  description:
    'Browse our curated collection of essential DevOps tools, resources, and services to enhance your workflow and productivity.',
  alternates: {
    canonical: '/toolbox',
  },
  openGraph: {
    title: 'DevOps Toolbox - Essential Tools & Resources',
    description:
      'Browse our curated collection of essential DevOps tools, resources, and services to enhance your workflow and productivity.',
    type: 'website',
    url: '/toolbox',
    images: [
      {
        url: '/images/pages/toolbox.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Toolbox',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Toolbox - Essential Tools & Resources',
    description:
      'Browse our curated collection of essential DevOps tools, resources, and services to enhance your workflow and productivity.',
    images: ['/images/pages/toolbox.jpg'],
  },
};

export default function ToolboxPage() {
  return (
    <div className="min-h-screen">
      <PageHero
        title="DevOps Toolbox"
        accentWord="Toolbox"
        description="Hand-picked tools and services for DevOps work, from cloud and CI/CD to monitoring and security, each with a short note on what it does."
        icon={PencilRuler}
        breadcrumbs={[{ label: 'Toolbox' }]}
        stats={[
          { label: 'tools', value: TOOLBOX.length },
          { label: 'categories', value: TOOLBOX_CATEGORIES.length },
        ]}
        aside={<HeroArt name="toolbox" />}
      />

      <section className="container mx-auto px-4 py-8">
        <ToolboxList />
      </section>

      <section className="container mx-auto px-4 py-8">
        <div className="flex flex-col gap-4 rounded-md border bg-muted/30 p-5 sm:flex-row sm:items-center">
          <Calculator className="h-6 w-6 shrink-0 text-primary" strokeWidth={1.5} />
          <div className="flex-1">
            <h2 className="mb-1 text-base font-semibold">Need a calculator or decoder?</h2>
            <p className="text-sm text-muted-foreground">
              We also build free browser tools: CIDR, JWT, cron, base64, UUID and Kubernetes
              resources.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/tools">
              Open the tools
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </section>

      <section className="container mx-auto px-4 pt-8 pb-16">
        <div className="rounded-md border border-border/50 bg-primary/5 p-8 md:p-12">
          <div className="mx-auto max-w-3xl text-center">
            <Lightbulb className="mx-auto mb-6 h-12 w-12 text-primary" />
            <h2 className="mb-4 text-2xl font-bold md:text-3xl">Know a tool we should list?</h2>
            <p className="mb-8 text-lg text-muted-foreground">
              Open an issue with the tool and a line on what you use it for.
            </p>
            <Button size="lg" asChild>
              <a href="https://github.com/The-DevOps-Daily/devops-daily/issues/new/choose">
                Suggest a tool
              </a>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
