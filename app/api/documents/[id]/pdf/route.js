import { NextResponse } from 'next/server';
import { getServerDB } from '@/lib/db';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import {
  getDischargeDocumentById,
  tryDownloadPdfFromStorage,
  tryUploadPdfToStorage,
} from '@/lib/discharge-documents-store';
import { generateDischargeAndReceiptPDF } from '@/lib/discharge-pdf';

export async function GET(request, { params }) {
  try {
    const { searchParams } = new URL(request.url);
    const isDownload = searchParams.get('download') === 'true';
    const action = isDownload ? 'export' : 'view';

    const { user, errorResponse } = await requireDocumentPermission(request, action);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const doc = await getDischargeDocumentById(id);
    if (!doc) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    if (String(user?.role || '').toLowerCase().trim() === 'accountant' && doc.document_type === 'discharge_summary') {
      return NextResponse.json({ error: 'Forbidden: Accountant role cannot access clinical-only discharge summaries.' }, { status: 403 });
    }

    const supabase = getServerDB();
    let pdfBuffer = await tryDownloadPdfFromStorage(supabase, doc.storage_path);

    if (!pdfBuffer) {
      pdfBuffer = await generateDischargeAndReceiptPDF({
        documentType: doc.document_type,
        language: doc.language,
        documentDate: doc.document_date,
        documentNumber: doc.document_number,
        patient: doc.patient_snapshot || {},
        clinical: doc.clinical_data || {},
        receiptItems: doc.receipt_data?.items || [],
        sectionOrder: doc.clinical_data?.sectionOrder,
      });

      if (doc.storage_path) {
        await tryUploadPdfToStorage(supabase, doc.storage_path, pdfBuffer);
      }
    }

    const safeFileName = `${doc.document_number || doc.id}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '_');
    const disposition = isDownload
      ? `attachment; filename="${safeFileName}"`
      : `inline; filename="${safeFileName}"`;

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': disposition,
        'Content-Length': String(pdfBuffer.length),
        'Cache-Control': 'private, max-age=300',
      },
    });
  } catch (error) {
    console.error('[API:documents/[id]/pdf] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to serve document PDF' }, { status: 500 });
  }
}
