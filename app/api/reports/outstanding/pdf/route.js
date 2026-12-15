import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { generateOutstandingReportPDF } from '@/lib/pdf';
import { requireRoles } from '@/lib/api-auth';

export async function GET(request) {
  try {
    const { errorResponse } = requireRoles(request, ['admin', 'super_admin', 'accountant']);
    if (errorResponse) return errorResponse;

    const supabase = getServerDB();

    // Fetch active patients, treatments, and payments in parallel
    const [
      { data: patients, error: patientsError },
      { data: treatments, error: txError },
      { data: payments, error: payError }
    ] = await Promise.all([
      supabase
        .from('patients')
        .select('id, name, phone, email')
        .eq('is_deleted', 0),
      supabase
        .from('treatments')
        .select('patient_id, cost'),
      supabase
        .from('payments')
        .select('patient_id, amount')
        .then(res => res.error ? { data: [], error: null } : res),
    ]);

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
    const outstandingPatients = patients
      .map(p => {
        const billing = patientBilling[p.id] || { billed: 0, paid: 0 };
        const pending = Math.max(0, billing.billed - billing.paid);
        return {
          ...p,
          totalBilled: billing.billed,
          totalPaid: billing.paid,
          pending
        };
      })
      .filter(p => p.pending > 0.01) // ignore negligible dust values
      .sort((a, b) => b.pending - a.pending); // sort highest outstanding first

    // 4. Fetch settings
    const { data: settings } = await supabase
      .from('settings')
      .select('*')
      .eq('id', 1)
      .single();

    // 5. Generate Landscape PDF Report
    const pdfBuffer = await generateOutstandingReportPDF({
      patients: outstandingPatients,
      settings: settings || undefined
    });

    const filename = `outstanding-payments-report-${new Date().toISOString().split('T')[0]}.pdf`;
    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Content-Length': pdfBuffer.length.toString(),
        'Cache-Control': 'private, no-cache',
      },
    });

  } catch (error) {
    console.error('[OutstandingPDF] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
