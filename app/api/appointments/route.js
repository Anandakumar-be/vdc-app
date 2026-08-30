import { getDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

export async function GET() {
  try {
    const supabase = getDB();
    const { data: appointments, error } = await supabase
      .from('appointments')
      .select('*')
      .order('date', { ascending: false });

    if (error) throw error;
    return NextResponse.json(appointments || []);
  } catch (error) {
    console.error('[Appointments:GET] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const supabase = getDB();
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
    
    return NextResponse.json(appointment, { status: 201 });
  } catch (error) {
    console.error('[Appointments:POST] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
