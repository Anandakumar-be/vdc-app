import { NextResponse } from 'next/server';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import {
  deleteDischargeDocument,
  getDischargeDocumentById,
  getDocumentVersionHistory,
} from '@/lib/discharge-documents-store';
import { invalidateClinicCache } from '@/lib/server-cache';

export async function GET(request, { params }) {
  try {
    const { user, errorResponse } = await requireDocumentPermission(request, 'view');
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const doc = await getDischargeDocumentById(id);
    if (!doc) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    if (String(user?.role || '').toLowerCase().trim() === 'accountant' && doc.document_type === 'discharge_summary') {
      return NextResponse.json({ error: 'Forbidden: Accountant role cannot access clinical-only discharge summaries.' }, { status: 403 });
    }

    const versions = await getDocumentVersionHistory(doc.document_group_id);
    return NextResponse.json({ document: doc, versions });
  } catch (error) {
    console.error('[API:documents/[id]:GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch document' }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const { errorResponse } = await requireDocumentPermission(request, 'delete');
    if (errorResponse) return errorResponse;

    const { id } = await params;
    await deleteDischargeDocument(id);
    invalidateClinicCache();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API:documents/[id]:DELETE] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete document' }, { status: 500 });
  }
}
