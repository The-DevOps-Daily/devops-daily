import path from 'path';
import { getPostImagePath } from './image-utils';
import { rankRelatedByScore } from './related-content';
import {
  createCachedLoader,
  isFileNotFound,
  readMarkdownFile,
  readMarkdownFiles,
} from './content-loader';

const POSTS_DIR = path.join(process.cwd(), 'content', 'posts');

// Define the expected Post type for type safety
export type Post = {
  title: string;
  slug: string;
  excerpt?: string;
  content: string;
  category?: { name: string; slug: string };
  date?: string;
  publishedAt?: string;
  updatedAt?: string;
  readingTime?: string;
  author?: { name: string; slug: string };
  image?: string;
  tags?: string[];
  featured?: boolean;
  /** Campaign id on go.devops-daily.com for a post written for a sponsor. Counts views in the sponsor report. */
  sponsorCampaign?: string;
  /** Campaign id whose report counts this post's views, for an unpaid post about a sponsor. Links stay normal (not rel="sponsored"). */
  trackCampaign?: string;
  /**
   * false for a post nobody paid for that still uses go links or a
   * sponsorCampaign to count views and clicks: no affiliate disclosure banner
   * and no rel="sponsored" on its links.
   */
  disclosure?: boolean;
  /**
   * Keep the page online but out of search indexes and the sitemap. Used for
   * short posts that no search engine showed in 90 days, so they stop
   * counting against the site's quality while links to them still work.
   */
  noindex?: boolean;
  /** Cover background override: "blueprint" or a background name. See scripts/og-art/README.md. */
  coverArt?: string;
};

/**
 * What a post list card and its search need. List pages send one per post to
 * the client (369+ on /posts), so keep it to the fields PostsList reads.
 */
export type PostSummary = {
  slug: string;
  title: string;
  excerpt?: string;
  categoryName?: string;
  date?: string;
  readingTime?: string;
  tags?: string[];
};

export function toPostSummary(post: Post): PostSummary {
  // Set keys only when they have a value: React sends an undefined prop as "$undefined".
  const summary: PostSummary = { slug: post.slug, title: post.title };
  if (post.excerpt) summary.excerpt = post.excerpt;
  if (post.category?.name) summary.categoryName = post.category.name;
  if (post.date) summary.date = post.date;
  if (post.readingTime) summary.readingTime = post.readingTime;
  if (post.tags?.length) summary.tags = post.tags;
  return summary;
}

function mapPost(data: Partial<Post>, content: string, filename: string): Post {
  const slug = filename.replace(/\.md$/, '');
  const image = data.image || getPostImagePath(slug);

  return {
    ...data,
    slug,
    content,
    image,
  } as Post;
}

const loadPosts = createCachedLoader(async () => {
  const posts = await readMarkdownFiles<Post, Partial<Post>>(POSTS_DIR, mapPost);
  return posts.sort((a, b) => {
    const dateA = new Date(a.date ?? a.publishedAt ?? 0);
    const dateB = new Date(b.date ?? b.publishedAt ?? 0);
    return dateB.getTime() - dateA.getTime();
  });
});

export async function getAllPosts(): Promise<Post[]> {
  return loadPosts();
}

export async function getPostBySlug(slug: string): Promise<Post | null> {
  // Try to get from cache first
  const posts = await getAllPosts();
  const cachedPost = posts.find((p) => p.slug === slug);

  if (cachedPost) {
    return cachedPost;
  }

  try {
    return await readMarkdownFile<Post, Partial<Post>>(path.join(POSTS_DIR, `${slug}.md`), mapPost);
  } catch (error) {
    if (isFileNotFound(error)) {
      return null;
    }
    throw error;
  }
}

export async function getPostsByCategory(categorySlug: string) {
  const posts = await getAllPosts();
  return posts.filter((post) => post.category?.slug === categorySlug);
}

export async function getRelatedPosts(currentSlug: string, categorySlug: string, limit = 3) {
  const posts = await getAllPosts();
  const currentPost = posts.find((p) => p.slug === currentSlug);
  const currentTags = currentPost?.tags || [];

  const candidates = posts
    .filter((post) => post.slug !== currentSlug)
    .map((post) => ({
      item: post,
      tags: post.tags,
      sameCategory: post.category?.slug === categorySlug,
      date: post.publishedAt || post.date || null,
    }));

  return rankRelatedByScore(currentTags, candidates, { limit });
}

export async function getPostsByTag(tag: string) {
  const posts = await getAllPosts();
  return posts.filter((post) => post.tags && post.tags.includes(tag));
}

/** How many posts came out in the last `days` days. */
export function countRecentPosts(posts: Post[], days: number): number {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  return posts.filter((post) => new Date(post.date ?? post.publishedAt ?? 0).getTime() >= since)
    .length;
}

export async function getLatestPosts(limit = 6) {
  const posts = await getAllPosts();
  return [...posts]
    .sort(
      (a, b) =>
        new Date(b.publishedAt || b.date || '').getTime() -
        new Date(a.publishedAt || a.date || '').getTime()
    )
    .slice(0, limit);
}

export async function getFeaturedPosts(limit = 3): Promise<Post[]> {
  const posts = await getAllPosts();
  return posts
    .filter((post) => post.featured === true)
    .sort(
      (a, b) =>
        new Date(b.publishedAt || b.date || '').getTime() -
        new Date(a.publishedAt || a.date || '').getTime()
    )
    .slice(0, limit);
}
