// What a free DevOps Daily account gets on learning.devops-daily.com, and what
// Pro adds, as the learning app has them since 31 Dec 2026 (LIBRARY and
// SKILL_PATHS on for everyone, free progress sync up to 500 items, a quiz done
// at a best score of 70%). Simulators inside the learning app (LIBRARY_EMBED)
// are still a canary, so nothing here mentions them.

export const FREE_ACCOUNT = [
  {
    title: 'Library',
    text: 'Every roadmap, learning path, guide, exercise, checklist, quiz, flashcard set, simulator, challenge and interview topic on devops-daily.com in one list, with a tick on each tracked item you finish.',
  },
  {
    title: 'Skill paths',
    text: 'The learning paths from this site in the learning app, with your progress on each stage.',
  },
  {
    title: 'Progress on every device',
    text: 'Your progress on roadmaps, guides, checklists, exercises, interview questions, learning paths, simulators and quizzes is saved to your account, up to 500 items, on every device you sign in on.',
  },
  {
    title: 'Quiz best scores',
    text: 'Your best score on each quiz is kept. A quiz counts as done at 70% or more.',
  },
] as const;

export const PRO_ADDS = [
  'Every real lab on a real machine: Linux, Git, Terraform, Postgres and PromQL',
  'Full timed mock exams and certificates',
  'Unlimited AI mock interviews (fair use)',
  'Spaced review of every question you miss',
  'Team plan: one bill for every seat, a team dashboard and assigned certification paths',
] as const;

// The learning app's /api/pricing free list does not name these yet. Each is
// added only while no line from the app covers it, so nothing shows twice.
const FREE_PLAN_EXTRAS: [RegExp, string][] = [
  [
    /library/i,
    'The Library: devops-daily.com guides, quizzes, simulators and more, with ticks on tracked items',
  ],
  [/skill paths?/i, 'Skill paths with your progress on each stage'],
  [/quiz.*(best|70%)|(best|70%).*quiz/i, 'Your best score on each quiz, done at 70% or more'],
];

export function freePlanFeatures(features: readonly string[]): string[] {
  const missing = FREE_PLAN_EXTRAS.filter(
    ([covered]) => !features.some((line) => covered.test(line))
  );
  return [...features, ...missing.map(([, line]) => line)];
}
