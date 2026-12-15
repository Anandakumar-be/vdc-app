'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';

const DischargeDocumentWorkspace = dynamic(
  () => import('@/components/DischargeDocumentWorkspace'),
  {
    loading: () => (
      <div className="glass-card-flat" style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
        Loading Discharge &amp; Receipt Generator...
      </div>
    ),
  }
);

function DocumentsPageInner() {
  const searchParams = useSearchParams();
  const patientId = searchParams.get('patientId') || '';
  const docId = searchParams.get('docId') || '';
  return <DischargeDocumentWorkspace initialPatientId={patientId} initialDocId={docId} />;
}

export default function DocumentsPage() {
  return (
    <Suspense fallback={<div style={{ padding: '40px', textAlign: 'center' }}>Loading Discharge &amp; Receipt Generator...</div>}>
      <DocumentsPageInner />
    </Suspense>
  );
}
