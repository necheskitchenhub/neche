import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { createQrEmailImage } from './qrEmailImage.js';

// Neche's Kitchen email service — deploy standalone (Render, Fly, etc.).
// Only the main backend calls this service, using
// Authorization: Bearer <EMAIL_SERVICE_SECRET>. Customers never call it directly.
// Uses Bizklux API internally to send emails (no SMTP needed).
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

const secret = () => process.env.EMAIL_SERVICE_SECRET || '';
const bizkluxBaseUrl = (process.env.BIZKLUX_BASE_URL || '').replace(/\/$/, '');
const bizkluxApiKey = process.env.BIZKLUX_API_KEY || '';
const bizkluxSender = process.env.BIZKLUX_SENDER || 'Neche\'s Kitchen <no-reply@bizklux.com>';
const bizkluxSendPath = process.env.BIZKLUX_SEND_PATH || '/messages/send';

// Simple fixed-window rate limiter for /send (per client IP).
const rateBuckets = new Map();
function rateLimited(req) {
  const limit = Number(process.env.EMAIL_RATE_LIMIT_PER_MINUTE || 60);
  if (!Number.isFinite(limit) || limit <= 0) return false;
  const key = req.ip || 'unknown';
  const windowStart = Math.floor(Date.now() / 60000);
  const bucketKey = `${key}:${windowStart}`;
  const count = (rateBuckets.get(bucketKey) || 0) + 1;
  rateBuckets.set(bucketKey, count);
  if (rateBuckets.size > 5000) {
    for (const k of rateBuckets.keys()) {
      if (Number(k.split(':').pop()) < windowStart) rateBuckets.delete(k);
    }
  }
  return count > limit;
}
function authorized(req) {
  const expected = secret();
  if (!expected) return false;
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(token), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function bizkluxEnabled() {
  return Boolean(bizkluxBaseUrl && bizkluxApiKey && bizkluxSender);
}

function testMode() {
  return process.env.BIZKLUX_TEST_MODE === 'true';
}

let logoBuffer = null;
async function loadLogo() {
  if (logoBuffer) return logoBuffer;
  try {
    const logoPath = path.join(process.cwd(), 'logo.png');
    logoBuffer = await fs.readFile(logoPath);
    return logoBuffer;
  } catch {
    return null;
  }
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');

async function render(template, data = {}) {
  switch (template) {
    case 'order-confirmation':
      return {
        subject: `Your Neche's Kitchen order ${data.trackingCode || ''} is confirmed`,
        html: `<p>Hello ${esc(data.customerName)},</p>
<p>Thank you! Your order <b>${esc(data.trackingCode || '')}</b> at ${esc(data.outlet)} (${esc(data.status || 'New')}) has been received.</p>
<p><b>Total:</b> ${money(data.total)}</p>
<p>We will email you again when the status changes. You can also track your order with code <b>${esc(data.trackingCode || '')}</b>.</p>
<p>— Neche's Kitchen</p>`,
      };
    case 'order-status-update':
      return {
        subject: `Order ${data.trackingCode || ''} update: ${data.status || ''}`,
        html: `<p>Hello ${esc(data.customerName)},</p>
<p>Your Neche's Kitchen order <b>${esc(data.trackingCode || '')}</b> is now <b>${esc(data.status)}</b>.</p>
<p><b>Outlet:</b> ${esc(data.outlet)} · <b>Total:</b> ${money(data.total)}</p>
<p>— Neche's Kitchen</p>`,
      };
    case 'welcome':
      return {
        subject: "Welcome to Neche's Kitchen",
        html: `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#FAF8F3;font-family:'DM Sans',sans-serif;color:#252A26">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:auto;background:#fff;border:1px solid #E9E6DE;border-radius:16px">
<tr><td style="padding:34px;text-align:center">
<h1 style="font-family:'Playfair Display',serif;color:#174C35;font-size:26px;margin:0">Welcome to Neche's Kitchen</h1>
<p style="color:#777E78;font-size:13px;line-height:1.7">Hello ${esc(data.customerName)}, your account is ready. You can order faster, track every meal and earn loyalty points.</p>
<a href="${esc(process.env.FRONTEND_URL || 'http://localhost:5173')}/menu" style="display:inline-block;margin-top:12px;padding:12px 20px;border-radius:9px;background:#174C35;color:#fff;text-decoration:none;font-weight:700;font-size:12px">Explore the menu</a>
<p style="margin-top:24px;color:#777E78;font-size:10px">Deliciously Made, Beautifully Served.</p>
</td></tr></table></body></html>`,
      };
    case 'staff-invite':
      return {
        subject: "You've been added to Neche's Kitchen staff",
        html: `<p>Hello ${esc(data.customerName)},</p>
<p>Your staff account (${esc(data.role || '')}) has been created. Sign in at the staff portal with the email and temporary password you were given, and change your password after first sign-in.</p>
<p>— Neche's Kitchen</p>`,
      };
    case 'payment-confirmation':
      return {
        subject: `Payment confirmed for order ${data.trackingCode || ''}`,
        html: `<p>Hello ${esc(data.customerName)},</p>
<p>We have confirmed your payment of <b>${money(data.amount)}</b> for order <b>${esc(data.trackingCode || '')}</b>${data.reference ? ` (reference ${esc(data.reference)})` : ''}.</p>
<p>Your order at ${esc(data.outlet || '')} is being prepared. Track it any time with your order code.</p>
<p>— Neche's Kitchen</p>`,
      };
    case 'receipt':
      {
        const logoBuffer = await loadLogo();
        const logoDataUri = logoBuffer ? `data:image/png;base64,${logoBuffer.toString('base64')}` : null;
        const logoTag = logoDataUri ? `<img src="${logoDataUri}" alt="Neche's Kitchen" style="width:48px;height:48px;border-radius:10px;display:block;margin:0 auto 8px" />` : '<div style="width:48px;height:48px;border-radius:10px;background:#174C35;display:block;margin:0 auto 8px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:10px">NK</div>';
        const qrImage = createQrEmailImage(data.qrCode);
        const items = Array.isArray(data.items) ? data.items : [];
        const itemRows = items.length
          ? items.map((i) => `<tr><td style="padding:8px;border-bottom:1px solid #f2f0ea">${esc(i.name)}</td><td style="padding:8px;text-align:center;border-bottom:1px solid #f2f0ea">${Number(i.qty || 1)}</td><td style="padding:8px;text-align:right;border-bottom:1px solid #f2f0ea">${money(i.price)}</td><td style="padding:8px;text-align:right;border-bottom:1px solid #f2f0ea">${money((Number(i.qty || 1) * (Number(i.price) || 0)))}</td></tr>`).join('')
          : '<tr><td colspan="4" style="padding:16px;text-align:center;color:#777E78">No items</td></tr>';
        const discountRow = Number(data.discount || 0) > 0
          ? `<tr><td style="padding:8px;text-align:right">Discount</td><td style="padding:8px;text-align:right">−${money(data.discount)}</td></tr>`
          : '';
        const deliveryRow = Number(data.deliveryFee || 0) > 0
          ? `<tr><td style="padding:8px;text-align:right">Delivery fee</td><td style="padding:8px;text-align:right">${money(data.deliveryFee)}</td></tr>`
          : '';
        const addressLine = data.address ? `<p style="margin:4px 0"><b>Delivery address:</b> ${esc(data.address)}</p>` : '';
        const fulfilmentLine = data.fulfilment ? `<p style="margin:4px 0"><b>Fulfilment:</b> ${esc(data.fulfilment)}</p>` : '';
        const qrTag = qrImage
          ? `<div style="margin:18px auto;padding:14px;border:1px solid #E9E6DE;border-radius:12px;background:#FAF8F3;text-align:center">
              <img src="${qrImage.src}" alt="Order confirmation QR code" style="width:130px;height:130px;display:block;margin:0 auto 8px;background:#fff" />
              <b style="display:block;color:#174C35;font-size:11px;letter-spacing:.6px">ORDER CONFIRMATION QR</b>
              <span style="display:block;color:#777E78;font-size:10px;margin-top:4px">Present this code for pickup or delivery confirmation.</span>
            </div>`
          : '';
        return {
          subject: `Your Neche's Kitchen receipt — Order ${data.trackingCode || ''}`,
          html: `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#FAF8F3;font-family:'DM Sans',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:24px auto;background:#FFFFFF;border:1px solid #E9E6DE;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,0.06)">
    <tr>
      <td style="padding:28px;text-align:center;background:#FAF8F3">
        ${logoTag}
        <h1 style="font-family:'Playfair Display',serif;color:#174C35;font-size:22px;margin:4px 0 2px;font-weight:700;letter-spacing:0.5px">NECHE'S KITCHEN</h1>
        <p style="font-size:11px;color:#777E78;margin:0 0 12px;text-transform:uppercase;letter-spacing:1px">Deliciously Made, Beautifully Served</p>
        <hr style="border:none;height:2px;background:linear-gradient(90deg,transparent,#C5A15A,transparent);margin:0">
      </td>
    </tr>
    <tr>
      <td style="padding:24px">
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#F0F7F3;border-radius:12px;padding:16px;margin-bottom:20px">
          <tr>
            <td style="text-align:center">
              <div style="width:40px;height:40px;border-radius:50%;background:#174C35;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;margin-bottom:6px">✓</div>
              <h2 style="font-family:'Playfair Display',serif;color:#174C35;font-size:18px;margin:0">PAYMENT SUCCESSFUL</h2>
              <p style="font-size:12px;color:#777E78;margin:4px 0 0">Your payment has been received and your order is confirmed.</p>
              <span style="display:inline-block;margin-top:6px;padding:3px 10px;border-radius:999px;background:#174C35;color:#fff;font-size:10px;font-weight:700">PAID</span>
            </td>
          </tr>
        </table>
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px">
          <tr>
            <td style="padding:4px 0;font-size:12px;color:#777E78">Order reference</td>
            <td style="padding:4px 0;font-size:13px;color:#252A26;font-weight:600;text-align:right"><b>${esc(data.trackingCode || '')}</b></td>
          </tr>
          <tr>
            <td style="padding:4px 0;font-size:12px;color:#777E78">Order date</td>
            <td style="padding:4px 0;font-size:13px;color:#252A26;text-align:right">${esc(data.createdAt || '')}</td>
          </tr>
          <tr>
            <td style="padding:4px 0;font-size:12px;color:#777E78">Customer</td>
            <td style="padding:4px 0;font-size:13px;color:#252A26;text-align:right">${esc(data.customerName || 'customer')}</td>
          </tr>
          <tr>
            <td style="padding:4px 0;font-size:12px;color:#777E78">Phone</td>
            <td style="padding:4px 0;font-size:13px;color:#252A26;text-align:right">${esc(data.phone || '')}</td>
          </tr>
          ${data.email ? `<tr><td style="padding:4px 0;font-size:12px;color:#777E78">Email</td><td style="padding:4px 0;font-size:13px;color:#252A26;text-align:right">${esc(data.email)}</td></tr>` : ''}
          <tr>
            <td style="padding:4px 0;font-size:12px;color:#777E78">Outlet</td>
            <td style="padding:4px 0;font-size:13px;color:#252A26;text-align:right">${esc(data.outlet || '')}</td>
          </tr>
          <tr>
            <td style="padding:4px 0;font-size:12px;color:#777E78">Fulfilment</td>
            <td style="padding:4px 0;font-size:13px;color:#252A26;text-align:right">${esc(data.fulfilment || '')}</td>
          </tr>
        </table>
        ${addressLine}
        ${fulfilmentLine}
        <table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E9E6DE;border-bottom:1px solid #E9E6DE;padding:12px 0;margin-bottom:16px">
          ${itemRows}
        </table>
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px">
          <tr><td style="padding:4px 0;font-size:12px;color:#777E78;text-align:right">Subtotal</td><td style="padding:4px 0;font-size:13px;color:#252A26;text-align:right">${money(data.subtotal || 0)}</td></tr>
          ${deliveryRow}
          ${discountRow}
          <tr style="border-top:2px solid #C5A15A"><td style="padding:8px 0;font-size:15px;color:#174C35;font-weight:700;text-align:right">Total paid</td><td style="padding:8px 0;font-size:15px;color:#174C35;font-weight:700;text-align:right">${money(data.total || 0)}</td></tr>
        </table>
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#FAF8F3;border-radius:10px;padding:12px;margin-bottom:16px;font-size:11px;color:#777E78">
          <tr><td style="text-align:right">Payment status: <b>PAID</b> · Reference: ${esc(data.paymentReference || data.reference || '')}</td></tr>
        </table>
        ${qrTag}
        <p style="font-size:12px;color:#777E78;text-align:center;margin:0">Thank you for choosing Neche's Kitchen. We appreciate your order!</p>
         <p style="text-align:center;margin-top:12px"><a href="${data.trackUrl || (process.env.FRONTEND_URL || 'http://localhost:5173')}/tracking?code=${esc(data.trackingCode || '')}" style="display:inline-block;background:#174C35;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;font-size:13px">Track your order</a></p>
      </td>
    </tr>
    <tr>
      <td style="padding:20px;text-align:center;font-size:10px;color:#777E78;background:#FAF8F3">
        Neche's Kitchen · University of Ibadan · Retain this receipt for order tracking
      </td>
    </tr>
  </table>
</body></html>`,
        };
      }
    case 'password-reset':
      return {
        subject: 'Reset your Neche\'s Kitchen password',
        html: `<p>Hello ${esc(data.customerName)},</p>
<p>You requested a password reset. Use this link within ${Number(data.expiresInMinutes) || 60} minutes:</p>
<p><a href="${esc(data.resetUrl || '')}">${esc(data.resetUrl || '')}</a></p>
<p>If you did not request this, ignore this email — your password will not change.</p>
<p>— Neche's Kitchen</p>`,
      };
    default:
      return null;
  }
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'neches-kitchen-email-service', bizklux: bizkluxEnabled(), port: process.env.PORT || 8080 });
});

app.post('/send', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  if (rateLimited(req)) return res.status(429).json({ error: 'Email rate limit exceeded' });
  if (!bizkluxEnabled() && !testMode()) return res.status(503).json({ error: 'Bizklux is not configured on the email service' });
  const { to, template = 'custom', subject, data = {}, text, html } = req.body || {};
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to))) return res.status(400).json({ error: 'A valid recipient email (to) is required' });

  const rendered = html ? null : await render(template, data);
  const messageHtml = html || rendered?.html;
  const messageSubject = subject || rendered?.subject || "Neche's Kitchen";
  if (!messageHtml) return res.status(400).json({ error: `Unknown template or missing text/html: ${template}` });

  if (testMode()) {
    console.log('[email-service] TEST MODE — would send email:', {
      to, from: bizkluxSender || 'Neche\'s Kitchen <no-reply@bizklux.com>', subject: messageSubject,
      html: messageHtml.slice(0, 200) + (messageHtml.length > 200 ? '...' : ''),
    });
    return res.json({ sent: true, id: 'test-' + Date.now(), mode: 'test' });
  }

  try {
    const resp = await fetch(`${bizkluxBaseUrl}${bizkluxSendPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bizkluxApiKey}`,
      },
      body: JSON.stringify({
        to: [String(to)],
        from: bizkluxSender,
        subject: messageSubject,
        html: messageHtml,
        text: text || '',
      }),
      signal: AbortSignal.timeout(15000),
    });
    const result = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      console.error('[email-service] bizklux failed:', result);
      return res.status(502).json({ error: 'Failed to send email' });
    }
    return res.json({ sent: true, id: result?.id || result?.messageId || '' });
  } catch (err) {
    console.error('[email-service] send failed:', err.message);
    return res.status(502).json({ error: 'Failed to send email' });
  }
});

const port = Number(process.env.PORT || 8080);

function lanAddress() {
  for (const iface of Object.values(os.networkInterfaces() || {})) {
    if (!iface) continue;
    for (const addr of iface) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('127.')) return addr.address;
    }
  }
  return 'localhost';
}

app.listen(port, '0.0.0.0', () => {
  const lan = lanAddress();
  console.log(`Neche's Kitchen email service listening on http://${lan}:${port}`);
});
export default app;