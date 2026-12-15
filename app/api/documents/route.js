import { NextResponse } from 'next/server';
import { getServerDB } from '@/lib/db';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import {
  getDischargeStorageStatus,
  listDischargeDocuments,
  saveDischargeDocument,
} from '@/lib/discharge-documents-store';
import { generateDischargeAndReceiptPDF } from '@/lib/discharge-pdf';
import {
  detectPatientContradictions,
  validateReceiptItems,
} from '@/lib/document-helpers';
import { invalidateClinicCache } from '@/lib/server-cache';

export async function GET(request) {
  try {
    const { user, errorResponse } = await requireDocumentPermission(request, 'view');
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get('patientId') || null;
    const page = Math.max(parseInt(searchParams.get('page') || '1', 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '25', 10) || 25, 1), 100);
    const withMeta = searchParams.get('withMeta') === 'true';

    const result = await listDischargeDocuments({ patientId, page, limit, withMeta });
    const role = String(user?.role || '').toLowerCase().trim();

    if (withMeta) {
      const items = role === 'accountant'
        ? result.items.filter((d) => d.document_type !== 'discharge_summary')
        : result.items;
      const storageStatus = await getDischargeStorageStatus();
      return NextResponse.json({ ...result, items, storageStatus });
    }

    const docs = role === 'accountant'
      ? result.filter((d) => d.document_type !== 'discharge_summary')
      : result;
    return NextResponse.json(docs);
  } catch (error) {
    console.error('[API:documents:GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load documents' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const documentType = ['discharge_summary', 'receipt', 'both'].includes(body.documentType)
      ? body.documentType
      : 'both';

    const action = body.documentGroupId ? 'edit' : 'create';
    const { user, errorResponse } = await requireDocumentPermission(request, action, documentType);
    if (errorResponse) return errorResponse;

    const patientId = body.patientId;
    if (!patientId) {
      return NextResponse.json({ error: 'Patient selection is required.' }, { status: 400 });
    }

    // Verify patient exists (read-only: never overwrite original patient record)
    const supabase = getServerDB();
    const { data: patientRecord, error: patientErr } = await supabase
      .from('patients')
      .select('id, name, phone, age, gender')
      .eq('id', patientId)
      .single();

    if (patientErr || !patientRecord) {
      return NextResponse.json({ error: 'Selected patient not found in database.' }, { status: 404 });
    }

    const receiptValidation = validateReceiptItems(body.receiptItems || [], body.manualTotal);
    if ((documentType === 'receipt' || documentType === 'both') && receiptValidation.hasMismatch && !body.allowMismatch) {
      return NextResponse.json(
        {
          error: 'Receipt arithmetic mismatch detected. Please resolve before saving.',
          mismatches: receiptValidation.mismatches,
        },
        { status: 400 }
      );
    }

    const patientSnapshot = {
      name: String(body.patient?.name || patientRecord.name || '').trim(),
      age: body.patient?.age ?? (patientRecord.age != null ? String(patientRecord.age) : ''),
      sex: body.patient?.sex ?? (patientRecord.gender || ''),
      fileNumber: String(body.patient?.fileNumber || '').trim(),
      phone: String(body.patient?.phone || patientRecord.phone || '').trim(),
    };

    const contradictionWarnings = detectPatientContradictions({
      name: patientSnapshot.name,
      age: patientSnapshot.age,
      sex: patientSnapshot.sex,
    });

    const aiWarnings = [
      ...contradictionWarnings,
      ...receiptValidation.mismatches.map((m) => ({
        code: 'ARITHMETIC_MISMATCH',
        severity: 'error',
        message: m.message,
      })),
    ];

    const language = ['en', 'ta', 'bilingual'].includes(body.language) ? body.language : 'en';
    const documentDate = body.documentDate || new Date().toISOString().split('T')[0];

    const clinicalData = {
      chiefComplaint: String(body.clinical?.chiefComplaint || '').trim(),
      diagnosis: Array.isArray(body.clinical?.diagnosis) ? body.clinical.diagnosis : [],
      advisedTreatmentPlan: Array.isArray(body.clinical?.advisedTreatmentPlan) ? body.clinical.advisedTreatmentPlan : [],
      treatmentDone: Array.isArray(body.clinical?.treatmentDone) ? body.clinical.treatmentDone : [],
      sectionOrder: body.sectionOrder,
    };

    const receiptData = {
      items: receiptValidation.items,
      total: receiptValidation.computedTotal,
    };

    const pdfBuffer = await generateDischargeAndReceiptPDF({
      documentType,
      language,
      documentDate,
      documentNumber: body.documentNumber || '',
      patient: patientSnapshot,
      clinical: clinicalData,
      receiptItems: receiptValidation.items,
      sectionOrder: body.sectionOrder,
    });

    const result = await saveDischargeDocument({
      patientId,
      documentType,
      language,
      documentDate,
      fileNumber: patientSnapshot.fileNumber,
      patientSnapshot,
      clinicalData,
      receiptData,
      totalAmount: receiptValidation.computedTotal,
      aiWarnings,
      parentDocumentId: body.parentDocumentId || null,
      documentGroupId: body.documentGroupId || null,
      idempotencyKey: body.idempotencyKey || null,
      user,
      pdfBuffer,
    });

    if (!result.deduplicated) {
      invalidateClinicCache();
    }

    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    console.error('[API:documents:POST] Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to save document' }, { status: 500 });
  }
}
