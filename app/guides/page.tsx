import { GuidesList } from '@/components/guides-list';
import { PageHero } from '@/components/page-hero';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { BookOpen } from 'lucide-react';
import { HeroArt } from '@/components/hero-art';
import { getAllGuides, partReadingMinutes, toGuideSummary } from '@/lib/guides';

export const metadata = {
  title: 'Guides',
  description:
    'In-depth DevOps guides covering Docker, Kubernetes, AWS, Git, Terraform, Linux, Bash, Postgres, networking, security, and CI/CD, each split into chapters.',
  alternates: {
    canonical: '/guides',
  },
  openGraph: {
    title: 'DevOps Guides - In-Depth Resources',
    description:
      'Explore comprehensive guides on DevOps practices, tools, and methodologies. Learn about CI/CD, containerization, cloud platforms, and more to enhance your DevOps skills.',
    type: 'website',
    url: '/guides',
    images: [
      {
        url: '/images/pages/guides.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Guides',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Guides - In-Depth Resources',
    description: 'Explore comprehensive guides on DevOps practices, tools, and methodologies.',
    images: ['/images/pages/guides.jpg'],
  },
};

export default async function GuidesPage() {
  const guides = await getAllGuides();
  const chapters = guides.reduce((sum, guide) => sum + guide.parts.length, 0);
  const readingHours = Math.round(
    guides.reduce(
      (sum, guide) =>
        sum + guide.parts.reduce((total, part) => total + partReadingMinutes(part.content), 0),
      0
    ) / 60
  );

  return (
    <div>
      <PageHero
        title="In-Depth DevOps Guides"
        accentWord="Guides"
        description="Step-by-step guides split into short chapters, from Linux, Git and Docker basics to Kubernetes, Terraform, Postgres and security."
        icon={BookOpen}
        breadcrumbs={[{ label: 'Guides' }]}
        stats={[
          { label: 'guides', value: guides.length },
          { label: 'chapters', value: chapters },
          { label: 'hours of reading', value: readingHours },
        ]}
        aside={<HeroArt name="guides" />}
      />

      <div className="container mx-auto px-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 my-8">
          <div className="lg:col-span-9">
            <GuidesList guides={guides.map(toGuideSummary)} />
          </div>
          <aside className="lg:col-span-3">
            <SponsorSidebar />
          </aside>
        </div>
      </div>
    </div>
  );
}
