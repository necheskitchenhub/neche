-- Migration 021: POS order flag
ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_pos BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_orders_is_pos ON orders(is_pos);
