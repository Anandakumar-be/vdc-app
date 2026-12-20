import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { isDischargeDocPrescriptionRow, listDischargeDocuments } from '@/lib/discharge-documents-store';
import { requireModulePermission } from '@/lib/api-auth';
import { normalizeClinicRole, redactDocumentForRole } from '@/lib/document-rbac';
import { invalidateClinicCache } from '@/lib/server-cache';

function calculateAge(dobString) {
  if (!dobString) return null;
  const birthDate = new Date(dobString);
  if (isNaN(birthDate.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age >= 0 ? age : null;
}

export async function GET(request, { params }) {
  try {
    const { user, errorResponse } = await requireModulePermission(request, 'patients', 'view');
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const supabase = getServerDB();
    
    const { data: patient, error: patientError } = await supabase
      .from('patients')
      .select('*')
      .eq('id', id)
      .single();

    if (patientError || !patient) return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
    
    // Map medical_history to medicalHistory for frontend compatibility
    const patientData = {
      ...patient,
      medicalHistory: patient.medical_history
    };

    const [
      { data: appointments },
      { data: treatments },
      { data: rawPrescriptions },
      dischargeDocuments,
      { data: payments },
    ] = await Promise.all([
      supabase
        .from('appointments')
        .select('*')
        .eq('patient_id', id)
        .order('date', { ascending: false }),
      supabase
        .from('treatments')
        .select('*')
        .eq('patient_id', id)
        .order('date', { ascending: false }),
      supabase
        .from('prescriptions')
        .select('*')
        .eq('patient_id', id)
        .order('date', { ascending: false }),
      listDischargeDocuments({ patientId: id, limit: 50 }).catch(() => []),
      supabase
        .from('payments')
        .select('*')
        .eq('patient_id', id)
        .order('payment_date', { ascending: false })
        .then(res => res.error ? { data: [] } : res),
    ]);

    const prescriptions = (rawPrescriptions || []).filter(rx => !isDischargeDocPrescriptionRow(rx));
    const role = normalizeClinicRole(user?.role);
    const safeDischargeDocs = role === 'accountant'
      ? (dischargeDocuments || [])
          .filter(d => d.document_type !== 'discharge_summary')
          .map(d => redactDocumentForRole(d, role))
      : role === 'assistant'
      ? []
      : (dischargeDocuments || []);

    return NextResponse.json({
      ...patientData,
      appointments,
      treatments,
      prescriptions,
      dischargeDocuments: safeDischargeDocs,
      payments,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(request, { params }) {
  try {
    const { errorResponse } = await requireModulePermission(request, 'patients', 'edit');
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const supabase = getServerDB();
    const body = await request.json();

    const calculatedAge = body.dob ? calculateAge(body.dob) : (body.age ? parseInt(body.age, 10) : null);

    const updatePayload = {
      name: body.name,
      phone: body.phone || '',
      email: body.email || '',
      age: calculatedAge,
      gender: body.gender || null,
      address: body.address || '',
      medical_history: body.medicalHistory || ''
    };

    const { data, error } = await supabase
      .from('patients')
      .update(updatePayload)
      .eq('id', id)
      .select();

    if (error) throw error;
    
    const patient = {
      ...data[0],
      dob: body.dob || '',
      medicalHistory: data[0].medical_history
    };
    
    invalidateClinicCache();
    return NextResponse.json(patient);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const { searchParams } = new URL(request.url);
    const permanent = searchParams.get('permanent') === 'true';

    const { user, errorResponse } = await requireModulePermission(request, 'patients', 'delete');
    if (errorResponse) return errorResponse;

    if (permanent) {
      const role = String(user?.role || '').toLowerCase().trim();
      if (role !== 'admin' && role !== 'super_admin') {
        return NextResponse.json(
          { error: 'Permission Denied. Only administrators can permanently delete patient records.' },
          { status: 403 }
        );
      }
    }

    const { id } = await params;
    const supabase = getServerDB();
    
    if (permanent) {
      // Manual cascading delete
      await supabase.from('appointments').delete().eq('patient_id', id);
      await supabase.from('treatments').delete().eq('patient_id', id);
      await supabase.from('prescriptions').delete().eq('patient_id', id);
      await supabase.from('patients').delete().eq('id', id);
    } else {
      // Soft delete
      await supabase.from('patients').update({ is_deleted: 1 }).eq('id', id);
    }
    
    invalidateClinicCache();
    return NextResponse.json({ success: true, permanent });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
