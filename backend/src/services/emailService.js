import { config, emailEnabled } from '../config/index.js';
import { emailModel } from '../models/emailModel.js';
import { createOrderQrImage } from './orderQrService.js';

// Transactional email is queued in PostgreSQL (email_jobs) and delivered by
// the email worker (jobs/emailWorker.js) through the separate email-service
// app. When the email service is not configured, sends are skipped silently
// so orders/registration never fail because email is down.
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

// Direct delivery attempt used by the email worker (exported for tests).
export async function deliverEmailJob(job) {
  const payload = job.payload || {};
  const res = await fetch(`${config.emailService.url}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.emailService.secret}` },
    body: JSON.stringify({
      to: job.to_addr,
      template: job.template,
      subject: job.subject || payload.subject,
      data: payload.data || {},
      text: payload.text,
      html: payload.html,
    }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Email service responded ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}