'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { reloadForLoadError, shouldReload } from '@/lib/load-error';

// Replaces the root layout, so it carries its own styles: the site CSS may be
// the download that failed.
const CSS = `
:root{color-scheme:light;--bg:#fff;--fg:#09090b;--muted:#71717a;--border:#e4e4e7;--primary:#d97706}
:root.dark{color-scheme:dark;--bg:#09090b;--fg:#fafafa;--muted:#a1a1aa;--border:#27272a;--primary:#f59e0b}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--fg);font-family:ui-sans-serif,system-ui,-apple-system,sans-serif}
main{padding:2rem 1rem;text-align:center}
h1{margin:0 0 1.5rem;font-size:1.75rem;letter-spacing:-.02em}
.row{display:flex;gap:.75rem;justify-content:center}
button{height:2.5rem;padding:0 1rem;border-radius:.375rem;font-family:inherit;font-size:.875rem;font-weight:500;cursor:pointer;border:1px solid var(--border);background:var(--bg);color:var(--fg)}
button.primary{border-color:var(--primary);background:var(--primary);color:#0f0f14}
`;

const noSubscribe = () => () => {};

function prefersDark(): boolean {
  try {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') return saved === 'dark';
  } catch {}
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const [reloading] = useState(() => shouldReload(error));
  const dark = useSyncExternalStore(noSubscribe, prefersDark, () => false);

  useEffect(() => {
    console.error(error);
    if (reloading) reloadForLoadError();
  }, [error, reloading]);

  return (
    <html lang="en" className={dark ? 'dark' : undefined}>
      <head>
        <title>This page didn&apos;t load | DevOps Daily</title>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body>
        {!reloading && (
          <main>
            <h1>This page didn&apos;t load</h1>
            <div className="row">
              <button type="button" className="primary" onClick={() => retry()}>
                Try again
              </button>
              <button type="button" onClick={() => window.location.reload()}>
                Reload page
              </button>
            </div>
          </main>
        )}
      </body>
    </html>
  );
}
