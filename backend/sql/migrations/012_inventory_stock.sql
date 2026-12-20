-- Inventory deduction (chef starts preparing) — also applied by schema.sql.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS inventory_items(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'pcs',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS inventory_items_name_idx ON inventory_items (lower(name));

CREATE TABLE IF NOT EXISTS stock_items(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  qty NUMERIC(12,3) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (outlet_id, inventory_item_id)
);
CREATE INDEX IF NOT EXISTS stock_items_outlet_idx ON stock_items(outlet_id);

CREATE TABLE IF NOT EXISTS menu_recipes(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  qty NUMERIC(12,3) NOT NULL CHECK (qty > 0),
  unit TEXT NOT NULL DEFAULT 'pcs',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (menu_item_id, inventory_item_id)
);
CREATE INDEX IF NOT EXISTS menu_recipes_menu_idx ON menu_recipes(menu_item_id);

CREATE TABLE IF NOT EXISTS stock_movements(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  stock_item_id UUID REFERENCES stock_items(id) ON DELETE SET NULL,
  inventory_item_id UUID,
  inventory_item_name TEXT DEFAULT '',
  qty_change NUMERIC(12,3) NOT NULL,
  reason TEXT NOT NULL,
  actor_id UUID,
  actor_role TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS stock_movements_order_idx ON stock_movements(order_id);
CREATE INDEX IF NOT EXISTS stock_movements_stock_idx ON stock_movements(stock_item_id, created_at);

CREATE TABLE IF NOT EXISTS order_stock_deductions(
  order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_id UUID,
  actor_role TEXT DEFAULT '',
  override_reason TEXT DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  shortfalls JSONB NOT NULL DEFAULT '[]'::jsonb,
  reversed_at TIMESTAMPTZ
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS inventory_flag TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS inventory_flagged_at TIMESTAMPTZ;
