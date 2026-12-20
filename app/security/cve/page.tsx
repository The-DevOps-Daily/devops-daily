import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Breadcrumb } from '@/components/breadcrumb';
import { CveClientView } from '@/components/security/cve-client-view';

// Any CVE by id (?id=CVE-...), rendered in the browser from the API. CVEs
// with a write-up have their own static page; this view stays out of search.
export const metadata: Metadata = {
  title: 'CVE details',
  alternates: { canonical: '/security/cve' },
  robots: { index: false, follow: true },
};

export default function CveLookupPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <Breadcrumb
        items={[
          { label: 'Security', href: '/security' },
          { label: 'CVE', isCurrent: true },
        ]}
      />
      <Suspense fallback={null}>
        <CveClientView />
      </Suspense>
    </div>
  );
}
