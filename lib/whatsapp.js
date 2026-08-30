// WhatsApp reminder integration via Twilio or WhatsApp Direct Web Links
// Clinic: Victoria Dental Care | Doctor: Dr. S. Ezhil Ethel Selvam

function formatTime12h(timeStr) {
  if (!timeStr) return '';
  if (timeStr.includes('AM') || timeStr.includes('PM') || timeStr.includes('am') || timeStr.includes('pm')) {
    return timeStr;
  }
  const parts = timeStr.split(':');
  if (parts.length < 2) return timeStr;
  const h = parseInt(parts[0]);
  const min = parts[1].substring(0, 2);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${min} ${ampm}`;
}

function formatDateDisplay(dateStr) {
  if (!dateStr) return '';
  try {
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length === 3) {
      const year = parts[0];
      const month = parseInt(parts[1], 10);
      const day = parseInt(parts[2], 10);
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${day} ${monthNames[month - 1]} ${year}`;
    }
  } catch (e) {
    // Fallback to raw string
  }
  return dateStr;
}

/**
 * Generate bilingual appointment confirmation message for Victoria Dental Care.
 */
export function generateAppointmentWhatsAppMessage({
  patientName = '',
  appointmentDate = '',
  appointmentTime = '',
  appointmentType = ''
}) {
  const name = (patientName || 'Patient').trim();
  const formattedDate = formatDateDisplay(appointmentDate);
  const formattedTime = formatTime12h(appointmentTime);
  
  let formattedType = '';
  if (appointmentType && typeof appointmentType === 'string' && appointmentType.trim()) {
    const t = appointmentType.trim();
    formattedType = t.charAt(0).toUpperCase() + t.slice(1);
  }

  const treatmentLineEn = formattedType ? `\n🦷 Treatment: ${formattedType}` : '';
  const treatmentLineTa = formattedType ? `\n🦷 சிகிச்சை: ${formattedType}` : '';

  return `━━━━━━━━━━━━━━━━━━━━
🦷 VICTORIA DENTAL CARE
━━━━━━━━━━━━━━━━━━━━

Dear ${name},

Your dental appointment has been successfully scheduled with:

👩⚕️ Doctor:
Dr. S. Ezhil Ethel Selvam

📅 Date: ${formattedDate}
🕐 Time: ${formattedTime}${treatmentLineEn}

We look forward to welcoming you to Victoria Dental Care.

Please arrive 10 minutes before your scheduled appointment time. If you need to reschedule or have any questions, kindly contact the clinic.

━━━━━━━━━━━━━━━━━━━━
தமிழ்
━━━━━━━━━━━━━━━━━━━━

அன்புள்ள ${name},

உங்கள் பல் மருத்துவ சந்திப்பு வெற்றிகரமாக பதிவு செய்யப்பட்டுள்ளது.

👩⚕️ மருத்துவர்:
Dr. S. Ezhil Ethel Selvam

📅 தேதி: ${formattedDate}
🕐 நேரம்: ${formattedTime}${treatmentLineTa}

Victoria Dental Care-க்கு உங்களை அன்புடன் வரவேற்கிறோம்.

தயவுசெய்து உங்கள் சந்திப்பு நேரத்திற்கு 10 நிமிடங்களுக்கு முன்பாக கிளினிக்கிற்கு வரவும். சந்திப்பு நேரத்தை மாற்ற வேண்டும் அல்லது ஏதேனும் உதவி தேவைப்பட்டால், கிளினிக்கை தொடர்பு கொள்ளவும்.

Thank you / நன்றி,
Victoria Dental Care
━━━━━━━━━━━━━━━━━━━━`;
}

/**
 * Send a WhatsApp reminder message to a patient.
 *
 * @param {string|object} arg1 - Phone number or config object
 * @param {string} [arg2] - Message text (if arg1 is phone number)
 */
export async function sendWhatsAppReminder(arg1, arg2) {
  let phone, message;

  if (typeof arg1 === 'string') {
    phone = arg1;
    message = arg2;
  } else {
    // Config object passed
    const { patientPhone, patientName, appointmentTime, appointmentDate, appointmentType } = arg1;
    phone = patientPhone;
    message = generateAppointmentWhatsAppMessage({
      patientName,
      appointmentDate,
      appointmentTime,
      appointmentType
    });
  }

  // Twilio Integration (if configured in environment)
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER;

  if (accountSid && authToken && fromNumber) {
    try {
      const twilio = require('twilio');
      const client = twilio(accountSid, authToken);
      const cleanPhone = phone.replace(/\D/g, '');
      const toPhone = cleanPhone.startsWith('91') && cleanPhone.length === 12 ? cleanPhone : (cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone);
      
      const result = await client.messages.create({
        body: message,
        from: fromNumber,
        to: `whatsapp:+${toPhone}`,
      });

      console.log(`[WhatsApp Reminder] Message sent to: ${phone}, SID: ${result.sid}`);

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
    // Standard mock logger when Twilio API keys are not supplied in env
    console.log(`[WhatsApp Reminder] To: ${phone}`);
    console.log(`[WhatsApp Reminder] Message:\n${message}`);

    return {
      success: true,
      sid: `MOCK_${Date.now()}`,
      message,
      demo: true,
    };
  }
}

/**
 * Send follow-up reminder
 */
export async function sendFollowUpReminder({ patientPhone, patientName, clinicName, treatmentType }) {
  const name = patientName || 'Patient';
  const clinic = clinicName || 'Victoria Dental Care';
  const type = treatmentType || 'treatment';
  
  const message = `━━━━━━━━━━━━━━━━━━━━
🦷 VICTORIA DENTAL CARE
━━━━━━━━━━━━━━━━━━━━

Dear ${name},

This is a friendly reminder from Victoria Dental Care. It is time for your follow-up checkup after your recent ${type}.

Please contact us to schedule your convenient appointment slot.

Doctor: Dr. S. Ezhil Ethel Selvam
Clinic: ${clinic}

Thank you,
Victoria Dental Care
━━━━━━━━━━━━━━━━━━━━`;

  return sendWhatsAppReminder(patientPhone, message);
}
