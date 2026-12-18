import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { verifyWebhook, handleIncomingMessage } from '../controllers/whatsappWebhookController.js';

const r = Router();

// Meta webhook verification (GET) — configure this URL in the WhatsApp dashboard.
// Verify token must match WHATSAPP_VERIFY_TOKEN env var.
r.get('/webhook', asyncHandler(verifyWebhook));

// Incoming customer messages (POST) — customer-initiated, free 24-hr reply window.
r.post('/webhook', asyncHandler(handleIncomingMessage));

export default r;