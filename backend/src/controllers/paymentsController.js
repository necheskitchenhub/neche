import { paymentModel } from '../models/settingsModel.js';
import { orderModel } from '../models/orderModel.js';
import { notificationModel } from '../models/notificationModel.js';
import { audit } from '../middleware/authMiddleware.js';
import { badRequest, notFound, conflict, ApiError } from '../utils/errors.js';
import { cleanString } from '../validators/primitives.js';
import { PAYMENT_STATUSES } from '../validators/requestValidators.js';
import { paystackEnabled, testPaymentsEnabled, config } from '../config/index.js';
import { paymentConfig, initializePaystack, verifyPaystackTransaction, refundPaystackTransaction, verifyPaystackSignature } from '../services/paymentService.js';
import { notifyPaymentEmail } from '../services/emailService.js';
import { createOrderQrImage } from '../services/orderQrService.js';

// All payment verification happens SERVER-SIDE. No secret keys in frontend code.
export function getPaymentConfig(_req, res) {
  return res.json(paymentConfig());
}

export async function listPayments(_req, res) {
  return res.json(await paymentModel.listRecent());
}

export async function createPayment(req, res) {
  const { order_id = null, provider = 'manual', reference = '', amount = 0 } = req.body || {};
  const payment = await paymentModel.create({
    orderId: order_id,
    provider: cleanString(provider, 40),
    reference: cleanString(reference, 120) || null,
    amount: Number(amount) || 0,
    status: 'pending',
    raw: req.body || {},
  });
  await audit(req, 'payment.create', 'payment', payment.id);
  return res.status(201).json(payment);
}

// Initialize a Paystack transaction server-side; returns the hosted page URL.
export async function initializePayment(req, res) {
  const { order_id, email } = req.body || {};
  if (!order_id) throw badRequest('order_id is required');
  const order = await orderModel.findById(order_id);
  if (!order) throw notFound('Order not found');
  if (order.payment_status === 'paid') throw conflict('This order is already paid');

  // Local test mode (PAYMENT_PROVIDER=test): no external provider — return
  // a same-site "payment page" URL carrying a TEST- reference that the
  // verify endpoint accepts. Lets you exercise the whole automated flow
  // (redirect → success → receipt → WhatsApp) with no signup or card.
  if (testPaymentsEnabled()) {
    const reference = `TEST-${order.tracking_code || order.id}-${Date.now()}`;
    await paymentModel.create({
      orderId: order.id,
      provider: 'test',
      reference,
      amount: Number(order.total),
      status: 'pending',
      raw: { test_mode: true },
    });
    return res.json({
      authorization_url: `/checkout?reference=${encodeURIComponent(reference)}`,
      reference,
      provider: 'test',
    });
  }

  if (!paystackEnabled()) throw new ApiError(503, 'Online payments are not configured on this deployment');
  const to = cleanString(email || order.customer_email || '', 160);
  if (!to) throw badRequest('An email address is required to initialize payment');
  const reference = `NK-${order.tracking_code || order.id}-${Date.now()}`;
  const origin = config.frontendOrigins.includes(req.headers.origin) ? req.headers.origin : config.frontendOrigins[0];
  const data = await initializePaystack({
    email: to,
    amountKobo: Math.round(Number(order.total) * 100),
    reference,
    metadata: { order_id: order.id, tracking_code: order.tracking_code || '' },
    callbackUrl: `${origin}/checkout?reference=${encodeURIComponent(reference)}`,
  });
  await paymentModel.create({
    orderId: order.id,
    provider: 'paystack',
    reference,
    amount: Number(order.total),
    status: 'pending',
    raw: { authorization_url: data.authorization_url, access_code: data.access_code },
  });
  return res.json({ authorization_url: data.authorization_url, reference, provider: 'paystack' });
}

// Idempotent paid side-effects: confirmation email + boss
// notification fire exactly once, when a payment first transitions to paid
// (verify, webhook, manual mark, or reconciliation may race/repeat safely).
async function markPaymentPaid(payment, raw, provider) {
  if (!payment || payment.status === 'paid') return false;
  const updated = await paymentModel.updateStatus(payment.id, 'paid', raw);
  if (updated?.order_id) {
    await orderModel.setPaymentStatus(updated.order_id, 'paid', provider || updated.provider);
    const order = await orderModel.findById(updated.order_id);
    if (order) {
      await notifyPaymentEmail(order, updated);
      await notificationModel.create({
        title: 'Payment received',
        message: `Payment of ₦${Number(updated.amount) || 0} confirmed for order ${order.tracking_code || order.id}.`,
        recipientRole: 'boss',
        eventType: 'payment_received',
        link: 'payments',
        entityType: 'payment',
        entityId: updated.id,
      });
    }
  }
  return true;
}

// Verify a reference with Paystack server-side (never trust the redirect).
export async function verifyPaymentReference(req, res) {
  const reference = cleanString(req.params.reference, 160);

  // Local test mode: a TEST- reference issued by initializePayment above
  // (and recorded as a pending payment) verifies as paid — same effects
  // (paid status, email, WhatsApp receipt, boss notification) as Paystack.
  if (testPaymentsEnabled() && reference.startsWith('TEST-')) {
    const payment = await paymentModel.findByReference(reference);
    if (!payment) throw notFound('Test payment not found');
    await markPaymentPaid(payment, { status: 'success', reference, test_mode: true }, 'test');
    return res.json({ verified: true, status: 'success', reference, order_id: payment.order_id || null });
  }

  if (!paystackEnabled()) throw new ApiError(503, 'Online payments are not configured on this deployment');
  const tx = await verifyPaystackTransaction(reference);
  const paid = tx.status === 'success';
  const payment = await paymentModel.findByReference(reference);
  if (payment) {
    if (paid) await markPaymentPaid(payment, tx, 'paystack');
    else if (payment.status !== 'paid') await paymentModel.updateStatus(payment.id, 'failed', tx);
  }
  return res.json({ verified: paid, status: tx.status, reference, order_id: payment?.order_id || null });
}

export async function getPaymentReceipt(req, res) {
  const reference = cleanString(req.params.reference, 160);
  const payment = await paymentModel.findByReference(reference);
  if (!payment || payment.status !== 'paid' || !payment.order_id) throw notFound('Paid receipt not found');
  const order = await orderModel.findById(payment.order_id);
  if (!order) throw notFound('Order not found');
  const {
    qr_token_hash: _qrTokenHash,
    qr_confirmed_by: _qrConfirmedBy,
    ...publicOrder
  } = order;
  return res.json({
    payment: {
      status: payment.status,
      reference: payment.reference,
      method: payment.provider,
      amount: Number(payment.amount) || Number(order.total),
    },
    order: {
      ...publicOrder,
      qr_code: order.qr_token_hash ? await createOrderQrImage(order.id) : '',
      qr_expires_at: order.qr_expires_at || null,
      qr_confirmed_at: order.qr_confirmed_at || null,
    },
  });
}

// Paystack webhook: HMAC-SHA512 signature over the raw body, verified here
// before anything is marked paid. Register this URL in the Paystack dashboard.
// Duplicate deliveries are safe: markPaymentPaid is a no-op once paid.
export async function paystackWebhook(req, res) {
  if (!paystackEnabled()) return res.status(503).json({ error: 'Webhook not configured' });
  const signature = req.headers['x-paystack-signature'] || '';
  const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  if (!verifyPaystackSignature(raw, signature)) return res.status(401).json({ error: 'Invalid signature' });
  const event = req.body || {};
  if (event.event === 'charge.success') {
    const payment = await paymentModel.findByReference(event.data?.reference);
    const duplicate = payment?.status === 'paid';
    await markPaymentPaid(payment, event.data || {}, 'paystack');
    return res.json({ received: true, duplicate });
  }
  if (event.event === 'refund.processed') {
    const payment = await paymentModel.findByReference(event.data?.transaction_reference || event.data?.reference);
    if (payment && payment.status !== 'refunded') {
      await paymentModel.updateStatus(payment.id, 'refunded', event.data || {});
      if (payment.order_id) await orderModel.setPaymentStatus(payment.order_id, 'refunded', 'paystack');
    }
    return res.json({ received: true });
  }
  return res.json({ received: true, ignored: event.event || null });
}

// Reconcile pending payments against the provider (boss/super-admin trigger).
export async function reconcilePayments(req, res) {
  if (!paystackEnabled()) throw new ApiError(503, 'Online payments are not configured on this deployment');
  const pending = await paymentModel.listPending(100);
  const summary = { checked: pending.length, paid: 0, failed: 0, still_pending: 0, errors: [] };
  for (const payment of pending) {
    try {
      const tx = await verifyPaystackTransaction(payment.reference);
      if (tx.status === 'success') {
        await markPaymentPaid(payment, tx, 'paystack');
        summary.paid += 1;
      } else if (tx.status === 'failed' || tx.status === 'abandoned') {
        await paymentModel.updateStatus(payment.id, 'failed', tx);
        summary.failed += 1;
      } else {
        summary.still_pending += 1;
      }
    } catch (err) {
      summary.errors.push({ reference: payment.reference, error: err.message });
    }
  }
  await audit(req, 'payment.reconcile', 'payment', 'batch');
  return res.json(summary);
}

// Refund a paid payment. Paystack payments go through the provider refund API;
// manual records are marked refunded directly (POS/bank-transfer refunds are
// settled outside the system).
export async function refundPayment(req, res) {
  const payment = await paymentModel.findById(req.params.id);
  if (!payment) throw notFound('Payment not found');
  if (payment.status !== 'paid') throw conflict('Only a paid payment can be refunded');
  const reason = cleanString(req.body?.reason || '', 200);
  const amount = req.body?.amount !== undefined ? Number(req.body.amount) : Number(payment.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('A valid refund amount is required');

  let refundRecord = { manual: true, reason };
  if (payment.provider === 'paystack') {
    if (!paystackEnabled()) throw new ApiError(503, 'Online payments are not configured on this deployment');
    if (!payment.reference) throw badRequest('This payment has no provider reference to refund');
    refundRecord = await refundPaystackTransaction(payment.reference, { amountKobo: Math.round(amount * 100), reason });
  }
  const updated = await paymentModel.updateStatus(payment.id, 'refunded', { ...(payment.raw || {}), refund: refundRecord });
  if (updated?.order_id) await orderModel.setPaymentStatus(updated.order_id, 'refunded', payment.provider);
  await audit(req, 'payment.refund', 'payment', payment.id);
  return res.json({ ...updated, refund: refundRecord });
}

// Staff: manually mark a payment (POS / bank transfer confirmation).
export async function markPaymentVerified(req, res) {
  const status = cleanString(req.body.status, 30);
  if (!PAYMENT_STATUSES.includes(status)) throw badRequest("status must be 'paid', 'failed' or 'refunded'");
  const payment = await paymentModel.findById(req.params.id);
  if (!payment) throw notFound('Payment not found');
  if (status === 'paid') {
    await markPaymentPaid(payment, payment.raw || {}, payment.provider);
  } else {
    await paymentModel.updateStatus(payment.id, status);
    if (status === 'refunded' && payment.order_id) await orderModel.setPaymentStatus(payment.order_id, 'refunded', payment.provider);
  }
  await audit(req, 'payment.' + status, 'payment', req.params.id);
  return res.json(await paymentModel.findById(req.params.id));
}
