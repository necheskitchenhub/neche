-- Neche's Kitchen schema v2 (idempotent; safe to run over v1)
-- Run once against the application database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS outlets(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE, address TEXT NOT NULL, phone TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Operating',
  hours TEXT NOT NULL DEFAULT '8:00 AM – 10:00 PM',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS hours TEXT NOT NULL DEFAULT '8:00 AM – 10:00 PM';
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(12,2) DEFAULT NULL;

CREATE TABLE IF NOT EXISTS menu_items(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL, category TEXT NOT NULL, price NUMERIC(12,2) NOT NULL CHECK(price>0),
  description TEXT DEFAULT '', image_url TEXT DEFAULT '', tag TEXT DEFAULT '', popular BOOLEAN NOT NULL DEFAULT FALSE,
  available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT '';
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS tag TEXT DEFAULT '';
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS popular BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS users(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('super-admin','boss','chef','dispatch','customer')),
  phone TEXT DEFAULT '', outlet_name TEXT DEFAULT '',
  birth_month INT DEFAULT NULL CHECK(birth_month IS NULL OR birth_month BETWEEN 1 AND 12),
  birth_year INT DEFAULT NULL CHECK(birth_year IS NULL OR birth_year BETWEEN 1900 AND 2100),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  profile_image TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS phone_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'register',
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  verification_token_hash TEXT,
  verification_expires_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS phone_otps_phone_idx ON phone_otps (phone, purpose, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS phone_otps_token_hash_idx ON phone_otps (verification_token_hash) WHERE verification_token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS customers(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL, email TEXT DEFAULT '', phone TEXT DEFAULT '',
  orders_count INT NOT NULL DEFAULT 0, total_spent NUMERIC(12,2) NOT NULL DEFAULT 0,
  loyalty_points INT NOT NULL DEFAULT 0,
  -- Marketing consent is opt-in: NULL = unknown (not contacted), TRUE = opted in, FALSE = opted out.
  marketing_sms_consent BOOLEAN, marketing_whatsapp_consent BOOLEAN, marketing_email_consent BOOLEAN,
  consent_updated_at TIMESTAMPTZ, consent_source TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS marketing_sms_consent BOOLEAN;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS marketing_whatsapp_consent BOOLEAN;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS marketing_email_consent BOOLEAN;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS consent_updated_at TIMESTAMPTZ;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS consent_source TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS customers_phone_idx ON customers(phone);

CREATE TABLE IF NOT EXISTS orders(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name TEXT NOT NULL, customer_phone TEXT DEFAULT '', customer_address TEXT DEFAULT '',
  fulfilment TEXT NOT NULL DEFAULT 'Pickup', notes TEXT DEFAULT '',
  items JSONB NOT NULL, total NUMERIC(12,2) NOT NULL, subtotal NUMERIC(12,2) NOT NULL DEFAULT 0, delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0, discount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK(discount>=0),
  status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New','Preparing','Ready','Assigned','Picked up','Out for delivery','Delivered','Completed','Cancelled')), channel TEXT NOT NULL DEFAULT 'Website',
  rider_id UUID REFERENCES users(id) ON DELETE SET NULL, rider_name TEXT DEFAULT '', claimed_at TIMESTAMPTZ,
  picked_up_at TIMESTAMPTZ, delivered_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE SET NULL, cancelled_at TIMESTAMPTZ, cancelled_reason TEXT DEFAULT '',
  accepted_by UUID REFERENCES users(id) ON DELETE SET NULL, accepted_at TIMESTAMPTZ,
  outlet_name TEXT NOT NULL, outlet_id UUID REFERENCES outlets(id) ON DELETE SET NULL,
  payment_status TEXT NOT NULL DEFAULT 'unpaid', payment_method TEXT DEFAULT '',
  tracking_code TEXT,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_whatsapp_message_at TIMESTAMPTZ
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_phone TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_email TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_address TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfilment TEXT NOT NULL DEFAULT 'Pickup';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rider_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rider_name TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_reason TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS outlet_id UUID REFERENCES outlets(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_code TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS qr_token_hash TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS qr_expires_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS qr_confirmed_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS qr_confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS last_whatsapp_message_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prep_minutes INT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS estimated_ready_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS orders_date_idx ON orders(order_date,created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status);
CREATE UNIQUE INDEX IF NOT EXISTS orders_tracking_idx ON orders(tracking_code);
CREATE INDEX IF NOT EXISTS orders_phone_idx ON orders(customer_phone);
CREATE INDEX IF NOT EXISTS orders_rider_idx ON orders(rider_id);
CREATE UNIQUE INDEX IF NOT EXISTS orders_qr_token_hash_idx ON orders(qr_token_hash) WHERE qr_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_qr_confirmation_idx ON orders(qr_confirmed_at, qr_expires_at);
CREATE INDEX IF NOT EXISTS orders_customer_user_idx ON orders(customer_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_events(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  previous_status TEXT, status TEXT NOT NULL, actor_role TEXT DEFAULT '', actor_id UUID, actor_name TEXT DEFAULT '', note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE order_events ADD COLUMN IF NOT EXISTS previous_status TEXT;
ALTER TABLE order_events ADD COLUMN IF NOT EXISTS actor_name TEXT DEFAULT '';
ALTER TABLE order_events ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events(order_id, created_at);

CREATE TABLE IF NOT EXISTS campaigns(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT DEFAULT '', channel TEXT NOT NULL, audience TEXT NOT NULL,
  subject TEXT DEFAULT '', message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
  scheduled_at TIMESTAMPTZ, provider TEXT DEFAULT '',
  recipient_count INT NOT NULL DEFAULT 0, sent_count INT NOT NULL DEFAULT 0, failed_count INT NOT NULL DEFAULT 0,
  attempts INT NOT NULL DEFAULT 0, last_error TEXT DEFAULT '', provider_response JSONB DEFAULT '{}'::jsonb,
  idempotency_key TEXT, started_at TIMESTAMPTZ, sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS name TEXT DEFAULT '';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS provider TEXT DEFAULT '';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS recipient_count INT NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS sent_count INT NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS failed_count INT NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS last_error TEXT DEFAULT '';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS provider_response JSONB DEFAULT '{}'::jsonb;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_idempotency_idx ON campaigns(idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS notifications(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title TEXT NOT NULL, message TEXT NOT NULL,
  recipient_role TEXT NOT NULL DEFAULT 'all', event_type TEXT NOT NULL DEFAULT 'general',
  read_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feedback(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name TEXT DEFAULT '', phone TEXT DEFAULT '', order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  rating INT NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reviews(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  customer_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_email TEXT DEFAULT '',
  rating INT NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(order_id)
);
CREATE INDEX IF NOT EXISTS reviews_order_idx ON reviews(order_id);
CREATE INDEX IF NOT EXISTS reviews_created_idx ON reviews(created_at DESC);

CREATE TABLE IF NOT EXISTS loyalty_transactions(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  points INT NOT NULL, reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS site_content(id INT PRIMARY KEY CHECK(id=1), content JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE IF NOT EXISTS payments(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'manual', reference TEXT UNIQUE,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
  raw JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID, actor_role TEXT DEFAULT '', action TEXT NOT NULL, entity TEXT DEFAULT '', entity_id TEXT DEFAULT '',
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Phase 11-20 completion additions (also applied by migration 004).
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '';
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS online_status BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_token TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_expires TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_idx ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_user_id UUID REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link TEXT DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_type TEXT DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_id TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(recipient_user_id, read_at);

CREATE TABLE IF NOT EXISTS email_jobs(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  to_addr TEXT NOT NULL, template TEXT NOT NULL DEFAULT 'custom', subject TEXT DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed')),
  attempts INT NOT NULL DEFAULT 0, last_error TEXT DEFAULT '',
  sent_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS email_jobs_status_idx ON email_jobs(status, created_at);

CREATE TABLE IF NOT EXISTS email_logs(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID REFERENCES email_jobs(id) ON DELETE SET NULL,
  to_addr TEXT NOT NULL DEFAULT '', template TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent', error TEXT DEFAULT '', provider_id TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS uploads(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL DEFAULT 'menu-image',
  filename TEXT NOT NULL DEFAULT '', mime_type TEXT NOT NULL DEFAULT '',
  size_bytes INT NOT NULL DEFAULT 0, url TEXT NOT NULL DEFAULT '',
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Saved customer delivery locations (powers custom autocomplete suggestions)
CREATE TABLE IF NOT EXISTS saved_locations(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  formatted TEXT NOT NULL,
  address_line TEXT,
  city TEXT,
  state TEXT,
  country TEXT DEFAULT 'Nigeria',
  lat NUMERIC(10,7),
  lon NUMERIC(10,7),
  use_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_carts(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  session_id UUID UNIQUE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  outlet TEXT NOT NULL DEFAULT '',
  fulfilment TEXT NOT NULL DEFAULT 'Pickup',
  checkout JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT customer_carts_owner_check CHECK ((user_id IS NOT NULL) <> (session_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS customer_carts_updated_idx ON customer_carts(updated_at);
CREATE INDEX IF NOT EXISTS saved_locations_formatted_idx ON saved_locations (lower(formatted));
CREATE UNIQUE INDEX IF NOT EXISTS saved_locations_unique_idx ON saved_locations (lower(formatted));

-- Inventory: stock levels per outlet, recipe BOMs, movement ledger and the
-- one-time per-order deduction record that makes preparation atomic/idempotent.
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
  min_level NUMERIC(12,3) NOT NULL DEFAULT 0,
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
