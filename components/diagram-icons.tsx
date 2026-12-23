import React from 'react';

/* ------------------------------------------------------------------ */
/* Icons: a small inline SVG set, or any emoji passed through as text. */
/* ------------------------------------------------------------------ */

const ICONS: Record<string, string> = {
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  database:
    '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  queue:
    '<rect x="3" y="6" width="5" height="12" rx="1"/><rect x="9.5" y="6" width="5" height="12" rx="1"/><rect x="16" y="6" width="5" height="12" rx="1"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  server:
    '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  net: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2"/><path d="M12 7.2v3.8M12 11l-6.4 6M12 11l6.4 6"/>',
  branch:
    '<circle cx="6" cy="6" r="2.4"/><circle cx="6" cy="18" r="2.4"/><circle cx="18" cy="8" r="2.4"/><path d="M6 8.4v7.2M6 15c0-4.5 12-1.5 12-6.6"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.2 5.2l2.1 2.1M16.7 16.7l2.1 2.1M18.8 5.2l-2.1 2.1M7.3 16.7l-2.1 2.1"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l2.8 2.8L16 9"/>',
  rocket:
    '<path d="M12 3c3 2.2 4.8 6 4.8 10L14 16h-4l-2.8-3c0-4 1.8-7.8 4.8-10z"/><circle cx="12" cy="10" r="1.6"/><path d="M9.2 16.5 7 20.5M14.8 16.5 17 20.5"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  pod: '<path d="M12 3l7 4v10l-7 4-7-4V7z"/>',
  k8s: '<path d="M12 2l8.5 4v8L12 22 3.5 14V6z"/><circle cx="12" cy="12" r="3"/><path d="M12 2v6.5M20.5 6 14.6 10M20.5 14l-6-2M12 22v-6.5M3.5 14l6-2M3.5 6l6 4"/>',
  cloud: '<path d="M6.5 18a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6 1.5A3.75 3.75 0 0 1 17 18z"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};

export function PdIcon({ name, tone }: { name?: string; tone?: string }) {
  if (!name) return null;
  const cls = 'pd-ic' + (tone ? ' t-' + tone : '');
  if (Object.hasOwn(ICONS, name) && ICONS[name]) {
    // Safe: the injected markup is a trusted, hardcoded constant (ICONS[name]).
    // `name` is only used as a lookup key; unknown values fall through to the
    // React-escaped text branch below, so author input never reaches innerHTML.
    return (
      <span
        className={cls}
        dangerouslySetInnerHTML={{
          __html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
        }}
      />
    );
  }
  return <span className={cls}>{name}</span>;
}
