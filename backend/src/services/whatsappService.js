import { config, whatsappEnabled } from '../config/index.js';

// WhatsApp Cloud API messaging client — customer-initiated flow only.
// When a customer messages the business first, a free 24-hour customer
// service window opens, during which free-form text replies are allowed
// (first 1,000 conversations/month are free). No templates required for
// replies within that window. Business-initiated outbound messages are
// deliberately NOT supported here to avoid template charges.

export async function sendWhatsAppText(to, message) {
  if (!whatsappEnabled()) return { skipped: true, reason: 'WhatsApp not configured' };
  if (!to || !message) return { skipped: true, error: 'to and message are required' };

  const phoneNumberId = config.whatsapp.phoneNumberId;
  const accessToken = config.whatsapp.accessToken;
  const apiVersion = config.whatsapp.apiVersion;

  const url = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: to.replace(/^\+/, ''),
        type: 'text',
        text: { preview_url: false, body: String(message).slice(0, 4096) },
      }),
      signal: AbortSignal.timeout(15000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const errorMsg = data?.error?.message || `HTTP ${res.status}`;
      console.error(`[whatsapp] send failed (${res.status}) to=${to}: ${errorMsg}`);
      const retryable = res.status === 429 || res.status >= 500;
      return { sent: false, status: res.status, retryable, error: errorMsg, data };
    }

    return { sent: true, data };
  } catch (err) {
    console.error('[whatsapp] request failed:', err.message);
    return { sent: false, error: err.message };
  }
}

export { whatsappEnabled };