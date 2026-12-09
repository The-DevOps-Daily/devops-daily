import {
  BookOpen,
  Briefcase,
  FileText,
  FlaskConical,
  Layers,
  ListChecks,
  Swords,
  Target,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import type { StepType } from '@/lib/learning-path-types';

/** The same icons the header menu uses for each content type. */
export const STEP_ICONS: Record<StepType, LucideIcon> = {
  guide: BookOpen,
  post: FileText,
  exercise: Target,
  quiz: Trophy,
  flashcards: Layers,
  checklist: ListChecks,
  challenge: Swords,
  interview: Briefcase,
  simulator: FlaskConical,
};
