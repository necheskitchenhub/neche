import { orderModel } from '../models/orderModel.js';
import { sendWhatsAppText } from '../services/whatsappService.js';
import { config } from '../config/index.js';
import { cleanString } from '../validators/primitives.js';

// WhatsApp Cloud API webhook — customer-initiated flow only.
// 1. Customer taps a wa.me link on the website (opens free 24-hr window).
// 2. Customer sends a message with their order code (e.g. NK-A1B2C3D4).
// 3. Meta POSTs the message to this webhook.
// 4. Backend looks up the order and replies with a free text message
//    containing the order tracking link (free tier: first 1,000 replies/month).

// Order code pattern: NK- followed by 8+ hex chars, or ORD- followed by digits.
const ORDER_CODE_RE = /\b(?:NK|ORD)-[A-Z0-9]{4,}\b/i;

function extractOrderCode(text) {
  if (!text) return null;
  const match = text.match(ORDER_CODE_RE);
  if (match) return match[0].toUpperCase();
  // Fallback: try the whole trimmed message as a tracking code.
  const trimmed = text.trim();
  if (trimmed.length >= 6) return trimmed.toUpperCase();
  return null;
}

function orderLink(order) {
  const base = config.frontendUrl || '';
  if (!base) return `https://necheskitchen.com/tracking?code=${encodeURIComponent(order.tracking_code)}`;
  return `${base.replace(/\/$/, '')}/tracking?code=${encodeURIComponent(order.tracking_code)}`;
}

export async function verifyWebhook(req, res) {
  // Meta webhook subscription verification.
  // Set WHATSAPP_VERIFY_TOKEN in env and use the same value in the
  // WhatsApp dashboard webhook configuration.
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === config.whatsapp.verifyToken) {
      console.log('[whatsapp] webhook verified');
      return res.status(200).send(challenge);
    }
    return res.status(403).json({ error: 'Verification token mismatch' });
  }
  return res.status(400).json({ error: 'Missing verification parameters' });
}

export async function handleIncomingMessage(req, res) {
  try {
    const body = req.body || {};

    // WhatsApp Cloud API sends updates under "entry[].changes[].value".
    const entries = body.entry || [];
    for (const entry of entries) {
      const changes = entry.changes || [];
      for (const change of changes) {
        const value = change.value || {};
        if (change.field !== 'messages') continue;

        const messages = value.messages || [];
        for (const message of messages) {
          // Only handle text messages from customers.
          if (message.type !== 'text') continue;
          const from = message.from; // customer phone number
          const text = message.text?.body || '';
          if (!from || !text) continue;

          const orderCode = extractOrderCode(text);
          if (!orderCode) {
            await sendWhatsAppText(from, `Hello! Please send your order code (e.g. NK-A1B2C3D4) to check your order status.`);
            continue;
          }

          const order = await orderModel.findByTrackingCodeOrId(orderCode);
          if (!order) {
            await sendWhatsAppText(from, `Sorry, we couldn't find an order with code ${orderCode}. Please double-check and try again.`);
            continue;
          }

          // Record when the customer last messaged — opens the free 24-hr
          // customer-service window for follow-up replies.
          await orderModel.updateWhatsAppMessageTime(order.id);

          const link = orderLink(order);
          const statusLine = order.status ? `Status: ${order.status}` : '';
          const totalLine = order.total ? `Total: ₦${Number(order.total).toLocaleString('en-NG')}` : '';
          const reply = [
            `Neche's Kitchen — Order ${order.tracking_code}`,
            `Customer: ${order.customer_name || 'Valued Customer'}`,
            totalLine || null,
            statusLine || null,
            '',
            `Track your order here: ${link}`,
            '',
            `Save this number for updates on your order.`,
          ].filter(Boolean).join('\n');

          await sendWhatsAppText(from, reply);
        }
      }
    }

    return res.status(200).json({ status: 'ok' });
  } catch (err) {
    console.error('[whatsapp] webhook error:', err.message);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
}

export { extractOrderCode };