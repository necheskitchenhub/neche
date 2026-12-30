-- Migration 020: support read/unread
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS admin_unread BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS customer_unread BOOLEAN NOT NULL DEFAULT FALSE;