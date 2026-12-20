'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import A4DocumentPreview from './A4DocumentPreview';
import { useLocalUser } from '@/lib/useLocalUser';
import { getDocumentPermissions } from '@/lib/document-rbac';
import {
  buildDocumentFilename,
  DEFAULT_SECTION_ORDER,
  detectPatientContradictions,
  formatDisplayDate,
  formatIndianCurrency,
  parsePatientDefaults,
  validateReceiptItems,
} from '@/lib/document-helpers';

const SECTION_LABELS = {
  chiefComplaint: 'Chief Complaint',
  diagnosis: 'Diagnosis',
  advisedTreatmentPlan: 'Advised Treatment Plan',
  treatmentDone: 'Treatment Done',
};

function createDraftKey() {
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function listToMultiline(val) {
  if (Array.isArray(val)) return val.join('\n');
  return String(val || '');
}

function multilineToList(val) {
  return String(val || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+[\.\)]\s*/, '').trim())
    .filter(Boolean);
}

export default function DischargeDocumentWorkspace({ initialPatientId = '', initialDocId = '' }) {
  const user = useLocalUser();
  const perms = useMemo(() => getDocumentPermissions(user?.role), [user?.role]);
  const userRole = perms.role;
  const isAccountant = userRole === 'accountant';
  const isDoctorOrAdmin = perms.canEditClinical;
  const isReceptionist = userRole === 'receptionist';

  // Patient search & selection
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [isLoadingPatient, setIsLoadingPatient] = useState(false);
  const [patientTreatments, setPatientTreatments] = useState([]);
  const searchBoxRef = useRef(null);
  const searchCacheRef = useRef(new Map());

  // Document configuration
  const [documentType, setDocumentType] = useState('both'); // 'discharge_summary' | 'receipt' | 'both'
  const [language, setLanguage] = useState('en'); // 'en' | 'ta' | 'bilingual'
  const [documentDate, setDocumentDate] = useState(new Date().toISOString().split('T')[0]);
  const [sectionOrder, setSectionOrder] = useState(DEFAULT_SECTION_ORDER);
  const [allowCustomOrder, setAllowCustomOrder] = useState(false);

  // Editable patient snapshot (does not overwrite DB)
  const [patientForm, setPatientForm] = useState({
    name: '',
    age: '',
    sex: '',
    fileNumber: '',
    phone: '',
  });

  // Clinical inputs
  const [clinicalForm, setClinicalForm] = useState({
    chiefComplaint: '',
    diagnosis: '',
    advisedTreatmentPlan: '',
    treatmentDone: '',
  });

  // Receipt inputs
  const [receiptItems, setReceiptItems] = useState([
    { description: 'Consultation', quantity: '1', unitPrice: '300', amount: '' },
  ]);
  const [manualTotal, setManualTotal] = useState('');
  const [paymentDetails, setPaymentDetails] = useState({ status: '', method: '', reference: '' });
  const [approveClinical, setApproveClinical] = useState(false);

  // AI review & editing state
  const [isFormattingAI, setIsFormattingAI] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  const [rawBackup, setRawBackup] = useState(null);
  const [editModeEnabled, setEditModeEnabled] = useState(true);
  const [previewTab, setPreviewTab] = useState('all');

  // Saved records, pagination, versioning & idempotency
  const [savedDocuments, setSavedDocuments] = useState([]);
  const [loadingDocuments, setLoadingDocuments] = useState(false);
  const [docsPage, setDocsPage] = useState(1);
  const [docsTotalPages, setDocsTotalPages] = useState(1);
  const [docsTotal, setDocsTotal] = useState(0);
  const [activeSavedDoc, setActiveSavedDoc] = useState(null);
  const [versionHistory, setVersionHistory] = useState([]);
  const [showVersionsModal, setShowVersionsModal] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(createDraftKey);
  const [isDirtySinceSave, setIsDirtySinceSave] = useState(false);

  // Action states
  const [isSaving, setIsSaving] = useState(false);
  const [isDeletingId, setIsDeletingId] = useState('');
  const [downloadingPart, setDownloadingPart] = useState(''); // '' | 'both' | 'discharge_summary' | 'receipt'
  const [isPrinting, setIsPrinting] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);

  const roleInitializedRef = useRef(false);
  useEffect(() => {
    if (!userRole || roleInitializedRef.current) return;
    roleInitializedRef.current = true;
    if (userRole === 'accountant') {
      setDocumentType('receipt');
      setPreviewTab('all');
    } else if (userRole === 'receptionist' && !initialDocId) {
      setDocumentType('receipt');
      setPreviewTab('all');
    }
  }, [userRole, initialDocId]);

  const markDirty = useCallback(() => {
    setIsDirtySinceSave(true);
    setIdempotencyKey(createDraftKey());
  }, []);

  // Load saved documents list (paginated)
  const fetchSavedDocuments = useCallback(async (patientId = null, page = 1) => {
    setLoadingDocuments(true);
    try {
      const baseQs = `withMeta=true&page=${page}&limit=10`;
      const qs = patientId ? `?patientId=${encodeURIComponent(patientId)}&${baseQs}` : `?${baseQs}`;
      const res = await fetch(`/api/documents${qs}`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) {
        setSavedDocuments(data);
        setDocsPage(1);
        setDocsTotalPages(1);
        setDocsTotal(data.length);
      } else {
        setSavedDocuments(Array.isArray(data.items) ? data.items : []);
        setDocsPage(data.page || 1);
        setDocsTotalPages(data.totalPages || 1);
        setDocsTotal(data.total || 0);
      }
    } catch {
      // ignore
    } finally {
      setLoadingDocuments(false);
    }
  }, []);

  // Select patient and populate defaults without modifying DB
  const selectPatient = useCallback(async (patient) => {
    if (!patient) return;
    setSelectedPatient(patient);
    const defaults = parsePatientDefaults(patient);
    setPatientForm(defaults);
    setShowDropdown(false);
    setSearchQuery('');
    setActiveSavedDoc(null);
    setAiResult(null);
    setApproveClinical(false);
    setDocsPage(1);
    markDirty();
    setIsLoadingPatient(true);

    try {
      const res = await fetch(`/api/patients/${patient.id}`);
      if (res.ok) {
        const detail = await res.json();
        setPatientTreatments(Array.isArray(detail.treatments) ? detail.treatments : []);
        if (Array.isArray(detail.dischargeDocuments)) {
          setSavedDocuments(detail.dischargeDocuments.slice(0, 10));
          setDocsPage(1);
          setDocsTotal(detail.dischargeDocuments.length);
          setDocsTotalPages(Math.max(1, Math.ceil(detail.dischargeDocuments.length / 10)));
        } else {
          fetchSavedDocuments(patient.id, 1);
        }
      }
    } catch {
      fetchSavedDocuments(patient.id, 1);
    } finally {
      setIsLoadingPatient(false);
    }
  }, [fetchSavedDocuments, markDirty]);

  // Load initial patient or document from URL query params
  useEffect(() => {
    if (initialDocId) {
      fetch(`/api/documents/${encodeURIComponent(initialDocId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.document) {
            loadSavedDocumentIntoEditor(data.document, data.versions || []);
          }
        })
        .catch(() => {});
    } else if (initialPatientId) {
      fetch(`/api/patients/${encodeURIComponent(initialPatientId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((p) => {
          if (p && p.id) selectPatient(p);
        })
        .catch(() => {});
    } else {
      fetchSavedDocuments();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPatientId, initialDocId]);

  // Debounced patient search with cache & AbortController (Name, File Number, ID, Phone)
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const cacheKey = q.toLowerCase();
    const cached = searchCacheRef.current.get(cacheKey);
    if (cached && Date.now() - cached.ts < 60000) {
      setSearchResults(cached.data);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/patients?search=${encodeURIComponent(q)}&compact=true&limit=20`, {
          signal: controller.signal,
        });
        const data = await res.json();
        const normalized = Array.isArray(data) ? data.slice(0, 20) : [];
        searchCacheRef.current.set(cacheKey, { ts: Date.now(), data: normalized });
        setSearchResults(normalized);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  // Close search dropdown on outside click
  useEffect(() => {
    const handleOutside = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  function loadSavedDocumentIntoEditor(doc, versions = []) {
    if (!doc) return;
    setSelectedPatient({
      id: doc.patient_id,
      name: doc.patient_snapshot?.name || 'Patient',
      phone: doc.patient_snapshot?.phone || '',
      age: doc.patient_snapshot?.age || '',
      gender: doc.patient_snapshot?.sex || '',
    });
    setPatientForm({
      name: doc.patient_snapshot?.name || '',
      age: doc.patient_snapshot?.age || '',
      sex: doc.patient_snapshot?.sex || '',
      fileNumber: doc.patient_snapshot?.fileNumber || doc.file_number || '',
      phone: doc.patient_snapshot?.phone || '',
    });

    const items = Array.isArray(doc.receipt_data?.items) ? doc.receipt_data.items : [];
    setReceiptItems(
      items.length > 0
        ? items.map((it) => ({
            description: it.description || '',
            quantity: it.quantity != null ? String(it.quantity) : '',
            unitPrice: it.unitPrice != null ? String(it.unitPrice) : '',
            amount: it.amount != null ? String(it.amount) : '',
          }))
        : [{ description: '', quantity: '1', unitPrice: '', amount: '' }]
    );
    setManualTotal('');
    setPaymentDetails({
      status: doc.receipt_data?.paymentDetails?.status || '',
      method: doc.receipt_data?.paymentDetails?.method || '',
      reference: doc.receipt_data?.paymentDetails?.reference || '',
    });
    setDocumentDate(doc.document_date || new Date().toISOString().split('T')[0]);
    setLanguage(doc.language || 'en');
    setAiResult(null);

    if (isAccountant) {
      setDocumentType('receipt');
      setClinicalForm({
        chiefComplaint: '',
        diagnosis: '',
        advisedTreatmentPlan: '',
        treatmentDone: '',
      });
      setApproveClinical(false);
      if (doc.document_type === 'receipt') {
        setActiveSavedDoc(doc);
        setVersionHistory(versions);
        setIsDirtySinceSave(false);
        setStatusMessage({ type: 'info', text: `Loaded Receipt ${doc.document_number} (v${doc.version}).` });
      } else {
        setActiveSavedDoc(null);
        setVersionHistory([]);
        setIsDirtySinceSave(true);
        setStatusMessage({ type: 'info', text: `Loaded itemized charges from ${doc.document_number} into a new Receipt draft.` });
      }
      return;
    }

    setDocumentType(doc.document_type || 'both');
    setClinicalForm({
      chiefComplaint: doc.clinical_data?.chiefComplaint || '',
      diagnosis: listToMultiline(doc.clinical_data?.diagnosis),
      advisedTreatmentPlan: listToMultiline(doc.clinical_data?.advisedTreatmentPlan),
      treatmentDone: listToMultiline(doc.clinical_data?.treatmentDone),
    });
    if (Array.isArray(doc.clinical_data?.sectionOrder) && doc.clinical_data.sectionOrder.length === 4) {
      setSectionOrder(doc.clinical_data.sectionOrder);
    }
    setApproveClinical(doc.clinical_data?.approval?.status === 'approved');
    setActiveSavedDoc(doc);
    setVersionHistory(versions);
    setIsDirtySinceSave(false);
    setStatusMessage({ type: 'info', text: `Loaded ${doc.document_number} (v${doc.version}). Editing will save as next version.` });
  }

  // Live contradiction & receipt arithmetic checks
  const contradictionWarnings = useMemo(
    () =>
      detectPatientContradictions({
        name: patientForm.name,
        age: patientForm.age,
        sex: patientForm.sex,
      }),
    [patientForm.name, patientForm.age, patientForm.sex]
  );

  const receiptValidation = useMemo(
    () => validateReceiptItems(receiptItems, manualTotal),
    [receiptItems, manualTotal]
  );

  const allWarnings = useMemo(() => {
    const list = [...contradictionWarnings];
    if (documentType === 'receipt' || documentType === 'both') {
      receiptValidation.mismatches.forEach((m) =>
        list.push({ code: 'ARITHMETIC_MISMATCH', severity: 'error', message: m.message })
      );
    }
    return list;
  }, [contradictionWarnings, documentType, receiptValidation]);

  // Receipt row handlers
  const updateReceiptRow = (idx, field, value) => {
    markDirty();
    setReceiptItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, [field]: value };
        // Auto-sync amount when quantity or unitPrice is edited (unless amount is explicitly overridden to test mismatch)
        if (field === 'quantity' || field === 'unitPrice') {
          const q = parseFloat(next.quantity);
          const u = parseFloat(next.unitPrice);
          if (Number.isFinite(q) && Number.isFinite(u)) {
            next.amount = String(Math.round(q * u * 100) / 100);
          } else {
            next.amount = '';
          }
        }
        return next;
      })
    );
  };

  const addReceiptRow = () => {
    markDirty();
    setReceiptItems((prev) => [...prev, { description: '', quantity: '1', unitPrice: '', amount: '' }]);
  };

  const removeReceiptRow = (idx) => {
    markDirty();
    setReceiptItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleImportTreatments = () => {
    if (!patientTreatments.length) return;
    markDirty();
    const doneLines = [];
    const newReceiptRows = [];
    patientTreatments.slice(0, 8).forEach((t) => {
      let name = t.description || '';
      try {
        if (name.startsWith('{')) {
          const parsed = JSON.parse(name);
          name = parsed.name || parsed.description || name;
        }
      } catch {
        // ignore
      }
      if (name) {
        doneLines.push(name);
        const cost = Number(t.cost) || (Number(t.treatment_fee || 0) + Number(t.surgery_fee || 0) + Number(t.consultation_fee || 0));
        if (cost > 0) {
          newReceiptRows.push({
            description: name,
            quantity: '1',
            unitPrice: String(cost),
            amount: String(cost),
          });
        }
      }
    });
    if (doneLines.length && isDoctorOrAdmin && !(isDoctorApprovedDoc && !isDoctorOrAdmin)) {
      setClinicalForm((prev) => ({
        ...prev,
        treatmentDone: prev.treatmentDone ? `${prev.treatmentDone}\n${doneLines.join('\n')}` : doneLines.join('\n'),
      }));
    }
    if (newReceiptRows.length) {
      setReceiptItems((prev) => {
        const cleaned = prev.filter((r) => r.description.trim() || r.unitPrice || r.amount);
        return [...cleaned, ...newReceiptRows];
      });
    }
    setStatusMessage({
      type: 'info',
      text: isDoctorOrAdmin
        ? `Imported ${doneLines.length} treatment entries from patient history.`
        : `Imported ${newReceiptRows.length} itemized charges into Receipt (clinical sections kept locked).`,
    });
  };

  // AI Correct & Format
  const handleAICorrect = async () => {
    setIsFormattingAI(true);
    setStatusMessage(null);
    setRawBackup({
      patientName: patientForm.name,
      clinical: { ...clinicalForm },
      receiptItems: receiptItems.map((r) => ({ ...r })),
    });

    const isApprovedLocked = activeSavedDoc?.clinical_data?.approval?.status === 'approved';
    const clinicalLockedForRole = !perms.canEditClinical;
    try {
      const res = await fetch('/api/documents/ai-format', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          language,
          clinicalLocked: clinicalLockedForRole && isApprovedLocked,
          patient: patientForm,
          clinical: clinicalLockedForRole
            ? {
                chiefComplaint: isApprovedLocked ? '' : clinicalForm.chiefComplaint,
                diagnosis: '',
                advisedTreatmentPlan: '',
                treatmentDone: isApprovedLocked ? '' : clinicalForm.treatmentDone,
              }
            : clinicalForm,
          receiptItems: receiptItems.map((r) => ({
            description: r.description,
            quantity: r.quantity !== '' ? Number(r.quantity) : null,
            unitPrice: r.unitPrice !== '' ? Number(r.unitPrice) : null,
            amount: r.amount !== '' ? Number(r.amount) : null,
          })),
          manualTotal: manualTotal !== '' ? Number(manualTotal) : null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI formatting failed');

      setAiResult(data);
      if (data.formatted) {
        setPatientForm((prev) => ({
          ...prev,
          name: data.formatted.patientName || prev.name,
        }));
        if (!clinicalLockedForRole) {
          setClinicalForm({
            chiefComplaint: data.formatted.clinical?.chiefComplaint || '',
            diagnosis: listToMultiline(data.formatted.clinical?.diagnosis),
            advisedTreatmentPlan: listToMultiline(data.formatted.clinical?.advisedTreatmentPlan),
            treatmentDone: listToMultiline(data.formatted.clinical?.treatmentDone),
          });
        } else if (!isApprovedLocked) {
          setClinicalForm((prev) => ({
            ...prev,
            chiefComplaint: data.formatted.clinical?.chiefComplaint || prev.chiefComplaint,
            treatmentDone: data.formatted.clinical?.treatmentDone?.length
              ? listToMultiline(data.formatted.clinical.treatmentDone)
              : prev.treatmentDone,
          }));
        }
        if (Array.isArray(data.formatted.receiptItems) && data.formatted.receiptItems.length > 0) {
          setReceiptItems(
            data.formatted.receiptItems.map((it) => ({
              description: it.description || '',
              quantity: it.quantity != null ? String(it.quantity) : '',
              unitPrice: it.unitPrice != null ? String(it.unitPrice) : '',
              amount: it.enteredAmount != null ? String(it.enteredAmount) : it.amount != null ? String(it.amount) : '',
            }))
          );
        }
      }
      markDirty();
      setStatusMessage({
        type: 'success',
        text: `AI formatting complete (${data.changes?.length || 0} improvements applied). Review corrections before generating PDF.`,
      });
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsFormattingAI(false);
    }
  };

  const handleRevertRaw = () => {
    if (!rawBackup) return;
    setPatientForm((prev) => ({ ...prev, name: rawBackup.patientName }));
    setClinicalForm(rawBackup.clinical);
    setReceiptItems(rawBackup.receiptItems);
    setAiResult(null);
    markDirty();
    setStatusMessage({ type: 'info', text: 'Reverted to pre-AI raw notes.' });
  };

  const previewClinical = useMemo(
    () => ({
      chiefComplaint: clinicalForm.chiefComplaint,
      diagnosis: multilineToList(clinicalForm.diagnosis),
      advisedTreatmentPlan: multilineToList(clinicalForm.advisedTreatmentPlan),
      treatmentDone: multilineToList(clinicalForm.treatmentDone),
    }),
    [
      clinicalForm.chiefComplaint,
      clinicalForm.diagnosis,
      clinicalForm.advisedTreatmentPlan,
      clinicalForm.treatmentDone,
    ]
  );

  const buildPayload = (extra = {}) => ({
    patientId: selectedPatient?.id || null,
    documentType,
    language,
    documentDate,
    documentNumber: activeSavedDoc?.document_number || '',
    patient: patientForm,
    clinical: {
      chiefComplaint: clinicalForm.chiefComplaint,
      diagnosis: multilineToList(clinicalForm.diagnosis),
      advisedTreatmentPlan: multilineToList(clinicalForm.advisedTreatmentPlan),
      treatmentDone: multilineToList(clinicalForm.treatmentDone),
    },
    sectionOrder,
    receiptItems: receiptItems.map((r) => ({
      description: r.description,
      quantity: r.quantity !== '' ? Number(r.quantity) : null,
      unitPrice: r.unitPrice !== '' ? Number(r.unitPrice) : null,
      amount: r.amount !== '' ? Number(r.amount) : null,
    })),
    manualTotal: manualTotal !== '' ? Number(manualTotal) : null,
    approveClinical: perms.canApproveClinical ? approveClinical : false,
    paymentDetails:
      paymentDetails.status || paymentDetails.method || paymentDetails.reference
        ? paymentDetails
        : undefined,
    parentDocumentId: activeSavedDoc?.id || null,
    documentGroupId: activeSavedDoc?.document_group_id || null,
    idempotencyKey,
    ...extra,
  });

  const isDoctorApprovedDoc = activeSavedDoc?.clinical_data?.approval?.status === 'approved';
  const canSaveCurrentMode = !(isReceptionist && documentType === 'discharge_summary');

  const handleDeleteDocument = async (doc) => {
    if (!perms.canDeleteDocuments || !doc?.id) return;
    if (typeof window !== 'undefined' && !window.confirm(`Delete ${doc.document_number} (v${doc.version || 1})? This cannot be undone.`)) {
      return;
    }
    setIsDeletingId(doc.id);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete document');
      if (activeSavedDoc?.id === doc.id) {
        setActiveSavedDoc(null);
      }
      setSavedDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setDocsTotal((prev) => Math.max(0, prev - 1));
      setStatusMessage({ type: 'success', text: `Deleted ${doc.document_number} (v${doc.version || 1}).` });
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsDeletingId('');
    }
  };

  // Save to Patient Records (Supabase + Version History + Idempotency)
  const handleSaveToRecords = async () => {
    if (!selectedPatient?.id) {
      setStatusMessage({ type: 'error', text: 'Please search and select a patient before saving to records.' });
      return;
    }
    if ((documentType === 'receipt' || documentType === 'both') && receiptValidation.hasMismatch) {
      setStatusMessage({
        type: 'error',
        text: 'Please resolve the receipt arithmetic mismatch before saving.',
      });
      return;
    }

    setIsSaving(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload()),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save document');

      setActiveSavedDoc(data.document);
      setIsDirtySinceSave(false);
      await fetchSavedDocuments(selectedPatient.id);
      setStatusMessage({
        type: 'success',
        text: data.deduplicated
          ? `Already saved (${data.document.document_number}, v${data.document.version}) — duplicate prevented.`
          : `Saved ${data.document.document_number} (Version ${data.document.version}) to patient records.`,
      });
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  // Download PDF (Supports independent single-page Summary, single-page Receipt, or complete 2-page PDF)
  const handleDownloadPDF = async (targetType = documentType) => {
    const resolvedType =
      isAccountant ? 'receipt' : ['discharge_summary', 'receipt', 'both'].includes(targetType) ? targetType : 'both';

    if ((resolvedType === 'discharge_summary' || resolvedType === 'both') && !perms.canAccessClinicalSummary) {
      setStatusMessage({ type: 'error', text: 'Your role can only download Receipts.' });
      return;
    }
    if ((resolvedType === 'receipt' || resolvedType === 'both') && receiptValidation.hasMismatch) {
      setStatusMessage({ type: 'error', text: 'Please resolve receipt arithmetic mismatch before downloading PDF.' });
      return;
    }

    setDownloadingPart(resolvedType);
    setStatusMessage(null);
    try {
      let blob;
      const filename = buildDocumentFilename(resolvedType, {
        fileNumber: patientForm.fileNumber,
        documentNumber: activeSavedDoc?.document_number,
        documentDate,
      });

      const canUseSavedEndpoint =
        activeSavedDoc &&
        !isDirtySinceSave &&
        (activeSavedDoc.document_type === 'both' || activeSavedDoc.document_type === resolvedType);

      if (canUseSavedEndpoint) {
        const res = await fetch(
          `/api/documents/${encodeURIComponent(activeSavedDoc.id)}/pdf?download=true&part=${encodeURIComponent(resolvedType)}`
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to download saved PDF');
        }
        blob = await res.blob();
      } else {
        const payload = buildPayload({
          documentType: resolvedType,
          download: true,
        });
        const res = await fetch('/api/documents/preview-pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to generate PDF');
        }
        blob = await res.blob();
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setDownloadingPart('');
    }
  };

  // Print PDF directly
  const handlePrintPDF = async () => {
    if ((documentType === 'receipt' || documentType === 'both') && receiptValidation.hasMismatch) {
      setStatusMessage({ type: 'error', text: 'Please resolve receipt arithmetic mismatch before printing PDF.' });
      return;
    }
    setIsPrinting(true);
    setStatusMessage(null);
    try {
      let blob;
      if (activeSavedDoc && !isDirtySinceSave) {
        const res = await fetch(`/api/documents/${activeSavedDoc.id}/pdf`);
        if (!res.ok) throw new Error('Failed to load PDF for printing');
        blob = await res.blob();
      } else {
        const res = await fetch('/api/documents/preview-pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildPayload()),
        });
        if (!res.ok) throw new Error('Failed to generate PDF for printing');
        blob = await res.blob();
      }

      const blobUrl = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = blobUrl;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.open(blobUrl, '_blank');
        }
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(blobUrl);
        }, 60000);
      };
      document.body.appendChild(iframe);
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsPrinting(false);
    }
  };

  const handleOpenVersionHistory = async (doc) => {
    try {
      const res = await fetch(`/api/documents/${doc.id}`);
      if (!res.ok) return;
      const data = await res.json();
      setVersionHistory(Array.isArray(data.versions) ? data.versions : [doc]);
      setShowVersionsModal(true);
    } catch {
      // ignore
    }
  };

  const moveSectionOrder = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= sectionOrder.length) return;
    const copy = [...sectionOrder];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    setSectionOrder(copy);
    markDirty();
  };

  return (
    <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      {/* Top Page Header */}
      <div className="flex-between" style={{ flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Discharge Summary &amp; Receipt Generator
          </h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', margin: 0 }}>
              AI clinical formatting, bilingual English/Tamil support, and official Victoria Dental Care A4 PDFs
            </p>
            {userRole && (
              <span className="badge badge-info" style={{ fontSize: '0.72rem' }}>
                Role: {perms.roleLabel}
                {isAccountant ? ' (Receipts Only)' : isReceptionist ? ' (Admin & Receipts)' : isDoctorOrAdmin ? (perms.canDeleteDocuments ? ' (Full Admin Access)' : ' (Clinical Author & Approver)') : ''}
              </span>
            )}
          </div>
        </div>
        <div className="vdc-doc-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleAICorrect}
            disabled={isFormattingAI || (isReceptionist && documentType === 'discharge_summary')}
            title={isReceptionist && documentType === 'discharge_summary' ? 'AI clinical summary formatting requires Doctor/Admin access' : 'Format notes and receipts with clinical AI'}
          >
            {isFormattingAI ? 'Formatting...' : '✨ AI Correct & Format'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleSaveToRecords}
            disabled={isSaving || !selectedPatient || !canSaveCurrentMode}
            title={
              !selectedPatient
                ? 'Select a patient first to save'
                : !canSaveCurrentMode
                ? 'Only a Doctor or Admin can save clinical-only discharge summaries'
                : 'Save to Supabase patient records'
            }
          >
            {isSaving ? 'Saving...' : isAccountant ? '💾 Save Receipt' : '💾 Save to Patient Records'}
          </button>
          {perms.canAccessClinicalSummary && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleDownloadPDF('both')}
                disabled={Boolean(downloadingPart)}
                title="Download complete 2-page PDF (Discharge Summary + Receipt)"
              >
                {downloadingPart === 'both' ? 'Generating...' : '⬇️ Download PDF (Both Pages)'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleDownloadPDF('discharge_summary')}
                disabled={Boolean(downloadingPart)}
                title="Download only Page 1 (Discharge Summary)"
              >
                {downloadingPart === 'discharge_summary' ? 'Generating...' : '📄 Download Discharge Summary'}
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleDownloadPDF('receipt')}
            disabled={Boolean(downloadingPart)}
            title="Download only Page 2 (Itemized Receipt)"
          >
            {downloadingPart === 'receipt' ? 'Generating...' : '🧾 Download Receipt'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handlePrintPDF}
            disabled={isPrinting}
          >
            {isPrinting ? 'Preparing...' : '🖨️ Print PDF'}
          </button>
        </div>
      </div>

      {/* Status & Alert Banners */}
      {statusMessage && (
        <div
          className="glass-card-flat"
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            borderLeft: `4px solid ${
              statusMessage.type === 'error'
                ? 'var(--color-danger)'
                : statusMessage.type === 'success'
                ? 'var(--color-success)'
                : 'var(--color-accent)'
            }`,
            background:
              statusMessage.type === 'error'
                ? 'var(--color-danger-light)'
                : statusMessage.type === 'success'
                ? 'var(--color-success-light)'
                : 'var(--color-accent-light)',
            fontSize: '0.88rem',
            fontWeight: 500,
          }}
        >
          {statusMessage.text}
        </div>
      )}

      {allWarnings.length > 0 && (
        <div
          className="glass-card-flat"
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid rgba(255, 59, 48, 0.35)',
            background: 'rgba(255, 59, 48, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--color-danger)', fontSize: '0.9rem' }}>
            ⚠️ Clinical &amp; Arithmetic Verification Required ({allWarnings.length})
          </div>
          {allWarnings.map((w, i) => (
            <div key={i} style={{ fontSize: '0.85rem', color: 'var(--color-text-primary)' }}>
              • {w.message}
            </div>
          ))}
        </div>
      )}

      {/* Main Split Workspace: Editor (Left) + Live A4 Preview (Right) */}
      <div className="vdc-doc-workspace-grid">
        {/* LEFT COLUMN: Controls & Form */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
          {/* 1. Patient Search & Selection */}
          <div className="glass-card-flat" style={{ padding: 'var(--space-md)', position: 'relative', zIndex: 30 }}>
            <div className="flex-between" style={{ marginBottom: '10px' }}>
              <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>1. Patient Selection</h2>
              {isLoadingPatient ? (
                <span className="badge" style={{ fontSize: '0.72rem' }}>Loading records...</span>
              ) : selectedPatient ? (
                <span className="badge badge-info" style={{ fontSize: '0.72rem' }}>
                  Linked • DB read-only
                </span>
              ) : null}
            </div>

            <div ref={searchBoxRef} style={{ position: 'relative', marginBottom: '12px' }}>
              <input
                type="text"
                className="input-field"
                placeholder="Search by patient name, file number, ID, or phone..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowDropdown(true);
                }}
                onFocus={() => setShowDropdown(true)}
              />
              {showDropdown && searchQuery.trim() && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    left: 0,
                    right: 0,
                    background: 'var(--color-surface-solid)',
                    border: '1px solid var(--color-border-strong)',
                    borderRadius: '12px',
                    boxShadow: 'var(--glass-shadow-lg)',
                    maxHeight: '280px',
                    overflowY: 'auto',
                    zIndex: 100,
                    padding: '6px',
                  }}
                >
                  {isSearching ? (
                    <div style={{ padding: '12px', textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                      Searching patients...
                    </div>
                  ) : searchResults.length > 0 ? (
                    searchResults.map((p) => {
                      const parsed = parsePatientDefaults(p);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => selectPatient(p)}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--color-accent-light)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{p.name}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                              📞 {p.phone || 'No phone'}
                              {parsed.fileNumber ? ` • File #${parsed.fileNumber}` : ''}
                              {p.age != null ? ` • Age ${p.age}` : ''}
                              {p.gender ? ` (${p.gender})` : ''}
                            </div>
                          </div>
                          <span style={{ fontSize: '0.72rem', color: 'var(--color-accent)', fontWeight: 600 }}>Select</span>
                        </button>
                      );
                    })
                  ) : (
                    <div style={{ padding: '12px', textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                      No matching patients found
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Editable Document-only Patient Fields */}
            <div className="vdc-patient-form-grid">
              <div className="input-group vdc-patient-name-field" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: '0.75rem' }}>Patient Name (Document Only)</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. Mrs. Jenitha Mablin"
                  value={patientForm.name}
                  onChange={(e) => {
                    markDirty();
                    setPatientForm({ ...patientForm, name: e.target.value });
                  }}
                />
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: '0.75rem' }}>Age</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. 44"
                  value={patientForm.age}
                  onChange={(e) => {
                    markDirty();
                    setPatientForm({ ...patientForm, age: e.target.value });
                  }}
                />
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: '0.75rem' }}>Sex</label>
                <select
                  className="input-field"
                  value={patientForm.sex}
                  onChange={(e) => {
                    markDirty();
                    setPatientForm({ ...patientForm, sex: e.target.value });
                  }}
                >
                  <option value="">Not specified</option>
                  <option value="F">F (Female)</option>
                  <option value="M">M (Male)</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: '0.75rem' }}>File Number</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. 4491"
                  value={patientForm.fileNumber}
                  onChange={(e) => {
                    markDirty();
                    setPatientForm({ ...patientForm, fileNumber: e.target.value });
                  }}
                />
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: '0.75rem' }}>Document Date</label>
                <input
                  type="date"
                  className="input-field"
                  value={documentDate}
                  onChange={(e) => {
                    markDirty();
                    setDocumentDate(e.target.value);
                  }}
                />
              </div>
            </div>
          </div>

          {/* 2. Document Type & Language Options */}
          <div className="glass-card-flat" style={{ padding: 'var(--space-md)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: '6px', color: 'var(--color-text-secondary)' }}>
                  Document Mode
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { id: 'both', label: 'Both Pages', disabled: isAccountant },
                    { id: 'discharge_summary', label: 'Summary Only', disabled: !perms.canCreateSummary && documentType !== 'discharge_summary' },
                    { id: 'receipt', label: 'Receipt Only', disabled: false },
                  ]
                    .filter((m) => !m.disabled)
                    .map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          markDirty();
                          setDocumentType(m.id);
                          setPreviewTab('all');
                        }}
                        className={`btn btn-sm ${documentType === m.id ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {m.label}
                      </button>
                    ))}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: '6px', color: 'var(--color-text-secondary)' }}>
                  Document Language
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { id: 'en', label: 'English' },
                    { id: 'ta', label: 'தமிழ் (Tamil)' },
                    { id: 'bilingual', label: 'Bilingual' },
                  ].map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        markDirty();
                        setLanguage(l.id);
                      }}
                      className={`btn btn-sm ${language === l.id ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Edit Before Generating toggle */}
            <div style={{
              marginTop: '12px',
              paddingTop: '10px',
              borderTop: '1px solid var(--color-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
            }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editModeEnabled}
                  onChange={(e) => setEditModeEnabled(e.target.checked)}
                />
                ✏️ Edit Before Generating (Live Editing Enabled)
              </label>

              {patientTreatments.length > 0 && perms.canImportTreatments && (
                <button type="button" className="btn btn-sm btn-secondary" onClick={handleImportTreatments}>
                  🦷 Import Treatments ({patientTreatments.length})
                </button>
              )}
            </div>
          </div>

          {/* 3. AI Review Panel (Visible when AI Correct & Format ran) */}
          {aiResult && (
            <div
              className="glass-card-flat"
              style={{
                padding: 'var(--space-md)',
                borderLeft: '4px solid var(--color-accent)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div className="flex-between">
                <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                  ✨ AI Corrections Review ({aiResult.engine})
                </div>
                {rawBackup && (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={handleRevertRaw}>
                    ↩️ Revert Raw
                  </button>
                )}
              </div>
              {aiResult.changes && aiResult.changes.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '200px', overflowY: 'auto' }}>
                  {aiResult.changes.map((c, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '8px',
                        background: 'var(--color-surface-secondary)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: 'var(--color-accent)', marginBottom: '2px' }}>{c.field}</div>
                      <div style={{ color: 'var(--color-text-secondary)', textDecoration: 'line-through' }}>{c.before}</div>
                      <div style={{ color: 'var(--color-text-primary)', fontWeight: 500, whiteSpace: 'pre-line' }}>{c.after}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                  Text already meets clinical formatting standards.
                </div>
              )}
            </div>
          )}

          {/* 4. Discharge Summary Clinical Fields */}
          {!isAccountant && (documentType === 'discharge_summary' || documentType === 'both') && (
            <div className="glass-card-flat" style={{ padding: 'var(--space-md)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="flex-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>2. Discharge Summary Clinical Notes</h2>
                  {isDoctorApprovedDoc ? (
                    <span className="badge" style={{ background: 'var(--color-success-light)', color: 'var(--color-success)', fontSize: '0.72rem' }}>
                      ✅ Approved by {activeSavedDoc?.clinical_data?.approval?.approvedByName || 'Doctor'}
                    </span>
                  ) : (
                    <span className="badge" style={{ fontSize: '0.72rem' }}>
                      ⏳ Pending Doctor Approval
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  {perms.canApproveClinical && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-accent)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={approveClinical}
                        onChange={(e) => {
                          markDirty();
                          setApproveClinical(e.target.checked);
                        }}
                      />
                      ✓ Doctor Approval
                    </label>
                  )}
                  {isDoctorOrAdmin && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={allowCustomOrder}
                        onChange={(e) => setAllowCustomOrder(e.target.checked)}
                      />
                      Doctor Section Order Override
                    </label>
                  )}
                </div>
              </div>

              {!perms.canEditClinical && (
                <div style={{ padding: '8px 12px', borderRadius: '8px', background: 'var(--color-accent-light)', fontSize: '0.78rem', color: 'var(--color-text-primary)' }}>
                  🔒 Clinical diagnoses and treatment plans require Doctor or Admin authorization. You may update patient details, prepare receipts, and print/download authorized documents.
                </div>
              )}

              {sectionOrder.map((key, idx) => {
                const isComplaint = key === 'chiefComplaint';
                const fieldLockedForRole =
                  !perms.canEditClinical &&
                  (key === 'diagnosis' || key === 'advisedTreatmentPlan' || isDoctorApprovedDoc);
                const placeholderMap = {
                  chiefComplaint: 'e.g. Patient complains of pain in lower left back tooth region of jaw',
                  diagnosis: 'e.g. 1.Chronic pulpitis',
                  advisedTreatmentPlan: 'e.g.\n1.Patient advised RCT 36\n2.Patient advised post and core 36\n3.Advised crown for 36',
                  treatmentDone: 'e.g.\n1. RCT done 36,\n2. Tooth preparation done 36,37\n3. Post and core done 36\n4. Crown cementation done on 36,37\n5. Composite filling done 43,44',
                };

                return (
                  <div key={key} className="input-group" style={{ marginBottom: 0 }}>
                    <div className="flex-between" style={{ marginBottom: '4px' }}>
                      <label style={{ marginBottom: 0, fontSize: '0.8rem', fontWeight: 600 }}>
                        {SECTION_LABELS[key]}
                        {fieldLockedForRole && (
                          <span style={{ marginLeft: '8px', fontSize: '0.7rem', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                            (Doctor/Admin only)
                          </span>
                        )}
                      </label>
                      {allowCustomOrder && isDoctorOrAdmin && (
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => moveSectionOrder(idx, -1)} disabled={idx === 0}>
                            ↑
                          </button>
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => moveSectionOrder(idx, 1)} disabled={idx === sectionOrder.length - 1}>
                            ↓
                          </button>
                        </div>
                      )}
                    </div>
                    <textarea
                      className="input-field"
                      rows={isComplaint ? 2 : 3}
                      disabled={!editModeEnabled || fieldLockedForRole}
                      placeholder={placeholderMap[key]}
                      value={clinicalForm[key]}
                      onChange={(e) => {
                        if (fieldLockedForRole) return;
                        markDirty();
                        setClinicalForm({ ...clinicalForm, [key]: e.target.value });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 5. Receipt Charges Table */}
          {(documentType === 'receipt' || documentType === 'both') && (
            <div className="glass-card-flat" style={{ padding: 'var(--space-md)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="flex-between">
                <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>3. Receipt Itemized Charges (₹)</h2>
                <button type="button" className="btn btn-sm btn-secondary" onClick={addReceiptRow} disabled={!editModeEnabled}>
                  + Add Item
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {receiptItems.map((row, idx) => (
                  <div key={idx} className="vdc-receipt-row">
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Description (e.g. RCT, Crown)"
                      disabled={!editModeEnabled}
                      value={row.description}
                      onChange={(e) => updateReceiptRow(idx, 'description', e.target.value)}
                    />
                    <input
                      type="number"
                      min="1"
                      step="1"
                      className="input-field"
                      placeholder="Qty"
                      disabled={!editModeEnabled}
                      value={row.quantity}
                      onChange={(e) => updateReceiptRow(idx, 'quantity', e.target.value)}
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input-field"
                      placeholder="Unit ₹"
                      disabled={!editModeEnabled}
                      value={row.unitPrice}
                      onChange={(e) => updateReceiptRow(idx, 'unitPrice', e.target.value)}
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input-field"
                      placeholder="Amount ₹"
                      disabled={!editModeEnabled}
                      value={row.amount}
                      onChange={(e) => updateReceiptRow(idx, 'amount', e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      disabled={!editModeEnabled || receiptItems.length <= 1}
                      onClick={() => removeReceiptRow(idx)}
                      title="Remove item"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  paddingTop: '10px',
                  borderTop: '1px solid var(--color-border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <label style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                    Verify Manual Total (optional):
                  </label>
                  <input
                    type="number"
                    className="input-field"
                    style={{ width: '130px', padding: '6px 10px' }}
                    placeholder="Auto"
                    value={manualTotal}
                    onChange={(e) => setManualTotal(e.target.value)}
                  />
                </div>
                <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-accent)' }}>
                  Calculated Total: {formatIndianCurrency(receiptValidation.computedTotal)}
                </div>
              </div>

              {/* Payment Status & Method (optional, for Receptionist / Accountant / Admin / Doctor) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                  gap: '8px',
                  paddingTop: '8px',
                  borderTop: '1px dashed var(--color-border)',
                }}
              >
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label style={{ fontSize: '0.72rem' }}>Payment Status</label>
                  <select
                    className="input-field"
                    disabled={!editModeEnabled}
                    value={paymentDetails.status}
                    onChange={(e) => {
                      markDirty();
                      setPaymentDetails({ ...paymentDetails, status: e.target.value });
                    }}
                  >
                    <option value="">Not specified</option>
                    <option value="Paid">Paid</option>
                    <option value="Partial">Partially Paid</option>
                    <option value="Pending">Pending</option>
                  </select>
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label style={{ fontSize: '0.72rem' }}>Payment Method</label>
                  <select
                    className="input-field"
                    disabled={!editModeEnabled}
                    value={paymentDetails.method}
                    onChange={(e) => {
                      markDirty();
                      setPaymentDetails({ ...paymentDetails, method: e.target.value });
                    }}
                  >
                    <option value="">Not specified</option>
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label style={{ fontSize: '0.72rem' }}>Payment Reference</label>
                  <input
                    type="text"
                    className="input-field"
                    disabled={!editModeEnabled}
                    placeholder="UPI / Txn Ref"
                    value={paymentDetails.reference}
                    onChange={(e) => {
                      markDirty();
                      setPaymentDetails({ ...paymentDetails, reference: e.target.value });
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* 6. Saved Patient Documents & Version History */}
          <div className="glass-card-flat" style={{ padding: 'var(--space-md)' }}>
            <div className="flex-between" style={{ marginBottom: '10px' }}>
              <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>
                4. Saved Documents {selectedPatient ? `for ${patientForm.name || selectedPatient.name}` : '(Recent)'}
                {docsTotal > 0 ? ` (${docsTotal})` : ''}
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={loadingDocuments}
                onClick={() => fetchSavedDocuments(selectedPatient?.id || null, docsPage)}
              >
                {loadingDocuments ? 'Loading...' : '↻ Refresh'}
              </button>
            </div>

            {loadingDocuments ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)', padding: '12px 0' }}>
                Loading saved documents...
              </div>
            ) : savedDocuments.length === 0 ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)', padding: '12px 0' }}>
                No saved discharge summaries or receipts yet.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                  {savedDocuments.map((doc) => (
                    <div
                      key={doc.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: activeSavedDoc?.id === doc.id ? 'var(--color-accent-light)' : 'var(--color-surface-secondary)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                          {doc.document_number}{' '}
                          <span className="badge badge-info" style={{ fontSize: '0.68rem', marginLeft: '4px' }}>
                            v{doc.version || 1}
                          </span>
                          <span className="badge" style={{ fontSize: '0.68rem', marginLeft: '4px' }}>
                            {doc.language?.toUpperCase() || 'EN'}
                          </span>
                          {doc.document_type !== 'receipt' && doc.clinical_data?.approval?.status === 'approved' && (
                            <span
                              className="badge"
                              style={{
                                fontSize: '0.68rem',
                                marginLeft: '4px',
                                background: 'var(--color-success-light)',
                                color: 'var(--color-success)',
                              }}
                            >
                              ✓ Doctor Approved
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                          {doc.patient_snapshot?.name || 'Patient'} • {formatDisplayDate(doc.document_date)} •{' '}
                          {doc.document_type === 'both'
                            ? isAccountant
                              ? 'Receipt Portion'
                              : 'Summary + Receipt'
                            : doc.document_type === 'receipt'
                            ? 'Receipt'
                            : 'Discharge Summary'}
                          {doc.total_amount > 0 ? ` • ${formatIndianCurrency(doc.total_amount)}` : ''} • By{' '}
                          {doc.created_by_name || 'Staff'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={() => handleOpenVersionHistory(doc)}
                        >
                          🕒 Versions
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={() => loadSavedDocumentIntoEditor(doc)}
                        >
                          {isAccountant ? '✏️ Load Receipt' : '✏️ Edit / New Version'}
                        </button>
                        <a
                          href={`/api/documents/${doc.id}/pdf?download=true`}
                          className="btn btn-sm btn-primary"
                          style={{ textDecoration: 'none' }}
                        >
                          ⬇️ PDF
                        </a>
                        {perms.canDeleteDocuments && (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            style={{ color: 'var(--color-danger)' }}
                            disabled={isDeletingId === doc.id}
                            onClick={() => handleDeleteDocument(doc)}
                            title="Delete saved document (Admin only)"
                          >
                            {isDeletingId === doc.id ? '...' : '🗑️'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {docsTotalPages > 1 && (
                  <div className="flex-between" style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={docsPage <= 1 || loadingDocuments}
                      onClick={() => fetchSavedDocuments(selectedPatient?.id || null, docsPage - 1)}
                    >
                      ← Previous
                    </button>
                    <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                      Page {docsPage} of {docsTotalPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={docsPage >= docsTotalPages || loadingDocuments}
                      onClick={() => fetchSavedDocuments(selectedPatient?.id || null, docsPage + 1)}
                    >
                      Next →
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Live A4 Preview */}
        <div className="vdc-doc-preview-sticky">
          <div className="glass-card-flat" style={{ padding: 'var(--space-md)' }}>
            <div className="flex-between" style={{ marginBottom: '12px' }}>
              <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>Live A4 Print Preview</h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                Matches downloaded &amp; printed PDF
              </span>
            </div>

            <A4DocumentPreview
              documentType={documentType}
              language={language}
              documentDate={documentDate}
              documentNumber={activeSavedDoc?.document_number || ''}
              patient={patientForm}
              clinical={previewClinical}
              receiptItems={receiptItems}
              sectionOrder={sectionOrder}
              activePreviewTab={previewTab}
              onTabChange={setPreviewTab}
            />
          </div>
        </div>
      </div>

      {/* Version History Modal */}
      {showVersionsModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            backdropFilter: 'blur(4px)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => setShowVersionsModal(false)}
        >
          <div
            className="glass-panel-thick"
            style={{
              maxWidth: '620px',
              width: '100%',
              padding: '24px',
              borderRadius: '16px',
              maxHeight: '80vh',
              overflowY: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex-between" style={{ marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Document Version History</h3>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowVersionsModal(false)}>
                ✕ Close
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {versionHistory.map((ver) => (
                <div
                  key={ver.id}
                  style={{
                    padding: '12px',
                    borderRadius: '10px',
                    background: 'var(--color-surface-secondary)',
                    border: '1px solid var(--color-border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      Version {ver.version} — {ver.document_number}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                      Created {new Date(ver.created_at).toLocaleString('en-IN')} by {ver.created_by_name || 'Staff'} ({ver.created_by_role || 'staff'})
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        loadSavedDocumentIntoEditor(ver, versionHistory);
                        setShowVersionsModal(false);
                      }}
                    >
                      Load Version
                    </button>
                    <a
                      href={`/api/documents/${ver.id}/pdf?download=true`}
                      className="btn btn-sm btn-primary"
                      style={{ textDecoration: 'none' }}
                    >
                      ⬇️ PDF
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <style jsx>{`
        .vdc-doc-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          align-items: center;
        }
        .vdc-doc-workspace-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
          gap: var(--space-lg);
          align-items: start;
        }
        .vdc-doc-preview-sticky {
          position: sticky;
          top: calc(var(--topbar-height) + 16px);
        }
        .vdc-receipt-row {
          display: grid;
          grid-template-columns: minmax(140px, 1fr) 64px 96px 96px 32px;
          gap: 6px;
          align-items: center;
        }
        .vdc-patient-form-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
          gap: 10px;
        }
        @media (min-width: 520px) {
          .vdc-patient-name-field {
            grid-column: span 2;
          }
        }
        @media (max-width: 1120px) {
          .vdc-doc-workspace-grid {
            grid-template-columns: 1fr;
          }
          .vdc-doc-preview-sticky {
            position: static;
          }
        }
        @media (max-width: 640px) {
          .vdc-doc-actions > button {
            flex: 1 1 calc(50% - 4px);
            justify-content: center;
          }
          .vdc-receipt-row {
            grid-template-columns: 1fr 1fr;
          }
          .vdc-receipt-row > :first-child {
            grid-column: span 2;
          }
        }
      `}</style>
    </div>
  );
}
