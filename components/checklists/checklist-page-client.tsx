'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Tag } from 'lucide-react';
import Confetti from 'react-confetti';
import { Checklist } from '@/lib/checklist-utils';
import { ChecklistItemComponent } from '@/components/checklists/checklist-item';
import { ChecklistProgressBar } from '@/components/checklists/checklist-progress';
import { ChecklistActions } from '@/components/checklists/checklist-actions';
import { ChecklistProgress, calculateProgress, checklistProgressKey } from '@/lib/checklist-utils';
import { useLocalStorage } from '@/hooks/use-local-storage';
import {
  checklistDifficultyColors as difficultyColors,
  checklistCategoryColors as categoryColors,
} from '@/lib/badge-colors';

interface ChecklistPageClientProps {
  checklist: Checklist;
}

export function ChecklistPageClient({ checklist }: ChecklistPageClientProps) {
  // Saved in this browser; Pro sync keeps it in step with other devices.
  const [stored, setProgress] = useLocalStorage<ChecklistProgress>(
    checklistProgressKey(checklist.id),
    {}
  );
  const progress: ChecklistProgress =
    stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  const [showConfetti, setShowConfetti] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleToggle = (itemId: string) => {
    const newProgress = { ...progress, [itemId]: !progress[itemId] };
    setProgress(newProgress);

    const progressPercentage = calculateProgress(checklist.items, newProgress);
    if (progressPercentage === 100) {
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 5000);
    }
  };

  const handleReset = () => {
    setProgress({});
  };

  const progressPercentage = calculateProgress(checklist.items, progress);
  const completedCount = checklist.items.filter(item => progress[item.id]).length;

  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl print:py-0">
      {showConfetti && mounted && (
        <Confetti
          width={typeof window !== 'undefined' ? window.innerWidth : 0}
          height={typeof window !== 'undefined' ? window.innerHeight : 0}
          recycle={false}
          numberOfPieces={500}
          className="print:hidden"
        />
      )}

      <Link
        href="/checklists"
        className="inline-flex items-center gap-2 text-blue-600 dark:text-blue-400 hover:underline mb-6 print:hidden"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to all checklists
      </Link>

      {/* Title + description + estimated-time stats live in <PageHero>; we keep
          only the richer category/difficulty/tag badges here so the page does
          not render the same heading twice (Bing's SEO scanner flagged this
          duplication as multiple H1s). */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-sm px-3 py-1 rounded-full font-semibold print:bg-gray-100 print:text-gray-900 ${
            categoryColors[checklist.category as keyof typeof categoryColors] || 'bg-gray-100 text-gray-700'
          }`}>
            {checklist.category}
          </span>
          <span className={`text-sm px-3 py-1 rounded-full font-semibold print:bg-gray-100 print:text-gray-900 ${
            difficultyColors[checklist.difficulty]
          }`}>
            {checklist.difficulty.charAt(0).toUpperCase() + checklist.difficulty.slice(1)}
          </span>
        </div>

        {checklist.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-4">
            <Tag className="w-4 h-4 text-gray-400" />
            {checklist.tags.map(tag => (
              <span
                key={tag}
                className="text-xs px-2 py-1 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="mb-8 p-6 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg">
        <ChecklistProgressBar
          progress={progressPercentage}
          totalItems={checklist.items.length}
          completedItems={completedCount}
        />
      </div>

      <div className="mb-8 print:hidden">
        <ChecklistActions
          checklist={checklist}
          progress={progress}
          onReset={handleReset}
        />
      </div>

      <div className="space-y-2 mb-8">
        {checklist.items.map(item => (
          <ChecklistItemComponent
            key={item.id}
            item={item}
            checked={progress[item.id] || false}
            onToggle={handleToggle}
          />
        ))}
      </div>

      {checklist.resources && checklist.resources.length > 0 && (
        <div className="mt-12 p-6 bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-lg">
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">
            Additional Resources
          </h2>
          <ul className="space-y-2">
            {checklist.resources.map((resource, index) => (
              <li key={index}>
                <a
                  href={resource.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {resource.title} →
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
