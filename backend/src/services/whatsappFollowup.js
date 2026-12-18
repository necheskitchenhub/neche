import { orderModel } from '../models/orderModel.js';
import { sendWhatsAppText } from '../services/whatsappService.js';
import { config } from '../config/index.js';

const WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

function orderLink(order) {
  const base = config.frontendUrl || '';
  if (!base) return `https://necheskitchen.com/tracking?code=${encodeURIComponent(order.tracking_code)}`;
  return `${base.replace(/\/$/, '')}/tracking?code=${encodeURIComponent(order.tracking_code)}`;
}

function isWithinWindow(order) {
  if (!order?.last_whatsapp_message_at) return false;
  const last = new Date(order.last_whatsapp_message_at).getTime();
  return Date.now() - last <= WINDOW_MS;
}

// Send a free-form WhatsApp status update only if the customer messaged us
// within the last 24 hours (free customer-service window). Outside that
// window we skip to avoid template charges.
export async function sendOrderStatusUpdate(order) {
  if (!order?.customer_phone) return { skipped: true, reason: 'no-phone' };
  if (!isWithinWindow(order)) {
    return { skipped: true, reason: 'outside-24hr-window' };
  }

  const link = orderLink(order);
  const messages = {
    Preparing: [
      `Neche's Kitchen — Order ${order.tracking_code}`,
      `Hi ${order.customer_name || 'there'}, your order is being prepared.`,
      `Status: Preparing`,
      '',
      `Track here: ${link}`,
    ],
    Ready: [
      `Neche's Kitchen — Order ${order.tracking_code}`,
      `Hi ${order.customer_name || 'there'}, your order is ready for ${order.fulfilment === 'Pickup' ? 'pickup' : 'dispatch'}.`,
      `Status: Ready`,
      '',
      `Track here: ${link}`,
    ],
    'Out for delivery': [
      `Neche's Kitchen — Order ${order.tracking_code}`,
      `Hi ${order.customer_name || 'there'}, your order is out for delivery.`,
      `Status: Out for delivery`,
      '',
      `Track here: ${link}`,
    ],
    Delivered: [
      `Neche's Kitchen — Order ${order.tracking_code}`,
      `Hi ${order.customer_name || 'there'}, your order has been delivered.`,
      `Status: Delivered`,
      '',
      `Track here: ${link}`,
      '',
      `Thank you for ordering with us!`,
    ],
    Completed: [
      `Neche's Kitchen — Order ${order.tracking_code}`,
      `Hi ${order.customer_name || 'there'}, your order is completed.`,
      `Status: Completed`,
      '',
      `Track here: ${link}`,
    ],
    Cancelled: [
      `Neche's Kitchen — Order ${order.tracking_code}`,
      `Hi ${order.customer_name || 'there'}, your order has been cancelled.`,
      `Status: Cancelled`,
      '',
      `Track here: ${link}`,
    ],
  };

  const body = messages[order.status];
  if (!body) return { skipped: true, reason: `no-message-for-status-${order.status}` };

  return sendWhatsAppText(order.customer_phone, body.filter(Boolean).join('\n'));
}

export { isWithinWindow, WINDOW_MS };