import { config, emailEnabled } from '../config/index.js';
import { emailModel } from '../models/emailModel.js';
import { createOrderQrImage } from './orderQrService.js';

// Transactional email via Resend REST API (https://resend.com).
// Emails are queued in PostgreSQL (email_jobs) and delivered by the
// email worker (jobs/emailWorker.js). No separate email server needed —
// works on Render's free plan (outbound HTTPS only).
export async function sendEmail({ to, template = 'custom', subject, data = {}, text, html }) {
  if (!to || !emailEnabled()) return { skipped: true };
  try {
    const job = await emailModel.enqueue({
      to,
      template,
      subject: subject || '',
      payload: { subject, data, text, html },
    });
    return { queued: true, jobId: job.id };
  } catch (err) {
    console.error('[mailer] failed to queue email:', err.message);
    return { sent: false, error: err.message };
  }
}

export function notifyOrderEmail(order) {
  if (!order?.customer_email) return;
  void sendEmail({
    to: order.customer_email,
    template: 'order-confirmation',
    data: {
      customerName: order.customer_name,
      trackingCode: order.tracking_code,
      outlet: order.outlet_name,
      total: order.total,
      status: order.status,
      items: order.items,
    },
  });
}

export function notifyOrderStatusEmail(order) {
  if (!order?.customer_email) return;
  void sendEmail({
    to: order.customer_email,
    template: 'order-status-update',
    data: {
      customerName: order.customer_name,
      trackingCode: order.tracking_code,
      outlet: order.outlet_name,
      total: order.total,
      status: order.status,
    },
  });
}

export async function notifyPaymentEmail(order, payment) {
  if (!order?.customer_email) return;
  const qrCode = order.qr_token_hash ? await createOrderQrImage(order.id) : '';
  await sendEmail({
    to: order.customer_email,
    template: 'receipt',
    subject: `Your Neche's Kitchen receipt — Order ${order.tracking_code || ''}`,
    data: {
      customerName: order.customer_name,
      phone: order.customer_phone || '',
      email: order.customer_email,
      trackingCode: order.tracking_code,
      outlet: order.outlet_name,
      fulfilment: order.fulfilment,
      address: order.customer_address || '',
      items: order.items,
      subtotal: order.subtotal,
      deliveryFee: order.delivery_fee,
      discount: order.discount,
      total: order.total,
      paymentReference: payment?.reference || '',
      trackUrl: config.frontendUrl ? `${config.frontendUrl}/tracking?code=${encodeURIComponent(order.tracking_code || '')}` : '',
      createdAt: order.created_at || order.createdAt || new Date().toISOString(),
      status: payment?.status || 'paid',
      qrCode,
    },
  });
}

export function notifyPasswordResetEmail(user, resetUrl) {
  if (!user?.email) return;
  void sendEmail({
    to: user.email,
    template: 'password-reset',
    data: { customerName: user.name, resetUrl, expiresInMinutes: 60 },
  });
}

export function notifyStaffInviteEmail(user) {
  if (!user?.email) return;
  void sendEmail({
    to: user.email,
    template: 'staff-invite',
    data: { customerName: user.name, role: user.role },
  });
}

// Direct delivery via Resend API (used by the email worker).
export async function deliverEmailJob(job) {
  const payload = job.payload || {};
  const from = config.emailService.from || "Neche's Kitchen <onboarding@resend.dev>";

  const html = payload.html || renderHtml(payload.template, payload.data);
  const text = payload.text;
  const subject = payload.subject || job.subject;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.emailService.apiKey}`,
    },
    body: JSON.stringify({
      from,
      to: job.to_addr,
      subject,
      ...(html ? { html } : {}),
      ...(text ? { text } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Resend responded ${res.status}: ${data?.message || ''}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return { id: data?.id || '' };
}

// Minimal HTML renderers for Resend (no external email service needed).
function renderHtml(template, data = {}) {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
  const trackingCode = esc(data.trackingCode || '');
  const customerName = esc(data.customerName || 'there');
  const outlet = esc(data.outlet || '');
  const trackUrl = esc(data.trackUrl || '#');
  const status = esc(data.status || '');
  const frontendUrl = esc(config.frontendUrl || '');

  const base = `
  <div style="font-family:sans-serif;max-width:600px;margin:24px auto;padding:20px;background:#fff;border:1px solid #e2e2e2;border-radius:12px;color:#222">
  `;

  switch (template) {
    case 'order-confirmation':
      return base + `
      <h1 style="color:#174c35">Order Confirmed — ${trackingCode}</h1>
      <p>Hello ${customerName}, thank you for your order at ${outlet}.</p>
      <p><strong>Total:</strong> ${money(data.total)}</p>
      <p><strong>Status:</strong> ${status}</p>
      <p><a href="${trackUrl}" style="background:#174c35;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Track your order</a></p>
      <p style="font-size:12px;color:#777">— Neche's Kitchen</p>
      </div>`;
    case 'order-status-update':
      return base + `
      <h1 style="color:#174c35">Order Update — ${trackingCode}</h1>
      <p>Hello ${customerName}, your order is now <strong>${status}</strong>.</p>
      <p><strong>Outlet:</strong> ${outlet}</p>
      <p><strong>Total:</strong> ${money(data.total)}</p>
      <p><a href="${trackUrl}" style="background:#174c35;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Track your order</a></p>
      <p style="font-size:12px;color:#777">— Neche's Kitchen</p>
      </div>`;
    case 'receipt':
      return base + `
      <h1 style="color:#174c35">Payment Receipt — ${trackingCode}</h1>
      <p>Hello ${customerName}, your payment has been received.</p>
      <p><strong>Total paid:</strong> ${money(data.total)}</p>
      <p><strong>Outlet:</strong> ${outlet}</p>
      <p><strong>Fulfilment:</strong> ${esc(data.fulfilment || '')}</p>
      <p><a href="${trackUrl}" style="background:#174c35;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Track your order</a></p>
      <p style="font-size:12px;color:#777">Reference: ${esc(data.paymentReference || '')}</p>
      <p style="font-size:12px;color:#777">— Neche's Kitchen</p>
      </div>`;
    case 'welcome':
      return base + `
      <h1 style="color:#174c35">Welcome to Neche's Kitchen</h1>
      <p>Hello ${customerName}, your account is ready.</p>
      <p><a href="${frontendUrl}/menu" style="background:#174c35;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Explore the menu</a></p>
      <p style="font-size:12px;color:#777">— Neche's Kitchen</p>
      </div>`;
    case 'staff-invite':
      return base + `
      <h1 style="color:#174c35">Staff Account Created</h1>
      <p>Hello ${customerName}, your staff account (${esc(data.role || '')}) has been created.</p>
      <p>Sign in with your email and temporary password, then change it after first sign-in.</p>
      <p style="font-size:12px;color:#777">— Neche's Kitchen</p>
      </div>`;
    case 'password-reset':
      return base + `
      <h1 style="color:#174c35">Reset Your Password</h1>
      <p>Hello ${customerName}, use this link within ${data.expiresInMinutes || 60} minutes:</p>
      <p><a href="${esc(data.resetUrl || '#')}" style="background:#174c35;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Reset password</a></p>
      <p style="font-size:12px;color:#777">If you didn't request this, ignore this email.</p>
      <p style="font-size:12px;color:#777">— Neche's Kitchen</p>
      </div>`;
    default:
      return base + `<p>${esc(data.text || 'Hello from Neche\'s Kitchen')}</p></div>`;
  }
}