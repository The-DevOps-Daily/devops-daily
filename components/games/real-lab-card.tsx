'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { HideInGameEmbed } from '@/components/hide-in-game-embed';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { freeRealLab } from '@/lib/pro/path-cta';
import { LEARN_URL } from '@/lib/pro-sync/account';

const noSubscribe = () => () => {};

export function RealLabCard() {
  // A normal page can also be framed. Wait for the browser to rule that out.
  const topLevel = useSyncExternalStore(
    noSubscribe,
    () => window.parent === window,
    () => false
  );
  if (!topLevel || !freeRealLab()) return null;

  return (
    <HideInGameEmbed>
      <Card className="mt-6 flex flex-col gap-4 p-5 shadow-none md:flex-row md:items-center">
        <div className="flex-1">
          <h2 className="mb-1 text-base font-semibold">Try it on a real machine</h2>
          <p className="text-sm text-muted-foreground">
            Run real commands on a disposable Linux box. A free account gets one 20-minute session
            after you verify your email.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm">
            <a href={`${LEARN_URL}/signup`}>Start free</a>
          </Button>
          <Button asChild size="sm" variant="link">
            <Link href="/pro">What Pro includes</Link>
          </Button>
        </div>
      </Card>
    </HideInGameEmbed>
  );
}
