/**
 * Shared Role-Based Access Control helpers for Discharge Summary & Receipt Module.
 * Pure JS (zero DB/server imports) so both API routes and Client Components share identical rules.
 */

export function normalizeClinicRole(rawRole) {
  const r = String(rawRole || '').toLowerCase().trim();
  if (!r) return '';
  if (r === 'superadmin' || r === 'super_admin') return 'super_admin';
  if (r === 'admin') return 'admin';
  if (r === 'doctor' || r === 'dentist') return 'doctor';
  if (r === 'reception' || r === 'receptionist' || r === 'front_desk') return 'receptionist';
  if (r === 'accountant' || r === 'billing') return 'accountant';
  if (r === 'assistant') return 'assistant';
  return r;
}

export function isAdminRole(rawRole) {
  const role = normalizeClinicRole(rawRole);
  return role === 'admin' || role === 'super_admin';
}

export function isDoctorRole(rawRole) {
  return normalizeClinicRole(rawRole) === 'doctor';
}

export function getDocumentPermissions(rawRole) {
  const role = normalizeClinicRole(rawRole);

  if (role === 'admin' || role === 'super_admin') {
    return {
      role,
      roleLabel: 'Administrator',
      canViewDocuments: true,
      canAccessClinicalSummary: true,
      canCreateSummary: true,
      canCreateReceipt: true,
      canCreateCombined: true,
      canEditClinical: true,
      canEditPatientDetails: true,
      canEditReceipt: true,
      canApproveClinical: true,
      canCustomizeSectionOrder: true,
      canUseAIFormat: true,
      canExportPDF: true,
      canDeleteDocuments: true,
      canImportTreatments: true,
      allowedCreateTypes: ['both', 'discharge_summary', 'receipt'],
    };
  }

  if (role === 'doctor') {
    return {
      role,
      roleLabel: 'Doctor',
      canViewDocuments: true,
      canAccessClinicalSummary: true,
      canCreateSummary: true,
      canCreateReceipt: true,
      canCreateCombined: true,
      canEditClinical: true,
      canEditPatientDetails: true,
      canEditReceipt: true,
      canApproveClinical: true,
      canCustomizeSectionOrder: true,
      canUseAIFormat: true,
      canExportPDF: true,
      canDeleteDocuments: false,
      canImportTreatments: true,
      allowedCreateTypes: ['both', 'discharge_summary', 'receipt'],
    };
  }

  if (role === 'receptionist') {
    return {
      role,
      roleLabel: 'Receptionist',
      canViewDocuments: true,
      canAccessClinicalSummary: true,
      canCreateSummary: false,
      canCreateReceipt: true,
      canCreateCombined: true, // Allowed only for patient/receipt updates without altering doctor-authorized clinical diagnoses/plans
      canEditClinical: false,
      canEditPatientDetails: true,
      canEditReceipt: true,
      canApproveClinical: false,
      canCustomizeSectionOrder: false,
      canUseAIFormat: true,
      canExportPDF: true,
      canDeleteDocuments: false,
      canImportTreatments: true,
      allowedCreateTypes: ['receipt', 'both'],
    };
  }

  if (role === 'accountant') {
    return {
      role,
      roleLabel: 'Accountant',
      canViewDocuments: true,
      canAccessClinicalSummary: false,
      canCreateSummary: false,
      canCreateReceipt: true,
      canCreateCombined: false,
      canEditClinical: false,
      canEditPatientDetails: true,
      canEditReceipt: true,
      canApproveClinical: false,
      canCustomizeSectionOrder: false,
      canUseAIFormat: true,
      canExportPDF: true,
      canDeleteDocuments: false,
      canImportTreatments: true,
      allowedCreateTypes: ['receipt'],
    };
  }

  return {
    role,
    roleLabel: role || 'Restricted',
    canViewDocuments: false,
    canAccessClinicalSummary: false,
    canCreateSummary: false,
    canCreateReceipt: false,
    canCreateCombined: false,
    canEditClinical: false,
    canEditPatientDetails: false,
    canEditReceipt: false,
    canApproveClinical: false,
    canCustomizeSectionOrder: false,
    canUseAIFormat: false,
    canExportPDF: false,
    canDeleteDocuments: false,
    canImportTreatments: false,
    allowedCreateTypes: [],
  };
}

export function normalizeClinicalList(val) {
  if (Array.isArray(val)) {
    return val.map((item) => String(item || '').trim()).filter(Boolean);
  }
  return String(val || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+[\.\)]\s*/, '').trim())
    .filter(Boolean);
}

export function redactDocumentForRole(doc, rawRole) {
  if (!doc) return null;
  if (normalizeClinicRole(rawRole) !== 'accountant') return doc;
  return {
    ...doc,
    clinical_data: {},
  };
}
