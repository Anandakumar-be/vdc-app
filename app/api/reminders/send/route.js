import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db';
import { sendWhatsAppReminder, generateAppointmentWhatsAppMessage } from '@/lib/whatsapp';

export async function POST(request) {
  try {
    const body = await request.json();
    const { patientPhone, patientName, appointmentTime, appointmentDate, appointmentType } = body;

    if (!patientPhone || !patientName) {
      return NextResponse.json({ error: 'patientPhone and patientName are required' }, { status: 400 });
    }

    const supabase = getDB();
    const { data: settings, error } = await supabase
      .from('settings')
      .select('whatsapp_template, whatsapp_enabled')
      .eq('id', 1)
      .single();

    // Check if WhatsApp reminders are globally disabled
    if (settings && settings.whatsapp_enabled === false) {
      return NextResponse.json({ success: false, message: 'WhatsApp reminders are disabled in settings' });
    }

    let message = '';
    if (settings?.whatsapp_template || settings?.reminder_template) {
      const template = settings.whatsapp_template || settings.reminder_template;
      message = template
        .replace(/\[Name\]/g, patientName)
        .replace(/\[Date\]/g, appointmentDate || '')
        .replace(/\[Time\]/g, appointmentTime || '10:00 AM')
        .replace(/\[Type\]/g, appointmentType || '')
        .replace(/\[Treatment\]/g, appointmentType || '');
    } else {
      message = generateAppointmentWhatsAppMessage({
        patientName,
        appointmentDate,
        appointmentTime,
        appointmentType
      });
    }

    const result = await sendWhatsAppReminder(patientPhone, message);

    return NextResponse.json(result);
  } catch (error) {
    console.error('[Reminders Send API] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
