-- Track which chef accepted (started preparing) each order, so alarms ring
-- only for the chef that accepted that specific order.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS orders_accepted_by_idx ON orders(accepted_by);
