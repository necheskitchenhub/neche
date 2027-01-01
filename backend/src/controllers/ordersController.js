import crypto from 'node:crypto';
import { pool } from '../config/db.js';
import { orderModel } from '../models/orderModel.js';
import { outletModel } from '../models/outletModel.js';
import { notificationModel } from '../models/notificationModel.js';
import { audit } from '../middleware/authMiddleware.js';
import { badRequest, conflict, forbidden, notFound, ApiError } from '../utils/errors.js';
import { cleanString, parsePaging } from '../validators/primitives.js';
import { validateOrderCreate, validateOrderStatus, validateOrderEta } from '../validators/requestValidators.js';
import { newTrackingCode } from '../utils/authCrypto.js';
import { priceOrderItems, promoDiscountFor, deliveryFeeFor, recordOrderCustomer } from '../services/orderService.js';
import { notifyOrderStatusEmail } from '../services/emailService.js';
import { sendOrderStatusUpdate } from '../services/whatsappFollowup.js';
import { createOrderQrPayload, hashOrderQrPayload, qrExpiry, verifyOrderQrPayload } from '../services/orderQrService.js';
import { deductForOrder, MissingRecipesError } from '../services/inventoryService.js';
import { inventoryModel } from '../models/inventoryModel.js';

// Phase 6 workflow (backend-enforced, no arbitrary transitions):
// NEW -> PREPARING -> READY -> ASSIGNED -> PICKED UP -> OUT FOR DELIVERY
//      -> DELIVERED -> COMPLETED (automatic), with CANCELLED as a guarded side exit.
const NEXT_STATUS = {
  New: 'Preparing',
  Preparing: 'Ready',
  Ready: 'Assigned',
  Assigned: 'Picked up',
  'Picked up': 'Out for delivery',
  'Out for delivery': 'Delivered',
};
const PREVIOUS_FOR_TARGET = Object.fromEntries(Object.entries(NEXT_STATUS).map(([prev, next]) => [next, prev]));
// Who may request each target status. Completed is system-only (automatic).
const TARGET_ROLES = {
  Preparing: ['chef', 'super-admin'],
  Ready: ['chef', 'super-admin'],
  Assigned: ['dispatch', 'super-admin'],
  'Picked up': ['dispatch', 'super-admin'],
  'Out for delivery': ['dispatch', 'super-admin'],
  Delivered: ['dispatch', 'super-admin'],
};
// Cancellation is a side exit before delivery. Dispatch/customer can never cancel.
const CANCELLABLE_FROM = {
  chef: ['New', 'Preparing', 'Ready', 'Assigned', 'Picked up'],
  boss: ['New', 'Preparing', 'Ready', 'Assigned', 'Picked up'],
  'super-admin': ['New', 'Preparing', 'Ready', 'Assigned', 'Picked up'],
};
const STAFF_DISCOUNT_ROLES = ['chef', 'boss', 'super-admin'];

function publicOrder(order) {
  if (!order) return order;
  const {
    qr_token_hash: _qrTokenHash,
    qr_confirmed_by: _qrConfirmedBy,
    ...safeOrder
  } = order;
  return safeOrder;
}

export async function listOrders(req, res) {
  const { date, status, outlet, payment_status } = req.query;
  const assignedOutlet = req.user.role === 'chef' ? cleanString(req.user.outlet_name || '', 120) : '';
  if (req.user.role === 'chef' && !assignedOutlet) return res.json([]);
  const dateFrom = req.query.from || req.query.date_from || req.query.start || null;
  const dateTo = req.query.to || req.query.date_to || req.query.end || null;
  const { limit, offset } = parsePaging(req, 500);
  const rows = await orderModel.list({
    date: date || null,
    dateFrom,
    dateTo,
    status: status || null,
    outlet: assignedOutlet || outlet || null,
    paymentStatus: payment_status || null,
    excludeChannel: req.user.role === 'chef' ? 'POS' : null,
    limit,
    offset,
  });
  return res.json(rows.map(publicOrder));
}

export async function listNewOrders(req, res) {
  // Returns orders in 'New' status created within the last 30 minutes.
  // Chefs see only orders for their assigned outlet; boss/super-admin see all.
  const assignedOutlet = req.user.role === 'chef' ? cleanString(req.user.outlet_name || '', 120) : '';
  if (req.user.role === 'chef' && !assignedOutlet) return res.json([]);
  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const rows = await orderModel.list({
    status: 'New',
    outlet: assignedOutlet || null,
    excludeChannel: req.user.role === 'chef' ? 'POS' : null,
    limit: 50,
    offset: 0,
  });
  // Filter by created_at within last 30 min (orderModel.list doesn't filter by created_at window directly).
  const recent = rows.filter((o) => {
    const created = o.created_at || o.order_date;
    return created ? new Date(created).getTime() >= new Date(cutoff).getTime() : false;
  });
  return res.json(recent.map(publicOrder));
}

export async function trackOrder(req, res) {
  const code = cleanString(String(req.query.code || ''), 40);
  const phone = cleanString(String(req.query.phone || ''), 30);
  if (!code && !phone) throw badRequest('Provide a tracking code or phone number');
  const found = code ? [await orderModel.findByTrackingCodeOrId(code)].filter(Boolean) : await orderModel.findRecentByPhone(phone);
  if (!found.length) throw notFound('No order found for that code/phone');
  const orders = [];
  for (const o of found) {
    const events = await orderModel.listEvents(o.id);
    orders.push({
      ...publicOrder(o),
      events: events.map((e) => ({
        previous_status: e.previous_status,
        status: e.status,
        actor_role: e.actor_role,
        actor_name: e.actor_name,
        note: e.note,
        created_at: e.created_at,
      })),
    });
  }
  return res.json({ orders });
}

export async function getOrder(req, res) {
  const order = await orderModel.findById(req.params.id);
  if (!order) throw notFound('Order not found');
  if (req.user.role === 'chef' && order.outlet_name !== req.user.outlet_name) throw forbidden('This order belongs to another outlet');
  const events = await orderModel.listEvents(order.id);
  return res.json({ ...publicOrder(order), events });
}

export async function listOrderActivity(req, res) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 200);
  const outlet = req.user.role === 'chef' ? cleanString(req.user.outlet_name || '', 120) : null;
  if (req.user.role === 'chef' && !outlet) return res.json([]);
  return res.json(await orderModel.recentActivity(limit, outlet));
}

export async function getRiderStats(req, res) {
  const riderId = req.user.role === 'super-admin' && req.query.rider_id ? String(req.query.rider_id) : req.user.sub;
  const from = req.query.from || req.query.date_from || null;
  const to = req.query.to || req.query.date_to || null;
  if ((from && Number.isNaN(Date.parse(from))) || (to && Number.isNaN(Date.parse(to)))) {
    throw badRequest('Invalid date filter');
  }
  return res.json(await orderModel.riderStats(riderId, { from, to }));
}

export async function createOrder(req, res) {
  const error = validateOrderCreate(req.body || {});
  if (error) throw badRequest(error);
  const body = req.body;
  const orderId = crypto.randomUUID();
  const isPos = body.is_pos === true;
  let qrPayload = null;
  let qrTokenHash = null;
  let qrExpiresAt = null;
  if (!isPos) {
    qrPayload = createOrderQrPayload(orderId);
    qrTokenHash = hashOrderQrPayload(qrPayload);
    qrExpiresAt = qrExpiry();
  }
  const idempotencyKey = cleanString(body.idempotency_key || body.idempotencyKey || '', 120) || null;
  if (idempotencyKey) {
    const existing = await orderModel.findByIdempotencyKey(idempotencyKey);
    if (existing) return res.status(201).json({ ...publicOrder(existing), duplicate: true });
  }
  const fulfilment = body.fulfilment === 'Delivery' ? 'Delivery' : 'Pickup';
  const { priced, subtotal } = await priceOrderItems(body.items);
  const fee = await deliveryFeeFor(fulfilment);
  const promo = await promoDiscountFor(subtotal, body.promo_code || body.promoCode || '');
  // Discounts are staff-applied only (e.g. POS); public checkout prices are
  // always re-computed server-side and a client-sent discount is ignored.
  // Promo codes are validated server-side for everyone and never stack with
  // a staff discount beyond the subtotal.
  const requestedDiscount = STAFF_DISCOUNT_ROLES.includes(req.user?.role) ? Number(body.discount) : 0;
  const staffDiscount = Number.isFinite(requestedDiscount)
    ? Math.min(Math.max(requestedDiscount, 0), Math.max(subtotal - promo.discount, 0))
    : 0;
  const discount = promo.discount + staffDiscount;
  const total = Math.max(subtotal + fee - discount, 0);

  let resolvedOutlet = body.outlet_name || 'UI Main Gate';
  let resolvedOutletId = body.outlet_id || null;
  if (!resolvedOutletId && body.outlet_name) {
    const outlet = await outletModel.findByName(body.outlet_name);
    if (outlet) {
      if (outlet.archived_at) throw badRequest('This outlet is archived and is no longer accepting orders');
      resolvedOutletId = outlet.id; resolvedOutlet = outlet.name;
    }
  } else if (resolvedOutletId) {
    const outlet = await outletModel.findById(resolvedOutletId);
    if (outlet?.archived_at) throw badRequest('This outlet is archived and is no longer accepting orders');
    if (outlet) resolvedOutlet = outlet.name;
  }

  // tracking_code is the unique, human-readable order number. Retry on the
  // (rare) collision with the UNIQUE index instead of failing the order.
  let order = null;
  let lastUniqueError = null;
  for (let attempt = 0; attempt < 5 && !order; attempt += 1) {
    try {
      order = await orderModel.create({
        orderId,
        customerName: cleanString(body.customer_name, 120),
        customerPhone: cleanString(body.customer_phone || '', 30),
        customerEmail: cleanString(body.customer_email || '', 160),
        customerAddress: cleanString(body.address || body.customer_address || '', 300),
        fulfilment,
        notes: cleanString(body.notes || '', 500),
        items: priced,
        total,
        subtotal,
        deliveryFee: fee,
        discount,
        channel: cleanString(body.channel, 40) || 'Website',
        outletName: resolvedOutlet,
        outletId: resolvedOutletId,
        trackingCode: newTrackingCode(),
        idempotencyKey,
        customerUserId: req.user?.role === 'customer' ? req.user.sub : null,
        qrTokenHash,
        qrExpiresAt,
        isPos,
      });
    } catch (err) {
      if (err.code !== '23505') throw err;
      lastUniqueError = err;
      if (idempotencyKey) {
        const existing = await orderModel.findByIdempotencyKey(idempotencyKey);
        if (existing) return res.status(201).json({ ...publicOrder(existing), duplicate: true });
      }
    }
  }
  if (!order) throw lastUniqueError || badRequest('Could not allocate an order number');

  await orderModel.insertEvent(order.id, 'New', req.user?.role || 'customer', req.user?.sub || null, {
    previousStatus: null,
    actorName: req.user?.name || cleanString(body.customer_name, 120),
    note: promo.promoCode ? `Order placed (promo ${promo.promoCode} -${discount})` : 'Order placed',
  });
  if (order.channel !== 'POS') {
    await notificationModel.create({
      title: 'New order received',
      message: `Order ${order.tracking_code} (${order.id}) has been placed for ${body.customer_name}.`,
      recipientRole: 'chef',
      eventType: 'order_created',
      link: 'orders',
      entityType: 'order',
      entityId: order.id,
    });
  } else {
    // POS walk-in sales are paid at the counter — skip the kitchen prep
    // workflow but still deduct the recipe stock for THIS outlet only.
    await orderModel.transition({
      orderId: order.id,
      expectedStatus: 'New',
      status: 'Completed',
      actorRole: req.user?.role || 'staff',
      actorId: req.user?.sub || null,
      actorName: req.user?.name || 'Staff',
      note: 'POS walk-in sale completed',
      beforeUpdate: async (client) => {
        const fresh = await orderModel.findById(order.id);
        await deductForOrder(client, fresh, {
          actor: { id: req.user?.sub, role: req.user?.role || 'staff', name: req.user?.name || 'Staff' },
        });
      },
    });
  }
  await recordOrderCustomer({ customerName: body.customer_name, customerPhone: body.customer_phone, customerEmail: body.customer_email, customerUserId: req.user?.role === 'customer' ? req.user.sub : null, total });
  return res.status(201).json(publicOrder(order));
}

export async function confirmOrderQr(req, res) {
  const payload = cleanString(req.body?.qr_payload || req.body?.token || '', 500);
  const order = await orderModel.findById(req.params.id);
  if (!order) throw notFound('Order not found');
  if (!verifyOrderQrPayload(payload, order.id)) throw badRequest('Invalid QR code');
  if (order.qr_confirmed_at) throw conflict('This QR code has already been used');
  if (!order.qr_expires_at || new Date(order.qr_expires_at).getTime() <= Date.now()) throw conflict('This QR code has expired');

  const fulfilment = order.fulfilment === 'Pickup' ? 'Pickup' : 'Delivery';
  if (req.user.role === 'chef') {
    if (fulfilment !== 'Pickup') throw forbidden('Chefs can only confirm pickup orders');
    if (order.outlet_name !== req.user.outlet_name) throw forbidden('This order belongs to another outlet');
  } else if (req.user.role === 'dispatch') {
    if (fulfilment !== 'Delivery') throw forbidden('Riders can only confirm delivery orders');
    if (!order.rider_id || String(order.rider_id) !== String(req.user.sub)) throw forbidden('Only the assigned rider can confirm this delivery');
  } else {
    throw forbidden('Only a chef or assigned rider can confirm an order');
  }

  const updated = await orderModel.confirmQr({
    orderId: order.id,
    qrTokenHash: hashOrderQrPayload(payload),
    actorRole: req.user.role,
    actorId: req.user.sub,
    actorName: req.user.name || '',
    fulfilment,
    outletName: req.user.outlet_name || '',
    riderId: req.user.sub,
  });
  if (!updated) throw conflict('This QR code is invalid, expired, already used, or the order is no longer ready for confirmation');

  await notificationModel.create({
    title: fulfilment === 'Pickup' ? 'Pickup confirmed' : 'Delivery confirmed',
    message: `Order ${updated.tracking_code || updated.id} was confirmed by QR.`,
    recipientRole: 'boss',
    eventType: fulfilment === 'Pickup' ? 'pickup_confirmed' : 'delivery_confirmed',
    entityType: 'order',
    entityId: updated.id,
  });
  await audit(req, fulfilment === 'Pickup' ? 'order.pickup_qr_confirmed' : 'order.delivery_qr_confirmed', 'order', updated.id);
  notifyOrderStatusEmail(updated);
  void sendOrderStatusUpdate(updated);
  return res.json({ confirmed: true, order: publicOrder(updated) });
}

const transitionLocks = new Map();

function withOrderLock(orderId, fn) {
  const previous = transitionLocks.get(orderId) || Promise.resolve();
  let release;
  const next = previous.then(() => new Promise((resolve) => { release = resolve; }));
  transitionLocks.set(orderId, next);
  return previous.then(async () => {
    try {
      return await fn();
    } finally {
      release();
      if (transitionLocks.get(orderId) === next) transitionLocks.delete(orderId);
    }
  });
}

export async function setOrderStatus(req, res) {
  const error = validateOrderStatus(req.body || {});
  if (error) throw badRequest(error);
  const status = req.body.status;
  const role = req.user.role;
  const note = cleanString(req.body.note || req.body.reason || '', 500);

  const order = await orderModel.findById(req.params.id);
  if (!order) throw notFound('Order not found');
  if (req.user.role === 'chef' && order.outlet_name !== req.user.outlet_name) throw forbidden('This order belongs to another outlet');
  const previousStatus = order.status;

  // Stock deduction runs only on the New -> Preparing transition, atomically
  // with the status change. Override is restricted to boss/super-admin and
  // requires a recorded reason (audited + stored on the deduction).
  const overrideReason = status === 'Preparing' && previousStatus === 'New'
    ? cleanString(req.body.override_reason || '', 500)
    : '';
  if (overrideReason && role !== 'boss' && role !== 'super-admin') {
    throw forbidden('Only a boss or super-admin can override a stock shortage');
  }

  const patch = {};
  if (status === 'Cancelled') {
    throw badRequest('Orders cannot be cancelled once placed');
  } else {
    if (!(TARGET_ROLES[status] || []).includes(role)) {
      // Boss normally cannot run kitchen statuses, but may override a stock
      // shortage (and therefore start preparing) with a recorded reason.
      if (status === 'Preparing' && previousStatus === 'New' && role === 'boss' && overrideReason) {
        // allowed below
      } else {
        throw forbidden(`The ${role} role cannot set an order to ${status}`);
      }
    }
    const expectedPrevious = PREVIOUS_FOR_TARGET[status];
    if (previousStatus !== expectedPrevious) {
      if (status === 'Assigned') throw conflict('Order has already been claimed or is not ready for dispatch');
      throw conflict(`Invalid transition from ${previousStatus} to ${status}; expected ${expectedPrevious} -> ${status}`);
    }
    if (status === 'Preparing' && req.body.prep_minutes !== undefined && req.body.prep_minutes !== null && req.body.prep_minutes !== '') {
      const prepMinutes = Number(req.body.prep_minutes);
      patch.prep_minutes = prepMinutes;
      patch.estimated_ready_at = new Date(Date.now() + prepMinutes * 60 * 1000);
    }
    if (status === 'Preparing' && previousStatus === 'New') {
      patch.accepted_by = req.user.sub;
      patch.accepted_at = true;
    }
    if (status === 'Assigned') {
      patch.rider_id = req.user.sub;
      patch.rider_name = req.user.name || '';
      patch.claimed_at = true;
    }
    if (status === 'Picked up') patch.picked_up_at = true;
    if (status === 'Out for delivery') {
      if (order.fulfilment === 'Pickup') throw forbidden('Pickup orders cannot be assigned to a delivery rider');
    }
    if (role === 'dispatch' && order.rider_id && String(order.rider_id) !== String(req.user.sub)
        && ['Picked up', 'Out for delivery', 'Delivered'].includes(status)) {
      throw forbidden('Only the rider assigned to this order can update its delivery progress');
    }
    if (status === 'Delivered') patch.delivered_at = true;
  }

  const isPreparing = status === 'Preparing' && previousStatus === 'New';
  const transitionOptions = (expected, targetOrder) => ({
    orderId: order.id,
    expectedStatus: expected,
    status,
    actorRole: role,
    actorId: req.user.sub || null,
    actorName: req.user.name || '',
    note,
    patch,
    beforeUpdate: isPreparing
      ? async (client) => {
          // Lock the order row first so a concurrent preparation cannot
          // deduct twice, then deduct inside this same transaction. The
          // deduction happens before the status UPDATE so a shortfall leaves
          // no writes behind.
          const lock = await client.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [order.id]);
          if (lock.rows[0]?.status !== 'New') {
            throw new ApiError(409, 'Order status changed; cannot start preparing');
          }
          await deductForOrder(client, targetOrder, {
            actor: { id: req.user.sub, role, name: req.user.name || '' },
            overrideReason: overrideReason || null,
          });
        }
      : null,
  });
  const runTransition = (opts) => orderModel.transition(opts).catch(async (err) => {
    if (err instanceof MissingRecipesError) {
      // Flag the order for correction in a separate transaction (nothing was
      // deducted or changed by the failed transition).
      await inventoryModel.flagOrderMissingRecipes(order.id, err.details.missing).catch(() => {});
    }
    throw err;
  });

  let updated;
  if (isPreparing) {
    // Serialize preparation attempts per order in-process; the row lock and
    // unique deduction key remain the authoritative guards across instances.
    updated = await withOrderLock(order.id, async () => {
      const fresh = await orderModel.findById(order.id);
      if (fresh.status !== 'New') throw conflict('Order status changed; cannot start preparing');
      return runTransition(transitionOptions('New', fresh));
    });
  } else {
    updated = await runTransition(transitionOptions(previousStatus, order));
  }
  if (!updated) {
    // Lost a race (e.g. another rider claimed the order first).
    throw status === 'Out for delivery'
      ? conflict('Order has already been claimed by another rider')
      : conflict(`Order status changed; cannot move from ${previousStatus} to ${status}`);
  }

  await notificationModel.create({
    title: status === 'Cancelled' ? 'Order cancelled' : 'Order status updated',
    message: status === 'Ready'
      ? `Order ${order.tracking_code || order.id} is ready for dispatch pickup.`
      : `Order ${order.tracking_code || order.id} is now ${updated.status}.`,
    recipientRole: status === 'Ready' && order.fulfilment === 'Delivery' ? 'dispatch' : 'all',
    recipientUserId: status === 'Out for delivery' ? order.rider_id || req.user.sub : null,
    eventType: status === 'Cancelled' ? 'order_cancelled' : 'order_status',
    link: status === 'Ready' && order.fulfilment === 'Delivery' ? 'ready-orders' : 'orders',
    entityType: 'order',
    entityId: order.id,
  });
  await audit(req, status === 'Cancelled' ? 'order.cancel' : 'order.status', 'order', req.params.id);
  notifyOrderStatusEmail(updated);
  void sendOrderStatusUpdate(updated);
  return res.json(publicOrder(updated));
}

export async function updateOrderEta(req, res) {
  const error = validateOrderEta(req.body || {});
  if (error) throw badRequest(error);
  const role = req.user.role;
  if (role !== 'chef' && role !== 'super-admin') {
    throw forbidden('Only a chef or super-admin can update preparation time');
  }
  const order = await orderModel.findById(req.params.id);
  if (!order) throw notFound('Order not found');
  if (role === 'chef' && order.outlet_name !== req.user.outlet_name) {
    throw forbidden('This order belongs to another outlet');
  }
  if (order.status !== 'Preparing') {
    throw conflict('Estimated ready time can only be updated while the order is Preparing');
  }

  let estimatedReadyAt;
  let prepMinutes;
  const now = Date.now();
  if (req.body.add_minutes !== undefined && req.body.add_minutes !== null && req.body.add_minutes !== '') {
    const addMinutes = Number(req.body.add_minutes);
    const currentEta = order.estimated_ready_at ? new Date(order.estimated_ready_at).getTime() : now;
    const baseMs = Number.isFinite(currentEta) && currentEta > now ? currentEta : now;
    estimatedReadyAt = new Date(baseMs + addMinutes * 60 * 1000);
    prepMinutes = Math.min(240, Math.max(1, Math.round((estimatedReadyAt.getTime() - now) / 60000)));
  } else {
    prepMinutes = Number(req.body.prep_minutes);
    estimatedReadyAt = new Date(now + prepMinutes * 60 * 1000);
  }

  const note = cleanString(req.body.note || '', 300) || `Estimated ready time updated (${prepMinutes} min)`;
  const updated = await orderModel.updateEta({
    orderId: order.id,
    prepMinutes,
    estimatedReadyAt,
    actorRole: role,
    actorId: req.user.sub || null,
    actorName: req.user.name || '',
    note,
  });
  if (!updated) throw conflict('Order is no longer in Preparing status');
  await audit(req, 'order.eta_update', 'order', order.id);
  return res.json(publicOrder(updated));
}

/**
 * Automatically cancel New orders that have not been accepted within 24 hours.
 * Runs server-side only (not exposed via HTTP). Transitions each eligible order
 * to Cancelled with actor_role='system', records order_events + audit_logs,
 * and notifies the customer by email.
 */
export async function cancelStaleOrders(options = {}) {
  const { dryRun = false } = options;
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const stale = await pool.query(
    `SELECT id, tracking_code, customer_name, customer_email, outlet_name, created_at
     FROM orders
     WHERE status='New' AND created_at < $1
     ORDER BY created_at ASC`,
    [cutoff]
  );
  if (!stale.rowCount) return { cancelled: 0, skipped: 0 };

  let cancelled = 0;
  let skipped = 0;
  const systemReq = {
    user: { sub: null, role: 'system', name: 'System' },
    originalUrl: '/system/cancel-stale-orders',
    method: 'POST',
  };

  for (const order of stale.rows) {
    if (dryRun) {
      skipped++;
      continue;
    }
    try {
      const updated = await orderModel.transition({
        orderId: order.id,
        expectedStatus: 'New',
        status: 'Cancelled',
        actorRole: 'system',
        actorId: null,
        actorName: 'System',
        note: 'Auto-cancelled: not accepted within 24 hours',
        patch: {
          cancelled_by: null,
          cancelled_reason: 'Auto-cancelled: not accepted within 24 hours',
        },
      });
      if (updated) {
        await audit(systemReq, 'order.auto_cancel', 'order', order.id).catch(() => {});
        notifyOrderStatusEmail(updated);
        cancelled++;
      } else {
        skipped++;
      }
    } catch (err) {
      console.error(`[auto-cancel] failed for order ${order.id}:`, err.message);
      skipped++;
    }
  }
  return { cancelled, skipped };
}
