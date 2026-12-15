'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import DischargeDocumentWorkspace from '@/components/DischargeDocumentWorkspace';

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
