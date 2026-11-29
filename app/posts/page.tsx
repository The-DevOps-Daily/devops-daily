import { PostsList } from '@/components/posts-list';
import { PageHero } from '@/components/page-hero';
import { FileText } from 'lucide-react';
import { SponsorSidebar } from '@/components/sponsor-sidebar';
import { InlineSponsors } from '@/components/inline-sponsors';
import { LatestPostsFan } from '@/components/hero-asides/latest-posts-fan';
import { countRecentPosts, getAllPosts, toPostSummary } from '@/lib/posts';

export const metadata = {
  title: 'All Posts',
  description:
    'Browse all DevOps articles, tutorials, and guides. Stay updated with the latest trends and best practices in DevOps.',
  alternates: {
    canonical: '/posts',
  },
  openGraph: {
    title: 'DevOps Articles - All Posts',
    description:
      'Explore our complete collection of DevOps articles, tutorials, and guides. Stay updated with the latest trends and best practices in DevOps.',
    type: 'website',
    url: '/posts',
    images: [
      {
        url: '/images/pages/posts.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Articles',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Articles - All Posts',
    description:
      'Explore our complete collection of DevOps articles, tutorials, and guides. Stay updated with the latest trends and best practices in DevOps.',
    images: ['/images/pages/posts.jpg'],
  },
};

export default async function PostsPage() {
  const posts = await getAllPosts();
  const summaries = posts.map(toPostSummary);
  const newThisMonth = countRecentPosts(posts, 30);
  const categories = new Set(posts.map((post) => post.category?.slug).filter(Boolean)).size;

  return (
    <div>
      <PageHero
        title="Practical DevOps Articles"
        accentWord="Articles"
        description="Hands-on articles with real commands and configs you can try yourself, on Linux, containers, Kubernetes, CI/CD, databases and cloud."
        icon={FileText}
        breadcrumbs={[{ label: 'Posts' }]}
        stats={[
          { label: 'articles', value: posts.length },
          { label: 'new in 30 days', value: newThisMonth },
          { label: 'categories', value: categories },
        ]}
        aside={<LatestPostsFan posts={summaries.slice(0, 3)} />}
        asideOnMobile={false}
      />

      <div className="container mx-auto px-4 grid grid-cols-1 lg:grid-cols-12 gap-8 my-8">
        {/* Posts List — one searchable list over the full catalog. The
            sponsor block is injected inline after 6 items when idle and
            hidden during search so filtered results stay uninterrupted. */}
        <div className="lg:col-span-9">
          <PostsList
            posts={summaries}
            sponsorSlot={<InlineSponsors variant="banner" />}
            sponsorAfter={6}
          />
        </div>

        {/* Sponsor Sidebar */}
        <aside className="lg:col-span-3">
          <SponsorSidebar />
        </aside>
      </div>
    </div>
  );
}
