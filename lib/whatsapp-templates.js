// WhatsApp Templates & Formatting - Full UTF-8 Unicode, Emoji, and Tamil Support
// Isomorphic / Client & Server compatible

export function formatTime12h(timeStr) {
  if (!timeStr) return '';
  const trimmed = String(timeStr).trim();
  if (trimmed.toLowerCase().includes('am') || trimmed.toLowerCase().includes('pm')) {
    return trimmed;
  }
  const parts = trimmed.split(':');
  if (parts.length < 2) return timeStr;
  const h = parseInt(parts[0], 10);
  const min = parts[1].substring(0, 2);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${min} ${ampm}`;
}

export function formatDateDisplay(dateStr) {
  if (!dateStr) return '';
  try {
    const cleanDate = String(dateStr).split('T')[0];
    const parts = cleanDate.split('-');
    if (parts.length === 3) {
      const year = parts[0];
      const month = parseInt(parts[1], 10);
      const day = parseInt(parts[2], 10);
      const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
      ];
      return `${day} ${monthNames[month - 1]} ${year}`;
    }
  } catch (e) {
    // Fallback to raw string
  }
  return dateStr;
}

/**
 * Validate that a text string does not contain corrupted Unicode replacement characters.
 */
export function validateUnicodeMessage(message) {
  if (!message || typeof message !== 'string') {
    return { valid: false, error: 'Empty or invalid message.' };
  }
  if (message.includes('\uFFFD') || message.includes('%EF%BF%BD')) {
    return { valid: false, error: 'Message encoding error. Please try again.' };
  }
  return { valid: true, error: null };
}

/**
 * Construct safe wa.me URL with standard single encodeURIComponent.
 */
export function buildWhatsAppUrl(phone, message) {
  const validation = validateUnicodeMessage(message);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const waPhone = cleanPhone.startsWith('91') && cleanPhone.length === 12 
    ? cleanPhone 
    : (cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone);

  return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Generate professional bilingual English + Tamil appointment confirmation message.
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

  let treatmentLineEn = '';
  let treatmentLineTa = '';

  if (appointmentType && typeof appointmentType === 'string' && appointmentType.trim()) {
    const t = appointmentType.trim();
    const formattedType = t.charAt(0).toUpperCase() + t.slice(1);
    treatmentLineEn = `\n🦷 Treatment: ${formattedType}`;
    treatmentLineTa = `\n🦷 சிகிச்சை: ${formattedType}`;
  }

  return `🦷 Victoria Dental Care

Dear ${name},

Your dental appointment has been successfully confirmed.

👨‍⚕️ Doctor: Dr. S. Ezhil Ethel Selvam
📅 Date: ${formattedDate}
⏰ Time: ${formattedTime}${treatmentLineEn}

Please arrive 10 minutes before your scheduled appointment.

We look forward to welcoming you to Victoria Dental Care.

--------------------------------

🦷 Victoria Dental Care

அன்புள்ள ${name},

தங்களின் பல் மருத்துவ சந்திப்பு வெற்றிகரமாக உறுதி செய்யப்பட்டுள்ளது.

👨‍⚕️ மருத்துவர்: Dr. S. Ezhil Ethel Selvam
📅 தேதி: ${formattedDate}
⏰ நேரம்: ${formattedTime}${treatmentLineTa}

தயவுசெய்து தங்களின் சந்திப்பு நேரத்திற்கு 10 நிமிடங்களுக்கு முன்பாக கிளினிக்கிற்கு வரவும்.

Victoria Dental Care-ல் தங்களை வரவேற்க ஆவலுடன் காத்திருக்கிறோம்.

Thank you,
Victoria Dental Care`;
}

/**
 * Sample test messages for Unicode validation (English, Tamil, Emoji, Mixed).
 */
export const UNICODE_TEST_MESSAGES = {
  english: `Hello from Victoria Dental Care`,
  tamil: `வணக்கம், இது ஒரு சோதனை செய்தி.`,
  emoji: `🦷 🏥 📅 ⏰ 👨‍⚕️ 💙 🙏`,
  mixed: `🦷 Victoria Dental Care
வணக்கம்! உங்கள் சந்திப்பு உறுதி செய்யப்பட்டுள்ளது.
👨‍⚕️ Dr. S. Ezhil Ethel Selvam
📅 30 August 2026
⏰ 10:00 AM`
};
