// Normalize a phone number for a wa.me link, prepending Nigeria's country
// code (+234) when the number is a local/national Nigerian number.
export function toWaNumber(phone: string): string {
  if (!phone) return '';
  const raw = String(phone).trim();
  // Already has an international prefix.
  if (raw.startsWith('+')) {
    const digits = raw.replace(/[^0-9]/g, '');
    return `+${digits}`;
  }
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  // Already includes 234 country code.
  if (/^234\d{10}$/.test(digits)) return `+${digits}`;
  // Nigerian national number: leading 0 (0803...) or 10/11-digit local.
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^80[0-9]\d{8}$/.test(digits) || /^70[0-9]\d{8}$/.test(digits) || /^90[0-9]\d{8}$/.test(digits) || /^81[0-9]\d{8}$/.test(digits)) {
    return `+234${digits}`;
  }
  if (/^\d{10}$/.test(digits)) return `+234${digits}`;
  // Fallback: assume it needs the country code.
  return `+234${digits.replace(/^0+/, '')}`;
}