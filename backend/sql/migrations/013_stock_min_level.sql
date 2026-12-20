-- Minimum stock level per outlet + inventory item (low-stock alert threshold).
ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS min_level NUMERIC(12,3) NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS stock_items_min_level_idx ON stock_items(min_level);
