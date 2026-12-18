import { config } from '../config/index.js';
import { campaignModel } from '../models/campaignModel.js';

// Campaign delivery job. Campaigns are queued but NOT delivered via WhatsApp
// because the business only replies to customer-initiated messages (free
// 24-hour window). Business-initiated broadcasts would require pre-approved
// templates and incur per-conversation charges, which are deliberately
// avoided here. Campaigns can be created and tracked but delivery is skipped.

export async function deliverCampaign(campaign) {
  const claimed = await campaignModel.claim(campaign.id);
  if (!claimed) return { skipped: true, reason: 'not-claimable' };

  await campaignModel.recordDelivery(claimed.id, {
    status: 'failed',
    recipientCount: 0,
    sentCount: 0,
    failedCount: 0,
    lastError: 'Campaign delivery disabled — only customer-initiated WhatsApp replies are supported',
    providerResponse: { provider: 'whatsapp', reason: 'business-initiated-messages-disabled' },
  });
  console.log(`[campaign-worker] campaign ${claimed.id} -> delivery disabled (customer-initiated only)`);
  return { sent: 0, recipientCount: 0, status: 'failed' };
}

export async function runQueuedCampaigns(limit = 20) {
  const due = await campaignModel.findQueued(limit);
  for (const campaign of due) {
    try {
      await deliverCampaign(campaign);
    } catch (err) {
      console.error('[campaign-worker] delivery failed:', err.message);
      await campaignModel.recordDelivery(campaign.id, {
        status: 'failed', recipientCount: 0, sentCount: 0, failedCount: 0,
        lastError: err.message, providerResponse: { provider: 'whatsapp', error: err.message },
      }).catch(() => {});
    }
  }
}

export function startCampaignWorker(intervalMs = 60000) {
  if (!config.campaignWorkerEnabled) return null;
  console.log('[campaign-worker] polling for queued campaigns (delivery disabled)');
  const timer = setInterval(() => { void runQueuedCampaigns(); }, intervalMs);
  timer.unref?.();
  return timer;
}