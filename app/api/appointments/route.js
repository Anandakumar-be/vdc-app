import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { requireModulePermission } from '@/lib/api-auth';
import { invalidateClinicCache } from '@/lib/server-cache';

export async function GET(request) {
  try {
    const { errorResponse } = await requireModulePermission(request, 'appointments', 'view');
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim();
    const startDate = searchParams.get('startDate')?.trim();
    const endDate = searchParams.get('endDate')?.trim();
    const limitParam = parseInt(searchParams.get('limit') || '0', 10);

    const supabase = getServerDB();
    let query = supabase
      .from('appointments')
      .select('id, patient_id, patient_name, date, time, duration, type, status, notes, created_at')
      .order('date', { ascending: false });

    if (startDate) {
      query = query.gte('date', startDate);
    }
    if (endDate) {
      query = query.lte('date', endDate);
    }
    if (search) {
      query = query.or(`patient_name.ilike.%${search}%,notes.ilike.%${search}%,type.ilike.%${search}%`);
    }
    if (Number.isFinite(limitParam) && limitParam > 0) {
      query = query.limit(Math.min(limitParam, 300));
    }

    const { data: appointments, error } = await query;

    if (error) throw error;
    return NextResponse.json(appointments || []);
  } catch (error) {
    console.error('[Appointments:GET] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { errorResponse } = await requireModulePermission(request, 'appointments', 'create');
    if (errorResponse) return errorResponse;

    const supabase = getServerDB();
    const body = await request.json();
    const id = `apt-${uuidv4().substring(0, 8)}`;
    
    const { data: appointment, error } = await supabase
      .from('appointments')
      .insert([
        {
          id,
          patient_id: body.patientId || body.patient_id,
          patient_name: body.patientName || body.patient_name || 'Patient',
          date: body.date,
          time: body.time,
          duration: body.duration ? parseInt(body.duration) : 30,
          type: body.type || 'checkup',
          status: body.status || 'confirmed',
          notes: body.notes || ''
        }
      ])
      .select()
      .single();

    if (error) throw error;

    // Log Activity
    await supabase.from('activity_log').insert([
      {
        id: Math.random().toString(36).substring(2, 9),
        text: `New appointment scheduled: ${appointment.patient_name}`,
        subtext: `${appointment.date} at ${appointment.time} (${appointment.type})`,
        color: 'blue',
        patient_id: appointment.patient_id
      }
    ]);
    
    invalidateClinicCache();
    return NextResponse.json(appointment, { status: 201 });
  } catch (error) {
    console.error('[Appointments:POST] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
