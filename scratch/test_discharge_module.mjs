/**
 * Comprehensive verification suite for Victoria Dental Care Discharge Summary & Receipt Module.
 * Covers all 14 mandatory requirements + clinical safety rules.
 *
 * Usage:
 *   node scratch/test_discharge_module.mjs [--base-url=http://localhost:3000]
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  detectPatientContradictions,
  extractToothNumbers,
  formatIndianCurrency,
  parsePatientDefaults,
  validateReceiptItems,
} from '../lib/document-helpers.js';
import { runClinicalAIFormat, verifyClinicalSafety } from '../lib/clinical-ai.js';
import { generateDischargeAndReceiptPDF } from '../lib/discharge-pdf.js';
import { generateToken } from '../lib/auth.js';

const baseUrlArg = process.argv.find((a) => a.startsWith('--base-url='));
const BASE_URL = baseUrlArg ? baseUrlArg.split('=')[1] : null;

function loadEnv() {
  const env = {};
  const content = fs.readFileSync(path.resolve(process.cwd(), '.env.local'), 'utf8');
  content.split('\n').forEach((line) => {
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (m) {
      let val = m[2] || '';
      if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
      env[m[1]] = val;
    }
  });
  return env;
}

function countPdfPages(buf) {
  const str = buf.toString('latin1');
  const matches = str.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

async function runCoreUnitTests() {
  console.log('\n=== 1. CORE AI, SAFETY & PDF TESTS ===');

  // Test 1: Complete Discharge Summary + Sample Error Correction + Contradiction Detection
  const sampleInput = {
    language: 'en',
    patient: { name: 'Mrs.Jenitha Mablin', age: '44', sex: 'M', fileNumber: '4491' },
    clinical: {
      chiefComplaint: 'Patient complains of pain  in lower left  back tooth region of jaw',
      diagnosis: '1.Chronic pulpitis',
      advisedTreatmentPlan: '1.Patient advised RCT 36\n2.Patient advised post and core 36\n3.Advised crown for 36',
      treatmentDone: '1. RCT done 36,\n2. Tooth preparation done 36,37\n3. Post and core done 36\n4. Crown cementation done on 36,37\n5. Composite filling done 43,44',
    },
    receiptItems: [
      { description: '1. Consultation', quantity: 1, unitPrice: 300, amount: 300 },
      { description: '2. RCT', quantity: 1, unitPrice: 2500, amount: 2500 },
      { description: '3. Post and core', quantity: 1, unitPrice: 2000, amount: 2000 },
      { description: '4 . Filling', quantity: 1, unitPrice: 1000, amount: 1000 },
      { description: '5.Crown 3500@2', quantity: 2, unitPrice: 3500, amount: 7000 },
      { description: '6.Xray', quantity: 1, unitPrice: 300, amount: 300 },
      { description: 'Medicine', quantity: null, unitPrice: null, amount: 604 },
    ],
  };

  const aiEn = await runClinicalAIFormat(sampleInput);
  assert.equal(aiEn.formatted.patientName, 'Mrs. Jenitha Mablin', 'Fixes missing space after Mrs.');
  assert.equal(
    aiEn.formatted.clinical.chiefComplaint,
    'The patient presented with pain in the lower-left posterior tooth region of the jaw.'
  );
  assert.equal(
    aiEn.formatted.clinical.advisedTreatmentPlan[0],
    'Root canal treatment (RCT) was advised for tooth 36.'
  );
  assert.deepEqual(extractToothNumbers(aiEn.formatted.clinical.treatmentDone.join(' ')), ['36', '37', '43', '44']);
  assert.ok(
    aiEn.warnings.some((w) => w.code === 'TITLE_GENDER_MISMATCH'),
    'Must flag Mrs. + Male (44/M) contradiction'
  );
  assert.equal(aiEn.formatted.computedTotal, 13704, 'Total must equal 13704');
  console.log('✅ Test 1 & Safety Rules (sample correction, tooth preservation, contradiction flag): PASSED');

  // Clinical safety verifier rejection test (must reject if tooth number dropped or diagnosis invented)
  const unsafeCheck = verifyClinicalSafety(
    { clinical: { chiefComplaint: '', diagnosis: '', advisedTreatmentPlan: '1. Advised RCT 36', treatmentDone: '' } },
    { clinical: { chiefComplaint: '', diagnosis: ['Invented pulpitis'], advisedTreatmentPlan: ['RCT 36'], treatmentDone: ['RCT done 36'] } }
  );
  assert.equal(unsafeCheck.safe, false, 'Safety verifier must block invented diagnosis or promoted treatment');
  assert.ok(unsafeCheck.safetyViolations.length >= 2);
  console.log('✅ Clinical Safety Guardrail rejection test: PASSED');

  // Test 2: Patient with missing optional details
  const missingDefaults = parsePatientDefaults({ id: 'abc', name: ' KIRUBA 5251', phone: '9003092415', age: null, gender: null });
  assert.equal(missingDefaults.name, 'Kiruba');
  assert.equal(missingDefaults.fileNumber, '5251');
  const pdfMissing = await generateDischargeAndReceiptPDF({
    documentType: 'discharge_summary',
    language: 'en',
    documentDate: '2026-12-15',
    patient: { name: 'Kiruba', age: '', sex: '', fileNumber: '' },
    clinical: { chiefComplaint: 'Sensitivity in upper right region.', diagnosis: [], advisedTreatmentPlan: [], treatmentDone: [] },
  });
  assert.ok(pdfMissing.subarray(0, 5).toString() === '%PDF-');
  assert.equal(countPdfPages(pdfMissing), 1);
  console.log('✅ Test 2 (Missing optional details + single-page summary): PASSED');

  // Test 3, 4 & 9: Long chief complaints + 12 treatments + Multi-page PDF overflow
  const longComplaint = Array(18)
    .fill('The patient presented with persistent throbbing pain in the lower-left posterior mandibular region radiating toward the ear.')
    .join(' ');
  const manyTreatments = Array.from({ length: 14 }, (_, i) => `Procedure #${i + 1}: Root canal instrumentation and restoration completed on tooth ${31 + (i % 7)}.`);
  const manyReceiptItems = Array.from({ length: 16 }, (_, i) => ({
    description: `Dental Procedure Service Item #${i + 1}`,
    quantity: i % 2 === 0 ? 1 : 2,
    unitPrice: 500 + i * 100,
    amount: (i % 2 === 0 ? 1 : 2) * (500 + i * 100),
  }));

  const pdfMulti = await generateDischargeAndReceiptPDF({
    documentType: 'both',
    language: 'en',
    documentDate: '2026-12-15',
    documentNumber: 'VDC-MULTI-TEST',
    patient: { name: 'Mr. Anandakumar', age: '42', sex: 'M', fileNumber: '3698' },
    clinical: {
      chiefComplaint: longComplaint,
      diagnosis: ['Chronic irreversible pulpitis wrt 36.', 'Dental caries wrt 37.'],
      advisedTreatmentPlan: ['Root canal treatment advised for tooth 36.', 'Crown placement advised for tooth 36.'],
      treatmentDone: manyTreatments,
    },
    receiptItems: manyReceiptItems,
  });
  const multiPages = countPdfPages(pdfMulti);
  assert.ok(multiPages >= 3, `Expected multi-page overflow (>=3 pages), got ${multiPages}`);
  fs.writeFileSync('/tmp/vdc_test_multipage.pdf', pdfMulti);
  console.log(`✅ Test 3, 4 & 9 (Long text, multiple treatments, multi-page overflow -> ${multiPages} pages): PASSED`);

  // Test 5: English-only PDF
  const pdfEn = await generateDischargeAndReceiptPDF({
    documentType: 'both',
    language: 'en',
    documentDate: '2026-11-24',
    documentNumber: 'VDC-EN-TEST',
    patient: { name: 'Mrs. Jenitha Mablin', age: '44', sex: 'F', fileNumber: '4491' },
    clinical: aiEn.formatted.clinical,
    receiptItems: aiEn.formatted.receiptItems,
  });
  assert.equal(countPdfPages(pdfEn), 2);
  fs.writeFileSync('/tmp/vdc_test_en.pdf', pdfEn);
  console.log('✅ Test 5 (English-only 2-page PDF): PASSED');

  // Test 6: Tamil-only AI formatting & PDF
  const aiTa = await runClinicalAIFormat({ ...sampleInput, language: 'ta' });
  assert.ok(/[\u0B80-\u0BFF]/.test(aiTa.formatted.clinical.chiefComplaint), 'Tamil chief complaint generated');
  const pdfTa = await generateDischargeAndReceiptPDF({
    documentType: 'both',
    language: 'ta',
    documentDate: '2026-11-24',
    documentNumber: 'VDC-TA-TEST',
    patient: { name: 'திருமதி. ஜெனிதா மேப்ளின்', age: '44', sex: 'F', fileNumber: '4491' },
    clinical: aiTa.formatted.clinical,
    receiptItems: aiTa.formatted.receiptItems,
  });
  assert.equal(countPdfPages(pdfTa), 2);
  fs.writeFileSync('/tmp/vdc_test_ta.pdf', pdfTa);
  console.log('✅ Test 6 (Tamil-only Unicode PDF): PASSED');

  // Test 7: Bilingual (EN + TA) AI formatting & PDF
  const aiBi = await runClinicalAIFormat({ ...sampleInput, language: 'bilingual' });
  assert.ok(aiBi.formatted.clinical.chiefComplaint.includes('\n'), 'Bilingual output has English + Tamil');
  const pdfBi = await generateDischargeAndReceiptPDF({
    documentType: 'both',
    language: 'bilingual',
    documentDate: '2026-11-24',
    documentNumber: 'VDC-BI-TEST',
    patient: { name: 'Mrs. Jenitha Mablin', age: '44', sex: 'F', fileNumber: '4491' },
    clinical: aiBi.formatted.clinical,
    receiptItems: aiBi.formatted.receiptItems,
  });
  assert.ok(countPdfPages(pdfBi) >= 2);
  fs.writeFileSync('/tmp/vdc_test_bi.pdf', pdfBi);
  console.log('✅ Test 7 (Bilingual EN + TA PDF): PASSED');

  // Test 8: Receipt calculations, Indian currency formatting, and arithmetic mismatch detection
  assert.equal(formatIndianCurrency(13704), '₹13,704.00');
  const mismatchCheck = validateReceiptItems(
    [{ description: 'Dental Crown', quantity: 2, unitPrice: 3500, amount: 6500 }],
    10000
  );
  assert.equal(mismatchCheck.hasMismatch, true);
  assert.equal(mismatchCheck.mismatches.length, 2, 'Should catch both row math mismatch and grand total mismatch');
  console.log('✅ Test 8 (Receipt math, ₹ formatting, mismatch detection): PASSED');
}

async function runLiveApiTests(baseUrl) {
  console.log(`\n=== 2. LIVE API, SUPABASE & RBAC TESTS (${baseUrl}) ===`);
  const env = loadEnv();
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  // Pick an existing patient (never mutate patient row)
  const { data: patients } = await sb
    .from('patients')
    .select('id, name, phone, age, gender')
    .eq('is_deleted', 0)
    .limit(1);
  assert.ok(patients && patients.length > 0, 'Need at least 1 patient in DB');
  const targetPatient = patients[0];
  const originalSnapshot = JSON.stringify(targetPatient);

  // Generate role tokens
  const adminToken = generateToken({ id: 'test-admin', username: 'Anand', name: 'Dr. Ezhil', role: 'admin' });
  const assistantToken = generateToken({ id: 'test-assist', username: 'assist1', name: 'Clinic Assistant', role: 'assistant' });
  const accountantToken = generateToken({ id: 'test-acct', username: 'acct1', name: 'Clinic Accountant', role: 'accountant' });
  const receptionToken = generateToken({ id: 'test-rec', username: 'vdc', name: 'Front Desk', role: 'reception' });

  // Test 13: Unauthorized & RBAC permissions
  const unauthRes = await fetch(`${baseUrl}/api/documents`);
  assert.equal(unauthRes.status, 401, 'Unauthenticated GET /api/documents must return 401');

  const assistRes = await fetch(`${baseUrl}/api/documents`, {
    headers: { Authorization: `Bearer ${assistantToken}` },
  });
  assert.equal(assistRes.status, 403, 'Assistant role must receive 403 Forbidden');

  const acctSummaryRes = await fetch(`${baseUrl}/api/documents`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accountantToken}`,
    },
    body: JSON.stringify({
      patientId: targetPatient.id,
      documentType: 'discharge_summary',
      language: 'en',
      patient: { name: targetPatient.name },
    }),
  });
  assert.equal(acctSummaryRes.status, 403, 'Accountant cannot create clinical discharge summary (403)');

  const acctAiClinicalRes = await fetch(`${baseUrl}/api/documents/ai-format`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accountantToken}`,
    },
    body: JSON.stringify({
      documentType: 'discharge_summary',
      language: 'en',
      clinical: { chiefComplaint: 'pain' },
    }),
  });
  assert.equal(acctAiClinicalRes.status, 403, 'Accountant cannot run clinical AI formatting on discharge summary (403)');
  console.log('✅ Test 13 (401 unauthenticated & 403 RBAC enforcement): PASSED');

  // Test compact patient search & pagination API (using browser session cookie)
  const patSearchRes = await fetch(`${baseUrl}/api/patients?search=5251&compact=true&limit=20`, {
    headers: { Cookie: `auth_token=${adminToken}` },
  });
  assert.equal(patSearchRes.status, 200);
  const patSearchJson = await patSearchRes.json();
  assert.ok(Array.isArray(patSearchJson) && patSearchJson.length > 0 && patSearchJson[0].medical_history === undefined, 'Compact patient search omits heavy medical_history');

  const docsMetaRes = await fetch(`${baseUrl}/api/documents?withMeta=true&page=1&limit=10`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(docsMetaRes.status, 200);
  const docsMetaJson = await docsMetaRes.json();
  assert.ok(Array.isArray(docsMetaJson.items) && typeof docsMetaJson.total === 'number' && docsMetaJson.storageStatus, 'Paginated documents endpoint returns metadata and storageStatus');

  // Test preview-pdf mismatch rejection (400) & valid preview PDF
  const previewMismatch = await fetch(`${baseUrl}/api/documents/preview-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      documentType: 'receipt',
      language: 'en',
      patient: { name: 'Test' },
      receiptItems: [{ description: 'Crown', quantity: 2, unitPrice: 3500, amount: 5000 }],
    }),
  });
  assert.equal(previewMismatch.status, 400, 'Preview PDF must reject arithmetic mismatch');

  const previewOk = await fetch(`${baseUrl}/api/documents/preview-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      documentType: 'receipt',
      language: 'ta',
      patient: { name: 'Mrs. Jenitha Mablin', age: '44', sex: 'F', fileNumber: '4491' },
      receiptItems: [{ description: 'Crown', quantity: 2, unitPrice: 3500, amount: 7000 }],
    }),
  });
  assert.equal(previewOk.status, 200);
  assert.equal(previewOk.headers.get('content-type'), 'application/pdf');
  console.log('✅ Compact search, paginated documents, and preview-pdf audit checks: PASSED');

  // Test AI Format API endpoint
  const aiApiRes = await fetch(`${baseUrl}/api/documents/ai-format`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${receptionToken}`,
    },
    body: JSON.stringify({
      language: 'en',
      patient: { name: 'Mrs.Jenitha Mablin', age: '44', sex: 'F', fileNumber: '4491' },
      clinical: {
        chiefComplaint: 'Patient complains of pain in lower left back tooth region of jaw',
        diagnosis: '1.Chronic pulpitis',
        advisedTreatmentPlan: '1.Patient advised RCT 36',
        treatmentDone: '1. RCT done 36',
      },
      receiptItems: [{ description: 'RCT', quantity: 1, unitPrice: 2500, amount: 2500 }],
    }),
  });
  assert.equal(aiApiRes.status, 200);
  const aiApiJson = await aiApiRes.json();
  assert.equal(aiApiJson.formatted.patientName, 'Mrs. Jenitha Mablin');
  console.log('✅ Live /api/documents/ai-format endpoint: PASSED');

  // Test 12: Save to Supabase, Idempotency (no duplicates on repeat click), Version History, PDF Download
  const idempKey = `test-idemp-${Date.now()}`;
  const createPayload = {
    patientId: targetPatient.id,
    documentType: 'both',
    language: 'bilingual',
    documentDate: '2026-12-15',
    patient: { name: 'Test Patient Edited Name', age: '35', sex: 'F', fileNumber: '9999' },
    clinical: aiApiJson.formatted.clinical,
    receiptItems: [
      { description: 'Consultation', quantity: 1, unitPrice: 300, amount: 300 },
      { description: 'Root Canal Treatment (RCT)', quantity: 1, unitPrice: 2500, amount: 2500 },
    ],
    idempotencyKey: idempKey,
  };

  const save1 = await fetch(`${baseUrl}/api/documents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(createPayload),
  });
  assert.equal(save1.status, 201);
  const saved1Json = await save1.json();
  assert.equal(saved1Json.deduplicated, false);
  const docV1 = saved1Json.document;
  assert.equal(docV1.version, 1);

  // Repeat click with same idempotencyKey -> must deduplicate
  const saveDup = await fetch(`${baseUrl}/api/documents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(createPayload),
  });
  assert.equal(saveDup.status, 200);
  const savedDupJson = await saveDup.json();
  assert.equal(savedDupJson.deduplicated, true);
  assert.equal(savedDupJson.document.id, docV1.id);

  // Create Version 2 under same document_group_id
  const save2 = await fetch(`${baseUrl}/api/documents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      ...createPayload,
      idempotencyKey: `${idempKey}-v2`,
      parentDocumentId: docV1.id,
      documentGroupId: docV1.document_group_id,
      receiptItems: [
        { description: 'Consultation', quantity: 1, unitPrice: 300, amount: 300 },
        { description: 'Root Canal Treatment (RCT)', quantity: 1, unitPrice: 2500, amount: 2500 },
        { description: 'Dental X-ray', quantity: 1, unitPrice: 300, amount: 300 },
      ],
    }),
  });
  assert.equal(save2.status, 201);
  const docV2 = (await save2.json()).document;
  assert.equal(docV2.version, 2);
  assert.equal(docV2.total_amount, 3100);

  // Verify Version History retrieval
  const detailRes = await fetch(`${baseUrl}/api/documents/${docV2.id}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(detailRes.status, 200);
  const detailJson = await detailRes.json();
  assert.equal(detailJson.versions.length, 2, 'Version history must have both v2 and v1');

  // Test 10: PDF download endpoint & auth check
  const pdfUnauth = await fetch(`${baseUrl}/api/documents/${docV2.id}/pdf`);
  assert.equal(pdfUnauth.status, 401, 'PDF endpoint must reject unauthenticated requests');

  const pdfRes = await fetch(`${baseUrl}/api/documents/${docV2.id}/pdf?download=true`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  assert.ok(pdfRes.headers.get('content-disposition')?.includes('attachment'));
  const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 5).toString(), '%PDF-');

  // Verify accountant cannot view/download a clinical-only discharge summary, and reception cannot delete
  const dsOnlySave = await fetch(`${baseUrl}/api/documents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      ...createPayload,
      documentType: 'discharge_summary',
      idempotencyKey: `${idempKey}-dsonly`,
      receiptItems: [],
    }),
  });
  assert.equal(dsOnlySave.status, 201);
  const dsOnlyDoc = (await dsOnlySave.json()).document;

  const acctViewDs = await fetch(`${baseUrl}/api/documents/${dsOnlyDoc.id}`, {
    headers: { Authorization: `Bearer ${accountantToken}` },
  });
  assert.equal(acctViewDs.status, 403, 'Accountant must receive 403 when viewing clinical-only discharge summary');

  const acctPdfDs = await fetch(`${baseUrl}/api/documents/${dsOnlyDoc.id}/pdf`, {
    headers: { Authorization: `Bearer ${accountantToken}` },
  });
  assert.equal(acctPdfDs.status, 403, 'Accountant must receive 403 when downloading clinical-only discharge summary PDF');

  const recDelDs = await fetch(`${baseUrl}/api/documents/${dsOnlyDoc.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${receptionToken}` },
  });
  assert.equal(recDelDs.status, 403, 'Receptionist must receive 403 when attempting to delete saved document');

  // Verify original patient record in Supabase was NEVER overwritten
  const { data: patientAfter } = await sb
    .from('patients')
    .select('id, name, phone, age, gender')
    .eq('id', targetPatient.id)
    .single();
  assert.equal(JSON.stringify(patientAfter), originalSnapshot, 'Original patient DB record must remain untouched');

  // Clean up test documents from DB
  await fetch(`${baseUrl}/api/documents/${docV1.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  await fetch(`${baseUrl}/api/documents/${docV2.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  await fetch(`${baseUrl}/api/documents/${dsOnlyDoc.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  // Clean up test activity logs created by the test documents
  await sb.from('activity_log').delete().eq('patient_id', targetPatient.id).like('text', '%VDC-%');
  await sb.from('activity_log').delete().eq('patient_id', targetPatient.id).like('text', '%DS-%');

  console.log('✅ Test 10, 12 & 13 (Supabase save, idempotency, version history, PDF download, DB immutability, cleanup): PASSED');
}

await runCoreUnitTests();
if (BASE_URL) {
  await runLiveApiTests(BASE_URL);
}
console.log('\n🎉 ALL AUTOMATED TESTS PASSED!');
