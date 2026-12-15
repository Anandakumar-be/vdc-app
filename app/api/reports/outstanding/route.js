import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { requireRoles } from '@/lib/api-auth';

export async function GET(request) {
  try {
    const { errorResponse } = requireRoles(request, ['admin', 'super_admin', 'accountant']);
    if (errorResponse) return errorResponse;

    const supabase = getServerDB();

    // Fetch active patients, treatments, and payments in parallel
    let [
      { data: patients, error: patientsError },
      { data: treatments, error: txError },
      { data: payments, error: payError }
    ] = await Promise.all([
      supabase
        .from('patients')
        .select('id, name, phone, email, due_date')
        .eq('is_deleted', 0),
      supabase
        .from('treatments')
        .select('patient_id, cost'),
      supabase
        .from('payments')
        .select('patient_id, amount')
        .then(res => res.error ? { data: [], error: null } : res),
    ]);

    if (patientsError?.code === '42703') {
      const fallback = await supabase
        .from('patients')
        .select('id, name, phone, email')
        .eq('is_deleted', 0);
      patients = fallback.data;
      patientsError = fallback.error;
    }

    if (patientsError) throw patientsError;
    if (txError) throw txError;
    if (payError) throw payError;

    // Aggregates map
    const patientBilling = {};
    (treatments || []).forEach(tx => {
      if (!patientBilling[tx.patient_id]) {
        patientBilling[tx.patient_id] = { billed: 0, paid: 0 };
      }
      patientBilling[tx.patient_id].billed += parseFloat(tx.cost) || 0;
    });

    (payments || []).forEach(p => {
      if (!patientBilling[p.patient_id]) {
        patientBilling[p.patient_id] = { billed: 0, paid: 0 };
      }
      patientBilling[p.patient_id].paid += parseFloat(p.amount) || 0;
    });

    // Match with patients and filter outstanding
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
      .filter(p => p.pending > 0.01) // ignore negligible dust values
      .sort((a, b) => b.pending - a.pending); // sort highest outstanding first

    return NextResponse.json(outstandingPatients);
  } catch (error) {
    console.error('[OutstandingJSON] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
