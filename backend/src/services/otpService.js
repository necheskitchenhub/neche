import crypto from 'node:crypto';
import { config } from '../config/index.js';
import { otpModel } from '../models/otpModel.js';
import { sendWhatsAppOtp } from './whatsappService.js';
import { normalizeWhatsAppPhone, isValidE164Phone } from '../utils/phone.js';
import { ApiError, badRequest } from '../utils/errors.js';

const VERIFICATION_TOKEN_TTL_MS = 15 * 60 * 1000;

export function generateOtpCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

export function hashOtpCode(phone, purpose, code) {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`otp:${purpose}:${phone}:${String(code)}`)
    .digest('hex');
}

export function verifyOtpHash(phone, purpose, code, expectedHash) {
  const actual = Buffer.from(hashOtpCode(phone, purpose, code), 'hex');
  const expected = Buffer.from(String(expectedHash || ''), 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function hashVerificationToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

export function requireNormalizedPhone(rawPhone) {
  const normalized = normalizeWhatsAppPhone(rawPhone);
  if (!isValidE164Phone(normalized)) {
    throw badRequest('Please enter a valid WhatsApp phone number');
  }
  return normalized;
}

export async function requestPhoneOtp({ phone, purpose = 'register' }) {
  const normalized = requireNormalizedPhone(phone);
  const cooldownSeconds = config.whatsapp.otpCooldownSeconds;
  if (cooldownSeconds > 0) {
    const latest = await otpModel.findLatestByPhone(normalized, purpose);
    if (latest) {
      const elapsedSec = Math.floor((Date.now() - new Date(latest.created_at).getTime()) / 1000);
      if (elapsedSec < cooldownSeconds) {
        const retryAfter = cooldownSeconds - elapsedSec;
        throw new ApiError(429, `Please wait ${retryAfter}s before requesting another code`, { retry_after: retryAfter });
      }
    }
  }

  const ttlMinutes = config.whatsapp.otpTtlMinutes;
  const maxAttempts = config.whatsapp.otpMaxAttempts;
  const code = generateOtpCode();
  const codeHash = hashOtpCode(normalized, purpose, code);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await otpModel.invalidatePending(normalized, purpose);
  const record = await otpModel.create({
    phone: normalized,
    codeHash,
    purpose,
    maxAttempts,
    expiresAt,
  });

  const delivery = await sendWhatsAppOtp(normalized, code, { expiresInMinutes: ttlMinutes });
  if (!delivery?.sent) {
    await otpModel.remove(record.id).catch(() => {});
    if (delivery?.skipped) {
      throw new ApiError(503, 'WhatsApp verification is not configured yet. Please contact support.');
    }
    throw new ApiError(502, 'Could not send verification code via WhatsApp. Please check your number and try again.');
  }

  return {
    ok: true,
    phone: normalized,
    channel: 'whatsapp',
    expires_in_seconds: ttlMinutes * 60,
    cooldown_seconds: cooldownSeconds,
    ...(delivery.mode === 'log' ? { dev_mode: true } : {}),
  };
}

export async function verifyPhoneOtp({ phone, code, purpose = 'register' }) {
  const normalized = requireNormalizedPhone(phone);
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    throw badRequest('Enter the 6-digit verification code sent to your WhatsApp');
  }

  const record = await otpModel.findLatestActive(normalized, purpose);
  if (!record) throw badRequest('No verification code found for this number. Please request a new code.');
  if (record.verified_at) {
    throw badRequest('This code has already been used. Please request a new code if needed.');
  }
  if (new Date(record.expires_at).getTime() <= Date.now()) {
    throw badRequest('This verification code has expired. Please request a new code.');
  }
  if (Number(record.attempts) >= Number(record.max_attempts)) {
    throw badRequest('Too many incorrect attempts. Please request a new verification code.');
  }

  if (!verifyOtpHash(normalized, purpose, cleanCode, record.code_hash)) {
    const updated = await otpModel.incrementAttempts(record.id);
    const remaining = Math.max(0, Number(record.max_attempts) - Number(updated?.attempts ?? record.attempts + 1));
    throw badRequest(
      remaining > 0
        ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
        : 'Too many incorrect attempts. Please request a new verification code.'
    );
  }

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashVerificationToken(rawToken);
  const expiresAt = new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS);
  await otpModel.markVerified(record.id, { tokenHash, expiresAt });

  return {
    verified: true,
    phone: normalized,
    verification_token: rawToken,
    expires_in_seconds: Math.floor(VERIFICATION_TOKEN_TTL_MS / 1000),
  };
}

export async function consumePhoneVerification({ phone, token, purpose = 'register' }) {
  const normalized = requireNormalizedPhone(phone);
  const rawToken = String(token || '').trim();
  if (!rawToken) throw badRequest('Please verify your WhatsApp phone number before creating an account');
  const consumed = await otpModel.consumeByToken(hashVerificationToken(rawToken), { phone: normalized, purpose });
  if (!consumed) {
    throw badRequest('Your phone verification has expired or does not match this number. Please verify again.');
  }
  return consumed;
}
