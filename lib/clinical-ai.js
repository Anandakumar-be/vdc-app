import {
  detectPatientContradictions,
  extractToothNumbers,
  validateReceiptItems,
} from './document-helpers.js';

/**
 * Cleans basic typography, missing spaces, repeated consecutive words, and punctuation.
 */
function cleanBaseText(raw) {
  if (!raw) return '';
  let text = String(raw)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    // Fix missing space after list prefix e.g. "1.Chronic" -> "1. Chronic"
    .replace(/(^|\n)\s*(\d+)\s*\.?\s*([A-Za-z\u0B80-\u0BFF])/g, (_, p1, num, ch) => `${p1}${num}. ${ch}`)
    // Fix "4 . Filling" -> "4. Filling"
    .replace(/(^|\n)\s*(\d+)\s+\./g, '$1$2.')
    // Fix missing space after honorifics "Mrs.Jenitha" -> "Mrs. Jenitha"
    .replace(/\b(Mr|Mrs|Ms|Miss|Dr|Master|Smt)\.([A-Za-z])/gi, '$1. $2')
    // Fix comma spacing "36,37" -> "36, 37"
    .replace(/,([^\s\d]|(?=\d{2}))/g, ', $1')
    // Fix extra space before punctuation
    .replace(/\s+([,.;:!?])/g, '$1')
    // Remove accidental consecutive duplicate words (case-insensitive)
    .replace(/\b([A-Za-z]+)\s+\1\b/gi, '$1')
    .trim();

  // Remove trailing comma if sentence ends with comma
  text = text.replace(/,+$/, '').trim();
  return text;
}

/**
 * Formats a tooth list cleanly: "36,37" -> "teeth 36 and 37", "36" -> "tooth 36"
 */
function formatToothPhraseEnglish(rawTeeth) {
  const nums = String(rawTeeth)
    .split(/[\s,&and]+/i)
    .map((s) => s.trim())
    .filter((s) => /^\d{2}$/.test(s));
  if (nums.length === 0) return rawTeeth.trim();
  if (nums.length === 1) return `tooth ${nums[0]}`;
  if (nums.length === 2) return `teeth ${nums[0]} and ${nums[1]}`;
  return `teeth ${nums.slice(0, -1).join(', ')}, and ${nums[nums.length - 1]}`;
}

function formatToothNumbersTamil(rawTeeth) {
  const nums = String(rawTeeth)
    .split(/[\s,&and]+/i)
    .map((s) => s.trim())
    .filter((s) => /^\d{2}$/.test(s));
  if (nums.length === 0) return rawTeeth.trim();
  if (nums.length === 1) return `பல் எண் ${nums[0]}`;
  return `பல் எண்கள் ${nums.join(', ')}`;
}

function splitNumberedList(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((x) => cleanBaseText(x)).filter(Boolean);
  }
  const text = String(raw).trim();
  if (!text) return [];
  // Split by newlines or inline numbered markers like "1. ... 2. ..."
  const lines = text
    .replace(/\s+(?=\d+\.\s*[A-Za-z\u0B80-\u0BFF])/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\s*\d+\s*[\.\)]\s*/, '').trim())
    .map((line) => cleanBaseText(line))
    .filter(Boolean);
  return lines;
}

function ensureSentenceEnding(text) {
  if (!text) return '';
  const trimmed = text.trim().replace(/,+$/, '');
  if (!trimmed) return '';
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

function formatChiefComplaintEnglish(raw) {
  let text = cleanBaseText(raw);
  if (!text) return '';
  // Skip if purely Tamil script (let Tamil formatter handle)
  if (/[\u0B80-\u0BFF]/.test(text) && !/[A-Za-z]/.test(text)) {
    return ensureSentenceEnding(text);
  }

  text = text
    .replace(/^patient\s+complains?\s+of\s+/i, 'The patient presented with ')
    .replace(/^c\/o\s+/i, 'The patient presented with ')
    .replace(/^chief\s+complaint\s*:?\s*/i, '')
    .replace(/\b(in|over|on|near)\s+(lower|upper)\s+(left|right)\b/gi, '$1 the $2-$3')
    .replace(/\blower\s+left\b/gi, 'lower-left')
    .replace(/\blower\s+right\b/gi, 'lower-right')
    .replace(/\bupper\s+left\b/gi, 'upper-left')
    .replace(/\bupper\s+right\b/gi, 'upper-right')
    .replace(/\bback\s+tooth\s+region\b/gi, 'posterior tooth region')
    .replace(/\bback\s+teeth\s+region\b/gi, 'posterior teeth region')
    .replace(/\bfront\s+tooth\s+region\b/gi, 'anterior tooth region')
    .replace(/\bfront\s+teeth\s+region\b/gi, 'anterior teeth region')
    .replace(/\bregion\s+of\s+jaw\b/gi, 'region of the jaw')
    .replace(/\btoothache\b/gi, 'dental pain')
    .replace(/\bxray\b/gi, 'X-ray')
    .replace(/\bswelling\s+in\b/gi, 'swelling in');

  if (!/^the patient\b/i.test(text) && /^(pain|swelling|sensitivity|bleeding|mobility|broken|fractured|discomfort)/i.test(text)) {
    text = `The patient presented with ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  }

  return ensureSentenceEnding(text);
}

function formatDiagnosisItemEnglish(raw) {
  let text = cleanBaseText(raw);
  if (!text) return '';
  if (/[\u0B80-\u0BFF]/.test(text) && !/[A-Za-z]/.test(text)) return text;

  text = text
    .replace(/\bchronic\s+pulpitis\b/gi, 'Chronic pulpitis')
    .replace(/\bacute\s+pulpitis\b/gi, 'Acute pulpitis')
    .replace(/\bapical\s+periodontitis\b/gi, 'Apical periodontitis')
    .replace(/\bdental\s+caries\b/gi, 'Dental caries')
    .replace(/\bgrossly\s+decayed\b/gi, 'Grossly decayed')
    .replace(/\btooth\s*#?\s*((?:\d{2}(?:\s*,\s*\d{2})*))/gi, (_, t) => formatToothPhraseEnglish(t));

  return ensureSentenceEnding(text);
}

const PROCEDURE_MAP = [
  { pattern: /\b(rct|root\s*canal(?:\s*treatment)?)\b/i, name: 'Root canal treatment (RCT)' },
  { pattern: /\b(post\s*(?:and|&)\s*core)\b/i, name: 'Post and core restoration' },
  { pattern: /\b(crown\s*cementation)\b/i, name: 'Crown cementation' },
  { pattern: /\b(crown(?:\s*placement)?)\b/i, name: 'Crown placement' },
  { pattern: /\b(tooth\s*prep(?:aration)?)\b/i, name: 'Tooth preparation' },
  { pattern: /\b(composite\s*(?:filling|restoration))\b/i, name: 'Composite restoration' },
  { pattern: /\b(gic\s*(?:filling|restoration)|glass\s*ionomer)\b/i, name: 'Glass ionomer cement (GIC) restoration' },
  { pattern: /\b(amalgam\s*(?:filling|restoration))\b/i, name: 'Amalgam restoration' },
  { pattern: /\b(filling)\b/i, name: 'Dental restoration' },
  { pattern: /\b(scaling(?:\s*(?:and|&)\s*polishing)?)\b/i, name: 'Oral prophylaxis (scaling)' },
  { pattern: /\b(extraction|ext)\b/i, name: 'Dental extraction' },
  { pattern: /\b(impaction)\b/i, name: 'Surgical disimpaction' },
  { pattern: /\b(implant)\b/i, name: 'Dental implant placement' },
  { pattern: /\b(x-?ray|iopa|opg)\b/i, name: 'Radiographic evaluation (X-ray)' },
];

function extractTeethClause(text) {
  const m = text.match(/\b(?:in|on|for|at|wrt|tooth|teeth)?\s*((?:\d{2}(?:\s*[,&]\s*\d{2})*))\s*$/i)
    || text.match(/\b(?:in|on|for|at|wrt|tooth|teeth)\s+((?:\d{2}(?:\s*[,&]\s*\d{2})*))/i);
  return m ? m[1] : null;
}

function formatAdvisedItemEnglish(raw) {
  let text = cleanBaseText(raw);
  if (!text) return '';
  if (/[\u0B80-\u0BFF]/.test(text) && !/[A-Za-z]/.test(text)) return ensureSentenceEnding(text);

  const teeth = extractTeethClause(text);
  for (const proc of PROCEDURE_MAP) {
    if (proc.pattern.test(text)) {
      // Check if extra non-boilerplate qualifiers exist (e.g. "under LA", "PFM", "zirconia")
      const lower = text.toLowerCase();
      const hasCrownType = /\b(pfm|zirconia|ceramic|metal)\b/i.exec(lower);
      const procLabel = hasCrownType ? `${hasCrownType[1].toUpperCase()} ${proc.name.toLowerCase()}` : proc.name;
      if (teeth) {
        return `${procLabel} was advised for ${formatToothPhraseEnglish(teeth)}.`;
      }
      // Make sure we don't drop remaining meaningful words if procedure wasn't standalone
      if (/^(patient\s+)?advised\b/i.test(text)) {
        return `${procLabel} was advised.`;
      }
    }
  }

  text = text
    .replace(/^patient\s+advised\s+/i, '')
    .replace(/^advised\s+(?:for\s+)?/i, '')
    .replace(/\b(\d{2}(?:\s*,\s*\d{2})+)\b/g, (m) => formatToothPhraseEnglish(m));

  return ensureSentenceEnding(
    /was advised/i.test(text) ? text : `${text} was advised`
  );
}

function formatDoneItemEnglish(raw) {
  let text = cleanBaseText(raw);
  if (!text) return '';
  if (/[\u0B80-\u0BFF]/.test(text) && !/[A-Za-z]/.test(text)) return ensureSentenceEnding(text);

  const teeth = extractTeethClause(text);
  const isCompletedVerb = /\b(cementation|restoration|filling|preparation|extraction|scaling|implant)\b/i.test(text) && !/\btooth\s*prep/i.test(text);
  const verb = isCompletedVerb ? 'was completed on' : 'was performed on';

  for (const proc of PROCEDURE_MAP) {
    if (proc.pattern.test(text)) {
      const laMatch = /\b(under\s+la|under\s+local\s+anesthesia)\b/i.test(text) ? ' under local anesthesia' : '';
      if (teeth) {
        return `${proc.name} ${verb} ${formatToothPhraseEnglish(teeth)}${laMatch}.`;
      }
      if (/\bdone\b/i.test(text)) {
        return `${proc.name} was completed${laMatch}.`;
      }
    }
  }

  text = text
    .replace(/\bdone\b/gi, 'was completed')
    .replace(/\b(\d{2}(?:\s*,\s*\d{2})+)\b/g, (m) => formatToothPhraseEnglish(m));

  return ensureSentenceEnding(text);
}

/**
 * Tamil clinical formatter: cleans Tamil text and provides accurate clinical phrasing
 * without inventing diagnoses or altering tooth numbers.
 */
function translateClinicalPhraseToTamil(englishFormatted, kind) {
  if (!englishFormatted) return '';
  let t = cleanBaseText(englishFormatted);

  // If already contains Tamil script, clean spacing/punctuation and preserve exact meaning
  if (/[\u0B80-\u0BFF]/.test(t) && !/[A-Za-z]{4,}/.test(t)) {
    return t.replace(/\s+/g, ' ').trim();
  }

  if (kind === 'chiefComplaint') {
    const lower = t.toLowerCase();
    const parts = [];
    if (lower.includes('lower-left') || lower.includes('lower left')) parts.push('கீழ் இடது');
    else if (lower.includes('lower-right') || lower.includes('lower right')) parts.push('கீழ் வலது');
    else if (lower.includes('upper-left') || lower.includes('upper left')) parts.push('மேல் இடது');
    else if (lower.includes('upper-right') || lower.includes('upper right')) parts.push('மேல் வலது');

    if (lower.includes('posterior') || lower.includes('back tooth')) parts.push('பின்பல்');
    else if (lower.includes('anterior') || lower.includes('front tooth')) parts.push('முன்பல்');

    const symptoms = [];
    if (lower.includes('pain') || lower.includes('ache')) symptoms.push('வலி');
    if (lower.includes('swelling')) symptoms.push('வீக்கம்');
    if (lower.includes('sensitivity')) symptoms.push('கூச்சம்');
    if (lower.includes('bleeding')) symptoms.push('இரத்தக்கசிவு');

    if (parts.length > 0 && symptoms.length > 0) {
      const teeth = extractToothNumbers(t);
      const toothSuffix = teeth.length ? ` (${formatToothNumbersTamil(teeth.join(', '))})` : '';
      return `நோயாளிக்கு ${parts.join(' ')} தாடைப் பகுதியில் ${symptoms.join(' மற்றும் ')} இருப்பதாகத் தெரிவித்தார்${toothSuffix}.`;
    }
  }

  if (kind === 'diagnosis') {
    const lower = t.toLowerCase();
    const teeth = extractToothNumbers(t);
    const toothSuffix = teeth.length ? ` (${formatToothNumbersTamil(teeth.join(', '))})` : '';
    if (lower.includes('chronic pulpitis')) return `நாட்பட்ட பல் நரம்பு அழற்சி (Chronic pulpitis)${toothSuffix}.`;
    if (lower.includes('acute pulpitis')) return `கடுமையான பல் நரம்பு அழற்சி (Acute pulpitis)${toothSuffix}.`;
    if (lower.includes('apical periodontitis')) return `பல் வேர் நுனி அழற்சி (Apical periodontitis)${toothSuffix}.`;
    if (lower.includes('dental caries') || lower.includes('caries')) return `பல் சொத்தை (Dental caries)${toothSuffix}.`;
  }

  const teeth = extractToothNumbers(t);
  const toothTamil = teeth.length ? `${formatToothNumbersTamil(teeth.join(', '))}-க்கு ` : '';

  if (kind === 'advised') {
    if (/root canal|rct/i.test(t)) return `${toothTamil}வேர் சிகிச்சை (RCT) செய்யப் பரிந்துரைக்கப்பட்டது.`;
    if (/post and core/i.test(t)) return `${toothTamil}போஸ்ட் அண்ட் கோர் (Post and core) சிகிச்சை பரிந்துரைக்கப்பட்டது.`;
    if (/crown/i.test(t)) return `${toothTamil}பல் கிரீடம் (Crown) பொருத்தப் பரிந்துரைக்கப்பட்டது.`;
    if (/extraction/i.test(t)) return `${toothTamil}பல் எடுக்கப் பரிந்துரைக்கப்பட்டது.`;
    if (/scaling/i.test(t)) return `பல் சுத்திகரிப்பு (Scaling) செய்யப் பரிந்துரைக்கப்பட்டது.`;
  }

  if (kind === 'done') {
    if (/tooth preparation/i.test(t)) return `${toothTamil}பல் கிரீடத்திற்கான பல் தயார்படுத்தல் (Tooth preparation) செய்யப்பட்டது.`;
    if (/root canal|rct/i.test(t)) return `${toothTamil}வேர் சிகிச்சை (RCT) செய்யப்பட்டது.`;
    if (/post and core/i.test(t)) return `${toothTamil}போஸ்ட் அண்ட் கோர் (Post and core) சிகிச்சை செய்யப்பட்டது.`;
    if (/crown cementation/i.test(t)) return `${toothTamil}பல் கிரீடம் (Crown) நிரந்தரமாகப் பொருத்தப்பட்டது.`;
    if (/composite/i.test(t)) return `${toothTamil}காம்போசிட் பல் நிரப்புதல் (Composite filling) செய்யப்பட்டது.`;
    if (/extraction/i.test(t)) return `${toothTamil}பல் எடுக்கப்பட்டது.`;
    if (/scaling/i.test(t)) return `பல் சுத்திகரிப்பு (Scaling) செய்யப்பட்டது.`;
  }

  // Fallback: keep cleaned text intact without losing clinical terms or tooth numbers
  return ensureSentenceEnding(t);
}

function formatReceiptDescription(raw, language) {
  let desc = cleanBaseText(raw)
    .replace(/^\d+\s*[\.\)]\s*/, '')
    .replace(/\s*:\s*$/, '')
    .trim();
  if (!desc) return '';

  // Clean shorthand like "Crown 3500@2" -> "Crown"
  desc = desc.replace(/\s+\d+(?:\.\d+)?\s*@\s*\d+\s*$/i, '').replace(/\s+\d+\s*@\s*\d+(?:\.\d+)?\s*$/i, '').trim();

  const lower = desc.toLowerCase();
  let en = desc;
  if (lower === 'rct') en = 'Root Canal Treatment (RCT)';
  else if (lower === 'xray' || lower === 'x ray' || lower === 'x-ray') en = 'Dental X-ray';
  else if (lower === 'filling') en = 'Dental Filling';
  else if (lower === 'medicine' || lower === 'medicines') en = 'Medications';
  else if (lower === 'post and core') en = 'Post and Core Restoration';
  else if (lower === 'crown') en = 'Dental Crown';
  else if (lower === 'consultation') en = 'Consultation';
  else {
    en = desc.charAt(0).toUpperCase() + desc.slice(1);
    en = en.replace(/\bxray\b/gi, 'X-ray').replace(/\brct\b/gi, 'RCT');
  }

  if (language === 'en') return en;

  const taMap = {
    'Consultation': 'மருத்துவ ஆலோசனை',
    'Root Canal Treatment (RCT)': 'வேர் சிகிச்சை (RCT)',
    'Post and Core Restoration': 'போஸ்ட் அண்ட் கோர் சிகிச்சை',
    'Dental Filling': 'பல் நிரப்புதல்',
    'Dental Crown': 'பல் கிரீடம்',
    'Dental X-ray': 'எக்ஸ்-ரே பரிசோதனை',
    'Medications': 'மருந்துகள்',
  };
  const ta = taMap[en] || en;

  if (language === 'ta') return ta;
  if (ta === en) return en;
  return `${en} / ${ta}`;
}

/**
 * Deterministic Clinical Dental NLP Formatter.
 * Guarantees clinical safety: never invents diagnoses/treatments/meds or changes tooth numbers.
 */
export function formatClinicalDocumentDeterministic(input) {
  const language = ['en', 'ta', 'bilingual'].includes(input?.language) ? input.language : 'en';
  const patient = input?.patient || {};
  const clinical = input?.clinical || {};
  const receiptItemsRaw = Array.isArray(input?.receiptItems) ? input.receiptItems : [];

  const cleanPatientName = cleanBaseText(patient.name || '');

  const rawComplaint = cleanBaseText(clinical.chiefComplaint || '');
  const rawDiagnosis = splitNumberedList(clinical.diagnosis);
  const rawAdvised = splitNumberedList(clinical.advisedTreatmentPlan);
  const rawDone = splitNumberedList(clinical.treatmentDone);

  const enComplaint = formatChiefComplaintEnglish(rawComplaint);
  const enDiagnosis = rawDiagnosis.map(formatDiagnosisItemEnglish);
  const enAdvised = rawAdvised.map(formatAdvisedItemEnglish);
  const enDone = rawDone.map(formatDoneItemEnglish);

  const formatByLang = (enVal, rawVal, kind) => {
    if (language === 'en') return enVal;
    const taVal = translateClinicalPhraseToTamil(enVal || rawVal, kind);
    if (language === 'ta') return taVal;
    // Bilingual: English + Tamil
    if (!enVal && !taVal) return '';
    if (taVal && enVal && taVal !== enVal) return `${enVal}\n${taVal}`;
    return enVal || taVal;
  };

  const formattedChiefComplaint = formatByLang(enComplaint, rawComplaint, 'chiefComplaint');
  const formattedDiagnosis = enDiagnosis.map((item, i) => formatByLang(item, rawDiagnosis[i], 'diagnosis'));
  const formattedAdvised = enAdvised.map((item, i) => formatByLang(item, rawAdvised[i], 'advised'));
  const formattedDone = enDone.map((item, i) => formatByLang(item, rawDone[i], 'done'));

  const formattedReceiptItems = receiptItemsRaw.map((item) => ({
    ...item,
    description: formatReceiptDescription(item?.description || '', language),
  }));

  const changes = [];
  if (cleanPatientName !== (patient.name || '').trim()) {
    changes.push({ field: 'Patient Name', before: patient.name, after: cleanPatientName });
  }
  if (rawComplaint && formattedChiefComplaint !== (clinical.chiefComplaint || '').trim()) {
    changes.push({ field: 'Chief Complaint', before: clinical.chiefComplaint, after: formattedChiefComplaint });
  }
  if (rawDiagnosis.length && formattedDiagnosis.join('\n') !== rawDiagnosis.join('\n')) {
    changes.push({ field: 'Diagnosis', before: rawDiagnosis.join(' | '), after: formattedDiagnosis.join(' | ') });
  }
  if (rawAdvised.length && formattedAdvised.join('\n') !== rawAdvised.join('\n')) {
    changes.push({ field: 'Advised Treatment Plan', before: rawAdvised.join(' | '), after: formattedAdvised.join(' | ') });
  }
  if (rawDone.length && formattedDone.join('\n') !== rawDone.join('\n')) {
    changes.push({ field: 'Treatment Done', before: rawDone.join(' | '), after: formattedDone.join(' | ') });
  }

  return {
    patientName: cleanPatientName,
    clinical: {
      chiefComplaint: formattedChiefComplaint,
      diagnosis: formattedDiagnosis,
      advisedTreatmentPlan: formattedAdvised,
      treatmentDone: formattedDone,
    },
    receiptItems: formattedReceiptItems,
    changes,
  };
}

/**
 * Verifies strict clinical safety rules on any AI-generated output:
 * - No tooth numbers added, dropped, or altered
 * - No empty clinical fields hallucinated
 * - Contradictions and arithmetic mismatches always surfaced
 */
export function verifyClinicalSafety(originalInput, candidateOutput) {
  const safetyViolations = [];

  const checkSectionTeeth = (label, rawText, newText) => {
    const origTeeth = extractToothNumbers(Array.isArray(rawText) ? rawText.join(' ') : rawText);
    const nextTeeth = extractToothNumbers(Array.isArray(newText) ? newText.join(' ') : newText);
    const missing = origTeeth.filter((t) => !nextTeeth.includes(t));
    const added = nextTeeth.filter((t) => !origTeeth.includes(t));
    if (missing.length > 0 || added.length > 0) {
      safetyViolations.push(`${label}: tooth numbers mismatch (missing: ${missing.join(',') || 'none'}, added: ${added.join(',') || 'none'})`);
    }
  };

  const origClinical = originalInput?.clinical || {};
  const nextClinical = candidateOutput?.clinical || {};

  // Ensure empty sections were not invented
  if (!String(origClinical.chiefComplaint || '').trim() && String(nextClinical.chiefComplaint || '').trim()) {
    safetyViolations.push('Chief Complaint was empty in input; AI must not invent clinical statements.');
  }
  if (splitNumberedList(origClinical.diagnosis).length === 0 && (nextClinical.diagnosis || []).length > 0) {
    safetyViolations.push('Diagnosis was empty in input; AI must not invent diagnoses.');
  }
  if (splitNumberedList(origClinical.advisedTreatmentPlan).length === 0 && (nextClinical.advisedTreatmentPlan || []).length > 0) {
    safetyViolations.push('Advised Treatment Plan was empty in input; AI must not invent treatments.');
  }
  if (splitNumberedList(origClinical.treatmentDone).length === 0 && (nextClinical.treatmentDone || []).length > 0) {
    safetyViolations.push('Treatment Done was empty in input; AI must not assume advised procedures were completed.');
  }

  checkSectionTeeth('Chief Complaint', origClinical.chiefComplaint, nextClinical.chiefComplaint);
  checkSectionTeeth('Diagnosis', origClinical.diagnosis, nextClinical.diagnosis);
  checkSectionTeeth('Advised Treatment Plan', origClinical.advisedTreatmentPlan, nextClinical.advisedTreatmentPlan);
  checkSectionTeeth('Treatment Done', origClinical.treatmentDone, nextClinical.treatmentDone);

  return {
    safe: safetyViolations.length === 0,
    safetyViolations,
  };
}

async function callExternalLLMIfConfigured(input) {
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const openAiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openAiKey) return null;

  const systemPrompt = `You are a clinical dental documentation editor for Victoria Dental Care.
Rewrite and format the provided dental clinical notes and receipt descriptions with impeccable grammar, punctuation, spacing, and clinical terminology.
Target language: ${input.language === 'ta' ? 'Tamil (Unicode)' : input.language === 'bilingual' ? 'Bilingual (English followed by Tamil translation on next line)' : 'English'}.

CRITICAL CLINICAL SAFETY RULES (VIOLATION IS UNACCEPTABLE):
1. NEVER invent a diagnosis, treatment, medication name, or dosage.
2. NEVER change, add, or remove any tooth numbers (FDI numbers like 36, 37, 43, 44 must remain identical).
3. NEVER assume a procedure was completed just because it was advised. Keep Advised Treatment Plan and Treatment Done strictly separate.
4. NEVER alter the clinical meaning.
5. If a field is empty, return empty string / empty array.
6. Remove accidental duplicate words and fix missing spaces or punctuation.

Return ONLY valid JSON with keys:
{
  "patientName": string,
  "clinical": {
    "chiefComplaint": string,
    "diagnosis": string[],
    "advisedTreatmentPlan": string[],
    "treatmentDone": string[]
  },
  "receiptDescriptions": string[]
}`;

  const userPayload = JSON.stringify({
    patientName: input.patient?.name || '',
    clinical: {
      chiefComplaint: input.clinical?.chiefComplaint || '',
      diagnosis: splitNumberedList(input.clinical?.diagnosis),
      advisedTreatmentPlan: splitNumberedList(input.clinical?.advisedTreatmentPlan),
      treatmentDone: splitNumberedList(input.clinical?.treatmentDone),
    },
    receiptDescriptions: (input.receiptItems || []).map((i) => i.description || ''),
  });

  try {
    if (geminiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nINPUT:\n${userPayload}` }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return { engine: 'gemini', parsed: JSON.parse(text) };
      }
    }

    if (openAiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPayload },
          ],
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content;
        if (text) return { engine: 'openai', parsed: JSON.parse(text) };
      }
    }
  } catch (err) {
    console.warn('[ClinicalAI] External LLM call failed, using deterministic Clinical NLP engine:', err?.message);
  }

  return null;
}

/**
 * Main AI formatting + clinical safety + contradiction + arithmetic validation pipeline.
 */
export async function runClinicalAIFormat(input) {
  const deterministic = formatClinicalDocumentDeterministic(input);
  let formatted = deterministic;
  let engine = 'clinical-nlp';

  const llmRes = await callExternalLLMIfConfigured(input);
  if (llmRes && llmRes.parsed) {
    const candidate = {
      patientName: llmRes.parsed.patientName || deterministic.patientName,
      clinical: {
        chiefComplaint: llmRes.parsed.clinical?.chiefComplaint ?? deterministic.clinical.chiefComplaint,
        diagnosis: Array.isArray(llmRes.parsed.clinical?.diagnosis)
          ? llmRes.parsed.clinical.diagnosis
          : deterministic.clinical.diagnosis,
        advisedTreatmentPlan: Array.isArray(llmRes.parsed.clinical?.advisedTreatmentPlan)
          ? llmRes.parsed.clinical.advisedTreatmentPlan
          : deterministic.clinical.advisedTreatmentPlan,
        treatmentDone: Array.isArray(llmRes.parsed.clinical?.treatmentDone)
          ? llmRes.parsed.clinical.treatmentDone
          : deterministic.clinical.treatmentDone,
      },
      receiptItems: (input.receiptItems || []).map((item, idx) => ({
        ...item,
        description:
          (Array.isArray(llmRes.parsed.receiptDescriptions) && llmRes.parsed.receiptDescriptions[idx]) ||
          deterministic.receiptItems[idx]?.description ||
          item.description,
      })),
    };

    const safety = verifyClinicalSafety(input, candidate);
    if (safety.safe) {
      formatted = {
        ...candidate,
        changes: deterministic.changes,
      };
      engine = llmRes.engine;
    } else {
      console.warn('[ClinicalAI] LLM output rejected by clinical safety verifier:', safety.safetyViolations);
    }
  }

  const contradictionWarnings = detectPatientContradictions({
    name: formatted.patientName || input?.patient?.name,
    age: input?.patient?.age,
    sex: input?.patient?.sex,
  });

  const receiptValidation = validateReceiptItems(
    formatted.receiptItems,
    input?.manualTotal
  );

  const warnings = [
    ...contradictionWarnings,
    ...receiptValidation.mismatches.map((m) => ({
      code: 'ARITHMETIC_MISMATCH',
      severity: 'error',
      message: m.message,
    })),
  ];

  return {
    engine,
    formatted: {
      patientName: formatted.patientName,
      clinical: formatted.clinical,
      receiptItems: receiptValidation.items,
      computedTotal: receiptValidation.computedTotal,
    },
    changes: formatted.changes,
    warnings,
    hasWarnings: warnings.length > 0,
    hasErrors: warnings.some((w) => w.severity === 'error'),
  };
}
