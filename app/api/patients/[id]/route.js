import { getDB } from '@/lib/db';
import { NextResponse } from 'next/server';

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
    const { id } = await params;
    const supabase = getDB();
    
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

    const { data: appointments } = await supabase
      .from('appointments')
      .select('*')
      .eq('patient_id', id)
      .order('date', { ascending: false });

    const { data: treatments } = await supabase
      .from('treatments')
      .select('*')
      .eq('patient_id', id)
      .order('date', { ascending: false });

    const { data: prescriptions } = await supabase
      .from('prescriptions')
      .select('*')
      .eq('patient_id', id)
      .order('date', { ascending: false });

    const { data: payments } = await supabase
      .from('payments')
      .select('*')
      .eq('patient_id', id)
      .order('payment_date', { ascending: false })
      .then(res => res.error ? { data: [] } : res);

    return NextResponse.json({ ...patientData, appointments, treatments, prescriptions, payments });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const supabase = getDB();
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
    
    return NextResponse.json(patient);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const permanent = searchParams.get('permanent') === 'true';
    const supabase = getDB();
    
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
    
    return NextResponse.json({ success: true, permanent });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
