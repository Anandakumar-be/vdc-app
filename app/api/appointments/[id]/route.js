import { NextResponse } from 'next/server';
import { getServerDB } from '@/lib/db';
import { requireModulePermission } from '@/lib/api-auth';
import { invalidateClinicCache } from '@/lib/server-cache';

export async function PUT(request, { params }) {
  const { errorResponse } = await requireModulePermission(request, 'appointments', 'edit');
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const body = await request.json();

  try {
    const supabase = getServerDB();
    const updateData = {};
    if (body.status !== undefined) updateData.status = body.status;
    if (body.date !== undefined) updateData.date = body.date;
    if (body.time !== undefined) updateData.time = body.time;
    if (body.duration !== undefined) updateData.duration = parseInt(body.duration);
    if (body.type !== undefined) updateData.type = body.type;
    if (body.notes !== undefined) updateData.notes = body.notes;
    if (body.patientName !== undefined || body.patient_name !== undefined) {
      updateData.patient_name = body.patientName || body.patient_name;
    }
    if (body.patientId !== undefined || body.patient_id !== undefined) {
      updateData.patient_id = body.patientId || body.patient_id;
    }

    const { data: updated, error } = await supabase
      .from('appointments')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    
    // Log activity
    await supabase.from('activity_log').insert([
      {
        id: Math.random().toString(36).substring(2, 9),
        text: `Appointment updated: ${updated.type || 'Appointment'}`,
        subtext: `Patient: ${updated.patient_name} on ${updated.date}`,
        color: 'blue',
        patient_id: updated.patient_id
      }
    ]);

    invalidateClinicCache();
    return NextResponse.json(updated);
  } catch (error) {
    console.error('[Appointments:PUT] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  const { errorResponse } = await requireModulePermission(request, 'appointments', 'delete');
  if (errorResponse) return errorResponse;

  const { id } = await params;

  try {
    const supabase = getServerDB();
    
    // Fetch details before delete for activity logging
    const { data: appt } = await supabase.from('appointments').select('*').eq('id', id).single();

    const { error } = await supabase.from('appointments').delete().eq('id', id);
    if (error) throw error;

    if (appt) {
      await supabase.from('activity_log').insert([
        {
          id: Math.random().toString(36).substring(2, 9),
          text: `Appointment cancelled: ${appt.patient_name}`,
          subtext: `${appt.date} at ${appt.time}`,
          color: 'blue',
          patient_id: appt.patient_id
        }
      ]);
    }

    invalidateClinicCache();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[Appointments:DELETE] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
