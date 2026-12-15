import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { generateToken } from '../lib/auth.js';
import {
  buildWhatsAppUrl,
  generateAppointmentWhatsAppMessage,
  validateUnicodeMessage,
} from '../lib/whatsapp-templates.js';

const BASE = process.argv[2] || 'http://localhost:3099';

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

const adminToken = generateToken({ id: 'admin1', username: 'Anand', name: 'Dr. Ezhil', role: 'admin' });
const receptionToken = generateToken({ id: 'rec1', username: 'vdc', name: 'Front Desk', role: 'reception' });
const accountantToken = generateToken({ id: 'acct1', username: 'acct', name: 'Accountant', role: 'accountant' });
const assistantToken = generateToken({ id: 'asst1', username: 'asst', name: 'Assistant', role: 'assistant' });

async function run() {
  console.log(`\n=== SECURITY, RBAC, CRUD & REGRESSION AUDIT (${BASE}) ===`);

  const env = loadEnv();
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  // Fetch an existing patient dynamically (no hardcoded IDs)
  const listRes = await fetch(`${BASE}/api/patients?compact=true&limit=1`, {
    headers: { Cookie: `auth_token=${adminToken}` },
  });
  assert.equal(listRes.status, 200);
  const sampleList = await listRes.json();
  assert.ok(Array.isArray(sampleList) && sampleList.length > 0, 'Need at least 1 patient in DB');
  const samplePatientId = sampleList[0].id;

  // 1. Unauthenticated API protection (must all return 401 JSON)
  const protectedApis = [
    '/api/backup/export',
    '/api/dashboard/stats',
    '/api/dashboard/revenue',
    '/api/dashboard/activity',
    '/api/reports/outstanding',
    '/api/reports/outstanding/pdf',
    '/api/reports/follow-ups',
    '/api/settings',
    '/api/patients?search=5251&compact=true&limit=5',
    '/api/appointments?limit=5',
    '/api/notifications',
    '/api/notifications/unread-count',
    '/api/documents',
  ];

  for (const ep of protectedApis) {
    const res = await fetch(`${BASE}${ep}`);
    assert.equal(res.status, 401, `Expected 401 for unauthenticated ${ep}, got ${res.status}`);
  }
  console.log(`✅ 1. Unauthenticated API blocking (401 on all ${protectedApis.length} protected endpoints): PASSED`);

  // 2. Role spoofing & RBAC enforcement
  const spoofStatsRes = await fetch(`${BASE}/api/dashboard/stats?role=admin`, {
    headers: { Authorization: `Bearer ${receptionToken}` },
  });
  assert.equal(spoofStatsRes.status, 200);
  const spoofStats = await spoofStatsRes.json();
  assert.equal(spoofStats.isAdmin, false, 'Query param ?role=admin must NEVER grant admin stats');
  assert.equal(spoofStats.revenue, 0);

  for (const ep of [
    '/api/backup/export',
    '/api/dashboard/revenue',
    '/api/reports/outstanding',
    '/api/reports/outstanding/pdf',
    '/api/reports/follow-ups',
  ]) {
    const res = await fetch(`${BASE}${ep}`, { headers: { Authorization: `Bearer ${receptionToken}` } });
    assert.equal(res.status, 403, `Expected 403 for receptionist on ${ep}, got ${res.status}`);
  }

  const settingsPostRec = await fetch(`${BASE}/api/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${receptionToken}` },
    body: JSON.stringify({ clinic_name: 'Hacked' }),
  });
  assert.equal(settingsPostRec.status, 403);

  const delPatientRec = await fetch(`${BASE}/api/patients/${samplePatientId}?permanent=true`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${receptionToken}` },
  });
  assert.equal(delPatientRec.status, 403, 'Receptionist must be blocked from permanent patient deletion');

  const acctRev = await fetch(`${BASE}/api/dashboard/revenue`, { headers: { Authorization: `Bearer ${accountantToken}` } });
  assert.equal(acctRev.status, 200);
  const acctAppt = await fetch(`${BASE}/api/appointments`, { headers: { Authorization: `Bearer ${accountantToken}` } });
  assert.equal(acctAppt.status, 403);
  const acctBackup = await fetch(`${BASE}/api/backup/export`, { headers: { Authorization: `Bearer ${accountantToken}` } });
  assert.equal(acctBackup.status, 403);

  const asstPay = await fetch(`${BASE}/api/patients/${samplePatientId}/payments`, {
    headers: { Authorization: `Bearer ${assistantToken}` },
  });
  assert.equal(asstPay.status, 403);
  const asstDoc = await fetch(`${BASE}/api/documents`, { headers: { Authorization: `Bearer ${assistantToken}` } });
  assert.equal(asstDoc.status, 403);

  const backupRes = await fetch(`${BASE}/api/backup/export`, { headers: { Authorization: `Bearer ${adminToken}` } });
  assert.equal(backupRes.status, 200);
  const backupJson = await backupRes.json();
  assert.ok(Array.isArray(backupJson.data?.staff));
  for (const s of backupJson.data.staff) {
    assert.equal(s.password_hash, undefined, 'Backup export must never include password_hash');
  }
  console.log('✅ 2. RBAC, anti-spoofing, and backup secret scrubbing: PASSED');

  // 3. Login validation, Logout, Patient CRUD, Appointment CRUD + Cleanup
  const badLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'nonexistent-user-audit', password: 'wrong' }),
  });
  assert.equal(badLogin.status, 401);

  const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: `auth_token=${adminToken}` },
  });
  assert.equal(logoutRes.status, 200);

  // Create temp patient, create temp appointment, verify both, then delete cleanly
  const tempPatientName = `AUDIT TEMP ${Date.now()}`;
  const createPatRes = await fetch(`${BASE}/api/patients`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `auth_token=${adminToken}` },
    body: JSON.stringify({
      name: tempPatientName,
      phone: '9999999999',
      age: 30,
      gender: 'Female',
    }),
  });
  assert.equal(createPatRes.status, 201);
  const createdPat = await createPatRes.json();
  assert.ok(createdPat.id);

  const createApptRes = await fetch(`${BASE}/api/appointments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `auth_token=${adminToken}` },
    body: JSON.stringify({
      patientId: createdPat.id,
      patientName: tempPatientName,
      date: '2026-12-30',
      time: '10:30',
      type: 'checkup',
      notes: 'Audit test appointment',
    }),
  });
  assert.equal(createApptRes.status, 201);
  const createdAppt = await createApptRes.json();
  assert.ok(createdAppt.id);

  const delApptRes = await fetch(`${BASE}/api/appointments/${createdAppt.id}`, {
    method: 'DELETE',
    headers: { Cookie: `auth_token=${adminToken}` },
  });
  assert.equal(delApptRes.status, 200);

  const delPatRes = await fetch(`${BASE}/api/patients/${createdPat.id}?permanent=true`, {
    method: 'DELETE',
    headers: { Cookie: `auth_token=${adminToken}` },
  });
  assert.equal(delPatRes.status, 200);

  // Clean up test activity logs
  await sb.from('activity_log').delete().eq('patient_id', createdPat.id);
  console.log('✅ 3. Auth endpoints, Patient CRUD, and Appointment CRUD + cleanup: PASSED');

  // 4. WhatsApp Bilingual (English + Tamil) + Emoji Unicode Verification
  const waMsg = generateAppointmentWhatsAppMessage({
    patientName: 'ஜெனிதா',
    appointmentDate: '2026-12-20',
    appointmentTime: '14:30',
    appointmentType: 'Root Canal',
  });
  const waValid = validateUnicodeMessage(waMsg);
  assert.equal(waValid.valid, true);
  assert.ok(waMsg.includes('அன்புள்ள') && waMsg.includes('சிகிச்சை') && waMsg.includes('🦷') && waMsg.includes('2:30 PM'));
  const waUrl = buildWhatsAppUrl('9876543210', waMsg);
  assert.ok(waUrl.startsWith('https://wa.me/919876543210?text='));
  console.log('✅ 4. WhatsApp bilingual (EN + TA) & emoji template validation: PASSED');

  // 5. Regression checks across all existing clinic module APIs
  const regressionGetEndpoints = [
    '/api/dashboard/stats',
    '/api/dashboard/revenue',
    '/api/dashboard/activity',
    '/api/patients?search=5251&compact=true&limit=10',
    `/api/patients/${samplePatientId}`,
    '/api/appointments?limit=10',
    '/api/follow-ups',
    '/api/reminders/history',
    '/api/reports/follow-ups',
    '/api/reports/outstanding',
    '/api/reports/inventory',
    '/api/inventory/items',
    '/api/expenses',
    '/api/expenses/categories',
    '/api/staff',
    '/api/notifications',
    '/api/notifications/unread-count',
    '/api/settings',
    '/api/documents?withMeta=true&page=1&limit=10',
  ];

  for (const ep of regressionGetEndpoints) {
    const res = await fetch(`${BASE}${ep}`, {
      headers: { Cookie: `auth_token=${adminToken}` },
    });
    assert.equal(res.status, 200, `Regression GET ${ep} failed with status ${res.status}`);
  }
  console.log(`✅ 5. Module API regression checks (${regressionGetEndpoints.length} endpoints returned 200): PASSED`);

  // 6. Page SSR route health checks
  const pageRoutes = [
    '/',
    '/dashboard/revenue',
    '/patients',
    `/patients/${samplePatientId}`,
    '/documents',
    '/appointments',
    '/reports/follow-ups',
    '/reports/reminders',
    '/reports/outstanding',
    '/inventory',
    '/expenses',
    '/staff',
    '/notifications',
    '/settings',
    '/login',
  ];

  for (const p of pageRoutes) {
    const res = await fetch(`${BASE}${p}`, {
      redirect: 'manual',
      headers: p === '/login' ? {} : { Cookie: `auth_token=${adminToken}` },
    });
    assert.equal(res.status, 200, `Page route ${p} returned status ${res.status}`);
  }
  console.log(`✅ 6. App page SSR checks (${pageRoutes.length} routes returned 200): PASSED`);

  console.log('\n🎉 FULL SECURITY, CRUD & REGRESSION AUDIT PASSED!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
