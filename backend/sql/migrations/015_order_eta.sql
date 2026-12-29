-- Estimated preparation time set by the chef when accepting/preparing an order.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prep_minutes INT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS estimated_ready_at TIMESTAMPTZ;
