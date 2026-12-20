import { NextResponse } from 'next/server';
import { getServerDB } from '@/lib/db';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import {
  getDischargeDocumentById,
  tryDownloadPdfFromStorage,
  tryUploadPdfToStorage,
} from '@/lib/discharge-documents-store';
import { generateDischargeAndReceiptPDF } from '@/lib/discharge-pdf';
import { buildDocumentFilename } from '@/lib/document-helpers';

export async function GET(request, { params }) {
  try {
    const { searchParams } = new URL(request.url);
    const isDownload = searchParams.get('download') === 'true';
    const requestedPart = searchParams.get('part');
    const action = isDownload ? 'export' : 'view';

    const { role, errorResponse } = await requireDocumentPermission(request, action);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const doc = await getDischargeDocumentById(id);
    if (!doc) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    if (
      role === 'accountant' &&
      (doc.document_type === 'discharge_summary' ||
        requestedPart === 'discharge_summary' ||
        requestedPart === 'both')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Accountant role cannot access clinical discharge summaries.' },
        { status: 403 }
      );
    }

    const validPart = ['discharge_summary', 'receipt', 'both'].includes(requestedPart)
      ? requestedPart
      : null;

    // Accountants viewing/downloading a combined document only receive the Receipt page
    const effectiveType =
      role === 'accountant'
        ? 'receipt'
        : validPart || doc.document_type || 'both';

    const canReuseStored = effectiveType === doc.document_type;
    const supabase = getServerDB();
    let pdfBuffer = canReuseStored
      ? await tryDownloadPdfFromStorage(supabase, doc.storage_path)
      : null;

    if (!pdfBuffer) {
      pdfBuffer = await generateDischargeAndReceiptPDF({
        documentType: effectiveType,
        language: doc.language,
        documentDate: doc.document_date,
        documentNumber: doc.document_number,
        patient: doc.patient_snapshot || {},
        clinical: effectiveType === 'receipt' ? {} : (doc.clinical_data || {}),
        receiptItems: effectiveType === 'discharge_summary' ? [] : (doc.receipt_data?.items || []),
        sectionOrder: effectiveType === 'receipt' ? undefined : doc.clinical_data?.sectionOrder,
      });

      if (doc.storage_path && canReuseStored) {
        await tryUploadPdfToStorage(supabase, doc.storage_path, pdfBuffer);
      }
    }

    const safeFileName = buildDocumentFilename(effectiveType, {
      fileNumber: doc.patient_snapshot?.fileNumber || doc.file_number,
      documentNumber: doc.document_number,
      documentDate: doc.document_date,
    });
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
