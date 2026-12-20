import { NextResponse } from 'next/server';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import {
  deleteDischargeDocument,
  getDischargeDocumentById,
  getDocumentVersionHistory,
} from '@/lib/discharge-documents-store';
import { redactDocumentForRole } from '@/lib/document-rbac';
import { invalidateClinicCache } from '@/lib/server-cache';

export async function GET(request, { params }) {
  try {
    const { role, errorResponse } = await requireDocumentPermission(request, 'view');
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const doc = await getDischargeDocumentById(id);
    if (!doc) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    if (role === 'accountant' && doc.document_type === 'discharge_summary') {
      return NextResponse.json(
        { error: 'Forbidden: Accountant role cannot access clinical-only discharge summaries.' },
        { status: 403 }
      );
    }

    const versions = await getDocumentVersionHistory(doc.document_group_id);
    const safeDoc = redactDocumentForRole(doc, role);
    const safeVersions = role === 'accountant'
      ? versions
          .filter((v) => v.document_type !== 'discharge_summary')
          .map((v) => redactDocumentForRole(v, role))
      : versions;

    return NextResponse.json({ document: safeDoc, versions: safeVersions });
  } catch (error) {
    console.error('[API:documents/[id]:GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch document' }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const { user, errorResponse } = await requireDocumentPermission(request, 'delete');
    if (errorResponse) return errorResponse;

    const { id } = await params;
    await deleteDischargeDocument(id, user);
    invalidateClinicCache();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API:documents/[id]:DELETE] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete document' }, { status: 500 });
  }
}
