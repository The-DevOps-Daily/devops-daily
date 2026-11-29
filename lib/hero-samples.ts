import type { FlashCardSet } from './flashcard-loader';
import type { QuizConfig } from './quiz-types';

/** One quiz question small enough to answer inside a page hero. */
export type HeroQuizSample = {
  quizId: string;
  category: string;
  questionCount: number;
  question: string;
  options: string[];
  correctIndex: number;
};

const QUIZ_QUESTION_MAX = 120;
const QUIZ_OPTION_MAX = 48;

/** Quizzes tried first, in order: the core topics. Then the newest quizzes. */
const PREFERRED_QUIZZES = [
  'kubernetes-quiz',
  'docker-quiz',
  'linux-quiz',
  'git-quiz',
  'terraform-quiz',
  'sre-quiz',
];

/**
 * The first question that fits the hero card: a short question that stands on
 * its own (it ends with "?"; any scenario text is not shown), no code or
 * branches, and short options.
 */
export function pickHeroQuizSample(quizzes: QuizConfig[]): HeroQuizSample | null {
  const rank = (id: string) => {
    const index = PREFERRED_QUIZZES.indexOf(id);
    return index === -1 ? PREFERRED_QUIZZES.length : index;
  };
  const ordered = [...quizzes].sort(
    (a, b) =>
      rank(a.id) - rank(b.id) ||
      (b.metadata.createdDate ?? '').localeCompare(a.metadata.createdDate ?? '')
  );
  for (const quiz of ordered) {
    const question = quiz.questions.find(
      (q) =>
        !q.codeExample &&
        !q.branches?.length &&
        !q.conflict &&
        q.description.trim().endsWith('?') &&
        q.description.length <= QUIZ_QUESTION_MAX &&
        q.options.length >= 2 &&
        q.options.length <= 4 &&
        q.options.every((option) => option.length <= QUIZ_OPTION_MAX) &&
        q.correctAnswer >= 0 &&
        q.correctAnswer < q.options.length
    );
    if (question) {
      return {
        quizId: quiz.id,
        category: quiz.category,
        questionCount: quiz.questions.length,
        question: question.description,
        options: question.options,
        correctIndex: question.correctAnswer,
      };
    }
  }
  return null;
}

/** One flashcard small enough to flip inside a page hero. */
export type HeroFlashcardSample = {
  setId: string;
  setTitle: string;
  cardCount: number;
  front: string;
  back: string;
};

const FLASHCARD_FRONT_MAX = 80;
const FLASHCARD_BACK_MAX = 240;

/** Sets tried first, in order: the topics most readers start with. */
const PREFERRED_FLASHCARD_SETS = ['kubernetes-basics', 'docker-essentials', 'git-fundamentals'];

/**
 * The first plain-text card that fits the hero, from the preferred sets
 * first and then from any set.
 */
export function pickHeroFlashcardSample(sets: FlashCardSet[]): HeroFlashcardSample | null {
  const rank = (id: string) => {
    const index = PREFERRED_FLASHCARD_SETS.indexOf(id);
    return index === -1 ? PREFERRED_FLASHCARD_SETS.length : index;
  };
  const ordered = [...sets].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  for (const set of ordered) {
    const card = set.cards.find(
      (c) =>
        c.front.length <= FLASHCARD_FRONT_MAX &&
        c.back.length <= FLASHCARD_BACK_MAX &&
        !/[\n`]/.test(c.front + c.back)
    );
    if (card) {
      return {
        setId: set.id,
        setTitle: set.title,
        cardCount: set.cards.length,
        front: card.front,
        back: card.back,
      };
    }
  }
  return null;
}
