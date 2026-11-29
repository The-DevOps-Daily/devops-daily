import { CategoryGrid } from '@/components/category-grid';
import { HeroArt } from '@/components/hero-art';
import { PageHero } from '@/components/page-hero';
import { FolderOpen } from 'lucide-react';
import { getAllCategories } from '@/lib/categories';

export const metadata = {
  title: 'Categories',
  description:
    'Browse DevOps Daily content by category: Docker, Kubernetes, AWS, Git, Terraform, Linux, security, CI/CD, networking, and more, with posts and guides linked.',
  alternates: {
    canonical: '/categories',
  },
  openGraph: {
    title: 'Categories - DevOps Articles and Tutorials',
    description:
      'Browse all DevOps categories and discover articles, tutorials, and guides. Explore topics like CI/CD, cloud computing, containerization, and more to enhance your DevOps knowledge.',
    url: '/categories',
    type: 'website',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Categories - Browse All Topics',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Categories - DevOps Articles and Tutorials',
    description: 'Browse all DevOps categories and discover articles, tutorials, and guides.',
    images: ['/og-image.jpg'],
  },
};

export default async function CategoriesPage() {
  const categories = await getAllCategories();

  return (
    <div>
      <PageHero
        title="DevOps Topic Categories"
        accentWord="Categories"
        description="Every post and guide, sorted by topic: Linux, containers, Kubernetes, CI/CD, cloud, databases, security and more."
        icon={FolderOpen}
        breadcrumbs={[{ label: 'Categories' }]}
        stats={[
          { label: 'categories', value: categories.length },
          {
            label: 'posts and guides',
            value: categories.reduce((sum, c) => sum + (c.count ?? 0), 0),
          },
        ]}
        aside={<HeroArt name="categories" />}
      />
      <div className="container mx-auto px-4">
        <CategoryGrid categories={categories} className="my-8" />
      </div>
    </div>
  );
}
