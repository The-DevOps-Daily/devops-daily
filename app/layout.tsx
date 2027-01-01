import type React from 'react';
import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Header } from '@/components/header';
import { Footer } from '@/components/footer';
import { SiteThemeProvider } from '@/components/theme-provider';
import { HideInGameEmbed } from '@/components/hide-in-game-embed';
import { SIM_FOCUS_HINT } from '@/lib/games/sim-focus';
import { OrganizationSchema, WebsiteSchema } from '@/components/schema-markup';
import { CookieBanner } from '@/components/cookie-banner';
import { SkipToContent } from '@/components/skip-to-content';
import { SiteAnalytics } from '@/components/site-analytics';
import { DeferredSiteExtras } from '@/components/deferred-site-extras';
import { GoLinkPageTag } from '@/components/go-link-page-tag';
import { SponsorImpressions } from '@/components/sponsor-impressions';
import { ProSyncLoader } from '@/components/pro-sync-loader';
import { SAVE_PROMPT_HINT } from '@/lib/save-progress-prompt';
import { THEME_HINT } from '@/lib/theme-cookie';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap', // Optimize font loading
  variable: '--font-inter',
});

// Define viewport metadata separately for better type checking and organization
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
  ],
};

export const metadata: Metadata = {
  title: {
    default: 'DevOps Daily - The latest DevOps news, tutorials, and guides',
    template: '%s | DevOps Daily',
  },
  description:
    'Stay up to date with the latest DevOps practices, tools, and techniques. Dive into our comprehensive guides and tutorials to level up your skills.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://devops-daily.com'),
  alternates: {
    canonical: '/',
    types: {
      'application/rss+xml': '/feed.xml',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: '/',
    siteName: 'DevOps Daily',
    title: 'DevOps Daily - The latest DevOps news, tutorials, and guides',
    description:
      'Stay up to date with the latest DevOps practices, tools, and techniques. Dive into our comprehensive guides and tutorials to level up your skills.',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Daily',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevOps Daily - The latest DevOps news, tutorials, and guides',
    description:
      'Stay up to date with the latest DevOps practices, tools, and techniques. Dive into our comprehensive guides and tutorials to level up your skills.',
    images: ['/og-image.jpg'],
    creator: '@thedevopsdaily',
    site: '@thedevopsdaily',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  generator: 'Next.js',
  applicationName: 'DevOps Daily',
  referrer: 'origin-when-cross-origin',
  keywords: [
    'DevOps',
    'CI/CD',
    'Cloud',
    'Kubernetes',
    'Docker',
    'Tutorials',
    'Guides',
    'Infrastructure as Code',
  ],
  authors: [{ name: 'DevOps Daily Team', url: 'https://devops-daily.com/experts' }],
  category: 'Technology',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  manifest: '/site.webmanifest',
  verification: {
    // TODO: Add verification codes when ready:
    // google: 'your-google-verification-code',
    // yandex: 'your-yandex-verification-code',
    // bing: 'your-bing-verification-code',
  },
  other: {
    'facebook-domain-verification': 'j9iuktnx8kdm881pb70zvbkjept48t',
  },
};

const SIGNED_IN_HINT =
  "try{if(/(^|;\\s*)dd_s=1(;|$)/.test(document.cookie))document.documentElement.setAttribute('data-signed-in','')}catch(e){}";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link
          rel="alternate"
          type="application/rss+xml"
          title="DevOps Daily RSS Feed"
          href="/feed.xml"
        />
        <OrganizationSchema />
        <WebsiteSchema />
        {/* The light/dark choice shared with DevOps Daily Pro, before the page paints. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_HINT }} />
        {/* Marks a signed-in reader before the page paints, so the header shows
            no "Sign in" flash (components/header/account-button.tsx). */}
        <script dangerouslySetInnerHTML={{ __html: SIGNED_IN_HINT }} />
        <script dangerouslySetInnerHTML={{ __html: SAVE_PROMPT_HINT }} />
        {/* Simulator focus mode before the page paints (lib/games/sim-focus.ts). */}
        <script dangerouslySetInnerHTML={{ __html: SIM_FOCUS_HINT }} />
      </head>
      <body
        className={`${inter.className} min-h-screen flex flex-col bg-background text-foreground antialiased`}
      >
        <SiteThemeProvider>
          <SkipToContent />
          <Header />
          <main id="main-content" className="flex-1">
            {children}
          </main>
          <Footer />
          <SiteAnalytics />
          <HideInGameEmbed>
            <CookieBanner />
            <DeferredSiteExtras />
          </HideInGameEmbed>
          <GoLinkPageTag />
          <SponsorImpressions />
          <ProSyncLoader />
        </SiteThemeProvider>
      </body>
    </html>
  );
}
