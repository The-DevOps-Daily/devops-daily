'use client';

import { useLayoutEffect, useRef } from 'react';
import { Megaphone } from 'lucide-react';
import { onIdle } from '@/lib/idle';
import { cn } from '@/lib/utils';

const SCRIPT_ID = '_carbonads_js';
const SCRIPT_SRC =
  '//cdn.carbonads.com/carbon.js?serve=CE7DL53M&placement=bobbyilievcom&format=cover';
const HOLDER_ID = 'carbon-ads-holder';

// The one Carbon script tag of the page, kept across client navigations.
let carbonScript: HTMLScriptElement | null = null;

declare global {
  interface Window {
    _carbonads?: { refresh?: () => void };
  }
}

/**
 * Hidden parking for the Carbon script and its ad between pages. carbon.js
 * reads its settings from the script tag by id, and its viewability checks
 * look up nodes next to the ad, for as long as it tracks an ad, so these
 * must stay in the document when the ad slot unmounts.
 */
function holder(): HTMLElement {
  let el = document.getElementById(HOLDER_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = HOLDER_ID;
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}

interface CarbonAdsProps {
  className?: string;
}

export function CarbonAds({ className }: CarbonAdsProps) {
  // React renders this div empty and never touches its children: the script
  // tag and the ad that carbon.js inserts next to it are managed here.
  const slotRef = useRef<HTMLDivElement>(null);

  // A layout effect, so the cleanup parks the script before React takes the
  // slot out of the document.
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;

    const load = () => {
      if (carbonScript) {
        // Moving an already loaded script does not run it again.
        slot.appendChild(carbonScript);
        // After a client navigation: ask the loaded script for a new ad here.
        // While it is still loading, it inserts the ad here when it runs.
        window._carbonads?.refresh?.();
        holder().replaceChildren();
        return;
      }
      carbonScript = document.createElement('script');
      carbonScript.async = true;
      carbonScript.src = SCRIPT_SRC;
      carbonScript.id = SCRIPT_ID;
      slot.appendChild(carbonScript);
    };
    // Load the ad once hydration is done, so it does not delay early taps.
    const cancel = onIdle(load, { timeout: 3000, fallbackMs: 1500 });

    return () => {
      cancel();
      if (carbonScript && slot.contains(carbonScript)) holder().append(...slot.childNodes);
    };
  }, []);

  return (
    <div className={cn('relative', className)}>
      {/* Background decoration */}
      <div className="absolute inset-0 bg-linear-to-r from-blue-500/5 to-transparent rounded-xl blur-xl" />

      <div className="relative rounded-xl border border-border/50 overflow-hidden backdrop-blur-sm bg-card/50">
        {/* Header with gradient */}
        <div className="relative bg-linear-to-r from-blue-500/10 to-blue-500/5 px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-blue-500" />
              <span className="font-semibold">Sponsored</span>
            </div>
            <span className="text-xs text-muted-foreground">Carbon Ads</span>
          </div>
        </div>

        {/* Carbon Ads Container */}
        <div className="p-4">
          <div ref={slotRef} id="carbon-ads-container" className="carbon-ads-wrapper" />
        </div>
      </div>

      {/* Carbon Ads Styles */}
      <style jsx global>{`
        /* Override styles for Carbon Cover format */
        #carbon-cover {
          width: 100% !important;
          max-width: 100% !important;
        }

        #carbon-cover a {
          text-decoration: none !important;
        }

        /* Override styles for Carbon Responsive format (fallback) */
        #carbon-responsive {
          width: 100% !important;
          max-width: 100% !important;
          border: none !important;
          background: transparent !important;
          padding: 0 !important;
        }

        #carbon-responsive a {
          text-decoration: none !important;
        }

        .carbon-ads-wrapper {
          display: flex;
          justify-content: center;
          align-items: center;
          min-height: 120px;
        }

        /* Ensure ads are responsive */
        #carbonads {
          max-width: 100%;
          width: 100%;
        }

        #carbonads > span {
          display: block;
        }

        /* Style for cover format */
        #carbon-cover .carbon-wrap {
          width: 100%;
        }

        /* Style for responsive format */
        .carbon-text,
        .carbon-poweredby {
          font-size: 0.875rem;
          line-height: 1.5;
        }

        .carbon-img img {
          border-radius: 0.5rem;
        }
      `}</style>
    </div>
  );
}
