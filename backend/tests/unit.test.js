import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.JWT_SECRET = 'unit-test-secret';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_secret';
process.env.PAYMENT_PROVIDER = 'paystack';

const { hashPassword, verifyPassword, signToken, verifyToken, newTrackingCode, isUuid } = await import('../src/utils/authCrypto.js');
const { validateImageFile, MAX_IMAGE_BYTES } = await import('../src/middleware/upload.js');
const { verifyPaystackSignature, paymentConfig, initializePaystack } = await import('../src/services/paymentService.js');
const { validateLogin, validateOrderCreate, validateOrderStatus, validateOrderEta, validateFeedbackCreate, validateOtpSend, validateOtpVerify, validateRegister } = await import('../src/validators/requestValidators.js');
const { normalizeWhatsAppPhone, isValidE164Phone } = await import('../src/utils/phone.js');
const { hashOtpCode, verifyOtpHash, generateOtpCode } = await import('../src/services/otpService.js');
const { config } = await import('../src/config/index.js');
const { sendWhatsAppOtp } = await import('../src/services/whatsappService.js');

test('password hashing verifies correct and rejects wrong passwords', () => {
  const stored = hashPassword('correct horse battery');
  assert.match(stored, /^scrypt:/);
  assert.equal(verifyPassword('correct horse battery', stored), true);
  assert.equal(verifyPassword('wrong password', stored), false);
  assert.equal(verifyPassword('anything', 'not-a-real-hash'), false);
  assert.equal(verifyPassword('anything', ''), false);
});

test('JWT sign/verify round-trips and rejects tampering/expiry', () => {
  const token = signToken({ sub: 'user-1', role: 'boss' }, 60);
  const payload = verifyToken(token);
  assert.equal(payload.sub, 'user-1');
  assert.equal(payload.role, 'boss');
  assert.equal(verifyToken(`${token}x`), null);
  assert.equal(verifyToken('not.a.token'), null);
  const expired = signToken({ sub: 'user-1' }, -10);
  assert.equal(verifyToken(expired), null);
});

test('tracking codes and uuid helper', () => {
  assert.match(newTrackingCode(), /^NK-[0-9A-F]{8}$/);
  assert.equal(isUuid('123e4567-e89b-42d3-a456-426614174000'), true);
  assert.equal(isUuid('nope'), false);
});

test('image upload validation enforces type and 5MB size', () => {
  assert.equal(validateImageFile({ mimetype: 'image/png', size: 1024 }), null);
  assert.equal(validateImageFile({ mimetype: 'image/jpeg', size: MAX_IMAGE_BYTES }), null);
  assert.match(validateImageFile({ mimetype: 'text/plain', size: 10 }), /JPEG/);
  assert.match(validateImageFile({ mimetype: 'image/png', size: MAX_IMAGE_BYTES + 1 }), /5MB/);
});

test('Paystack HMAC-SHA512 signature verification is server-side exact', () => {
  const raw = Buffer.from(JSON.stringify({ event: 'charge.success' }));
  const good = crypto.createHmac('sha512', 'sk_test_unit_secret').update(raw).digest('hex');
  assert.equal(verifyPaystackSignature(raw, good), true);
  assert.equal(verifyPaystackSignature(raw, 'deadbeef'), false);
  assert.equal(verifyPaystackSignature(raw, ''), false);
  assert.deepEqual(paymentConfig(), { enabled: true, provider: 'paystack' });
});

test('Paystack initialize sends callback_url so the storefront can verify on return', async () => {
  const originalFetch = globalThis.fetch;
  let sentBody = null;
  globalThis.fetch = async (_url, opts) => {
    sentBody = JSON.parse(opts.body);
    return { ok: true, json: async () => ({ status: true, data: { authorization_url: 'https://checkout.paystack.example/abc', reference: sentBody.reference } }) };
  };
  try {
    const data = await initializePaystack({
      email: 'ada@example.com',
      amountKobo: 940000,
      reference: 'NK-ABC123-1',
      metadata: { order_id: 'order-1' },
      callbackUrl: 'http://localhost:5173/checkout?reference=NK-ABC123-1',
    });
    assert.equal(data.authorization_url, 'https://checkout.paystack.example/abc');
    assert.equal(sentBody.callback_url, 'http://localhost:5173/checkout?reference=NK-ABC123-1');
    assert.equal(sentBody.amount, 940000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('request validators return messages only for invalid payloads', () => {
  assert.equal(validateLogin({ email: 'a@b.com', password: 'x' }), null);
  assert.match(validateLogin({ email: '' }), /required/);
  assert.equal(validateOrderCreate({ customer_name: 'Ada', items: [{ id: '1' }] }), null);
  assert.match(validateOrderCreate({ customer_name: 'Ada', items: [], fulfilment: 'Delivery' }), /items/);
  assert.match(validateOrderCreate({ customer_name: 'Ada', items: [{}], fulfilment: 'Delivery' }), /address/);
  assert.equal(validateFeedbackCreate({ rating: 5 }), null);
  assert.match(validateFeedbackCreate({ rating: 9 }), /between 1 and 5/);
  assert.equal(validateOrderStatus({ status: 'Picked up' }), null);
  assert.match(validateOrderStatus({ status: 'Completed' }), /automatically/);
  assert.match(validateOrderStatus({ status: 'Cancelled' }), /cannot be cancelled/);
  assert.match(validateOrderStatus({ status: 'Cancelled', reason: 'Customer asked' }), /cannot be cancelled/);
  assert.equal(validateOrderStatus({ status: 'Preparing', prep_minutes: 25 }), null);
  assert.match(validateOrderStatus({ status: 'Preparing', prep_minutes: 0 }), /prep_minutes/);
  assert.match(validateOrderStatus({ status: 'Preparing', prep_minutes: 300 }), /prep_minutes/);
  assert.equal(validateOrderEta({ prep_minutes: 30 }), null);
  assert.equal(validateOrderEta({ add_minutes: 10 }), null);
  assert.match(validateOrderEta({}), /prep_minutes or add_minutes/);
  assert.match(validateOrderEta({ add_minutes: 200 }), /add_minutes/);
  assert.equal(validateOtpSend({ phone: '08031234567' }), null);
  assert.match(validateOtpSend({ phone: '' }), /WhatsApp phone/);
  assert.equal(validateOtpVerify({ phone: '08031234567', code: '123456' }), null);
  assert.match(validateOtpVerify({ phone: '08031234567', code: '' }), /required/);
  assert.match(validateRegister({ name: 'Ada', email: 'a@b.com', password: 'Password123!' }), /phone/);
  assert.match(validateRegister({ name: 'Ada', email: 'a@b.com', password: 'Password123!', phone: '08031234567' }), /verify/);
  assert.equal(validateRegister({ name: 'Ada', email: 'a@b.com', password: 'Password123!', phone: '08031234567', otp_verification_token: 'tok' }), null);
});

test('phone normalization converts Nigerian and international numbers to E.164', () => {
  assert.equal(normalizeWhatsAppPhone('08031234567'), '+2348031234567');
  assert.equal(normalizeWhatsAppPhone('8031234567'), '+2348031234567');
  assert.equal(normalizeWhatsAppPhone('2348031234567'), '+2348031234567');
  assert.equal(normalizeWhatsAppPhone('+234 803 123 4567'), '+2348031234567');
  assert.equal(normalizeWhatsAppPhone('+44 7700 900077'), '+447700900077');
  assert.equal(isValidE164Phone('+2348031234567'), true);
  assert.equal(isValidE164Phone('123'), false);
});

test('OTP generation and HMAC verification work accurately', () => {
  const code = generateOtpCode();
  assert.match(code, /^\d{6}$/);
  const hash = hashOtpCode('+2348031234567', 'register', code);
  assert.equal(verifyOtpHash('+2348031234567', 'register', code, hash), true);
  assert.equal(verifyOtpHash('+2348031234567', 'register', '000000', hash), code === '000000');
  assert.equal(verifyOtpHash('+2348099999999', 'register', code, hash), false);
});

test('sendWhatsAppOtp sends Meta template payload when template name is configured', async () => {
  const orig = { ...config.whatsapp };
  const origFetch = globalThis.fetch;
  let captured = null;
  config.whatsapp.phoneNumberId = '123456';
  config.whatsapp.accessToken = 'meta-token';
  config.whatsapp.apiVersion = 'v18.0';
  config.whatsapp.otpTemplateName = 'otp_login';
  config.whatsapp.otpTemplateLang = 'en_US';
  config.whatsapp.otpTemplateIncludeButton = true;
  config.whatsapp.otpLogOnly = false;
  globalThis.fetch = async (url, opts) => {
    captured = { url, body: JSON.parse(opts.body) };
    return { ok: true, json: async () => ({ messages: [{ id: 'wamid.1' }] }) };
  };
  try {
    const res = await sendWhatsAppOtp('+2348031234567', '654321', { expiresInMinutes: 10 });
    assert.equal(res.sent, true);
    assert.equal(res.mode, 'template');
    assert.equal(captured.url, 'https://graph.facebook.com/v18.0/123456/messages');
    assert.equal(captured.body.to, '2348031234567');
    assert.equal(captured.body.type, 'template');
    assert.equal(captured.body.template.name, 'otp_login');
    assert.equal(captured.body.template.components[0].parameters[0].text, '654321');
    assert.equal(captured.body.template.components[1].parameters[0].text, '654321');
  } finally {
    Object.assign(config.whatsapp, orig);
    globalThis.fetch = origFetch;
  }
});
