import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { requireRoles } from '@/lib/api-auth';
import { getCachedValue, getUserCacheKey, setCachedValue } from '@/lib/server-cache';

export async function GET(request) {
  try {
    const { user, errorResponse } = requireRoles(request, ['admin', 'super_admin', 'accountant']);
    if (errorResponse) return errorResponse;

    const cacheKey = getUserCacheKey(user, 'reports_outstanding');
    const cached = getCachedValue(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: { 'Cache-Control': 'private, no-store' } });
    }

    const supabase = getServerDB();

    // Fetch treatments & payments first (far smaller than 5,458 patients)
    const [
      { data: treatments, error: txError },
      { data: payments, error: payError }
    ] = await Promise.all([
      supabase.from('treatments').select('patient_id, cost'),
      supabase
        .from('payments')
        .select('patient_id, amount')
        .then(res => res.error ? { data: [], error: null } : res),
    ]);

    if (txError) throw txError;
    if (payError) throw payError;

    const patientBilling = {};
    (treatments || []).forEach(tx => {
      if (!tx.patient_id) return;
      if (!patientBilling[tx.patient_id]) {
        patientBilling[tx.patient_id] = { billed: 0, paid: 0 };
      }
      patientBilling[tx.patient_id].billed += parseFloat(tx.cost) || 0;
    });

    (payments || []).forEach(p => {
      if (!p.patient_id) return;
      if (!patientBilling[p.patient_id]) {
        patientBilling[p.patient_id] = { billed: 0, paid: 0 };
      }
      patientBilling[p.patient_id].paid += parseFloat(p.amount) || 0;
    });

    const candidateIds = Object.entries(patientBilling)
      .filter(([, b]) => b.billed - b.paid > 0.01)
      .map(([pid]) => pid);

    if (candidateIds.length === 0) {
      setCachedValue(cacheKey, [], 15000);
      return NextResponse.json([], { headers: { 'Cache-Control': 'private, no-store' } });
    }

    // Fetch only patients who actually have pending balances
    let patients = [];
    for (let i = 0; i < candidateIds.length; i += 200) {
      const batchIds = candidateIds.slice(i, i + 200);
      let { data, error: patientsError } = await supabase
        .from('patients')
        .select('id, name, phone, email, due_date')
        .eq('is_deleted', 0)
        .in('id', batchIds);

      if (patientsError?.code === '42703') {
        const fallback = await supabase
          .from('patients')
          .select('id, name, phone, email')
          .eq('is_deleted', 0)
          .in('id', batchIds);
        data = fallback.data;
        patientsError = fallback.error;
      }

      if (patientsError) throw patientsError;
      if (data) patients.push(...data);
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const outstandingPatients = patients
      .map(p => {
        const billing = patientBilling[p.id] || { billed: 0, paid: 0 };
        const pending = Math.max(0, billing.billed - billing.paid);

        let status = 'PAID';
        if (billing.billed > 0) {
          if (billing.paid === 0) status = 'UNPAID';
          else if (billing.paid < billing.billed) status = 'PARTIALLY PAID';
        }
        if (pending > 0.01 && p.due_date && todayStr > p.due_date) {
          status = 'OVERDUE';
        }

        return {
          ...p,
          totalBilled: billing.billed,
          totalPaid: billing.paid,
          pending,
          status
        };
      })
      .filter(p => p.pending > 0.01)
      .sort((a, b) => b.pending - a.pending);

    setCachedValue(cacheKey, outstandingPatients, 15000);
    return NextResponse.json(outstandingPatients, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[OutstandingJSON] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
