'use client';

import { useEffect, useState } from 'react';
import { Bit } from '@/components/bit';
import { Button } from '@/components/ui/button';
import { reloadForLoadError, shouldReload } from '@/lib/load-error';

export default function PageError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // A failed chunk or page download after a deploy is fixed by a full load.
  const [reloading] = useState(() => shouldReload(error));

  useEffect(() => {
    console.error(error);
    if (reloading) reloadForLoadError();
  }, [error, reloading]);

  if (reloading) return <div className="min-h-[60vh]" aria-busy="true" />;

  return (
    <div className="container mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-5 px-4 py-16 text-center">
      <Bit state="scratch" size={96} />
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">This page didn&apos;t load</h1>
      <div className="flex gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      </div>
    </div>
  );
}
