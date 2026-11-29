import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, Calculator, Lightbulb, Wrench } from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { Button } from '@/components/ui/button';
import { ToolsIndexList } from '@/components/tools/tools-index-list';
import { TOOLS } from '@/lib/tools';

export const metadata: Metadata = {
  title: 'DevOps Tools and Calculators',
  description:
    'Free DevOps utilities that run entirely in your browser: CIDR calculator, JWT decoder, base64 and URL encoder, UUID generator, cron expression parser, and more. No sign-up, no server.',
  alternates: { canonical: '/tools' },
  openGraph: {
    title: 'DevOps Tools and Calculators',
    description: 'Free browser-based DevOps utilities: CIDR, JWT, base64, UUID, cron, and more.',
    url: '/tools',
    type: 'website',
    images: [{ url: '/images/pages/tools.jpg', width: 1200, height: 630, alt: 'DevOps Tools' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Tools and Calculators',
    description: 'Free browser-based DevOps utilities.',
    images: ['/images/pages/tools.jpg'],
  },
};

export default function ToolsIndexPage() {
  const schemaItems = [
    { name: 'Home', url: '/' },
    { name: 'Tools', url: '/tools' },
  ];
  const categoryCount = new Set(TOOLS.map((tool) => tool.category)).size;

  return (
    <div className="min-h-screen">
      <BreadcrumbSchema items={schemaItems} />

      <PageHero
        title="DevOps utilities and calculators"
        accentWord="calculators"
        description="Free, fast DevOps tools that run in your browser. No sign-up, and no data is sent anywhere."
        icon={Calculator}
        breadcrumbs={[{ label: 'Tools' }]}
        stats={[
          { label: 'tools', value: TOOLS.length },
          { label: 'categories', value: categoryCount },
        ]}
        aside={<HeroArt name="tools" />}
      />

      <section className="container mx-auto px-4 py-8">
        <ToolsIndexList />
      </section>

      <section className="container mx-auto px-4 py-8">
        <div className="flex flex-col gap-4 rounded-md border bg-muted/30 p-5 sm:flex-row sm:items-center">
          <Wrench className="h-6 w-6 shrink-0 text-primary" strokeWidth={1.5} />
          <div className="flex-1">
            <h2 className="mb-1 text-base font-semibold">Looking for third-party tools?</h2>
            <p className="text-sm text-muted-foreground">
              The tools above are ones we built. For curated links to external DevOps tools, see the
              DevOps Toolbox.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/toolbox">
              Browse the DevOps Toolbox
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </section>

      <section className="container mx-auto px-4 pt-8 pb-16">
        <div className="rounded-md border border-border/50 bg-primary/5 p-8 md:p-12">
          <div className="mx-auto max-w-3xl text-center">
            <Lightbulb className="mx-auto mb-6 h-12 w-12 text-primary" />
            <h2 className="mb-4 text-2xl font-bold md:text-3xl">Want a tool we have not built?</h2>
            <p className="mb-8 text-lg text-muted-foreground">
              Tell us what you use elsewhere. If it is DevOps-related and can run in a browser, it
              belongs here.
            </p>
            <Button size="lg" asChild>
              <Link
                href="https://github.com/The-DevOps-Daily/devops-daily/issues/new?title=Tool+request%3A+"
                target="_blank"
                rel="noopener noreferrer"
              >
                Request a tool on GitHub
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
