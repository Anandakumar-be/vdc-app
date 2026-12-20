import { NextResponse } from 'next/server';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import { generateDischargeAndReceiptPDF } from '@/lib/discharge-pdf';
import { buildDocumentFilename, validateReceiptItems } from '@/lib/document-helpers';

export async function POST(request) {
  try {
    const body = await request.json();
    const documentType = body.documentType || 'both';
    const { errorResponse } = await requireDocumentPermission(request, 'view', documentType);
    if (errorResponse) return errorResponse;

    if (documentType === 'receipt' || documentType === 'both') {
      const check = validateReceiptItems(body.receiptItems || [], body.manualTotal);
      if (check.hasMismatch && !body.allowMismatch) {
        return NextResponse.json(
          { error: 'Receipt arithmetic mismatch detected', mismatches: check.mismatches },
          { status: 400 }
        );
      }
    }

    const pdfBuffer = await generateDischargeAndReceiptPDF({
      documentType,
      language: body.language || 'en',
      documentDate: body.documentDate,
      documentNumber: body.documentNumber || 'DRAFT-PREVIEW',
      patient: body.patient || {},
      clinical: body.clinical || {},
      receiptItems: body.receiptItems || [],
      sectionOrder: body.sectionOrder,
    });

    const filename = buildDocumentFilename(documentType, {
      fileNumber: body.patient?.fileNumber,
      documentNumber: body.documentNumber,
      documentDate: body.documentDate,
    });
    const disposition = body.download ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`;

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': disposition,
        'Content-Length': String(pdfBuffer.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[API:documents/preview-pdf] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to generate PDF' }, { status: 500 });
  }
}
