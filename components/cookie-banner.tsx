'use client';
import { useEffect, useRef, useState } from 'react';
import { Cookie, X, Check } from 'lucide-react';
import { getCookieConsent, setCookieConsent } from '@/lib/cookie-consent';

export function CookieBanner() {
  const [visible, setVisible] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const shouldShow = getCookieConsent() === null;
      if (shouldShow) {
        const timer = setTimeout(() => {
          setVisible(true);
          setIsLoaded(true);
        }, 100);
        return () => clearTimeout(timer);
      }
    }
  }, []);

  // Sticky panels near the bottom (the guide sidebar and chapter menu) read
  // --cookie-banner-h so the banner does not cover them while it is shown.
  useEffect(() => {
    const el = bannerRef.current;
    if (!visible || !el) return;
    const root = document.documentElement;
    const update = () => {
      const bottom = parseFloat(getComputedStyle(el).bottom) || 0;
      root.style.setProperty('--cookie-banner-h', `${Math.ceil(el.offsetHeight + bottom)}px`);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--cookie-banner-h');
    };
  }, [visible]);

  const acceptCookies = () => {
    setCookieConsent('accepted');
    setVisible(false);
  };

  const dismissBanner = () => {
    setCookieConsent('rejected');
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      ref={bannerRef}
      data-nosnippet
      data-cookie-banner
      className={`
        fixed bottom-4 left-4 right-4 md:right-auto md:left-4 md:max-w-sm z-50 
        bg-linear-to-br from-card/95 to-background/95 backdrop-blur-lg 
        border border-border/50 rounded-2xl shadow-2xl shadow-primary/5
        transform transition-all duration-500 ease-out
        ${isLoaded ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0'}
      `}
      style={{ willChange: 'transform, opacity' }}
    >
      {/* Gradient border accent */}
      <div className="absolute inset-0 bg-linear-to-r from-primary/20 via-purple-500/20 to-primary/20 rounded-2xl opacity-50 blur-sm" />

      <div className="relative p-4">
        {/* Header with icon and close button */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-linear-to-br from-primary/10 to-purple-500/10 rounded-lg">
              <Cookie className="h-4 w-4 text-primary" />
            </div>
            <span className="text-sm font-medium text-foreground">Cookie Notice</span>
          </div>
          <button
            onClick={dismissBanner}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all duration-200"
            aria-label="Dismiss cookie notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <p className="text-sm text-muted-foreground leading-relaxed mb-4">
          We use cookies to analyse site usage and improve DevOps Daily.{' '}
          <br className="hidden sm:block" />
          See our{' '}
          <a href="/privacy" className="underline hover:text-foreground">
            Privacy Policy
          </a>{' '}
          for details.
        </p>

        {/* Action buttons */}
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={acceptCookies}
            className="
              inline-flex items-center justify-center gap-1.5 px-4 py-2 
              bg-linear-to-r from-primary to-primary/90 
              hover:from-primary/90 hover:to-primary/80
              text-primary-foreground text-sm font-medium 
              rounded-xl transition-all duration-200 
              hover:shadow-lg hover:shadow-primary/25 hover:scale-[1.02]
              focus:outline-none focus:ring-2 focus:ring-primary/50 focus:ring-offset-2
            "
          >
            <Check className="h-3.5 w-3.5" />
            Got it
          </button>
          <button
            onClick={dismissBanner}
            className="
              px-4 py-2 text-sm font-medium text-muted-foreground 
              hover:text-foreground hover:bg-muted/50 
              rounded-xl transition-all duration-200
              focus:outline-none focus:ring-2 focus:ring-muted focus:ring-offset-2
            "
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
