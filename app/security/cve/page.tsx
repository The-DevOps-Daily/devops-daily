import type { Metadata } from 'next';
import { Breadcrumb } from '@/components/breadcrumb';
import { CveClientView } from '@/components/security/cve-client-view';
import { withSecurityFeed } from '@/lib/security/links';

// Old /security/cve?id=CVE-... links: the view moves them to /security/cve/<id>.
export const metadata: Metadata = withSecurityFeed({
  title: 'CVE details',
  // The view points it at /security/cve/<id> once it knows the id.
  alternates: { canonical: '/security/cve' },
  robots: { index: false, follow: true },
});

export default function CveLookupPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <Breadcrumb
        items={[
          { label: 'Security', href: '/security' },
          { label: 'CVE', isCurrent: true },
        ]}
      />
      <CveClientView />
    </div>
  );
}
