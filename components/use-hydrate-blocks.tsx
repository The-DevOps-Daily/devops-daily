'use client';

import type React from 'react';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { hydrateBlocks } from '@/lib/block-hydration';

/** Mounts `render(node)` into every element matching `selector`. */
export function useHydrateBlocks(
  selector: string,
  render: (node: HTMLElement) => React.ReactElement | null
) {
  useEffect(
    () =>
      hydrateBlocks(
        () => document.querySelectorAll<HTMLElement>(selector),
        (node) => createRoot(node),
        render
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
}
