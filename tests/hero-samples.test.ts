import { describe, expect, it } from 'vitest';
import { getFlashCardSetsWithCards } from '../lib/flashcard-loader';
import { pickHeroFlashcardSample, pickHeroQuizSample } from '../lib/hero-samples';
import { countDigestUpdates, getAllNews, getDigestHeadlines } from '../lib/news';
import { getAllQuizzes } from '../lib/quiz-loader';
import type { QuizConfig, QuizQuestion } from '../lib/quiz-types';

const question = (overrides: Partial<QuizQuestion>): QuizQuestion => ({
  id: 'q',
  title: 'Title',
  description: 'Which command lists pods?',
  options: ['kubectl get pods', 'kubectl ls'],
  correctAnswer: 0,
  explanation: '',
  difficulty: 'beginner',
  points: 1,
  ...overrides,
});

const quiz = (id: string, createdDate: string, questions: QuizQuestion[]) =>
  ({
    id,
    title: id,
    description: '',
    category: 'k8s',
    icon: 'Box',
    totalPoints: 1,
    questions,
    theme: { primaryColor: '', gradientFrom: '', gradientTo: '' },
    metadata: {
      estimatedTime: '5 min',
      difficultyLevels: { beginner: 1, intermediate: 0, advanced: 0 },
      createdDate,
    },
  }) as QuizConfig;

describe('pickHeroQuizSample', () => {
  it('takes a core quiz first, then the newest, and skips questions with code', () => {
    const sample = pickHeroQuizSample([
      quiz('old', '2024-01-01', [question({ id: 'a' })]),
      quiz('new', '2026-01-01', [
        question({ codeExample: 'kubectl get pods' }),
        question({
          description: 'Which flag follows logs?',
          options: ['-f', '-w'],
          correctAnswer: 0,
        }),
      ]),
    ]);
    expect(sample).toMatchObject({ quizId: 'new', question: 'Which flag follows logs?' });

    const core = pickHeroQuizSample([
      quiz('new', '2026-01-01', [question({})]),
      quiz('sre-quiz', '2020-01-01', [question({ description: 'Which signal is latency?' })]),
    ]);
    expect(core).toMatchObject({ quizId: 'sre-quiz' });
  });

  it('finds a fitting question in the real quizzes', async () => {
    const sample = pickHeroQuizSample(await getAllQuizzes());
    expect(sample).not.toBeNull();
    expect(sample!.options[sample!.correctIndex]).toBeTruthy();
    expect(sample!.question.length).toBeLessThanOrEqual(120);
  });
});

describe('pickHeroFlashcardSample', () => {
  it('finds a short plain-text card in the real sets', async () => {
    const sample = pickHeroFlashcardSample(await getFlashCardSetsWithCards());
    expect(sample).not.toBeNull();
    expect(sample!.back).not.toMatch(/[\n`]/);
    expect(sample!.cardCount).toBeGreaterThan(0);
  });
});

describe('digest headlines', () => {
  const content = [
    '## This week in short',
    '',
    '**[First story](https://example.com/1)**',
    'Example Blog · Nov 20',
    'Summary.',
    '',
    '**[Second story](https://example.com/2)**',
    '',
    '## Releases',
    '- **Helm** [4.3.2](https://example.com/helm)',
    '**[Third story](https://example.com/3)**',
    'Other Blog · Nov 19',
  ].join('\n');

  it('reads the first linked headlines with their source line', () => {
    expect(getDigestHeadlines(content, 2)).toEqual([
      { title: 'First story', url: 'https://example.com/1', source: 'Example Blog · Nov 20' },
      { title: 'Second story', url: 'https://example.com/2' },
    ]);
    expect(countDigestUpdates(content)).toBe(3);
  });

  it('finds three headlines in the newest real digest', async () => {
    const [latest] = await getAllNews();
    const headlines = getDigestHeadlines(latest.content, 3);
    expect(headlines).toHaveLength(3);
    for (const headline of headlines) expect(headline.url).toMatch(/^https:\/\//);
  });
});
