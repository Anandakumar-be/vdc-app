import { NextResponse } from 'next/server';
import { getServerDB } from '@/lib/db';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import {
  getDischargeDocumentById,
  getDischargeStorageStatus,
  getDocumentVersionHistory,
  listDischargeDocuments,
  saveDischargeDocument,
} from '@/lib/discharge-documents-store';
import { generateDischargeAndReceiptPDF } from '@/lib/discharge-pdf';
import {
  DEFAULT_SECTION_ORDER,
  detectPatientContradictions,
  validateReceiptItems,
} from '@/lib/document-helpers';
import { normalizeClinicalList, redactDocumentForRole } from '@/lib/document-rbac';
import { invalidateClinicCache } from '@/lib/server-cache';

function listsEqual(a, b) {
  const na = normalizeClinicalList(a);
  const nb = normalizeClinicalList(b);
  return JSON.stringify(na) === JSON.stringify(nb);
}

export async function GET(request) {
  try {
    const { role, errorResponse } = await requireDocumentPermission(request, 'view');
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get('patientId') || null;
    const page = Math.max(parseInt(searchParams.get('page') || '1', 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '25', 10) || 25, 1), 100);
    const withMeta = searchParams.get('withMeta') === 'true';

    const result = await listDischargeDocuments({ patientId, page, limit, withMeta });

    if (withMeta) {
      const items = role === 'accountant'
        ? result.items
            .filter((d) => d.document_type !== 'discharge_summary')
            .map((d) => redactDocumentForRole(d, role))
        : result.items;
      const storageStatus = await getDischargeStorageStatus();
      return NextResponse.json({ ...result, items, storageStatus });
    }

    const docs = role === 'accountant'
      ? result
          .filter((d) => d.document_type !== 'discharge_summary')
          .map((d) => redactDocumentForRole(d, role))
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
    const { user, role, perms, errorResponse } = await requireDocumentPermission(request, action, documentType);
    if (errorResponse) return errorResponse;

    // Load parent/existing version if editing or branching from an existing document
    let parentDoc = null;
    if (body.parentDocumentId) {
      parentDoc = await getDischargeDocumentById(body.parentDocumentId);
    } else if (body.documentGroupId) {
      const versions = await getDocumentVersionHistory(body.documentGroupId);
      parentDoc = versions[0] || null;
    }

    // Reject explicit clinical approval attempts by non-doctors/non-admins
    // (Allow existing doctor approval metadata to be passed through untouched when Receptionist updates receipt/patient info)
    const parentWasApproved = parentDoc?.clinical_data?.approval?.status === 'approved';
    const wantsApproval = Boolean(
      body.approveClinical === true ||
        (!parentWasApproved && body.clinical?.approval?.status === 'approved')
    );
    if (wantsApproval && !perms.canApproveClinical) {
      return NextResponse.json(
        { error: 'Forbidden: Only an authorized Doctor or Admin can approve clinical discharge summaries.' },
        { status: 403 }
      );
    }

    const incomingDiagnosis = normalizeClinicalList(body.clinical?.diagnosis);
    const incomingPlan = normalizeClinicalList(body.clinical?.advisedTreatmentPlan);
    const incomingDone = normalizeClinicalList(body.clinical?.treatmentDone);
    const incomingComplaint = String(body.clinical?.chiefComplaint || '').trim();
    const incomingOrder = Array.isArray(body.sectionOrder) && body.sectionOrder.length === 4
      ? body.sectionOrder
      : DEFAULT_SECTION_ORDER;

    // Enforce clinical safety for non-doctor/non-admin roles (e.g. Receptionist)
    if (!perms.canEditClinical && documentType !== 'receipt') {
      if (!parentDoc) {
        if (incomingDiagnosis.length > 0 || incomingPlan.length > 0) {
          return NextResponse.json(
            { error: 'Forbidden: Only an authorized Doctor or Admin can enter or alter clinical diagnoses and treatment plans.' },
            { status: 403 }
          );
        }
        if (JSON.stringify(incomingOrder) !== JSON.stringify(DEFAULT_SECTION_ORDER)) {
          return NextResponse.json(
            { error: 'Forbidden: Only an authorized Doctor or Admin can customize clinical section order.' },
            { status: 403 }
          );
        }
      } else {
        const parentDiagnosis = normalizeClinicalList(parentDoc.clinical_data?.diagnosis);
        const parentPlan = normalizeClinicalList(parentDoc.clinical_data?.advisedTreatmentPlan);
        const parentDone = normalizeClinicalList(parentDoc.clinical_data?.treatmentDone);
        const parentComplaint = String(parentDoc.clinical_data?.chiefComplaint || '').trim();
        const parentOrder = Array.isArray(parentDoc.clinical_data?.sectionOrder) && parentDoc.clinical_data.sectionOrder.length === 4
          ? parentDoc.clinical_data.sectionOrder
          : DEFAULT_SECTION_ORDER;

        const diagnosisChanged = !listsEqual(incomingDiagnosis, parentDiagnosis);
        const planChanged = !listsEqual(incomingPlan, parentPlan);
        const doneChanged = !listsEqual(incomingDone, parentDone);
        const complaintChanged = incomingComplaint !== parentComplaint;
        const orderChanged = JSON.stringify(incomingOrder) !== JSON.stringify(parentOrder);
        const isDoctorApproved = parentDoc.clinical_data?.approval?.status === 'approved';

        if (diagnosisChanged || planChanged || orderChanged || (isDoctorApproved && (doneChanged || complaintChanged))) {
          return NextResponse.json(
            { error: 'Forbidden: Receptionist cannot alter doctor-authorized clinical diagnoses, treatment plans, or approved clinical summaries.' },
            { status: 403 }
          );
        }
      }
    }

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

    let approval = null;
    if (documentType !== 'receipt') {
      const parentApproval = parentDoc?.clinical_data?.approval || null;
      if (perms.canApproveClinical && wantsApproval) {
        approval = {
          status: 'approved',
          approvedById: user?.id ? String(user.id) : null,
          approvedByName: user?.name || user?.username || 'Doctor',
          approvedByRole: role,
          approvedAt: new Date().toISOString(),
        };
      } else if (
        parentApproval?.status === 'approved' &&
        parentDoc &&
        incomingComplaint === String(parentDoc.clinical_data?.chiefComplaint || '').trim() &&
        listsEqual(incomingDiagnosis, parentDoc.clinical_data?.diagnosis) &&
        listsEqual(incomingPlan, parentDoc.clinical_data?.advisedTreatmentPlan) &&
        listsEqual(incomingDone, parentDoc.clinical_data?.treatmentDone)
      ) {
        // Preserve original doctor authorization when clinical text is unchanged (e.g. receipt update)
        approval = parentApproval;
      } else {
        approval = {
          status: 'pending_approval',
          approvedById: null,
          approvedByName: null,
          approvedByRole: null,
          approvedAt: null,
        };
      }
    }

    const clinicalData =
      documentType === 'receipt'
        ? {}
        : !perms.canEditClinical && parentDoc
        ? {
            chiefComplaint: parentDoc.clinical_data?.chiefComplaint || incomingComplaint,
            diagnosis: normalizeClinicalList(parentDoc.clinical_data?.diagnosis),
            advisedTreatmentPlan: normalizeClinicalList(parentDoc.clinical_data?.advisedTreatmentPlan),
            treatmentDone: normalizeClinicalList(parentDoc.clinical_data?.treatmentDone),
            sectionOrder: parentDoc.clinical_data?.sectionOrder || incomingOrder,
            approval: approval || parentDoc.clinical_data?.approval || { status: 'pending_approval' },
          }
        : {
            chiefComplaint: incomingComplaint,
            diagnosis: incomingDiagnosis,
            advisedTreatmentPlan: incomingPlan,
            treatmentDone: incomingDone,
            sectionOrder: perms.canCustomizeSectionOrder ? incomingOrder : DEFAULT_SECTION_ORDER,
            approval,
          };

    const paymentDetails =
      body.paymentDetails && (body.paymentDetails.status || body.paymentDetails.method || body.paymentDetails.reference)
        ? {
            status: String(body.paymentDetails.status || '').trim(),
            method: String(body.paymentDetails.method || '').trim(),
            reference: String(body.paymentDetails.reference || '').trim(),
          }
        : undefined;

    const receiptData = {
      items: receiptValidation.items,
      total: receiptValidation.computedTotal,
      ...(paymentDetails ? { paymentDetails } : {}),
    };

    const pdfBuffer = await generateDischargeAndReceiptPDF({
      documentType,
      language,
      documentDate,
      documentNumber: body.documentNumber || '',
      patient: patientSnapshot,
      clinical: clinicalData,
      receiptItems: receiptValidation.items,
      sectionOrder: clinicalData.sectionOrder,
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
