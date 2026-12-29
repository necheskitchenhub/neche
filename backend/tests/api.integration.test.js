import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newDb, DataType } from 'pg-mem';
import crypto from 'node:crypto';

// Keep provider integrations disabled unless a test explicitly enables them.
delete process.env.PAYMENT_PROVIDER;
delete process.env.PAYSTACK_SECRET_KEY;
delete process.env.BIZKLUX_BASE_URL;
delete process.env.BIZKLUX_API_KEY;
delete process.env.EMAIL_SERVICE_URL;
delete process.env.EMAIL_SERVICE_SECRET;
process.env.JWT_SECRET = 'integration-test-secret';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_ORDERS_MAX = '100000';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = newDb();
db.public.registerFunction({
  name: 'gen_random_uuid',
  returns: DataType.uuid,
  implementation: () => crypto.randomUUID(),
  impure: true,
});
db.public.registerFunction({
  name: 'clock_timestamp',
  returns: DataType.timestamp,
  implementation: () => new Date(),
  impure: true,
});
// pg-mem does not implement TRIM()/BTRIM()/NULLIF(); PostgreSQL does.
for (const fnName of ['trim', 'btrim']) {
  db.public.registerFunction({
    name: fnName,
    args: [DataType.text],
    returns: DataType.text,
    implementation: (v) => (v == null ? null : String(v).trim()),
  });
}
db.public.registerFunction({
  name: 'nullif',
  args: [DataType.text, DataType.text],
  returns: DataType.text,
  implementation: (a, b) => (a === b ? null : a),
});
const pool = new (db.adapters.createPg().Pool)();
globalThis.__NECHE_TEST_POOL = pool;

const { hashPassword } = await import('../src/utils/authCrypto.js');
const { normalizeWhatsAppPhone } = await import('../src/utils/phone.js');
const { hashOtpCode, hashVerificationToken } = await import('../src/services/otpService.js');
const { config } = await import('../src/config/index.js');
const app = (await import('../src/app.js')).default;

let server;
let base;
let tokens = {};
let menuIds = {};
let outletId = null;
let inventory = {};

async function api(pathname, { method = 'GET', token, body, form, headers = {} } = {}) {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : form,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, headers: res.headers };
}

test('server-owned cart persists checkout state and guest session', async () => {
  const sessionId = crypto.randomUUID();
  const headers = { 'X-Cart-Session': sessionId };
  const saved = await api('/api/cart', {
    method: 'PUT',
    headers,
    body: {
      items: [{ food: { id: menuIds.jollof, name: 'Jollof Rice & Chicken', price: 4200, category: 'Rice', image: '' }, qty: 2 }],
      outlet: 'UI Main Gate',
      fulfilment: 'Delivery',
      checkout: { customerName: 'Ada Lovelace', phone: '08000000000', email: 'ada@example.com', address: 'University of Ibadan' },
    },
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.data.sessionId, sessionId);
  assert.equal(saved.data.items.length, 1);
  assert.equal(saved.data.checkout.email, 'ada@example.com');

  const loaded = await api('/api/cart', { headers });
  assert.equal(loaded.status, 200, loaded.text);
  assert.equal(loaded.data.items[0].qty, 2);
  assert.equal(loaded.data.fulfilment, 'Delivery');

  const cleared = await api('/api/cart', { method: 'DELETE', headers });
  assert.equal(cleared.status, 204);
  const empty = await api('/api/cart', { headers });
  assert.deepEqual(empty.data.items, []);
});

async function login(email, password) {
  const r = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, `login failed for ${email}: ${r.text}`);
  return r.data.token;
}

async function makeOrder(phone = `080${Math.floor(10000000 + Math.random() * 89999999)}`) {
  const r = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Ada Lovelace',
      customer_phone: phone,
      customer_email: 'ada@example.com',
      fulfilment: 'Delivery',
      address: '1 University Road, Ibadan',
      outlet_name: 'UI Main Gate',
      discount: 500,
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', price: 1, qty: 2 }],
    },
  });
  assert.equal(r.status, 201, r.text);
  return r.data;
}

async function stockQty(itemId, outletIdArg = outletId) {
  const r = await pool.query(
    'SELECT qty FROM stock_items WHERE outlet_id=$1 AND inventory_item_id=$2',
    [outletIdArg, itemId]
  );
  return Number(r.rows[0]?.qty ?? 0);
}

async function setStock(itemId, qty, outletIdArg = outletId) {
  const r = await api('/api/inventory/stock', {
    method: 'PUT',
    token: tokens.boss,
    body: { outletId: outletIdArg, inventoryItemId: itemId, qty },
  });
  assert.equal(r.status, 200, r.text);
  return r.data;
}

async function getDeduction(orderId, token = tokens.boss) {
  return api(`/api/inventory/orders/${orderId}/deduction`, { token });
}

async function movementCount(orderId) {
  const r = await pool.query('SELECT count(*)::int AS c FROM stock_movements WHERE order_id=$1', [orderId]);
  return r.rows[0].c;
}

before(async () => {
  const schema = fs.readFileSync(path.join(backendRoot, 'sql', 'schema.sql'), 'utf8')
    .replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;/, '-- pg-mem provides gen_random_uuid natively');
  await pool.query(schema);

  const staff = [
    ['Super Admin', 'superadmin@necheskitchen.local', 'super-admin'],
    ['Boss', 'boss@necheskitchen.local', 'boss'],
    ['Chef', 'chef@necheskitchen.local', 'chef', 'UI Main Gate'],
    ['Dispatch', 'dispatch@necheskitchen.local', 'dispatch'],
    ['Dispatch Two', 'dispatch2@necheskitchen.local', 'dispatch'],
  ];
  for (const [name, email, role, outletName = ''] of staff) {
    await pool.query(
      'INSERT INTO users(name,email,password_hash,role,outlet_name) VALUES($1,$2,$3,$4,$5)',
      [name, email, hashPassword('Password123!'), role, outletName]
    );
  }

  const outlet = await pool.query(
    "INSERT INTO outlets(name,address,phone) VALUES('UI Main Gate','University of Ibadan','08000000001') RETURNING id"
  );
  outletId = outlet.rows[0].id;
  await pool.query("INSERT INTO outlets(name,address,phone) VALUES('UI Second Gate','University of Ibadan','08000000002')");

  const jollof = await pool.query(
    "INSERT INTO menu_items(name,category,price,description) VALUES('Jollof Rice & Chicken','Rice',4200,'Smoky party jollof') RETURNING id"
  );
  menuIds.jollof = jollof.rows[0].id;
  const dodo = await pool.query(
    "INSERT INTO menu_items(name,category,price,description) VALUES('Dodo','Sides',900,'Sweet plantain') RETURNING id"
  );
  menuIds.dodo = dodo.rows[0].id;

  // Seed a small but predictable BOM + stock so the automatic stock
  // deduction tests (and existing preparation flows) have enough inventory.
  const inventoryItem = async (name, unit = 'pcs') => (
    (await pool.query('INSERT INTO inventory_items(name,unit) VALUES($1,$2) RETURNING id', [name, unit])).rows[0].id
  );
  const riceId = await inventoryItem('Rice', 'kg');
  const chickenId = await inventoryItem('Chicken', 'kg');
  const plantainId = await inventoryItem('Plantain', 'bunch');
  inventory.riceId = riceId;
  inventory.chickenId = chickenId;
  inventory.plantainId = plantainId;
  await pool.query(
    'INSERT INTO menu_recipes(menu_item_id,inventory_item_id,qty,unit) VALUES($1,$2,1,$3)',
    [menuIds.jollof, riceId, 'kg']
  );
  await pool.query(
    'INSERT INTO menu_recipes(menu_item_id,inventory_item_id,qty,unit) VALUES($1,$2,0.5,$3)',
    [menuIds.jollof, chickenId, 'kg']
  );
  await pool.query(
    'INSERT INTO menu_recipes(menu_item_id,inventory_item_id,qty,unit) VALUES($1,$2,1,$3)',
    [menuIds.dodo, plantainId, 'bunch']
  );
  const secondOutlet = await pool.query("SELECT id FROM outlets WHERE name='UI Second Gate'");
  for (const o of [outletId, secondOutlet.rows[0].id]) {
    for (const [invId, qty] of [[riceId, 100000], [chickenId, 50000], [plantainId, 100000]]) {
      await pool.query(
        'INSERT INTO stock_items(outlet_id,inventory_item_id,qty) VALUES($1,$2,$3)',
        [o, invId, qty]
      );
    }
  }

  await pool.query(
    "INSERT INTO settings(key,value) VALUES('restaurant',$1)",
    [JSON.stringify({ businessName: "Neche's Kitchen", deliveryFee: 1000, currency: 'NGN' })]
  );

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  tokens.superAdmin = await login('superadmin@necheskitchen.local', 'Password123!');
  tokens.boss = await login('boss@necheskitchen.local', 'Password123!');
  tokens.chef = await login('chef@necheskitchen.local', 'Password123!');
  tokens.dispatch = await login('dispatch@necheskitchen.local', 'Password123!');
  tokens.dispatch2 = await login('dispatch2@necheskitchen.local', 'Password123!');
});

after(async () => {
  try { server?.closeAllConnections?.(); } catch {}
  if (server) await new Promise((resolve) => server.close(resolve));
  try { await pool.end(); } catch {}
});

test('health, docs and public menu/outlets/settings respond', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.database, 'connected');

  const spec = await api('/api/docs.json');
  assert.equal(spec.status, 200);
  assert.ok(spec.data.paths['/orders']);
  assert.ok(spec.data.paths['/payments/verify/{reference}']);
  assert.ok(spec.data.paths['/uploads/menu-image']);

  const docs = await api('/api/docs');
  assert.equal(docs.status, 200);
  assert.match(docs.headers.get('content-type'), /text\/html/);
  assert.match(docs.text, /Neche's Kitchen API/);

  const menu = await api('/api/menu');
  assert.equal(menu.status, 200);
  assert.ok(menu.data.some((m) => m.name === 'Jollof Rice & Chicken'));

  const outlets = await api('/api/outlets');
  assert.equal(outlets.status, 200);
  assert.deepEqual(outlets.data.map((o) => o.name).sort(), ['UI Main Gate', 'UI Second Gate']);
  assert.ok(outletId);

  const settings = await api('/api/settings');
  assert.equal(settings.status, 200);
  assert.equal(Number(settings.data.settings.deliveryFee), 1000);

  const missing = await api('/api/does-not-exist');
  assert.equal(missing.status, 404);
  assert.match(missing.data.error, /not found/i);
});

async function seedVerifiedOtp(rawPhone, purpose = 'register') {
  const phone = normalizeWhatsAppPhone(rawPhone);
  const rawToken = `tok-${crypto.randomBytes(16).toString('base64url')}`;
  await pool.query(
    `INSERT INTO phone_otps (phone, code_hash, purpose, expires_at, verified_at, verification_token_hash, verification_expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes', NOW(), $4, NOW() + INTERVAL '15 minutes')`,
    [phone, hashOtpCode(phone, purpose, '123456'), purpose, hashVerificationToken(rawToken)]
  );
  return { phone, token: rawToken };
}

test('auth: bad login rejected, register + /me work, duplicate register conflicts', async () => {
  const bad = await api('/api/auth/login', { method: 'POST', body: { email: 'boss@necheskitchen.local', password: 'wrong-password' } });
  assert.equal(bad.status, 401);

  const unverified = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Funke Ade', email: 'funke@example.com', password: 'Password123!', phone: '08099998888' },
  });
  assert.equal(unverified.status, 400);

  const otp = await seedVerifiedOtp('08099998888');
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Funke Ade', email: 'funke@example.com', password: 'Password123!', phone: '08099998888', otp_verification_token: otp.token },
  });
  assert.equal(reg.status, 201, reg.text);
  assert.equal(reg.data.user.role, 'customer');
  assert.equal(reg.data.user.phone, '+2348099998888');
  assert.equal(reg.data.user.phone_verified, true);

  const me = await api('/api/auth/me', { token: reg.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, 'funke@example.com');

  const profile = await api('/api/customers/me', { token: reg.data.token });
  assert.equal(profile.status, 200, profile.text);
  assert.equal(profile.data.customer.email, 'funke@example.com');
  assert.equal(profile.data.customer.phone, '+2348099998888');

  const customerOrder = await api('/api/orders', {
    method: 'POST',
    token: reg.data.token,
    body: {
      customer_name: 'Funke Ade',
      customer_phone: '08099998888',
      customer_email: 'funke@example.com',
      fulfilment: 'Pickup',
      outlet_name: 'UI Main Gate',
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', qty: 1 }],
    },
  });
  assert.equal(customerOrder.status, 201, customerOrder.text);
  assert.equal(customerOrder.data.customer_user_id, JSON.parse(Buffer.from(reg.data.token.split('.')[1], 'base64url').toString()).sub);

  const withOrder = await api('/api/customers/me', { token: reg.data.token });
  assert.equal(withOrder.data.orders.length, 1);
  assert.equal(withOrder.data.orders[0].id, customerOrder.data.id);
  assert.equal(withOrder.data.customer.orders_count, 1);
  assert.match(withOrder.data.orders[0].qr_code, /^data:image\/png;base64,/);

  const dupOtp = await seedVerifiedOtp('08077776666');
  const dup = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Funke Again', email: 'funke@example.com', password: 'Password123!', phone: '08077776666', otp_verification_token: dupOtp.token },
  });
  assert.equal(dup.status, 409);

  const dupPhone = await api('/api/auth/otp/send', {
    method: 'POST',
    body: { phone: '08099998888' },
  });
  assert.equal(dupPhone.status, 409);
});

test('auth: WhatsApp OTP send, wrong code limit, verify, cooldown, and single-use token', async () => {
  const origWa = { ...config.whatsapp };
  const origFetch = globalThis.fetch;
  let sentCode = '';
  let sentTo = '';
  config.whatsapp.phoneNumberId = '123456';
  config.whatsapp.accessToken = 'test-wa-token';
  config.whatsapp.otpTemplateName = '';
  config.whatsapp.otpCooldownSeconds = 60;
  config.whatsapp.otpLogOnly = false;
  globalThis.fetch = async (url, opts) => {
    if (!String(url).includes('graph.facebook.com')) return origFetch(url, opts);
    const body = JSON.parse(opts.body);
    sentTo = body.to;
    const match = String(body.text?.body || '').match(/(\d{6})/);
    sentCode = match ? match[1] : '';
    return { ok: true, json: async () => ({ messages: [{ id: 'wamid.test' }] }) };
  };
  try {
    const sendRes = await api('/api/auth/otp/send', { method: 'POST', body: { phone: '08055551234' } });
    assert.equal(sendRes.status, 200, sendRes.text);
    assert.equal(sendRes.data.phone, '+2348055551234');
    assert.equal(sentTo, '2348055551234');
    assert.match(sentCode, /^\d{6}$/);

    const cooldownRes = await api('/api/auth/otp/send', { method: 'POST', body: { phone: '08055551234' } });
    assert.equal(cooldownRes.status, 429, cooldownRes.text);

    const wrong = await api('/api/auth/otp/verify', {
      method: 'POST',
      body: { phone: '08055551234', code: sentCode === '000000' ? '111111' : '000000' },
    });
    assert.equal(wrong.status, 400, wrong.text);

    const verified = await api('/api/auth/otp/verify', {
      method: 'POST',
      body: { phone: '08055551234', code: sentCode },
    });
    assert.equal(verified.status, 200, verified.text);
    assert.equal(verified.data.verified, true);
    assert.ok(verified.data.verification_token);

    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'WA Verified',
        email: 'wa-verified@example.com',
        password: 'Password123!',
        phone: '08055551234',
        otp_verification_token: verified.data.verification_token,
      },
    });
    assert.equal(reg.status, 201, reg.text);
    assert.equal(reg.data.user.phone_verified, true);

    const reuse = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'WA Reuse',
        email: 'wa-reuse@example.com',
        password: 'Password123!',
        phone: '08055551234',
        otp_verification_token: verified.data.verification_token,
      },
    });
    assert.equal(reuse.status, 409, reuse.text);
  } finally {
    Object.assign(config.whatsapp, origWa);
    globalThis.fetch = origFetch;
  }
});

test('boss can assign a chef to one outlet and the chef is isolated to it', async () => {
  const staff = await api('/api/auth/staff', { token: tokens.boss });
  const chef = staff.data.find((member) => member.role === 'chef');
  assert.ok(chef);

  const assigned = await api(`/api/auth/staff/${chef.id}/outlet`, {
    method: 'PATCH',
    token: tokens.boss,
    body: { outlet_name: 'UI Main Gate' },
  });
  assert.equal(assigned.status, 200, assigned.text);
  assert.equal(assigned.data.outlet_name, 'UI Main Gate');

  const listed = await api('/api/orders', { token: tokens.chef });
  assert.equal(listed.status, 200, listed.text);
  assert.ok(listed.data.every((order) => order.outlet_name === 'UI Main Gate'));
});

test('POS orders are recorded but excluded from chef kitchen queues', async () => {
  const pos = await api('/api/orders', {
    method: 'POST',
    token: tokens.chef,
    body: {
      customer_name: 'Walk-in Customer',
      fulfilment: 'Pickup',
      channel: 'POS',
      outlet_name: 'UI Main Gate',
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', qty: 1 }],
    },
  });
  assert.equal(pos.status, 201, pos.text);
  assert.equal(pos.data.channel, 'POS');

  const kitchen = await api('/api/orders', { token: tokens.chef });
  assert.equal(kitchen.status, 200, kitchen.text);
  assert.equal(kitchen.data.some((order) => order.id === pos.data.id), false);

  const boss = await api('/api/orders', { token: tokens.boss });
  assert.equal(boss.data.some((order) => order.id === pos.data.id), true);
});

test('QR pickup confirmation is outlet-scoped, one-time and recorded', async () => {
  const { createOrderQrPayload } = await import('../src/services/orderQrService.js');
  const order = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Pickup Customer',
      customer_phone: '08077770000',
      fulfilment: 'Pickup',
      outlet_name: 'UI Main Gate',
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', qty: 1 }],
    },
  });
  assert.equal(order.status, 201, order.text);

  const preparing = await api(`/api/orders/${order.data.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Preparing' },
  });
  assert.equal(preparing.status, 200, preparing.text);
  const ready = await api(`/api/orders/${order.data.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Ready' },
  });
  assert.equal(ready.status, 200, ready.text);

  const payload = createOrderQrPayload(order.data.id);
  const confirmed = await api(`/api/orders/${order.data.id}/confirm-qr`, {
    method: 'POST',
    token: tokens.chef,
    body: { qr_payload: payload },
  });
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(confirmed.data.confirmed, true);
  assert.equal(confirmed.data.order.status, 'Completed');
  assert.ok(confirmed.data.order.qr_confirmed_at);

  const reused = await api(`/api/orders/${order.data.id}/confirm-qr`, {
    method: 'POST',
    token: tokens.chef,
    body: { qr_payload: payload },
  });
  assert.equal(reused.status, 409);

  const listed = await api('/api/orders', { token: tokens.chef });
  assert.equal(listed.data.find((row) => row.id === order.data.id).qr_token_hash, undefined);
});

test('QR delivery confirmation requires the assigned rider and completes once', async () => {
  const { createOrderQrPayload } = await import('../src/services/orderQrService.js');
  const order = await makeOrder();
  const status = (value) => api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: value === 'Assigned' ? tokens.dispatch : tokens.chef,
    body: { status: value },
  });

  assert.equal((await status('Preparing')).status, 200);
  assert.equal((await status('Ready')).status, 200);
  assert.equal((await status('Assigned')).status, 200);
  assert.equal((await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.dispatch,
    body: { status: 'Picked up' },
  })).status, 200);
  assert.equal((await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.dispatch,
    body: { status: 'Out for delivery' },
  })).status, 200);

  const payload = createOrderQrPayload(order.id);
  const wrongRider = await api(`/api/orders/${order.id}/confirm-qr`, {
    method: 'POST',
    token: tokens.dispatch2,
    body: { qr_payload: payload },
  });
  assert.equal(wrongRider.status, 403);

  const confirmed = await api(`/api/orders/${order.id}/confirm-qr`, {
    method: 'POST',
    token: tokens.dispatch,
    body: { qr_payload: payload },
  });
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(confirmed.data.order.status, 'Completed');
  assert.ok(confirmed.data.order.qr_confirmed_at);

  const reused = await api(`/api/orders/${order.id}/confirm-qr`, {
    method: 'POST',
    token: tokens.dispatch,
    body: { qr_payload: payload },
  });
  assert.equal(reused.status, 409);
});

test('Phase 6 workflow: server pricing, enforced transitions, atomic rider claim, auto-complete', async () => {
  const tokenUserId = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).sub;
  const setStatus = (id, token, body) => api(`/api/orders/${id}/status`, { method: 'PATCH', token, body });

  const order = await makeOrder();
  assert.equal(Number(order.subtotal), 8400);
  assert.equal(Number(order.delivery_fee), 1000);
  assert.equal(Number(order.discount), 0, 'public clients cannot grant themselves a discount');
  assert.equal(Number(order.total), 9400);
  assert.equal(Number(order.items[0].price), 4200);
  assert.match(order.tracking_code, /^NK-[0-9A-F]{8}$/);
  assert.equal(order.status, 'New');
  assert.equal(order.rider_id, null);

  const tracked = await api(`/api/orders/track?code=${order.tracking_code}`);
  assert.equal(tracked.status, 200);
  assert.equal(tracked.data.orders[0].id, order.id);
  assert.equal(tracked.data.orders[0].events[0].status, 'New');
  assert.equal(tracked.data.orders[0].events[0].previous_status, null);

  const byPhone = await api(`/api/orders/track?phone=${order.customer_phone}`);
  assert.equal(byPhone.status, 200);
  assert.ok(byPhone.data.orders.some((o) => o.id === order.id));

  // Role rules are enforced before transition validity.
  assert.equal((await setStatus(order.id, tokens.chef, { status: 'Delivered' })).status, 403);
  assert.equal((await setStatus(order.id, tokens.boss, { status: 'Preparing' })).status, 403, 'boss must not run kitchen statuses');
  assert.equal((await setStatus(order.id, tokens.dispatch, { status: 'Ready' })).status, 403);
  assert.equal((await setStatus(order.id, tokens.dispatch, { status: 'Picked up' })).status, 409, 'cannot skip the workflow');

  const preparing = await setStatus(order.id, tokens.chef, { status: 'Preparing', note: 'Accepted by kitchen' });
  assert.equal(preparing.status, 200, preparing.text);
  assert.equal(preparing.data.status, 'Preparing');

  assert.equal((await setStatus(order.id, tokens.chef, { status: 'Assigned' })).status, 403, 'chef cannot dispatch');
  assert.equal((await setStatus(order.id, tokens.dispatch, { status: 'Out for delivery' })).status, 409, 'dispatch cannot skip to out-for-delivery');

  const ready = await setStatus(order.id, tokens.chef, { status: 'Ready' });
  assert.equal(ready.status, 200, ready.text);
  assert.equal(ready.data.status, 'Ready');

  // Rider 1 claims atomically; rider 2 can neither claim nor progress it.
  const beforeClaim = await api(`/api/orders/${order.id}`, { token: tokens.boss });
  assert.equal(beforeClaim.data.rider_id, null, 'order must be unclaimed before rider assignment');
  const claimed = await setStatus(order.id, tokens.dispatch, { status: 'Assigned' });
  assert.equal(claimed.status, 200, `${claimed.text} (${JSON.stringify(beforeClaim.data)})`);
  assert.equal(claimed.data.status, 'Assigned');
  assert.equal(claimed.data.rider_id, tokenUserId(tokens.dispatch));
  assert.equal(claimed.data.rider_name, 'Dispatch');
  assert.ok(claimed.data.claimed_at);

  assert.equal((await setStatus(order.id, tokens.dispatch2, { status: 'Assigned' })).status, 409, 'second claim must lose');
  assert.equal((await setStatus(order.id, tokens.dispatch2, { status: 'Picked up' })).status, 403, 'only assigned rider progresses');

  assert.equal((await setStatus(order.id, tokens.dispatch, { status: 'Out for delivery' })).status, 409, 'pickup must come before out-for-delivery');
  const picked = await setStatus(order.id, tokens.dispatch, { status: 'Picked up' });
  assert.equal(picked.status, 200, picked.text);
  assert.ok(picked.data.picked_up_at);

  assert.equal((await setStatus(order.id, tokens.dispatch, { status: 'Delivered' })).status, 409, 'must go out for delivery first');
  const out = await setStatus(order.id, tokens.dispatch, { status: 'Out for delivery' });
  assert.equal(out.status, 200, out.text);

  assert.equal((await setStatus(order.id, tokens.dispatch2, { status: 'Delivered' })).status, 403);
  const delivered = await setStatus(order.id, tokens.dispatch, { status: 'Delivered' });
  assert.equal(delivered.status, 200, delivered.text);
  assert.equal(delivered.data.status, 'Completed', 'delivery auto-completes');
  assert.ok(delivered.data.delivered_at);
  assert.ok(delivered.data.completed_at);

  assert.equal((await setStatus(order.id, tokens.chef, { status: 'Preparing' })).status, 409, 'completed is terminal');
  assert.equal((await setStatus(order.id, tokens.dispatch, { status: 'Completed' })).status, 400, 'completed is automatic only');

  const fetched = await api(`/api/orders/${order.id}`, { token: tokens.boss });
  assert.equal(fetched.status, 200);
  assert.deepEqual(
    fetched.data.events.map((e) => e.status),
    ['New', 'Preparing', 'Ready', 'Assigned', 'Picked up', 'Out for delivery', 'Delivered', 'Completed']
  );
  assert.deepEqual(
    fetched.data.events.map((e) => e.previous_status),
    [null, 'New', 'Preparing', 'Ready', 'Assigned', 'Picked up', 'Out for delivery', 'Delivered']
  );
  const preparingEvent = fetched.data.events[1];
  assert.equal(preparingEvent.actor_id, tokenUserId(tokens.chef));
  assert.equal(preparingEvent.actor_name, 'Chef');
  assert.equal(preparingEvent.note, 'Accepted by kitchen');
  assert.equal(fetched.data.events.at(-1).actor_role, 'system');

  const list = await api('/api/orders?status=Completed', { token: tokens.boss });
  assert.equal(list.status, 200);
  assert.ok(list.data.some((o) => o.id === order.id));
});

test('orders cannot be cancelled once placed by any role', async () => {
  const setStatus = (id, token, body) => api(`/api/orders/${id}/status`, { method: 'PATCH', token, body });
  const order = await makeOrder();

  for (const token of [tokens.chef, tokens.boss, tokens.superAdmin, tokens.dispatch]) {
    const res = await setStatus(order.id, token, { status: 'Cancelled', reason: 'Attempted cancel' });
    assert.equal(res.status, 400, `expected 400 for cancel attempt, got ${res.status}: ${res.text}`);
    assert.match(res.data.error, /cannot be cancelled/i);
  }

  const fetched = await api(`/api/orders/${order.id}`, { token: tokens.boss });
  assert.equal(fetched.data.status, 'New');
});

test('chef ETA: set on Preparing, update mid-prep, visible on tracking, blocked after Ready', async () => {
  const order = await makeOrder();
  const preparing = await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Preparing', prep_minutes: 25 },
  });
  assert.equal(preparing.status, 200, preparing.text);
  assert.equal(preparing.data.prep_minutes, 25);
  assert.ok(preparing.data.estimated_ready_at);

  const tracked1 = await api(`/api/orders/track?code=${order.tracking_code}`);
  assert.equal(tracked1.status, 200);
  assert.equal(tracked1.data.orders[0].prep_minutes, 25);
  const initialEta = new Date(tracked1.data.orders[0].estimated_ready_at).getTime();

  const denied = await api(`/api/orders/${order.id}/eta`, {
    method: 'PATCH',
    token: tokens.dispatch,
    body: { add_minutes: 10 },
  });
  assert.equal(denied.status, 403);

  const invalid = await api(`/api/orders/${order.id}/eta`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { prep_minutes: 500 },
  });
  assert.equal(invalid.status, 400);

  const extended = await api(`/api/orders/${order.id}/eta`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { add_minutes: 10 },
  });
  assert.equal(extended.status, 200, extended.text);
  assert.ok(new Date(extended.data.estimated_ready_at).getTime() >= initialEta + 9 * 60000);

  const reset = await api(`/api/orders/${order.id}/eta`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { prep_minutes: 15 },
  });
  assert.equal(reset.status, 200, reset.text);
  assert.equal(reset.data.prep_minutes, 15);

  await api(`/api/orders/${order.id}/status`, { method: 'PATCH', token: tokens.chef, body: { status: 'Ready' } });
  const afterReady = await api(`/api/orders/${order.id}/eta`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { prep_minutes: 20 },
  });
  assert.equal(afterReady.status, 409);
});

test('discounts are staff-applied and server-clamped', async () => {
  const staffOrder = await api('/api/orders', {
    method: 'POST', token: tokens.chef,
    body: {
      customer_name: 'Walk-in Guest',
      customer_phone: '08055554444',
      fulfilment: 'Pickup',
      outlet_name: 'UI Main Gate',
      discount: 400,
      channel: 'POS',
      items: [{ id: menuIds.jollof, qty: 2 }],
    },
  });
  assert.equal(staffOrder.status, 201, staffOrder.text);
  assert.equal(Number(staffOrder.data.subtotal), 8400);
  assert.equal(Number(staffOrder.data.discount), 400);
  assert.equal(Number(staffOrder.data.total), 8000);
});

test('menu write endpoints require staff roles and CRUD works', async () => {
  const anon = await api('/api/menu', { method: 'POST', body: { name: 'X', category: 'Rice', price: 100 } });
  assert.equal(anon.status, 401);

  const created = await api('/api/menu', {
    method: 'POST', token: tokens.chef,
    body: { name: 'Test Suya', category: 'Proteins', price: 3000, description: 'Spicy grilled suya' },
  });
  assert.equal(created.status, 201, created.text);

  const off = await api(`/api/menu/${created.data.id}/availability`, { method: 'PATCH', token: tokens.chef, body: { available: false } });
  assert.equal(off.status, 200);
  assert.equal(off.data.available, false);

  const removed = await api(`/api/menu/${created.data.id}`, { method: 'DELETE', token: tokens.chef });
  assert.equal(removed.status, 204);
});

test('content/settings writes are boss-only; reports aggregate orders', async () => {
  const order = await makeOrder();

  const chefContent = await api('/api/content', { method: 'PUT', token: tokens.chef, body: { content: { heroTitle: 'Hijacked' } } });
  assert.equal(chefContent.status, 403);

  const bossContent = await api('/api/content', { method: 'PUT', token: tokens.boss, body: { content: { heroTitle: 'Fresh & flavourful' } } });
  assert.equal(bossContent.status, 200);
  assert.equal(bossContent.data.content.heroTitle, 'Fresh & flavourful');

  const reports = await api('/api/reports?days=7', { token: tokens.boss });
  assert.equal(reports.status, 200, reports.text);
  assert.ok(Number(reports.data.totals.orders) >= 1);
  assert.ok(Number(reports.data.totals.revenue) > 0);
  assert.ok(reports.data.byOutlet.length >= 1);

  const today = new Date().toISOString().slice(0, 10);
  const ranged = await api(`/api/reports?from=${today}&to=${today}`, { token: tokens.boss });
  assert.equal(ranged.status, 200, ranged.text);
  assert.ok(Number(ranged.data.totals.orders) >= 1);

  const reversed = await api('/api/reports?from=2999-01-02&to=2999-01-01', { token: tokens.boss });
  assert.equal(reversed.status, 400, reversed.text);

  const invalid = await api('/api/reports?from=not-a-date', { token: tokens.boss });
  assert.equal(invalid.status, 400, invalid.text);
  assert.ok(order.id);
});

test('feedback, customers, loyalty and notifications flow end to end', async () => {
  const order = await makeOrder('08077776666');

  const fb = await api('/api/customers/feedback', {
    method: 'POST',
    body: { customer_name: 'Ada Lovelace', phone: '08077776666', tracking_code: order.tracking_code, rating: 5, comment: 'Loved it' },
  });
  assert.equal(fb.status, 201, fb.text);
  assert.equal(fb.data.order_id, order.id);

  const fbList = await api('/api/customers/feedback', { token: tokens.boss });
  assert.equal(fbList.status, 200, fbList.text);
  assert.ok(fbList.data.feedback.some((f) => f.id === fb.data.id));
  assert.ok(Number(fbList.data.stats.total) >= 1);

  const customers = await api('/api/customers', { token: tokens.boss });
  assert.equal(customers.status, 200, customers.text);
  const ada = customers.data.customers.find((c) => c.phone === '08077776666');
  assert.ok(ada, 'order should record the customer');
  assert.equal(Number(ada.loyalty_points), 94);

  const adjusted = await api(`/api/customers/${ada.id}/loyalty`, { method: 'PATCH', token: tokens.boss, body: { points: 6, reason: 'bonus' } });
  assert.equal(adjusted.status, 200, adjusted.text);
  assert.equal(Number(adjusted.data.loyalty_points), 100);

  const loyalty = await api('/api/customers/loyalty', { token: tokens.boss });
  assert.equal(loyalty.status, 200, loyalty.text);
  assert.ok(Number(loyalty.data.stats.members) >= 1);

  const profile = await api(`/api/customers/${ada.id}/profile`, { token: tokens.boss });
  assert.equal(profile.status, 200, profile.text);
  assert.equal(profile.data.customer.id, ada.id);
  assert.equal(Number(profile.data.customer.total_orders), 1);
  assert.equal(profile.data.customer.category, 'New Customer');
  assert.equal(profile.data.orders.length, 1);
  assert.equal(profile.data.orders[0].id, order.id);

  const chefProfile = await api(`/api/customers/${ada.id}/profile`, { token: tokens.chef });
  assert.equal(chefProfile.status, 403, chefProfile.text);

  const note = await api('/api/notifications', {
    method: 'POST', token: tokens.chef,
    body: { title: 'Oven ready', message: 'Preheat the oven', recipient_role: 'chef' },
  });
  assert.equal(note.status, 201, note.text);

  const notes = await api('/api/notifications', { token: tokens.chef });
  assert.equal(notes.status, 200, notes.text);
  assert.ok(notes.data.some((n) => n.id === note.data.id));

  const read = await api(`/api/notifications/${note.data.id}/read`, { method: 'PATCH', token: tokens.chef });
  assert.equal(read.status, 200);
  assert.ok(read.data.read_at);
});

test('campaigns queue without WhatsApp credentials, deduplicate by idempotency key, and schedule for boss', async () => {
  const unnamed = await api('/api/campaigns', {
    method: 'POST', token: tokens.boss,
    body: { name: 'Test Campaign', channel: 'WhatsApp', audience: 'All customers', message: '20% off jollof today' },
  });
  assert.equal(unnamed.status, 201, unnamed.text);

  const body = {
    name: 'Friday Jollof Promo',
    channel: 'WhatsApp', audience: 'All customers', message: '20% off jollof today',
    idempotency_key: 'test-campaign-key-1',
  };
  const created = await api('/api/campaigns', { method: 'POST', token: tokens.boss, body });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.data.campaign.status, 'queued');
  assert.equal(created.data.campaign.name, 'Friday Jollof Promo');
  assert.equal(created.data.delivery, 'pending-provider-configuration');

  const duplicate = await api('/api/campaigns', { method: 'POST', token: tokens.boss, body });
  assert.equal(duplicate.status, 201, duplicate.text);
  assert.equal(duplicate.data.duplicate, true);
  assert.equal(duplicate.data.campaign.id, created.data.campaign.id);

  const list = await api('/api/campaigns', { token: tokens.boss });
  assert.equal(list.status, 200);
  assert.ok(list.data.some((c) => c.id === created.data.campaign.id));
  assert.equal(list.data.filter((c) => c.idempotency_key === 'test-campaign-key-1').length, 1);

  // A queued (never attempted) campaign cannot be retried.
  const retry = await api(`/api/campaigns/${created.data.campaign.id}/retry`, { method: 'POST', token: tokens.boss, body: {} });
  assert.equal(retry.status, 409, retry.text);
  const cancelled = await api(`/api/campaigns/${created.data.campaign.id}/status`, { method: 'PATCH', token: tokens.boss, body: { status: 'cancelled' } });
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(cancelled.data.status, 'cancelled');
  const cancelSent = await api(`/api/campaigns/${created.data.campaign.id}/status`, { method: 'PATCH', token: tokens.boss, body: { status: 'cancelled' } });
  assert.equal(cancelSent.status, 409, cancelSent.text);

  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const scheduled = await api('/api/campaigns', {
    method: 'POST', token: tokens.boss,
    body: { name: 'Weekend Brunch', channel: 'WhatsApp', audience: 'Repeat customers', message: 'Brunch is on', scheduled_at: future },
  });
  assert.equal(scheduled.status, 201, scheduled.text);
  assert.equal(scheduled.data.campaign.status, 'scheduled');
  assert.equal(scheduled.data.delivery, 'pending-provider-configuration');
});

test('payments: config/initialize degrade cleanly unconfigured; manual POS flow verifies', async () => {
  const order = await makeOrder();

  const config = await api('/api/payments/config');
  assert.equal(config.status, 200);
  assert.equal(config.data.enabled, false);
  assert.equal(config.data.provider, null);

  const init = await api('/api/payments/initialize', { method: 'POST', body: { order_id: order.id, email: 'ada@example.com' } });
  assert.equal(init.status, 503);

  const webhook = await api('/api/payments/webhook/paystack', { method: 'POST', body: { event: 'charge.success' } });
  assert.equal(webhook.status, 503);

  const payment = await api('/api/payments', {
    method: 'POST', token: tokens.boss,
    body: { order_id: order.id, provider: 'manual', reference: 'POS-TEST-1', amount: 9400 },
  });
  assert.equal(payment.status, 201, payment.text);
  assert.equal(payment.data.status, 'pending');

  const verified = await api(`/api/payments/${payment.data.id}/verify`, { method: 'PATCH', token: tokens.boss, body: { status: 'paid' } });
  assert.equal(verified.status, 200, verified.text);
  assert.equal(verified.data.status, 'paid');

  const fetched = await api(`/api/orders/${order.id}`, { token: tokens.boss });
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.payment_status, 'paid');

  const receipt = await api(`/api/payments/receipt/${payment.data.reference}`);
  assert.equal(receipt.status, 200, receipt.text);
  assert.equal(receipt.data.order.id, order.id);
  assert.equal(receipt.data.order.tracking_code, order.tracking_code);
  assert.equal(receipt.data.payment.status, 'paid');
  assert.equal(receipt.data.payment.reference, payment.data.reference);
});

test('menu image upload accepts images, rejects other types, and serves the file', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const form = new FormData();
  form.append('image', new Blob([png], { type: 'image/png' }), 'test.png');
  const uploaded = await api('/api/uploads/menu-image', { method: 'POST', token: tokens.chef, form });
  assert.equal(uploaded.status, 201, uploaded.text);
  assert.match(uploaded.data.url, /^\/uploads\/menu\/.+\.png$/);

  try {
    const served = await fetch(`${base}${uploaded.data.url}`);
    assert.equal(served.status, 200);
    const bytes = Buffer.from(await served.arrayBuffer());
    assert.deepEqual(bytes, png);
  } finally {
    await fs.promises.rm(path.join(backendRoot, uploaded.data.url), { force: true });
  }

  const badForm = new FormData();
  badForm.append('image', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
  const bad = await api('/api/uploads/menu-image', { method: 'POST', token: tokens.chef, form: badForm });
  assert.equal(bad.status, 400);

  const anonForm = new FormData();
  anonForm.append('image', new Blob([png], { type: 'image/png' }), 'test.png');
  const anon = await api('/api/uploads/menu-image', { method: 'POST', form: anonForm });
  assert.equal(anon.status, 401);
});

test('order idempotency: duplicate key returns the existing order', async () => {
  const body = {
    customer_name: 'Idempotent Ada',
    customer_phone: '08011112222',
    customer_email: 'idem@example.com',
    fulfilment: 'Pickup',
    outlet_name: 'UI Main Gate',
    idempotency_key: 'test-idem-001',
    items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', price: 1, qty: 1 }],
  };
  const first = await api('/api/orders', { method: 'POST', body });
  assert.equal(first.status, 201, first.text);
  const second = await api('/api/orders', { method: 'POST', body });
  assert.equal(second.status, 201, second.text);
  assert.equal(second.data.id, first.data.id);
  assert.equal(second.data.duplicate, true);
});

test('unavailable menu items are rejected server-side', async () => {
  await pool.query('UPDATE menu_items SET available=false WHERE id=$1', [menuIds.dodo]);
  try {
    const r = await api('/api/orders', {
      method: 'POST',
      body: {
        customer_name: 'Unlucky Uche',
        customer_phone: '08033334444',
        fulfilment: 'Pickup',
        outlet_name: 'UI Main Gate',
        items: [{ id: menuIds.dodo, name: 'Dodo', price: 1, qty: 1 }],
      },
    });
    assert.equal(r.status, 400, r.text);
    assert.match(r.data.error, /unavailable/i);
  } finally {
    await pool.query('UPDATE menu_items SET available=true WHERE id=$1', [menuIds.dodo]);
  }
});

test('promo codes: valid code discounts subtotal, invalid code is rejected', async () => {
  const ok = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Promo Funke',
      customer_phone: '08055556666',
      fulfilment: 'Pickup',
      outlet_name: 'UI Main Gate',
      promo_code: 'WELCOME10',
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', price: 1, qty: 2 }],
    },
  });
  assert.equal(ok.status, 201, ok.text);
  // subtotal 2 × 4200 = 8400; WELCOME10 = 10% → 840 discount; pickup → no delivery fee.
  assert.equal(Number(ok.data.discount), 840);
  assert.equal(Number(ok.data.total), 8400 - 840);

  const bad = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Promo Funke',
      customer_phone: '08055556666',
      fulfilment: 'Pickup',
      outlet_name: 'UI Main Gate',
      promo_code: 'NOTAREALCODE',
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', price: 1, qty: 1 }],
    },
  });
  assert.equal(bad.status, 400, bad.text);
  assert.match(bad.data.error, /promo/i);
});

test('archived outlets reject new orders and can be restored', async () => {
  const row = await pool.query("SELECT id FROM outlets WHERE name='UI Second Gate'");
  const secondId = row.rows[0].id;

  const invalidFee = await api(`/api/outlets/${secondId}`, { method: 'PATCH', token: tokens.boss, body: { delivery_fee: -10 } });
  assert.equal(invalidFee.status, 400, invalidFee.text);
  const customFee = await api(`/api/outlets/${secondId}`, { method: 'PATCH', token: tokens.boss, body: { delivery_fee: 1200 } });
  assert.equal(customFee.status, 200, customFee.text);
  assert.equal(Number(customFee.data.delivery_fee), 1200);
  const clearFee = await api(`/api/outlets/${secondId}`, { method: 'PATCH', token: tokens.boss, body: { delivery_fee: null } });
  assert.equal(clearFee.status, 200, clearFee.text);
  assert.equal(clearFee.data.delivery_fee, null);

  const archived = await api(`/api/outlets/${secondId}/archive`, { method: 'PATCH', token: tokens.boss, body: {} });
  assert.equal(archived.status, 200, archived.text);
  assert.ok(archived.data.archived_at);

  const blocked = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Late Lola',
      customer_phone: '08077778888',
      fulfilment: 'Pickup',
      outlet_name: 'UI Second Gate',
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', price: 1, qty: 1 }],
    },
  });
  assert.equal(blocked.status, 400, blocked.text);
  assert.match(blocked.data.error, /archived/i);

  const stats = await api(`/api/outlets/${secondId}/stats`, { token: tokens.boss });
  assert.equal(stats.status, 200, stats.text);
  assert.equal(stats.data.outlet.name, 'UI Second Gate');

  const restored = await api(`/api/outlets/${secondId}/restore`, { method: 'PATCH', token: tokens.boss, body: {} });
  assert.equal(restored.status, 200, restored.text);
  assert.equal(restored.data.archived_at, null);
});

test('user-targeted notifications: unread count and mark-all-read', async () => {
  const staff = await api('/api/auth/staff', { token: tokens.superAdmin });
  assert.equal(staff.status, 200, staff.text);
  const dispatchUser = staff.data.find((u) => u.email === 'dispatch@necheskitchen.local');
  assert.ok(dispatchUser, 'dispatch staff user exists');

  const created = await api('/api/notifications', {
    method: 'POST',
    token: tokens.boss,
    body: {
      title: 'Test targeted note',
      message: `For dispatch user ${dispatchUser.id}`,
      recipient_role: 'dispatch',
      recipient_user_id: dispatchUser.id,
      link: 'dispatch/my-deliveries',
    },
  });
  assert.equal(created.status, 201, created.text);

  const before = await api('/api/notifications/unread-count', { token: tokens.dispatch });
  assert.equal(before.status, 200, before.text);
  assert.ok(before.data.count >= 1);

  const all = await api('/api/notifications/read-all', { method: 'PATCH', token: tokens.dispatch, body: {} });
  assert.equal(all.status, 200, all.text);
  assert.ok(all.data.updated >= 1);

  const after = await api('/api/notifications/unread-count', { token: tokens.dispatch });
  assert.equal(after.data.count, 0);
});

test('manual payment refund: paid can refund, pending cannot', async () => {
  const order = await makeOrder('08099990000');
  const payment = await api('/api/payments', {
    method: 'POST',
    token: tokens.boss,
    body: { order_id: order.id, provider: 'manual', method: 'cash', amount: Number(order.total), reference: `POS-TEST-${Date.now()}` },
  });
  assert.equal(payment.status, 201, payment.text);

  const early = await api(`/api/payments/${payment.data.id}/refund`, { method: 'POST', token: tokens.boss, body: { reason: 'too soon' } });
  assert.equal(early.status, 409, early.text);

  const paid = await api(`/api/payments/${payment.data.id}/verify`, { method: 'PATCH', token: tokens.boss, body: { status: 'paid' } });
  assert.equal(paid.status, 200, paid.text);

  const refunded = await api(`/api/payments/${payment.data.id}/refund`, { method: 'POST', token: tokens.boss, body: { reason: 'customer changed mind' } });
  assert.equal(refunded.status, 200, refunded.text);
  assert.equal(refunded.data.status, 'refunded');
});

test('password reset: token hash flow resets password once', async () => {
  const email = 'resetme@example.com';
  const otp = await seedVerifiedOtp('08012121212');
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Reset Me', email, password: 'Password123!', phone: '08012121212', otp_verification_token: otp.token },
  });
  assert.equal(reg.status, 201, reg.text);

  // Forgot-password always answers generically (no account-existence leak).
  const forgot = await api('/api/auth/forgot-password', { method: 'POST', body: { email } });
  assert.equal(forgot.status, 200, forgot.text);
  assert.equal(forgot.data.ok, true);

  // Seed a known reset token the way the controller does (SHA-256 hash only).
  const rawToken = 'test-reset-token-do-not-leak';
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  await pool.query(
    'UPDATE users SET password_reset_token=$1, password_reset_expires=NOW() + INTERVAL \'1 hour\' WHERE email=$2',
    [hash, email]
  );

  const reset = await api('/api/auth/reset-password', { method: 'POST', body: { token: rawToken, new_password: 'BrandNewPass99!' } });
  assert.equal(reset.status, 200, reset.text);

  const login = await api('/api/auth/login', { method: 'POST', body: { email, password: 'BrandNewPass99!' } });
  assert.equal(login.status, 200, login.text);

  const reuse = await api('/api/auth/reset-password', { method: 'POST', body: { token: rawToken, new_password: 'AnotherPass99!' } });
  assert.equal(reuse.status, 400, reuse.text);
});

test('reports expose weekly/monthly trends, payment summary and best sellers', async () => {
  const r = await api('/api/reports?days=30', { token: tokens.boss });
  assert.equal(r.status, 200, r.text);
  assert.ok(Array.isArray(r.data.trendWeekly), 'trendWeekly is an array');
  assert.ok(Array.isArray(r.data.trendMonthly), 'trendMonthly is an array');
  assert.ok(Array.isArray(r.data.bestSelling), 'bestSelling is an array');
  assert.ok(r.data.paymentSummary && Array.isArray(r.data.paymentSummary.byStatus), 'paymentSummary.byStatus exists');
  assert.ok(Array.isArray(r.data.paymentSummary.byMethod), 'paymentSummary.byMethod exists');
});

test('audit logs are super-admin only and list recorded actions', async () => {
  const denied = await api('/api/audit-logs', { token: tokens.chef });
  assert.equal(denied.status, 403, denied.text);

  const list = await api('/api/audit-logs?action=auth.login&limit=5', { token: tokens.superAdmin });
  assert.equal(list.status, 200, list.text);
  assert.ok(Array.isArray(list.data.logs));
  assert.ok(list.data.total >= 1);
  assert.ok(list.data.logs.every((l) => l.action === 'auth.login'));

  const emails = await api('/api/email-logs', { token: tokens.superAdmin });
  assert.equal(emails.status, 200, emails.text);
  assert.ok(Array.isArray(emails.data.logs));
  assert.ok(Array.isArray(emails.data.jobs));
});

test('deactivated accounts lose access immediately despite a valid JWT', async () => {
  const email = 'deactivate-me@example.com';
  const otp = await seedVerifiedOtp('08012129999');
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'To Deactivate', email, password: 'Password123!', phone: '08012129999', otp_verification_token: otp.token },
  });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;

  const me = await api('/api/auth/me', { token });
  assert.equal(me.status, 200, me.text);

  await pool.query('UPDATE users SET active=false WHERE email=$1', [email]);
  const blocked = await api('/api/auth/me', { token });
  assert.equal(blocked.status, 401, blocked.text);

  // Public order creation still works anonymously, but the deactivated
  // token no longer confers staff privileges (no staff discount path).
  const order = await api('/api/orders', {
    method: 'POST',
    token,
    body: {
      customer_name: 'To Deactivate',
      customer_phone: '08012129999',
      fulfilment: 'Pickup',
      outlet_name: 'UI Main Gate',
      discount: 100000,
      items: [{ id: menuIds.jollof, name: 'Jollof Rice & Chicken', price: 1, qty: 1 }],
    },
  });
  assert.equal(order.status, 201, order.text);
  assert.equal(Number(order.data.discount), 0);
});

test('stock is deducted exactly once, atomically, when the chef starts preparing', async () => {
  const order = await makeOrder();
  const riceBefore = await stockQty(inventory.riceId);
  const chickenBefore = await stockQty(inventory.chickenId);

  // Nothing is deducted merely by creating the order.
  assert.equal((await getDeduction(order.id)).status, 404);

  const prep = await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Preparing' },
  });
  assert.equal(prep.status, 200, prep.text);
  assert.equal(prep.data.status, 'Preparing');

  assert.equal(await stockQty(inventory.riceId), riceBefore - 2, 'jollof x2 needs 2kg rice');
  assert.equal(await stockQty(inventory.chickenId), chickenBefore - 1, 'jollof x2 needs 1kg chicken');

  const ded = await getDeduction(order.id);
  assert.equal(ded.status, 200, ded.text);
  assert.equal(ded.data.override_reason, '');
  assert.deepEqual(ded.data.shortfalls, []);
  const rice = ded.data.items.find((i) => i.inventory_item_id === inventory.riceId);
  const chicken = ded.data.items.find((i) => i.inventory_item_id === inventory.chickenId);
  assert.equal(rice.required, 2);
  assert.equal(rice.deducted, 2);
  assert.equal(chicken.required, 1);
  assert.equal(chicken.deducted, 1);
});

test('insufficient stock blocks preparation and deducts nothing', async () => {
  await setStock(inventory.riceId, 1);
  const order = await makeOrder();
  const chickenBefore = await stockQty(inventory.chickenId);
  const res = await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Preparing' },
  });
  assert.equal(res.status, 409, res.text);
  assert.match(res.data.error, /Insufficient stock/);
  const shortfall = res.data.details.shortfalls.find((s) => s.inventory_item_id === inventory.riceId);
  assert.ok(shortfall, 'rice shortfall reported');
  assert.equal(shortfall.required, 2);
  assert.equal(shortfall.available, 1);

  // No partial deduction: neither rice nor chicken changed.
  assert.equal(await stockQty(inventory.riceId), 1);
  assert.equal(await stockQty(inventory.chickenId), chickenBefore);

  const orderNow = await api(`/api/orders/${order.id}`, { token: tokens.boss });
  assert.equal(orderNow.data.status, 'New');
  assert.equal((await getDeduction(order.id)).status, 404);

  await setStock(inventory.riceId, 100000);
});

test('missing recipe blocks preparation and flags the order', async () => {
  const mystery = (await pool.query(
    "INSERT INTO menu_items(name,category,price,description) VALUES('Mystery Item','Test',500,'No recipe') RETURNING id"
  )).rows[0].id;

  const order = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Missing Recipe Customer',
      customer_phone: '08055500001',
      fulfilment: 'Pickup',
      outlet_name: 'UI Main Gate',
      items: [{ id: mystery, name: 'Mystery Item', price: 500, qty: 2 }],
    },
  });
  assert.equal(order.status, 201, order.text);

  const riceBefore = await stockQty(inventory.riceId);
  const res = await api(`/api/orders/${order.data.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Preparing' },
  });
  assert.equal(res.status, 409, res.text);
  assert.match(res.data.error, /no recipe/i);
  assert.ok(res.data.details.missing.some((m) => m.menu_item_id === mystery));
  assert.equal(await stockQty(inventory.riceId), riceBefore, 'nothing deducted');

  const orderNow = await api(`/api/orders/${order.data.id}`, { token: tokens.boss });
  assert.equal(orderNow.data.status, 'New');
  assert.equal(orderNow.data.inventory_flag, 'missing_recipe');
  assert.ok(orderNow.data.inventory_flagged_at);
});

test('concurrent preparation deducts stock exactly once', async () => {
  const order = await makeOrder();
  const riceBefore = await stockQty(inventory.riceId);

  const [a, b] = await Promise.all([
    api(`/api/orders/${order.id}/status`, { method: 'PATCH', token: tokens.chef, body: { status: 'Preparing' } }),
    api(`/api/orders/${order.id}/status`, { method: 'PATCH', token: tokens.chef, body: { status: 'Preparing' } }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], 'exactly one preparation wins');

  assert.equal(await stockQty(inventory.riceId), riceBefore - 2, 'only one deduction applied');
  const ded = await getDeduction(order.id);
  assert.equal(ded.status, 200, ded.text);
  const rice = ded.data.items.find((i) => i.inventory_item_id === inventory.riceId);
  assert.equal(rice.deducted, 2);
});

test('boss can override a shortage with an audited reason and partial deduction', async () => {
  await setStock(inventory.riceId, 1);
  const order = await makeOrder();
  const chickenBefore = await stockQty(inventory.chickenId);

  const res = await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.boss,
    body: { status: 'Preparing', override_reason: 'Emergency - cook with available stock' },
  });
  assert.equal(res.status, 200, res.text);

  const ded = await getDeduction(order.id);
  assert.equal(ded.status, 200, ded.text);
  assert.equal(ded.data.override_reason, 'Emergency - cook with available stock');
  const rice = ded.data.items.find((i) => i.inventory_item_id === inventory.riceId);
  assert.equal(rice.required, 2);
  assert.equal(rice.deducted, 1);
  assert.equal(rice.shortfall, 1);
  assert.equal(ded.data.shortfalls.length, 1);
  assert.equal(await stockQty(inventory.riceId), 0);
  assert.equal(await stockQty(inventory.chickenId), chickenBefore - 1);

  const audits = await pool.query(
    "SELECT meta FROM audit_logs WHERE action='inventory.stock_override' AND entity_id=$1",
    [order.id]
  );
  assert.equal(audits.rowCount, 1, 'override is audited');
  const meta = typeof audits.rows[0].meta === 'string' ? JSON.parse(audits.rows[0].meta) : audits.rows[0].meta;
  assert.equal(meta.reason, 'Emergency - cook with available stock');
  assert.equal(meta.actor.role, 'boss');

  await setStock(inventory.riceId, 100000);
});

test('chef cannot override a stock shortage', async () => {
  await setStock(inventory.riceId, 1);
  const order = await makeOrder();
  const riceBefore = await stockQty(inventory.riceId);

  const res = await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Preparing', override_reason: 'just do it' },
  });
  assert.equal(res.status, 403, res.text);
  assert.equal(await stockQty(inventory.riceId), riceBefore);
  assert.equal((await getDeduction(order.id)).status, 404);

  await setStock(inventory.riceId, 100000);
});

test('inventory admin endpoints manage items, stock and recipes', async () => {
  const denied = await api('/api/inventory/items', {
    method: 'POST',
    token: tokens.chef,
    body: { name: 'Chef Ingredient', unit: 'pcs' },
  });
  assert.equal(denied.status, 403, 'chefs cannot manage inventory');

  const item = await api('/api/inventory/items', {
    method: 'POST',
    token: tokens.boss,
    body: { name: 'Test Ingredient', unit: 'kg' },
  });
  assert.equal(item.status, 201, item.text);

  const dish = await api('/api/menu', {
    method: 'POST',
    token: tokens.boss,
    body: { name: 'Inventory Test Dish', category: 'Test', price: 1000, description: 'Recipe endpoint test' },
  });
  assert.equal(dish.status, 201, dish.text);

  const recipe = await api(`/api/inventory/recipes/${dish.data.id}`, {
    method: 'PUT',
    token: tokens.boss,
    body: { ingredients: [{ inventoryItemId: item.data.id, qty: 0.25, unit: 'kg' }] },
  });
  assert.equal(recipe.status, 200, recipe.text);
  assert.equal(recipe.data.length, 1);
  assert.equal(recipe.data[0].inventory_item_name, 'Test Ingredient');

  const listed = await api(`/api/inventory/recipes/${dish.data.id}`, { token: tokens.chef });
  assert.equal(listed.status, 200);
  assert.equal(listed.data[0].inventory_item_name, 'Test Ingredient');

  const stock = await api('/api/inventory/stock', {
    method: 'PUT',
    token: tokens.boss,
    body: { outletId, inventoryItemId: item.data.id, qty: 12.5 },
  });
  assert.equal(stock.status, 200, stock.text);
  assert.equal(Number(stock.data.qty), 12.5);

  const stockList = await api(`/api/inventory/stock?outletId=${outletId}`, { token: tokens.chef });
  assert.equal(stockList.status, 200);
  const row = stockList.data.find((s) => s.inventory_item_id === item.data.id);
  assert.ok(row, 'stock row is listed per outlet');
  assert.equal(Number(row.qty), 12.5);
});

test('later statuses do not re-deduct and cancellation does not restore stock', async () => {
  const order = await makeOrder();
  const prep = await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Preparing' },
  });
  assert.equal(prep.status, 200, prep.text);
  const riceAfterPrep = await stockQty(inventory.riceId);
  const movementsBefore = await movementCount(order.id);
  const dedBefore = await getDeduction(order.id);

  // Advance through the rest of the workflow; stock must not move again.
  assert.equal((await api(`/api/orders/${order.id}/status`, { method: 'PATCH', token: tokens.chef, body: { status: 'Ready' } })).status, 200);
  assert.equal((await api(`/api/orders/${order.id}/status`, { method: 'PATCH', token: tokens.dispatch, body: { status: 'Assigned' } })).status, 200);
  assert.equal((await api(`/api/orders/${order.id}/status`, { method: 'PATCH', token: tokens.dispatch, body: { status: 'Picked up' } })).status, 200);
  assert.equal((await api(`/api/orders/${order.id}/status`, { method: 'PATCH', token: tokens.dispatch, body: { status: 'Out for delivery' } })).status, 200);
  const delivered = await api(`/api/orders/${order.id}/status`, {
    method: 'PATCH',
    token: tokens.dispatch,
    body: { status: 'Delivered' },
  });
  assert.equal(delivered.status, 200, delivered.text);
  assert.equal(delivered.data.status, 'Completed');

  assert.equal(await stockQty(inventory.riceId), riceAfterPrep, 'no re-deduction after preparation');
  assert.equal(await movementCount(order.id), movementsBefore, 'no extra stock movements');
  const dedAfter = await getDeduction(order.id);
  assert.equal(dedAfter.data.items.length, dedBefore.data.items.length);
  for (const item of dedAfter.data.items) {
    assert.equal(item.deducted, dedBefore.data.items.find((d) => d.inventory_item_id === item.inventory_item_id).deducted);
  }

  // Attempting to cancel a prepared order is rejected and must not restore inventory.
  const cancelOrder = await makeOrder();
  assert.equal((await api(`/api/orders/${cancelOrder.id}/status`, {
    method: 'PATCH', token: tokens.chef, body: { status: 'Preparing' },
  })).status, 200);
  const riceCancelled = await stockQty(inventory.riceId);
  const movementsCancelled = await movementCount(cancelOrder.id);
  const cancel = await api(`/api/orders/${cancelOrder.id}/status`, {
    method: 'PATCH',
    token: tokens.chef,
    body: { status: 'Cancelled', note: 'Customer cancelled' },
  });
  assert.equal(cancel.status, 400, cancel.text);
  assert.equal(await stockQty(inventory.riceId), riceCancelled, 'no automatic restock on cancel attempt');
  assert.equal(await movementCount(cancelOrder.id), movementsCancelled, 'no restock movement');
  const cancelledDed = await getDeduction(cancelOrder.id);
  assert.equal(cancelledDed.status, 200);
  assert.equal(cancelledDed.data.reversed_at, null, 'deduction remains recorded as active');
});
