import type { Metadata } from 'next';
import CveLookupPage from '../page';
import { withSecurityFeed } from '@/lib/security/links';

// Exported as security/cve/404.html. Cloudflare Pages serves the closest
// 404.html for a missing file, so every /security/cve/<id> without a static
// write-up page gets this page, which renders the CVE from the API.
export const metadata: Metadata = withSecurityFeed({
  title: 'CVE details',
  // The view points it at /security/cve/<id> once it knows the id.
  alternates: { canonical: '/security/cve' },
  robots: { index: false, follow: true },
});

export default CveLookupPage;
