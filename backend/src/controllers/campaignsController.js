import { campaignModel } from '../models/campaignModel.js';
import { notificationModel } from '../models/notificationModel.js';
import { audit } from '../middleware/authMiddleware.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { cleanString } from '../validators/primitives.js';
import { validateCampaignCreate, CAMPAIGN_STATUSES } from '../validators/requestValidators.js';

// Campaigns are queued/tracked but NOT delivered via WhatsApp. The business
// only replies to customer-initiated messages (free 24-hour window).
// Business-initiated broadcasts would require pre-approved templates and
// incur per-conversation charges, which are deliberately avoided.
const MANUAL_STATUSES = ['draft', 'queued', 'scheduled', 'cancelled'];
const PENDING_PROVIDER_NOTE = 'Campaign delivery is disabled. Only customer-initiated WhatsApp replies are supported (free 24-hour window).';

function deliveryHint(_campaign, { scheduled = false } = {}) {
  return { delivery: 'pending-provider-configuration', note: PENDING_PROVIDER_NOTE };
}

export async function listCampaigns(_req, res) {
  return res.json(await campaignModel.list());
}

export async function createCampaign(req, res) {
  const error = validateCampaignCreate(req.body || {});
  if (error) throw badRequest(error);
  const { channel, audience, subject = '', message } = req.body;

  // Only allow WhatsApp channel for campaigns
  if (channel !== 'WhatsApp') {
    throw badRequest('Only WhatsApp channel is supported for campaigns');
  }

  const idempotencyKey = cleanString(req.body.idempotency_key || req.body.idempotencyKey || '', 120) || null;
  if (idempotencyKey) {
    const existing = await campaignModel.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      return res.status(201).json({ campaign: existing, delivery: existing.status, duplicate: true });
    }
  }

  let scheduledAt = null;
  const rawScheduled = req.body.scheduled_at || req.body.scheduledAt || '';
  if (rawScheduled) {
    const parsed = new Date(rawScheduled);
    if (Number.isNaN(parsed.getTime())) throw badRequest('Invalid scheduled_at date');
    if (parsed.getTime() > Date.now()) scheduledAt = parsed.toISOString();
  }

  let campaign;
  try {
    campaign = await campaignModel.create({
      name: cleanString(req.body.name, 160),
      channel: cleanString(channel, 40),
      audience: cleanString(audience, 80),
      subject: cleanString(subject, 200),
      message: cleanString(message, 2000),
      status: scheduledAt ? 'scheduled' : 'queued',
      scheduledAt,
      provider: 'whatsapp',
      idempotencyKey,
    });
  } catch (err) {
    // Concurrent duplicate submission: return the campaign that won the race.
    if (err.code === '23505' && idempotencyKey) {
      const existing = await campaignModel.findByIdempotencyKey(idempotencyKey);
      if (existing) return res.status(201).json({ campaign: existing, delivery: existing.status, duplicate: true });
    }
    throw err;
  }
  await notificationModel.create({
    title: scheduledAt ? 'Campaign scheduled' : 'Campaign queued',
    message: `“${campaign.name}” has been ${scheduledAt ? 'scheduled' : 'queued'} for ${channel}.`,
    recipientRole: 'boss',
    eventType: 'campaign_queued',
  });
  await audit(req, 'campaign.create', 'campaign', campaign.id);
  const hint = deliveryHint(campaign, { scheduled: Boolean(scheduledAt) });
  return res.status(201).json({ campaign, ...hint });
}

export async function retryCampaign(req, res) {
  const campaign = await campaignModel.findById(req.params.id);
  if (!campaign) throw notFound('Campaign not found');
  if (!['failed', 'partial'].includes(campaign.status)) {
    throw conflict('Only failed or partially delivered campaigns can be retried');
  }
  const reset = await campaignModel.resetForRetry(campaign.id);
  if (!reset) throw conflict('Campaign is already being sent');
  await audit(req, 'campaign.retry', 'campaign', campaign.id);
  return res.json({ campaign: reset, delivery: 'pending-provider-configuration', note: PENDING_PROVIDER_NOTE });
}

export async function setCampaignStatus(req, res) {
  if (!CAMPAIGN_STATUSES.includes(req.body.status)) throw badRequest('Invalid status');
  if (!MANUAL_STATUSES.includes(req.body.status)) {
    throw conflict('Delivery statuses are recorded from provider responses and cannot be set manually');
  }
  const current = await campaignModel.findById(req.params.id);
  if (!current) throw notFound('Campaign not found');
  if (req.body.status === 'cancelled' && !['draft', 'queued', 'scheduled'].includes(current.status)) {
    throw conflict('Only draft, queued or scheduled campaigns can be cancelled');
  }
  const campaign = await campaignModel.updateStatus(req.params.id, req.body.status);
  if (!campaign) throw notFound('Campaign not found');
  await audit(req, `campaign.${req.body.status}`, 'campaign', campaign.id);
  return res.json(campaign);
}