import type { Metadata } from 'next';
import { Boxes } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { K8s30Hub } from '@/components/k8s30/hub';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { hubDays } from '@/lib/k8s30/content';
import { K8S30_DAYS, K8S30_HUB, K8S30_TITLE } from '@/lib/k8s30/schedule';

const description =
  'A broken Kubernetes cluster a day for 30 days, from 18 January 2027. Find the cause with kubectl in your browser, fix it, and keep your streak.';
const image = {
  url: '/images/games/kubernetes-terminal-simulator-og.jpg',
  width: 1200,
  height: 630,
  alt: K8S30_TITLE,
};

export const metadata: Metadata = {
  title: K8S30_TITLE,
  description,
  alternates: { canonical: K8S30_HUB },
  openGraph: { type: 'website', title: K8S30_TITLE, description, url: K8S30_HUB, images: [image] },
  twitter: { card: 'summary_large_image', title: K8S30_TITLE, description, images: [image.url] },
};

export default function Kubernetes30Page() {
  const days = hubDays();
  return (
    <div className="min-h-screen">
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Challenges', url: '/challenges' },
          { name: K8S30_TITLE, url: K8S30_HUB },
        ]}
      />
      <PageHero
        title={K8S30_TITLE}
        accentWord="Fix the Cluster"
        description="Every day a cluster breaks in a new way. You get the symptom and a terminal. Find the cause with kubectl, fix it, and see why it broke."
        icon={Boxes}
        breadcrumbs={[{ label: 'Challenges', href: '/challenges' }, { label: 'Kubernetes 30' }]}
        stats={[
          { label: 'days', value: K8S30_DAYS },
          { label: 'starts', value: '18 Jan 2027' },
        ]}
      />
      <section className="container mx-auto max-w-6xl px-4 py-10">
        <K8s30Hub days={days} />
      </section>
    </div>
  );
}
