'use client';

import { useEffect, useRef } from 'react';

/**
 * Cloudflare Turnstile for the newsletter forms. smtpfast verifies the token
 * server side, with the secret kept in the form's settings there.
 *
 * Rendered explicitly because the forms mount at different times (the popup
 * long after page load), and invisible unless Cloudflare wants an interaction.
 * Turnstile puts the token in a hidden `cf-turnstile-response` input inside
 * the container, so FormData picks it up when the widget sits in the form.
 */
const SITE_KEY = '0x4AAAAAAFA8dfBUBhJb93Zm';
const SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__ddTurnstileReady';
export const TURNSTILE_FIELD = 'cf-turnstile-response';

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
  getResponse: (widgetId: string) => string | undefined;
  execute: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    __ddTurnstileReady?: () => void;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      window.__ddTurnstileReady = () => (window.turnstile ? resolve(window.turnstile) : reject());
      const script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.async = true;
      script.onerror = () => {
        loading = null;
        reject(new Error('Turnstile failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return loading;
}

const CONTAINER_ATTR = 'data-newsletter-turnstile';
const WIDGET_ATTR = 'data-turnstile-widget-id';
// The check runs on submit, for the form the visitor last used.
let activeWidget: string | undefined;
let interactive = false;

export function TurnstileWidget({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let widgetId: string | undefined;
    let cancelled = false;
    let started = false;
    const form = el.closest('form');
    const markActive = () => {
      const id = ref.current?.getAttribute(WIDGET_ATTR);
      if (id) activeWidget = id;
    };
    // The challenge script is heavy on a phone's main thread, so it loads only
    // when the form comes near the screen or gets focus.
    const start = () => {
      if (started) return;
      started = true;
      observer?.disconnect();
      form?.removeEventListener('focusin', start);
      loadTurnstile()
        .then((turnstile) => {
          if (cancelled || !ref.current) return;
          // "flexible" is at least 300 px wide, wider than narrow cards such
          // as the sponsor sidebar, so those get the compact widget instead.
          const width = ref.current.clientWidth;
          widgetId = turnstile.render(ref.current, {
            sitekey: SITE_KEY,
            // smtpfast accepts a form token only for this action (and the page's hostname).
            action: 'smtpfast-form',
            appearance: 'interaction-only',
            execution: 'execute',
            'before-interactive-callback': () => (interactive = true),
            'after-interactive-callback': () => (interactive = false),
            theme: 'auto',
            size: width > 0 && width < 300 ? 'compact' : 'flexible',
            'refresh-expired': 'auto',
          });
          if (widgetId) ref.current.setAttribute(WIDGET_ATTR, widgetId);
          if (form?.contains(document.activeElement)) markActive();
        })
        .catch(() => {
          // Without the widget the submit carries no token. smtpfast then says
          // to complete the challenge, which is better than a silent failure.
        });
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              if (entries.some((e) => e.isIntersecting)) start();
            },
            { rootMargin: '600px 0px' }
          );
    if (observer) observer.observe(el);
    else start();
    form?.addEventListener('focusin', start);
    form?.addEventListener('focusin', markActive);
    return () => {
      cancelled = true;
      observer?.disconnect();
      form?.removeEventListener('focusin', start);
      form?.removeEventListener('focusin', markActive);
      if (widgetId === activeWidget) activeWidget = undefined;
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, []);

  return <div ref={ref} className={className} {...{ [CONTAINER_ATTR]: '' }} />;
}

function widgetIds(): string[] {
  return Array.from(document.querySelectorAll(`[${WIDGET_ATTR}]`))
    .map((el) => el.getAttribute(WIDGET_ATTR))
    .filter((id): id is string => !!id);
}

/**
 * Runs the check for the form being submitted and waits briefly for a token.
 * Cloudflare shows the widget only if it wants an interaction.
 */
export async function waitForTurnstileToken(timeoutMs: number): Promise<string | null> {
  const ids = widgetIds();
  const target = activeWidget && ids.includes(activeWidget) ? activeWidget : ids[0];
  try {
    if (target && !window.turnstile?.getResponse(target)) window.turnstile?.execute(target);
  } catch {
    // Already removed with its form.
  }
  const deadline = Date.now() + timeoutMs;
  // While Cloudflare shows an interactive check, give the visitor up to a minute.
  const interactiveDeadline = Date.now() + 60_000;
  while (Date.now() < deadline || (interactive && Date.now() < interactiveDeadline)) {
    for (const id of widgetIds()) {
      const token = window.turnstile?.getResponse(id);
      if (token) return token;
    }
    // No newsletter widget on the page at all: nothing to wait for.
    if (!document.querySelector(`[${CONTAINER_ATTR}]`)) return null;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/** Tokens are single use, so every widget starts over after a submit. */
export function resetTurnstileWidgets(): void {
  for (const id of widgetIds()) {
    try {
      window.turnstile?.reset(id);
    } catch {
      // Already removed with its form.
    }
  }
}
