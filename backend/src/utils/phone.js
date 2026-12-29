// Normalize a phone number to E.164 format (+<country><number>) for WhatsApp
// delivery and consistent OTP lookup. Defaults Nigerian local numbers to +234.
export function normalizeWhatsAppPhone(phone) {
  if (!phone) return '';
  const raw = String(phone).trim();
  if (raw.startsWith('+')) {
    const digits = raw.replace(/[^0-9]/g, '');
    return digits ? `+${digits}` : '';
  }
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (/^234\d{10}$/.test(digits)) return `+${digits}`;
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^(70|80|81|90|91)\d{8}$/.test(digits)) return `+234${digits}`;
  if (/^\d{10}$/.test(digits)) return `+234${digits}`;
  return `+234${digits.replace(/^0+/, '')}`;
}

export function isValidE164Phone(phone) {
  return /^\+[1-9]\d{7,14}$/.test(String(phone || ''));
}
