import saved from './practice.json';
import { tagToSlug } from '@/lib/tag-utils';

// Labs on the learning app that match a post's topic, as GET
// /api/public/practice/catalog answers them. scripts/fetch-pro-practice.ts
// refreshes practice.json from there at the start of every build; when the
// call fails the build keeps the committed copy. Nothing is fetched at runtime.

export const PRACTICE_URL_PREFIX = 'https://learning.devops-daily.com/practice/';

export type PracticeKind = 'simulator' | 'mission' | 'postgres-lab' | 'real-lab';

export interface PracticeCard {
  id: string;
  kind: PracticeKind;
  title: string;
  /** One line. */
  summary: string;
  /** Complete, with the UTM values: use it as it is. */
  url: string;
  free: boolean;
  /** A Pro item where a free account gets one session. */
  freeSession?: true;
  /** Absent when the learning app does not know it. */
  minutes?: number;
}

export interface PracticeCatalog {
  schema: 1;
  /** Tag or category slug to topic. */
  tags: Record<string, string>;
  /** Best match first. */
  topics: Record<string, PracticeCard[]>;
}

const KINDS: readonly string[] = ['simulator', 'mission', 'postgres-lab', 'real-lab'];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown, max = 300): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

function parseCard(raw: unknown): PracticeCard | null {
  if (!isObject(raw)) return null;
  const { id, kind, title, summary, url, free, freeSession, minutes } = raw;
  if (!isText(id, 100) || typeof kind !== 'string' || !KINDS.includes(kind)) return null;
  if (!isText(title, 120) || !isText(summary) || typeof free !== 'boolean') return null;
  if (!isText(url, 500) || !url.startsWith(PRACTICE_URL_PREFIX)) return null;
  if (freeSession !== undefined && freeSession !== true) return null;
  if (
    minutes !== undefined &&
    !(typeof minutes === 'number' && Number.isInteger(minutes) && minutes > 0 && minutes < 1000)
  ) {
    return null;
  }
  return {
    id,
    kind: kind as PracticeKind,
    title,
    summary,
    url,
    free,
    ...(freeSession ? { freeSession: true as const } : {}),
    ...(minutes !== undefined ? { minutes: minutes as number } : {}),
  };
}

/** The catalog when it has the expected shape, keeping only the known fields; otherwise null. */
export function parsePractice(raw: unknown): PracticeCatalog | null {
  if (!isObject(raw) || raw.schema !== 1 || !isObject(raw.tags) || !isObject(raw.topics)) {
    return null;
  }
  const topics: Record<string, PracticeCard[]> = {};
  for (const [topic, list] of Object.entries(raw.topics)) {
    if (!Array.isArray(list) || list.length === 0) return null;
    const cards = list.map(parseCard);
    if (cards.some((card) => card === null)) return null;
    topics[topic] = cards as PracticeCard[];
  }
  const tags: Record<string, string> = {};
  for (const [tag, topic] of Object.entries(raw.tags)) {
    if (typeof topic !== 'string' || !Object.hasOwn(topics, topic)) return null;
    tags[tag] = topic;
  }
  return { schema: 1, tags, topics };
}

const catalog: PracticeCatalog = parsePractice(saved) ?? { schema: 1, tags: {}, topics: {} };

/**
 * The labs for a post, best match first: the topic of its category, else of
 * its first tag the catalog knows. Empty when nothing matches.
 */
export function practiceForPost(
  post: { category?: { slug: string }; tags?: string[] },
  from: PracticeCatalog = catalog
): PracticeCard[] {
  const slugs = [post.category?.slug ?? '', ...(post.tags ?? [])].map(tagToSlug);
  const slug = slugs.find((s) => s !== '' && Object.hasOwn(from.tags, s));
  return slug ? from.topics[from.tags[slug]] : [];
}
