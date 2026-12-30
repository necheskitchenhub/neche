import { isNonEmptyString, isEmail, toNumber, VALID_ROLES, ORDER_STATUSES } from './primitives.js';

// Each validator returns an error message string, or null when valid.
// Controllers throw badRequest(message) when a validator fails.
const needPassword = (p) => isNonEmptyString(p) && p.length >= 8;

export function validateLogin(body = {}) {
  if (!isNonEmptyString(body.email) || !isNonEmptyString(body.password)) return 'email and password are required';
  return null;
}
export function validateOtpSend(body = {}) {
  if (!isNonEmptyString(body.phone)) return 'A valid WhatsApp phone number is required';
  return null;
}
export function validateOtpVerify(body = {}) {
  if (!isNonEmptyString(body.phone) || !isNonEmptyString(body.code)) {
    return 'phone and verification code are required';
  }
  return null;
}
export function validateRegister(body = {}) {
  if (!isNonEmptyString(body.name) || !isEmail(body.email) || !needPassword(body.password)) {
    return 'name, a valid email and a password of at least 8 characters are required';
  }
  if (!isNonEmptyString(body.phone)) {
    return 'A verified WhatsApp phone number is required';
  }
  if (!isNonEmptyString(body.otp_verification_token) && !isNonEmptyString(body.verification_token)) {
    return 'Please verify your WhatsApp phone number before creating an account';
  }
  if (!Number.isFinite(Number(body.birth_month)) || Number(body.birth_month) < 1 || Number(body.birth_month) > 12) {
    return 'A valid birth month is required';
  }
  if (!Number.isFinite(Number(body.birth_year)) || Number(body.birth_year) < 1900 || Number(body.birth_year) > 2100) {
    return 'A valid birth year is required';
  }
  return null;
}
export function validateStaffCreate(body = {}) {
  if (!isNonEmptyString(body.name) || !isEmail(body.email) || !needPassword(body.password) || !VALID_ROLES.includes(body.role)) {
    return 'name, valid email, password (8+ chars) and a valid role are required';
  }
  return null;
}
export function validateOrderCreate(body = {}) {
  if (!isNonEmptyString(body.customer_name) || !Array.isArray(body.items) || !body.items.length) {
    return 'customer_name and a non-empty items array are required';
  }
  if (body.fulfilment === 'Delivery' && !isNonEmptyString(body.address) && !isNonEmptyString(body.customer_address)) {
    return 'A delivery address is required for delivery orders';
  }
  if (body.discount !== undefined && (!Number.isFinite(Number(body.discount)) || Number(body.discount) < 0)) {
    return 'discount must be a non-negative number';
  }
  return null;
}
export function validateOrderStatus(body = {}) {
  if (!ORDER_STATUSES.includes(body.status)) return 'Invalid status';
  if (body.status === 'Completed') return 'Completed is applied automatically after delivery';
  if (body.status === 'Cancelled') return 'Orders cannot be cancelled once placed';
  if (body.prep_minutes !== undefined && body.prep_minutes !== null && body.prep_minutes !== '') {
    const mins = Number(body.prep_minutes);
    if (!Number.isFinite(mins) || !Number.isInteger(mins) || mins < 1 || mins > 240) {
      return 'prep_minutes must be a whole number between 1 and 240';
    }
  }
  return null;
}
export function validateOrderEta(body = {}) {
  const hasPrep = body.prep_minutes !== undefined && body.prep_minutes !== null && body.prep_minutes !== '';
  const hasAdd = body.add_minutes !== undefined && body.add_minutes !== null && body.add_minutes !== '';
  if (!hasPrep && !hasAdd) return 'Provide prep_minutes or add_minutes';
  if (hasPrep) {
    const mins = Number(body.prep_minutes);
    if (!Number.isFinite(mins) || !Number.isInteger(mins) || mins < 1 || mins > 240) {
      return 'prep_minutes must be a whole number between 1 and 240';
    }
  }
  if (hasAdd) {
    const add = Number(body.add_minutes);
    if (!Number.isFinite(add) || !Number.isInteger(add) || add < 1 || add > 120) {
      return 'add_minutes must be a whole number between 1 and 120';
    }
  }
  return null;
}
export function validateMenuItemCreate(body = {}) {
  const p = toNumber(body.price);
  if (!isNonEmptyString(body.name) || !isNonEmptyString(body.category) || !Number.isFinite(p) || p <= 0) {
    return 'name, category and positive price are required';
  }
  return null;
}
export function validateOutletCreate(body = {}) {
  if (!isNonEmptyString(body.name) || !isNonEmptyString(body.address)) return 'name and address are required';
  return null;
}
export const CAMPAIGN_CHANNELS = ['WhatsApp'];
export function validateCampaignCreate(body = {}) {
  if (!isNonEmptyString(body.name) || !isNonEmptyString(body.channel) || !isNonEmptyString(body.audience) || !isNonEmptyString(body.message)) {
    return 'name, channel, audience and message are required';
  }
  if (!CAMPAIGN_CHANNELS.includes(body.channel)) return 'channel must be WhatsApp';
  return null;
}
export function validateNotificationCreate(body = {}) {
  if (!isNonEmptyString(body.title) || !isNonEmptyString(body.message)) return 'title and message are required';
  return null;
}
export function validateFeedbackCreate(body = {}) {
  const rating = Math.trunc(Number(body.rating));
  if (!rating || rating < 1 || rating > 5) return 'rating must be between 1 and 5';
  return null;
}
export function validateCustomerCreate(body = {}) {
  if (!isNonEmptyString(body.name)) return 'name is required';
  return null;
}
export const CAMPAIGN_STATUSES = ['draft', 'queued', 'scheduled', 'sending', 'sent', 'partial', 'failed', 'cancelled'];
export const PAYMENT_STATUSES = ['paid', 'failed', 'refunded'];
