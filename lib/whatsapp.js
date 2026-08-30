// WhatsApp Server-Side Dispatch via Twilio or Fallback
import { 
  validateUnicodeMessage, 
  generateAppointmentWhatsAppMessage 
} from './whatsapp-templates';

export * from './whatsapp-templates';

/**
 * Send a WhatsApp reminder message to a patient.
 */
export async function sendWhatsAppReminder(arg1, arg2) {
  let phone, message;

  if (typeof arg1 === 'string') {
    phone = arg1;
    message = arg2;
  } else {
    const { patientPhone, patientName, appointmentTime, appointmentDate, appointmentType } = arg1;
    phone = patientPhone;
    message = generateAppointmentWhatsAppMessage({
      patientName,
      appointmentDate,
      appointmentTime,
      appointmentType
    });
  }

  const validation = validateUnicodeMessage(message);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  // Twilio Integration (if configured in environment)
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER;

  if (accountSid && authToken && fromNumber) {
    try {
      const twilio = require('twilio');
      const client = twilio(accountSid, authToken);
      const cleanPhone = String(phone).replace(/\D/g, '');
      const toPhone = cleanPhone.startsWith('91') && cleanPhone.length === 12 ? cleanPhone : (cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone);
      
      const result = await client.messages.create({
        body: message,
        from: fromNumber,
        to: `whatsapp:+${toPhone}`,
      });

      return {
        success: true,
        sid: result.sid,
        message,
        demo: false,
      };
    } catch (error) {
      console.error(`[WhatsApp Reminder] Twilio Error:`, error.message);
      return {
        success: false,
        error: error.message,
      };
    }
  } else {
    // Local / Dev logger
    console.log(`[WhatsApp UTF-8 Reminder] To: ${phone}`);
    console.log(`[WhatsApp UTF-8 Reminder] Message:\n${message}`);

    return {
      success: true,
      sid: `MOCK_${Date.now()}`,
      message,
      demo: true,
    };
  }
}
