import { v4 as uuidv4 } from 'uuid';
import { getServerDB } from './db.js';

const DOC_MARKER_PREFIX = '[VDC_DOC:';
const DEDICATED_BUCKET = 'discharge-documents';
let cachedTableAvailable = null;
let cachedTableCheckedAt = 0;

function isMissingTableError(error) {
  if (!error) return false;
  const msg = String(error.message || '');
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  );
}

async function isDedicatedTableAvailable(supabase) {
  const now = Date.now();
  // Once dedicated table is confirmed available, never fall back to prescriptions;
  // if unavailable, re-check every 30s in case migration was just executed.
  if (cachedTableAvailable === true) {
    return true;
  }
  if (cachedTableAvailable === false && now - cachedTableCheckedAt < 30000) {
    return false;
  }

  try {
    const { error } = await supabase.from('discharge_documents').select('id').limit(1);
    if (!error) {
      cachedTableAvailable = true;
    } else if (isMissingTableError(error)) {
      cachedTableAvailable = false;
    } else {
      // Table exists but RLS/permission restricted; do NOT silently fall back to prescriptions
      cachedTableAvailable = true;
    }
  } catch {
    cachedTableAvailable = false;
  }
  cachedTableCheckedAt = now;
  return cachedTableAvailable;
}

export async function getDischargeStorageStatus() {
  const supabase = getServerDB();
  const dedicatedTable = await isDedicatedTableAvailable(supabase);
  let dedicatedBucketWritable = false;
  try {
    const { error } = await supabase.storage.from(DEDICATED_BUCKET).list('', { limit: 1 });
    dedicatedBucketWritable = !error;
  } catch {
    dedicatedBucketWritable = false;
  }
  return {
    mode: dedicatedTable ? 'dedicated' : 'prescriptions_fallback',
    dedicatedTable,
    dedicatedBucket: DEDICATED_BUCKET,
    dedicatedBucketWritable,
  };
}

export function isDischargeDocPrescriptionRow(row) {
  return typeof row?.diagnosis === 'string' && row.diagnosis.startsWith(DOC_MARKER_PREFIX);
}

function mapLegacyRowToDocument(row) {
  if (!row) return null;
  let payload = {};
  try {
    payload = typeof row.medications === 'string' ? JSON.parse(row.medications) : (row.medications || {});
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    document_group_id: payload.document_group_id || row.id,
    version: payload.version || 1,
    parent_document_id: payload.parent_document_id || null,
    patient_id: row.patient_id,
    document_type: payload.document_type || 'both',
    document_number: payload.document_number || `VDC-${String(row.id).slice(-6).toUpperCase()}`,
    file_number: payload.file_number || '',
    language: payload.language || 'en',
    document_date: payload.document_date || row.date || '',
    patient_snapshot: payload.patient_snapshot || {},
    clinical_data: payload.clinical_data || {},
    receipt_data: payload.receipt_data || { items: [], total: Number(row.total_amount) || 0 },
    total_amount: Number(row.total_amount) || 0,
    ai_warnings: payload.ai_warnings || [],
    idempotency_key: row.notes || payload.idempotency_key || null,
    pdf_url: row.pdf_url || `/api/documents/${row.id}/pdf`,
    storage_path: payload.storage_path || null,
    created_by_id: payload.created_by_id || null,
    created_by_name: payload.created_by_name || 'Staff',
    created_by_role: payload.created_by_role || 'staff',
    created_at: row.created_at,
    updated_at: payload.updated_at || row.created_at,
  };
}

export async function tryUploadPdfToStorage(supabase, storagePath, pdfBuffer, useDedicatedOnly = false) {
  if (!pdfBuffer || !storagePath) return null;
  const buckets = useDedicatedOnly ? [DEDICATED_BUCKET] : [DEDICATED_BUCKET, 'ebills'];
  for (const bucket of buckets) {
    try {
      const { data, error } = await supabase.storage
        .from(bucket)
        .upload(storagePath, pdfBuffer, {
          contentType: 'application/pdf',
          upsert: true,
        });
      if (!error && data) {
        return { bucket, path: data.path };
      }
    } catch {
      // Storage bucket may require service-role / authenticated policy; PDF can be regenerated deterministically from DB snapshot.
    }
  }
  return null;
}

export async function tryDownloadPdfFromStorage(supabase, storagePath, useDedicatedOnly = false) {
  if (!storagePath) return null;
  const buckets = useDedicatedOnly ? [DEDICATED_BUCKET] : [DEDICATED_BUCKET, 'ebills'];
  for (const bucket of buckets) {
    try {
      const { data, error } = await supabase.storage.from(bucket).download(storagePath);
      if (!error && data) {
        const ab = await data.arrayBuffer();
        return Buffer.from(ab);
      }
    } catch {
      // ignore and fall back to deterministic regeneration
    }
  }
  return null;
}

export async function listDischargeDocuments({ patientId = null, page = 1, limit = 25, withMeta = false } = {}) {
  const supabase = getServerDB();
  const useDedicated = await isDedicatedTableAvailable(supabase);
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const from = (safePage - 1) * safeLimit;
  const to = from + safeLimit - 1;

  if (useDedicated) {
    let query = supabase
      .from('discharge_documents')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);
    if (patientId) query = query.eq('patient_id', patientId);
    const { data, count, error } = await query;
    if (error) throw error;
    const items = data || [];
    if (withMeta) {
      return {
        items,
        total: count ?? items.length,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil((count ?? items.length) / safeLimit)),
      };
    }
    return items;
  }

  let query = supabase
    .from('prescriptions')
    .select('*', { count: 'exact' })
    .like('diagnosis', `${DOC_MARKER_PREFIX}%`)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (patientId) query = query.eq('patient_id', patientId);

  const { data, count, error } = await query;
  if (error) throw error;
  const items = (data || []).map(mapLegacyRowToDocument).filter(Boolean);
  if (withMeta) {
    return {
      items,
      total: count ?? items.length,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil((count ?? items.length) / safeLimit)),
    };
  }
  return items;
}

export async function getDischargeDocumentById(id) {
  const supabase = getServerDB();
  const useDedicated = await isDedicatedTableAvailable(supabase);

  if (useDedicated) {
    const { data, error } = await supabase
      .from('discharge_documents')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!error && data) return data;
    // Read-only continuity check for historical pre-migration documents
    const { data: legacy } = await supabase
      .from('prescriptions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (legacy && isDischargeDocPrescriptionRow(legacy)) {
      return mapLegacyRowToDocument(legacy);
    }
    return null;
  }

  const { data, error } = await supabase
    .from('prescriptions')
    .select('*')
    .eq('id', id)
    .single();
  if (error || !data || !isDischargeDocPrescriptionRow(data)) return null;
  return mapLegacyRowToDocument(data);
}

export async function getDocumentVersionHistory(documentGroupId) {
  if (!documentGroupId) return [];
  const supabase = getServerDB();
  const useDedicated = await isDedicatedTableAvailable(supabase);

  if (useDedicated) {
    const { data, error } = await supabase
      .from('discharge_documents')
      .select('*')
      .eq('document_group_id', documentGroupId)
      .order('version', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  const { data, error } = await supabase
    .from('prescriptions')
    .select('*')
    .like('diagnosis', `${DOC_MARKER_PREFIX}${documentGroupId}:%`)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || [])
    .map(mapLegacyRowToDocument)
    .filter(Boolean)
    .sort((a, b) => (b.version || 1) - (a.version || 1));
}

export async function findByIdempotencyKey(idempotencyKey) {
  if (!idempotencyKey) return null;
  const supabase = getServerDB();
  const useDedicated = await isDedicatedTableAvailable(supabase);

  if (useDedicated) {
    const { data } = await supabase
      .from('discharge_documents')
      .select('*')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    return data || null;
  }

  const { data } = await supabase
    .from('prescriptions')
    .select('*')
    .like('diagnosis', `${DOC_MARKER_PREFIX}%`)
    .eq('notes', idempotencyKey)
    .limit(1);

  return data && data[0] ? mapLegacyRowToDocument(data[0]) : null;
}

export async function saveDischargeDocument({
  patientId,
  documentType,
  language,
  documentDate,
  fileNumber,
  patientSnapshot,
  clinicalData,
  receiptData,
  totalAmount,
  aiWarnings,
  parentDocumentId = null,
  documentGroupId = null,
  idempotencyKey = null,
  user,
  pdfBuffer = null,
}) {
  const supabase = getServerDB();

  if (idempotencyKey) {
    const existing = await findByIdempotencyKey(idempotencyKey);
    if (existing) {
      return { document: existing, deduplicated: true };
    }
  }

  const useDedicated = await isDedicatedTableAvailable(supabase);
  const docId = `vdc-doc-${uuidv4()}`;
  const groupId = documentGroupId || `grp-${uuidv4().slice(0, 12)}`;

  let version = 1;
  if (documentGroupId) {
    const existingVersions = await getDocumentVersionHistory(documentGroupId);
    if (existingVersions.length > 0) {
      version = Math.max(...existingVersions.map((v) => Number(v.version) || 1)) + 1;
    }
  }

  const dateTag = (documentDate || new Date().toISOString().split('T')[0]).replace(/-/g, '');
  const shortCode = docId.slice(-6).toUpperCase();
  const docNumber = `${documentType === 'receipt' ? 'REC' : documentType === 'discharge_summary' ? 'DS' : 'VDC'}-${dateTag}-${shortCode}-V${version}`;
  const storagePath = `patients/${patientId}/${docId}.pdf`;
  const pdfUrl = `/api/documents/${docId}/pdf`;

  const uploadResult = await tryUploadPdfToStorage(supabase, storagePath, pdfBuffer, useDedicated);
  const effectiveStoragePath = uploadResult ? uploadResult.path : null;

  const creatorId = user?.id ? String(user.id) : null;
  const creatorName = user?.name || user?.username || 'Clinic Staff';
  const creatorRole = user?.role || 'staff';
  const nowIso = new Date().toISOString();

  if (useDedicated) {
    const record = {
      id: docId,
      document_group_id: groupId,
      version,
      parent_document_id: parentDocumentId,
      patient_id: patientId,
      document_type: documentType,
      document_number: docNumber,
      file_number: fileNumber || '',
      language: language || 'en',
      document_date: documentDate,
      patient_snapshot: patientSnapshot || {},
      clinical_data: clinicalData || {},
      receipt_data: receiptData || {},
      total_amount: Number(totalAmount) || 0,
      ai_warnings: aiWarnings || [],
      idempotency_key: idempotencyKey || null,
      pdf_url: pdfUrl,
      storage_path: effectiveStoragePath,
      created_by_id: creatorId,
      created_by_name: creatorName,
      created_by_role: creatorRole,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const { data, error } = await supabase
      .from('discharge_documents')
      .insert([record])
      .select()
      .single();
    if (error) throw error;

    await logDocumentActivity(supabase, {
      patientId,
      patientName: patientSnapshot?.name || 'Patient',
      documentType,
      docNumber,
      version,
      totalAmount,
      creatorId,
      creatorName,
      approvalStatus: clinicalData?.approval?.status,
      actionType: parentDocumentId || documentGroupId ? 'edit' : 'create',
    });

    return { document: data, deduplicated: false };
  }

  const snapshotPayload = {
    document_group_id: groupId,
    version,
    parent_document_id: parentDocumentId,
    document_type: documentType,
    document_number: docNumber,
    file_number: fileNumber || '',
    language: language || 'en',
    document_date: documentDate,
    patient_snapshot: patientSnapshot || {},
    clinical_data: clinicalData || {},
    receipt_data: receiptData || {},
    ai_warnings: aiWarnings || [],
    idempotency_key: idempotencyKey || null,
    storage_path: effectiveStoragePath,
    created_by_id: creatorId,
    created_by_name: creatorName,
    created_by_role: creatorRole,
    updated_at: nowIso,
  };

  const legacyRecord = {
    id: docId,
    patient_id: patientId,
    medications: JSON.stringify(snapshotPayload),
    diagnosis: `${DOC_MARKER_PREFIX}${groupId}:v${version}]`,
    notes: idempotencyKey || '',
    pdf_url: pdfUrl,
    total_amount: Number(totalAmount) || 0,
    surgeon_fee: 0,
    date: documentDate,
  };

  const { data, error } = await supabase
    .from('prescriptions')
    .insert([legacyRecord])
    .select()
    .single();
  if (error) throw error;

  await logDocumentActivity(supabase, {
    patientId,
    patientName: patientSnapshot?.name || 'Patient',
    documentType,
    docNumber,
    version,
    totalAmount,
    creatorId,
    creatorName,
    approvalStatus: clinicalData?.approval?.status,
    actionType: parentDocumentId || documentGroupId ? 'edit' : 'create',
  });

  return { document: mapLegacyRowToDocument(data), deduplicated: false };
}

export async function deleteDischargeDocument(id, user = null) {
  const supabase = getServerDB();
  const useDedicated = await isDedicatedTableAvailable(supabase);

  const existing = await getDischargeDocumentById(id);
  if (existing?.storage_path) {
    try {
      await supabase.storage.from(DEDICATED_BUCKET).remove([existing.storage_path]);
    } catch {
      // ignore storage cleanup errors
    }
  }

  if (useDedicated) {
    const { error } = await supabase.from('discharge_documents').delete().eq('id', id);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from('prescriptions')
      .delete()
      .eq('id', id)
      .like('diagnosis', `${DOC_MARKER_PREFIX}%`);
    if (error) throw error;
  }

  if (existing) {
    await logDocumentActivity(supabase, {
      patientId: existing.patient_id,
      patientName: existing.patient_snapshot?.name || 'Patient',
      documentType: existing.document_type,
      docNumber: existing.document_number,
      version: existing.version || 1,
      totalAmount: existing.total_amount || 0,
      creatorId: user?.id ? String(user.id) : null,
      creatorName: user?.name || user?.username || 'Administrator',
      actionType: 'delete',
    });
  }
  return true;
}

async function logDocumentActivity(supabase, {
  patientId,
  patientName,
  documentType,
  docNumber,
  version,
  totalAmount,
  creatorId = null,
  creatorName,
  approvalStatus = null,
  actionType = 'create',
}) {
  try {
    const label =
      documentType === 'discharge_summary'
        ? 'Discharge Summary'
        : documentType === 'receipt'
        ? 'Receipt'
        : 'Discharge Summary & Receipt';

    const verb =
      actionType === 'delete'
        ? 'deleted'
        : approvalStatus === 'approved'
        ? 'approved & saved'
        : actionType === 'edit'
        ? 'updated'
        : 'generated';

    const text = `${label} ${verb} (${docNumber}, v${version}) for ${patientName}`;
    const subtext = `By ${creatorName}${totalAmount ? ` • Total ₹${Number(totalAmount).toLocaleString('en-IN')}` : ''}`;

    // Omit id so sequence/identity-based activity_log tables do not reject string IDs
    const { error: actErr } = await supabase.from('activity_log').insert([
      {
        text,
        subtext,
        color: actionType === 'delete' ? 'red' : approvalStatus === 'approved' ? 'green' : 'blue',
        patient_id: patientId,
      },
    ]);
    if (actErr) {
      // Fallback with explicit string ID if table requires TEXT primary key
      await supabase.from('activity_log').insert([
        {
          id: `act-${uuidv4().slice(0, 8)}`,
          text,
          subtext,
          color: actionType === 'delete' ? 'red' : approvalStatus === 'approved' ? 'green' : 'blue',
          patient_id: patientId,
        },
      ]);
    }

    await supabase.from('staff_activity_logs').insert([
      {
        id: `log-${uuidv4().slice(0, 8)}`,
        staff_id: creatorId || null,
        staff_name: creatorName || 'Clinic Staff',
        action: actionType === 'delete' ? 'Document Deleted' : approvalStatus === 'approved' ? 'Document Approved' : 'Document Saved',
        details: text,
        created_at: new Date().toISOString(),
      },
    ]);
  } catch (err) {
    console.warn('[Documents] Failed to log activity:', err?.message);
  }
}
