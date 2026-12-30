import { badRequest, notFound, forbidden } from '../utils/errors.js';
import { reviewModel } from '../models/reviewModel.js';
import { orderModel } from '../models/orderModel.js';
import { notificationModel } from '../models/notificationModel.js';

export async function submitReview(req, res) {
  const body = req.body || {};
  const orderId = body.order_id;
  const rating = Number(body.rating);
  const comment = String(body.comment || '').trim();

  if (!orderId) throw badRequest('Order ID is required');
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) throw badRequest('Rating must be between 1 and 5');
  if (!comment) throw badRequest('A review comment is required');

  const order = await orderModel.findById(orderId);
  if (!order) {
    // Guest fallback: if the value looks like a tracking code, look it up by code.
    order = await orderModel.findByTrackingCodeOrId(orderId);
  }
  if (!order) throw notFound('Order not found');

  // Only allow reviews for completed orders.
  if (order.status !== 'Completed') throw badRequest('Reviews can only be submitted for completed orders');

  const customerUserId = req.user?.role === 'customer' ? req.user.sub : null;
  const isAnonymous = !req.user || req.user.role !== 'customer';

  const customerName = req.user?.name || body.customer_name || order.customer_name || 'Customer';
  const customerEmail = req.user?.email || body.customer_email || order.customer_email || '';

  const review = await reviewModel.create({
    orderId,
    customerUserId,
    customerName,
    customerEmail,
    rating,
    comment,
    isAnonymous,
  });

  await notificationModel.create({
    title: 'New review received',
    message: `Order ${order.tracking_code || order.id} received a ${rating}-star review.`,
    recipientRole: 'boss',
    eventType: 'review_created',
    link: 'reviews',
    entityType: 'review',
    entityId: review.id,
  });

  return res.status(201).json({ review });
}

export async function listReviews(req, res) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const reviews = await reviewModel.list(limit, offset);
  return res.json({ reviews });
}

export async function deleteReview(req, res) {
  const { id } = req.params;
  const deleted = await reviewModel.delete(id);
  if (!deleted) throw notFound('Review not found');
  return res.json({ deleted: true, id });
}
