import crypto from 'node:crypto';
import { userModel, publicUser } from '../models/userModel.js';
import { hashPassword, verifyPassword, signToken } from '../utils/authCrypto.js';
import { audit } from '../middleware/authMiddleware.js';
import { badRequest, unauthorized, notFound, conflict } from '../utils/errors.js';
import { cleanString, VALID_ROLES } from '../validators/primitives.js';
import { validateLogin, validateOtpSend, validateOtpVerify, validateRegister, validateStaffCreate } from '../validators/requestValidators.js';
import { requestPhoneOtp, verifyPhoneOtp, consumePhoneVerification, requireNormalizedPhone } from '../services/otpService.js';
import { sendEmail, notifyPasswordResetEmail, notifyStaffInviteEmail } from '../services/emailService.js';
import { notificationModel } from '../models/notificationModel.js';
import { customerModel } from '../models/customerModel.js';
import { config } from '../config/index.js';

function issueToken(user) {
  return signToken({ sub: user.id, email: user.email, role: user.role, name: user.name });
}

const hashResetToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

export async function login(req, res) {
  const error = validateLogin(req.body || {});
  if (error) throw badRequest(error);
  const { email, password } = req.body;
  const user = await userModel.findByEmail(email.trim().toLowerCase());
  if (!user || !user.active || !verifyPassword(password, user.password_hash)) throw unauthorized('Invalid email or password');
  await audit({ user: { sub: user.id, role: user.role }, originalUrl: req.originalUrl, method: req.method }, 'auth.login', 'user', user.id);
  return res.json({ token: issueToken(user), user: publicUser(user) });
}

export async function sendOtp(req, res) {
  const error = validateOtpSend(req.body || {});
  if (error) throw badRequest(error);
  const purpose = cleanString(req.body?.purpose || 'register', 30) || 'register';
  if (purpose !== 'register') throw badRequest('Unsupported OTP purpose');
  const normalizedPhone = requireNormalizedPhone(req.body.phone);
  const existingPhone = await userModel.findByPhone(normalizedPhone);
  if (existingPhone) throw conflict('An account with this phone number already exists');
  const result = await requestPhoneOtp({ phone: normalizedPhone, purpose });
  return res.json(result);
}

export async function verifyOtp(req, res) {
  const error = validateOtpVerify(req.body || {});
  if (error) throw badRequest(error);
  const purpose = cleanString(req.body?.purpose || 'register', 30) || 'register';
  if (purpose !== 'register') throw badRequest('Unsupported OTP purpose');
  const result = await verifyPhoneOtp({
    phone: req.body.phone,
    code: req.body.code,
    purpose,
  });
  return res.json(result);
}

export async function register(req, res) {
  const error = validateRegister(req.body || {});
  if (error) throw badRequest(error);
  const { name, email, password, phone = '' } = req.body;
  const otpToken = cleanString(req.body.otp_verification_token || req.body.verification_token || '', 200);
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = requireNormalizedPhone(phone);
  const birthMonth = req.body.birth_month !== undefined ? Number(req.body.birth_month) : null;
  const birthYear = req.body.birth_year !== undefined ? Number(req.body.birth_year) : null;
  const existing = await userModel.findByEmail(normalizedEmail);
  if (existing) throw conflict('An account with this email already exists');
  const existingPhone = await userModel.findByPhone(normalizedPhone);
  if (existingPhone) throw conflict('An account with this phone number already exists');
  await consumePhoneVerification({ phone: normalizedPhone, token: otpToken, purpose: 'register' });
  const user = await userModel.create({
    name: cleanString(name, 120),
    email: normalizedEmail,
    passwordHash: hashPassword(password),
    role: 'customer',
    phone: normalizedPhone,
    birthMonth,
    birthYear,
    phoneVerifiedAt: new Date(),
  });
  await customerModel.ensureForUser({ userId: user.id, name: user.name, email: user.email, phone: user.phone || '' });
  await sendEmail({ to: user.email, template: 'welcome', data: { customerName: user.name } });
  await notificationModel.create({
    title: 'New customer registered',
    message: `${user.name} created a customer account.`,
    recipientRole: 'boss',
    eventType: 'customer_registered',
    link: 'customers',
    entityType: 'user',
    entityId: user.id,
  });
  return res.status(201).json({ token: issueToken(user), user: publicUser(user) });
}

export async function me(req, res) {
  const user = await userModel.findById(req.user.sub);
  if (!user) throw notFound('User not found');
  return res.json({ user: publicUser(user) });
}

export async function updateMe(req, res) {
  const { name, phone, outlet_name, profile_image } = req.body || {};
  const fields = {};
  if (name !== undefined) fields.name = cleanString(name, 120);
  if (phone !== undefined) fields.phone = cleanString(phone, 30);
  if (outlet_name !== undefined) fields.outlet_name = cleanString(outlet_name, 120);
  if (profile_image !== undefined) fields.profile_image = cleanString(profile_image, 1000);
  if (!Object.keys(fields).length) throw badRequest('No changes supplied');
  const user = await userModel.update(req.user.sub, fields);
  if (!user) throw notFound('User not found');
  if (user.role === 'customer') {
    await customerModel.syncUser({ userId: user.id, name: user.name, email: user.email, phone: user.phone || '' });
  }
  await audit(req, 'auth.profile_update', 'user', req.user.sub);
  return res.json({ user: publicUser({ ...user }) });
}

export async function setMyOnlineStatus(req, res) {
  const online = Boolean(req.body?.online ?? req.body?.online_status);
  const user = await userModel.setOnlineStatus(req.user.sub, online);
  if (!user) throw notFound('User not found');
  return res.json({ user: publicUser(user) });
}

export async function changePassword(req, res) {
  const { current_password, new_password } = req.body || {};
  if (!new_password || String(new_password).length < 8) throw badRequest('New password must be at least 8 characters');
  const user = await userModel.findById(req.user.sub);
  if (!user || !verifyPassword(current_password || '', user.password_hash)) {
    throw unauthorized('Current password is incorrect');
  }
  await userModel.update(user.id, { password_hash: hashPassword(new_password) });
  await audit(req, 'auth.password_change', 'user', req.user.sub);
  return res.json({ ok: true });
}

// Password reset: always responds the same way so account existence is not
// leaked. The raw token is only ever sent to the account email; the database
// stores its SHA-256 hash with a 1-hour expiry.
export async function forgotPassword(req, res) {
  const email = cleanString(req.body?.email || '', 160).toLowerCase();
  const user = email ? await userModel.findByEmail(email) : null;
  if (user && user.active) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await userModel.setPasswordReset(user.id, hashResetToken(token), expiresAt);
    const origin = config.frontendOrigins.includes(req.headers.origin) ? req.headers.origin : config.frontendOrigins[0];
    notifyPasswordResetEmail(user, `${origin}/reset-password?token=${token}`);
    await audit(req, 'auth.password_reset_requested', 'user', user.id);
  }
  return res.json({ ok: true, message: 'If an account exists for that email, a password reset link has been sent.' });
}

export async function resetPassword(req, res) {
  const token = cleanString(req.body?.token || '', 200);
  const newPassword = String(req.body?.new_password || req.body?.password || '');
  if (!token) throw badRequest('A reset token is required');
  if (newPassword.length < 8) throw badRequest('New password must be at least 8 characters');
  const user = await userModel.findByResetToken(hashResetToken(token));
  if (!user) throw badRequest('This reset link is invalid or has expired');
  await userModel.update(user.id, { password_hash: hashPassword(newPassword) });
  await userModel.clearPasswordReset(user.id);
  await audit({ user: { sub: user.id, role: user.role }, originalUrl: req.originalUrl, method: req.method }, 'auth.password_reset', 'user', user.id);
  return res.json({ ok: true });
}

export async function listStaff(_req, res) {
  return res.json(await userModel.listStaff());
}

export async function createStaff(req, res) {
  const error = validateStaffCreate(req.body || {});
  if (error) throw badRequest(error);
  const { name, email, password, role, phone = '', outlet_name = '' } = req.body;
  const existing = await userModel.findByEmail(email.trim().toLowerCase());
  if (existing) throw conflict('A user with this email already exists');
  const user = await userModel.create({
    name: cleanString(name, 120),
    email: email.trim().toLowerCase(),
    passwordHash: hashPassword(password),
    role,
    phone: cleanString(phone, 30),
    outletName: cleanString(outlet_name, 120),
  });
  await audit(req, 'staff.create', 'user', user.id);
  await notificationModel.create({
    title: 'New staff account',
    message: `${user.name} was added as ${user.role}${user.outlet_name ? ` at ${user.outlet_name}` : ''}.`,
    recipientRole: 'super-admin',
    eventType: 'staff_created',
    link: 'dashboard',
    entityType: 'user',
    entityId: user.id,
  });
  notifyStaffInviteEmail(user);
  const { password_hash, password_reset_token, password_reset_expires, ...safe } = user;
  void password_hash; void password_reset_token; void password_reset_expires;
  return res.status(201).json(safe);
}

export async function updateStaff(req, res) {
  const { name, email, role, phone, outlet_name, active, password } = req.body || {};
  if (role !== undefined && !VALID_ROLES.includes(role)) throw badRequest('Invalid role');
  if (password && password.length < 8) throw badRequest('Password must be at least 8 characters');
  const fields = {};
  if (name !== undefined) fields.name = cleanString(name, 120);
  if (email !== undefined) fields.email = email.trim().toLowerCase();
  if (role !== undefined) fields.role = role;
  if (phone !== undefined) fields.phone = cleanString(phone, 30);
  if (outlet_name !== undefined) fields.outlet_name = cleanString(outlet_name, 120);
  if (active !== undefined) fields.active = Boolean(active);
  if (password) fields.password_hash = hashPassword(password);
  if (!Object.keys(fields).length) throw badRequest('No changes supplied');
  const user = await userModel.update(req.params.id, fields);
  if (!user) throw notFound('User not found');
  await audit(req, 'staff.update', 'user', req.params.id);
  return res.json(user);
}

export async function assignStaffOutlet(req, res) {
  const outletName = cleanString(req.body?.outlet_name || '', 120);
  if (!outletName) throw badRequest('An outlet is required');
  const user = await userModel.update(req.params.id, { outlet_name: outletName });
  if (!user) throw notFound('Staff member not found');
  await audit(req, 'staff.outlet_assign', 'user', req.params.id);
  return res.json(user);
}

export async function deleteStaff(req, res) {
  if (req.params.id === req.user.sub) throw badRequest('You cannot delete your own account');
  const removed = await userModel.remove(req.params.id);
  if (!removed) throw notFound('User not found');
  await audit(req, 'staff.delete', 'user', req.params.id);
  return res.status(204).end();
}
