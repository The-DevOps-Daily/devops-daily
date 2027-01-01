import type { MetadataRoute } from 'next';
import { getAllPosts } from '@/lib/posts';
import { getAllCategories } from '@/lib/categories';
import { getAllGuides } from '@/lib/guides';
import { getAllExercises } from '@/lib/exercises';
import { getQuizMetadata } from '@/lib/quiz-loader';
import { getAllNews } from '@/lib/news';
import { getActiveGames } from '@/lib/games';
import { getAllFlashCardSets } from '@/lib/flashcard-loader';
import { getAllChecklists } from '@/lib/checklists';
import { getAllChallenges } from '@/lib/challenges';
import { getAllTopics } from '@/content/interview-questions';
import { getAllAdventDays } from '@/lib/advent';
import { getPostgresAdventDays } from '@/lib/advent-postgres';
import { getAllComparisons } from '@/lib/comparisons';
import { getAllNewsletters } from '@/lib/newsletters';
import { getAllHacktoberfestDays } from '@/lib/hacktoberfest';
import { TOOLS } from '@/lib/tools';
import { getAllExperts } from '@/lib/experts';
import { getAllLearningPaths } from '@/lib/learning-paths';
import { datasetPath, getAllDatasets } from '@/lib/datasets';
import {
  getProductPages,
  getStaticCves,
  isIndexedCve,
  isIndexedProduct,
  loadSnapshot,
} from '@/lib/security/snapshot';
import { PATCH_FIRST_PATH } from '@/lib/security/patch-first';

export const dynamic = 'force-static';

function withLastModified(date?: string | Date | null) {
  return date ? { lastModified: new Date(date) } : {};
}

// 355 posts carry updatedAt 2025-11-23, the day the content was imported, not
// a day anyone edited them. Google stops trusting lastmod when many URLs share
// one date that does not track real changes, so fall back to the publish date.
const IMPORT_DATE = '2025-11-23';

function postLastModified(post: { updatedAt?: string; date?: string; publishedAt?: string }) {
  const updated =
    post.updatedAt && !String(post.updatedAt).startsWith(IMPORT_DATE) ? post.updatedAt : undefined;
  return updated || post.date || post.publishedAt;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://devops-daily.com';

  // Get all content
  const [
    posts,
    categories,
    guides,
    exercises,
    quizzes,
    news,
    games,
    flashcards,
    adventDays,
    comparisons,
    newsletters,
    checklists,
    hacktoberfestDays,
    postgresAdventDays,
    challenges,
  ] = await Promise.all([
    getAllPosts(),
    getAllCategories(),
    getAllGuides(),
    getAllExercises(),
    getQuizMetadata(),
    getAllNews(),
    getActiveGames(),
    getAllFlashCardSets(),
    getAllAdventDays(),
    getAllComparisons(),
    getAllNewsletters(),
    getAllChecklists(),
    getAllHacktoberfestDays(),
    getPostgresAdventDays(),
    getAllChallenges(),
  ]);

  const latestPostDate = posts[0] ? postLastModified(posts[0]) : undefined;
  const latestGuideDate = guides[0]?.updatedAt || guides[0]?.publishedAt;
  const latestExerciseDate = exercises[0]?.updatedAt || exercises[0]?.publishedAt;
  const latestNewsDate = news[0]?.date || news[0]?.publishedAt;
  const latestComparisonDate = comparisons[0]?.updatedDate || comparisons[0]?.createdDate;
  const latestNewsletterDate = newsletters[0]?.date;

  // Static routes
  const routes = [
    {
      url: `${baseUrl}`,
      ...withLastModified(latestPostDate || latestNewsDate),
      changeFrequency: 'daily' as const,
      priority: 1.0,
    },
    {
      url: `${baseUrl}/posts`,
      ...withLastModified(latestPostDate),
      changeFrequency: 'daily' as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/guides`,
      ...withLastModified(latestGuideDate),
      changeFrequency: 'weekly' as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/exercises`,
      ...withLastModified(latestExerciseDate),
      changeFrequency: 'weekly' as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/quizzes`,
      changeFrequency: 'weekly' as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/pro`,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/categories`,
      ...withLastModified(latestPostDate || latestGuideDate),
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/roadmap`,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/toolbox`,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    },
    {
      url: `${baseUrl}/tools`,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    },
    {
      url: `${baseUrl}/simulators`,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    },
    {
      url: `${baseUrl}/games`,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    },
  ];

  // Post routes
  // noindex posts stay online but are kept out of the sitemap.
  const postRoutes = posts
    .filter((post) => !post.noindex)
    .map((post) => ({
      url: `${baseUrl}/posts/${post.slug}`,
      ...withLastModified(postLastModified(post)),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    }));

  // Category routes
  const categoryRoutes = categories.map((category) => ({
    url: `${baseUrl}/categories/${category.slug}`,
    ...withLastModified(latestPostDate || latestGuideDate),
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }));

  // Guide routes
  const guideRoutes = guides.map((guide) => ({
    url: `${baseUrl}/guides/${guide.slug}`,
    ...withLastModified(guide.updatedAt || guide.publishedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  // Guide part routes
  const guidePartRoutes = guides.flatMap((guide) =>
    guide.parts.map((part) => ({
      url: `${baseUrl}/guides/${guide.slug}/${part.slug}`,
      ...withLastModified(guide.updatedAt || guide.publishedAt),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    }))
  );

  // Exercise routes
  const exerciseRoutes = exercises.map((exercise) => ({
    url: `${baseUrl}/exercises/${exercise.id}`,
    ...withLastModified(exercise.updatedAt || exercise.publishedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  // Quiz routes
  const quizRoutes = quizzes.map((quiz) => ({
    url: `${baseUrl}/quizzes/${quiz.id}`,
    ...withLastModified(quiz.createdDate),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  // Game routes (only active games, excludes coming soon)
  const gameRoutes = games.map((game) => ({
    url: `${baseUrl}${game.href}`,
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  // Flashcard routes
  const flashcardRoutes = flashcards.map((set) => ({
    url: `${baseUrl}/flashcards/${set.id}`,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // Checklist routes
  const checklistRoutes = checklists.map((checklist) => ({
    url: `${baseUrl}/checklists/${checklist.slug}`,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // Challenge routes
  const challengeRoutes = challenges.map((challenge) => ({
    url: `${baseUrl}/challenges/${challenge.slug}`,
    ...withLastModified(challenge.updatedAt || challenge.publishedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  // Learning paths
  const learningPathRoutes = (await getAllLearningPaths()).map((learningPath) => ({
    url: `${baseUrl}/learning-paths/${learningPath.slug}`,
    ...withLastModified(learningPath.updatedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.8,
  }));

  // Interview topic pages hold every question of the topic in full
  const interviewTopicRoutes = getAllTopics().map((t) => ({
    url: `${baseUrl}/interview-questions/topic/${t.slug}`,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // Comparison routes
  const comparisonRoutes = comparisons.map((c) => ({
    url: `${baseUrl}/comparisons/${c.slug}`,
    ...withLastModified(c.updatedDate || c.createdDate),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  // Advent of DevOps routes
  const adventRoutes = adventDays.map((day) => ({
    url: `${baseUrl}/advent-of-devops/${day.slug}`,
    ...withLastModified(day.updatedAt || day.publishedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // Advent of Postgres routes. A day joins the sitemap once it opens, so the
  // next build after its date adds it.
  const postgresAdventRoutes = postgresAdventDays
    .filter((day) => new Date(day.publishedAt).getTime() <= Date.now())
    .map((day) => ({
      url: `${baseUrl}/advent-of-postgres/${day.slug}`,
      ...withLastModified(day.publishedAt),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    }));

  // Hacktoberfest routes
  const hacktoberfestRoutes = hacktoberfestDays.map((day) => ({
    url: `${baseUrl}/hacktoberfest/${day.slug}`,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // Tool routes (each tool has its own static page under /tools/<slug>)
  const toolRoutes = TOOLS.map((tool) => ({
    url: `${baseUrl}/tools/${tool.slug}`,
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  const datasets = getAllDatasets();
  const datasetRoutes = datasets.map((dataset) => ({
    url: `${baseUrl}${datasetPath(dataset)}`,
    ...withLastModified(dataset.dateModified),
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // Static content pages
  const contentPages = [
    '/about',
    '/tshirts',
    '/editorial',
    '/privacy',
    '/terms',
    '/sponsorship',
    '/experts',
    '/roadmaps',
    '/learning-paths',
    '/roadmap/junior',
    '/roadmap/devsecops',
    '/books',
    '/books/devops-survival-guide',
    '/flashcards',
    '/checklists',
    '/challenges',
    '/challenges/kubernetes-30',
    '/interview-questions',
    '/advent-of-devops',
    '/advent-of-devops/certificate',
    '/advent-of-postgres',
    '/advent-of-postgres/certificate',
    '/advent-giveaway',
    '/hacktoberfest',
    '/comparisons',
    '/newsletters',
    '/cli',
    '/data',
  ].map((path) => ({
    url: `${baseUrl}${path}`,
    ...withLastModified(
      path === '/comparisons'
        ? latestComparisonDate
        : path === '/data'
          ? datasets[0]?.dateModified
          : path === '/newsletters'
            ? latestNewsletterDate
            : undefined
    ),
    changeFrequency: 'monthly' as const,
    priority: 0.5,
  }));

  // Expert pages and the interview tiers are indexable but were only
  // discoverable by crawling. Tag and news pages are noindex, so they stay out.
  const experts = await getAllExperts();
  const expertRoutes = experts.map((expert) => ({
    url: `${baseUrl}/experts/${expert.slug}`,
    changeFrequency: 'monthly' as const,
    priority: 0.5,
  }));
  const tierRoutes = ['junior', 'mid', 'senior'].map((tier) => ({
    url: `${baseUrl}/interview-questions/${tier}`,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // CVE write-ups built from the security API snapshot (none when it was down).
  const securityCves = getStaticCves();
  const securityRoutes = [
    {
      url: `${baseUrl}/security`,
      ...withLastModified(loadSnapshot().fetchedAt || undefined),
      changeFrequency: 'daily' as const,
      priority: 0.7,
    },
    ...(loadSnapshot().patchFirst?.items.length
      ? [
          {
            url: `${baseUrl}${PATCH_FIRST_PATH}`,
            ...withLastModified(loadSnapshot().patchFirst!.generated),
            changeFrequency: 'daily' as const,
            priority: 0.6,
          },
        ]
      : []),
    ...securityCves
      .filter((cve) => isIndexedCve(cve, loadSnapshot()))
      .map((cve) => ({
        url: `${baseUrl}/security/cve/${cve.id}`,
        ...withLastModified(cve.written ?? cve.modified),
        changeFrequency: 'weekly' as const,
        priority: 0.6,
      })),
    ...getProductPages()
      .filter((product) => isIndexedProduct(product))
      .map((product) => ({
        url: `${baseUrl}/security/products/${product.slug}`,
        ...withLastModified(
          product.cves
            .map((c) => c.written ?? '')
            .sort()
            .pop() || undefined
        ),
        changeFrequency: 'weekly' as const,
        priority: 0.5,
      })),
  ];

  return [
    ...routes,
    ...securityRoutes,
    ...expertRoutes,
    ...tierRoutes,
    ...postRoutes,
    ...categoryRoutes,
    ...guideRoutes,
    ...guidePartRoutes,
    ...exerciseRoutes,
    ...quizRoutes,
    ...gameRoutes,
    ...flashcardRoutes,
    ...checklistRoutes,
    ...challengeRoutes,
    ...learningPathRoutes,
    ...datasetRoutes,
    ...interviewTopicRoutes,
    ...adventRoutes,
    ...postgresAdventRoutes,
    ...hacktoberfestRoutes,
    ...comparisonRoutes,
    ...toolRoutes,
    ...contentPages,
  ];
}
