/**
 * Shared pure helpers for Victoria Dental Care Discharge Summary & Receipt Module.
 * Safe for both client components and server routes.
 */

export const CLINIC_OFFICIAL = {
  clinicName: 'Victoria Dental Care',
  doctorName: 'Dr. S. Ezhil Ethel Selvam, BDS, FICOI',
  headerDoctorLine: 'Dr. S. Ezhil Ethel Selvam, B.D.S',
  mobile: '97891 24195',
  addressLine1: 'No.1/334, Injambakkam, Chennai - 600 115',
  addressLine2: 'Opp : Suga Jeeva Peeralayam (Amadhi Koil)',
  email: 'victoriadentalcare2015@gmail.com',
};

export const DOCUMENT_LABELS = {
  en: {
    dischargeSummary: 'Discharge Summary',
    receipt: 'Receipt',
    date: 'Date',
    patientName: 'Patient Name',
    ageSex: 'Age & Sex',
    fileNumber: 'File Number',
    chiefComplaint: 'Chief Complaint',
    diagnosis: 'Diagnosis',
    advisedTreatmentPlan: 'Advised Treatment Plan',
    treatmentDone: 'Treatment Done',
    description: 'Description',
    qtyUnitPrice: 'Quantity / Unit Price',
    amount: 'Amount',
    total: 'Total',
    forLabel: 'For',
    signatureHint: 'Authorized Signature & Clinic Stamp',
    receiptPatientRef: 'Patient',
  },
  ta: {
    dischargeSummary: 'சிகிச்சை நிறைவுச் சுருக்கம்',
    receipt: 'கட்டண ரசீது',
    date: 'தேதி',
    patientName: 'நோயாளி பெயர்',
    ageSex: 'வயது & பாலினம்',
    fileNumber: 'கோப்பு எண்',
    chiefComplaint: 'முதன்மைப் புகார்',
    diagnosis: 'நோயறிதல்',
    advisedTreatmentPlan: 'பரிந்துரைக்கப்பட்ட சிகிச்சைத் திட்டம்',
    treatmentDone: 'செய்யப்பட்ட சிகிச்சை',
    description: 'விவரம்',
    qtyUnitPrice: 'எண்ணிக்கை / அலகு விலை',
    amount: 'தொகை',
    total: 'மொத்தத் தொகை',
    forLabel: 'சார்பாக',
    signatureHint: 'மருத்துவர் கையொப்பம் & மருத்துவமனை முத்திரை',
    receiptPatientRef: 'நோயாளி',
  },
  bilingual: {
    dischargeSummary: 'Discharge Summary / சிகிச்சை நிறைவுச் சுருக்கம்',
    receipt: 'Receipt / கட்டண ரசீது',
    date: 'Date / தேதி',
    patientName: 'Patient Name / நோயாளி பெயர்',
    ageSex: 'Age & Sex / வயது & பாலினம்',
    fileNumber: 'File Number / கோப்பு எண்',
    chiefComplaint: 'Chief Complaint / முதன்மைப் புகார்',
    diagnosis: 'Diagnosis / நோயறிதல்',
    advisedTreatmentPlan: 'Advised Treatment Plan / பரிந்துரைக்கப்பட்ட சிகிச்சைத் திட்டம்',
    treatmentDone: 'Treatment Done / செய்யப்பட்ட சிகிச்சை',
    description: 'Description / விவரம்',
    qtyUnitPrice: 'Qty / Unit Price (அலகு)',
    amount: 'Amount / தொகை',
    total: 'Total / மொத்தம்',
    forLabel: 'For / சார்பாக',
    signatureHint: 'Authorized Signature & Clinic Stamp',
    receiptPatientRef: 'Patient / நோயாளி',
  },
};

export const DEFAULT_SECTION_ORDER = [
  'chiefComplaint',
  'diagnosis',
  'advisedTreatmentPlan',
  'treatmentDone',
];

export function formatIndianCurrency(value) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDisplayDate(dateStr) {
  if (!dateStr) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }
  const isoMatch = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  }
  return String(dateStr).trim();
}

export function buildDocumentFilename(documentType = 'both', { fileNumber = '', documentNumber = '', documentDate = '' } = {}) {
  const prefix =
    documentType === 'discharge_summary'
      ? 'VDC_Discharge_Summary'
      : documentType === 'receipt'
      ? 'VDC_Receipt'
      : 'VDC_Complete_Document';

  const rawTag = String(fileNumber || documentNumber || documentDate || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return rawTag ? `${prefix}_${rawTag}.pdf` : `${prefix}.pdf`;
}

/**
 * Extracts trailing clinic file numbers commonly embedded in VDC patient names
 * (e.g., " KIRUBA 5251" -> { cleanName: "Kiruba", fileNumber: "5251" },
 *  "ANANDAKUMAR (3698)" -> { cleanName: "Anandakumar", fileNumber: "3698" }).
 */
export function parsePatientDefaults(patient) {
  if (!patient) {
    return {
      name: '',
      age: '',
      sex: '',
      fileNumber: '',
      phone: '',
    };
  }

  const rawName = String(patient.name || '').trim();
  let cleanName = rawName;
  let fileNumber = String(patient.file_number || patient.fileNumber || '').trim();

  if (!fileNumber) {
    const parenMatch = rawName.match(/^(.*?)\s*\((\d{3,6})\)\s*$/);
    const spaceNumMatch = rawName.match(/^(.*?)\s+(\d{3,6})\s*$/);
    if (parenMatch && parenMatch[1].trim()) {
      cleanName = parenMatch[1].trim();
      fileNumber = parenMatch[2];
    } else if (spaceNumMatch && spaceNumMatch[1].trim()) {
      cleanName = spaceNumMatch[1].trim();
      fileNumber = spaceNumMatch[2];
    }
  }

  // Format all-caps names neatly to Title Case while preserving honorifics
  if (cleanName && cleanName === cleanName.toUpperCase() && /[A-Z]/.test(cleanName)) {
    cleanName = cleanName
      .toLowerCase()
      .replace(/\b([a-z])/g, (m, c) => c.toUpperCase());
  }

  // Fix missing space after honorifics like Mrs.Jenitha -> Mrs. Jenitha
  cleanName = cleanName.replace(/\b(Mr|Mrs|Ms|Miss|Dr|Master|Smt)\.([A-Za-z])/gi, '$1. $2');

  let sex = '';
  const rawGender = String(patient.gender || '').trim().toLowerCase();
  if (rawGender === 'male' || rawGender === 'm') sex = 'M';
  else if (rawGender === 'female' || rawGender === 'f') sex = 'F';
  else if (rawGender) sex = patient.gender.trim();

  const age = patient.age != null && patient.age !== '' ? String(patient.age) : '';

  return {
    name: cleanName,
    age,
    sex,
    fileNumber,
    phone: patient.phone || '',
  };
}

export function formatAgeAndSex(age, sex) {
  const cleanAge = String(age || '').trim();
  const cleanSex = String(sex || '').trim();
  if (cleanAge && cleanSex) return `${cleanAge}/${cleanSex}`;
  if (cleanAge) return `${cleanAge} Years`;
  if (cleanSex) return cleanSex;
  return 'Not specified';
}

/**
 * Flags contradictions between honorific title, age, and gender without silently changing user input.
 */
export function detectPatientContradictions({ name = '', age = '', sex = '' }) {
  const warnings = [];
  const trimmedName = String(name || '').trim();
  const normalizedSex = String(sex || '').trim().toLowerCase();
  const numericAge = parseInt(String(age || '').replace(/[^0-9]/g, ''), 10);

  const isMaleSex = normalizedSex === 'm' || normalizedSex === 'male';
  const isFemaleSex = normalizedSex === 'f' || normalizedSex === 'female';

  const femaleTitleMatch = trimmedName.match(/^(Mrs|Ms|Miss|Smt|Kumari)\.?\s+/i);
  const maleTitleMatch = trimmedName.match(/^(Mr|Sri|Thiru)\.?\s+/i);
  const childTitleMatch = trimmedName.match(/^(Master|Baby)\.?\s+/i);

  if (femaleTitleMatch && isMaleSex) {
    warnings.push({
      code: 'TITLE_GENDER_MISMATCH',
      severity: 'error',
      message: `Contradiction detected: Title "${femaleTitleMatch[1]}." indicates female, but Sex is set to "${sex}". Please verify before generating PDF.`,
    });
  }

  if (maleTitleMatch && isFemaleSex) {
    warnings.push({
      code: 'TITLE_GENDER_MISMATCH',
      severity: 'error',
      message: `Contradiction detected: Title "${maleTitleMatch[1]}." indicates male, but Sex is set to "${sex}". Please verify before generating PDF.`,
    });
  }

  if (childTitleMatch && Number.isFinite(numericAge) && numericAge >= 18) {
    warnings.push({
      code: 'TITLE_AGE_MISMATCH',
      severity: 'warning',
      message: `Age check: Pediatric title "${childTitleMatch[1]}" used with adult age (${numericAge}). Please confirm.`,
    });
  }

  if (/^Mrs\.?\s+/i.test(trimmedName) && Number.isFinite(numericAge) && numericAge > 0 && numericAge < 15) {
    warnings.push({
      code: 'TITLE_AGE_MISMATCH',
      severity: 'warning',
      message: `Age check: Title "Mrs." used with age ${numericAge}. Please verify age and title.`,
    });
  }

  if (Number.isFinite(numericAge) && (numericAge < 0 || numericAge > 120)) {
    warnings.push({
      code: 'INVALID_AGE',
      severity: 'error',
      message: `Age "${numericAge}" is outside normal range (0–120). Please verify.`,
    });
  }

  return warnings;
}

/**
 * Extracts FDI / dental tooth numbers (11-18, 21-28, 31-38, 41-48, 51-55, 61-65, 71-75, 81-85).
 */
export function extractToothNumbers(text) {
  if (!text) return [];
  const matches = String(text).match(/\b([1-4][1-8]|[5-8][1-5])\b/g) || [];
  return Array.from(new Set(matches));
}

/**
 * Normalizes receipt items, calculates totals, and flags any arithmetic discrepancies.
 */
export function validateReceiptItems(items = [], manualTotalInput = null) {
  const normalizedItems = [];
  const mismatches = [];
  let computedTotal = 0;

  (Array.isArray(items) ? items : []).forEach((item, idx) => {
    const desc = String(item?.description || '').trim();
    const rawQty = item?.quantity;
    const rawUnit = item?.unitPrice;
    const rawAmount = item?.amount;

    const hasQty = rawQty !== '' && rawQty !== null && rawQty !== undefined;
    const hasUnit = rawUnit !== '' && rawUnit !== null && rawUnit !== undefined;
    const qty = hasQty ? Number(rawQty) : 1;
    const unitPrice = hasUnit ? Number(rawUnit) : (rawAmount !== '' && rawAmount !== undefined && rawAmount !== null ? Number(rawAmount) : 0);

    const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 1;
    const safeUnit = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
    const expectedLineTotal = Math.round(safeQty * safeUnit * 100) / 100;

    let enteredLineTotal = expectedLineTotal;
    if (rawAmount !== '' && rawAmount !== null && rawAmount !== undefined && Number.isFinite(Number(rawAmount))) {
      enteredLineTotal = Math.round(Number(rawAmount) * 100) / 100;
      if (hasQty && hasUnit && Math.abs(enteredLineTotal - expectedLineTotal) > 0.01) {
        mismatches.push({
          row: idx + 1,
          description: desc || `Item #${idx + 1}`,
          expected: expectedLineTotal,
          entered: enteredLineTotal,
          message: `Row ${idx + 1} (${desc || 'Item'}): ${safeQty} × ${formatIndianCurrency(safeUnit)} = ${formatIndianCurrency(expectedLineTotal)}, but entered amount is ${formatIndianCurrency(enteredLineTotal)}.`,
        });
      }
    }

    if (desc || expectedLineTotal > 0 || enteredLineTotal > 0) {
      const authoritativeAmount = hasQty && hasUnit ? expectedLineTotal : enteredLineTotal;
      computedTotal = Math.round((computedTotal + authoritativeAmount) * 100) / 100;
      normalizedItems.push({
        description: desc,
        quantity: hasQty ? safeQty : (hasUnit ? 1 : null),
        unitPrice: hasUnit ? safeUnit : null,
        amount: authoritativeAmount,
        enteredAmount: enteredLineTotal,
      });
    }
  });

  if (
    manualTotalInput !== null &&
    manualTotalInput !== undefined &&
    manualTotalInput !== '' &&
    Number.isFinite(Number(manualTotalInput))
  ) {
    const manualTotal = Math.round(Number(manualTotalInput) * 100) / 100;
    if (Math.abs(manualTotal - computedTotal) > 0.01) {
      mismatches.push({
        row: null,
        description: 'Grand Total',
        expected: computedTotal,
        entered: manualTotal,
        message: `Total mismatch: Itemized charges sum to ${formatIndianCurrency(computedTotal)}, but entered total is ${formatIndianCurrency(manualTotal)}.`,
      });
    }
  }

  return {
    items: normalizedItems,
    computedTotal,
    mismatches,
    hasMismatch: mismatches.length > 0,
  };
}
