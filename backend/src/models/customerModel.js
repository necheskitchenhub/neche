import { pool } from '../config/db.js';

// Phase 7 customer categories are always computed from the total number of
// orders — never assigned manually: <3 New, 3–9 Regular, >=10 VIP.
export function customerCategory(totalOrders) {
  const n = Number(totalOrders) || 0;
  if (n >= 10) return 'VIP Customer';
  if (n >= 3) return 'Regular Customer';
  return 'New Customer';
}

function identityWhere({ phone = '', email = '', name = '' }) {
  if (phone) return { clause: 'customer_phone = $1', params: [phone] };
  if (email) return { clause: 'LOWER(TRIM(customer_email)) = LOWER(TRIM($1))', params: [email] };
  return { clause: 'customer_name = $1', params: [name] };
}

const RETRYABLE = /ECONNRESET|EPIPE|ECONNREFUSED|08006|08003|57P01|57P02|connection.*reset|connection.*closed/i;

// Retry a DB query a couple of times if the pooled connection was reset mid-flight.
async function queryWithRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const retryable = RETRYABLE.test(String(err?.code || '')) || RETRYABLE.test(String(err?.message || ''));
      if (!retryable || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 100 * (i + 1)));
    }
  }
  throw lastErr;
}

export const customerModel = {
  async findByUserId(userId) {
    const q = await pool.query('SELECT * FROM customers WHERE user_id=$1', [userId]);
    return q.rows[0] || null;
  },
  async ensureForUser({ userId, name, email, phone }) {
    const q = await pool.query(
      `INSERT INTO customers(user_id,name,email,phone)
       VALUES($1,$2,$3,$4)
       ON CONFLICT (user_id) DO UPDATE SET name=EXCLUDED.name,email=EXCLUDED.email,phone=EXCLUDED.phone,updated_at=NOW()
       RETURNING *`,
      [userId, name, email, phone]
    );
    return q.rows[0];
  },
  async syncUser({ userId, name, email, phone }) {
    const q = await pool.query(
      `UPDATE customers SET name=$2,email=$3,phone=$4,updated_at=NOW()
       WHERE user_id=$1 RETURNING *`,
      [userId, name, email, phone]
    );
    return q.rows[0] || null;
  },
  async list(limit, offset) {
    const q = await pool.query(
      'SELECT id,name,email,phone,orders_count,total_spent,loyalty_points,created_at FROM customers ORDER BY total_spent DESC LIMIT $1 OFFSET $2',
      [limit, offset]
    );
    return q.rows;
  },
  async orderAggregates(limit = 200) {
    const q = await pool.query(
      `SELECT MIN(customer_name) AS name,
              MAX(NULLIF(TRIM(customer_phone),'')) AS phone,
              MAX(NULLIF(LOWER(TRIM(customer_email)),'')) AS email,
              COUNT(*)::int AS total_orders,
              COUNT(*) FILTER (WHERE status <> 'Cancelled')::int AS orders_count,
              COALESCE(SUM(total) FILTER (WHERE status <> 'Cancelled'),0) AS total_spent,
              MAX(order_date) AS last_order_date
       FROM orders
       GROUP BY COALESCE(NULLIF(TRIM(customer_phone),''), NULLIF(LOWER(TRIM(customer_email)),''), customer_name)
       ORDER BY total_spent DESC LIMIT $1`,
      [limit]
    );
    return q.rows;
  },
  async findById(id) {
    const q = await pool.query('SELECT * FROM customers WHERE id=$1', [id]);
    return q.rows[0] || null;
  },
  async ordersForCustomer(identity, limit = 100) {
    const { clause, params } = identityWhere(identity);
    const q = await pool.query(`SELECT * FROM orders WHERE ${clause} ORDER BY created_at DESC LIMIT $${params.length + 1}`, [...params, limit]);
    return q.rows;
  },
  async ordersForUser(userId, limit = 100) {
    const q = await queryWithRetry(() => pool.query(
      'SELECT * FROM orders WHERE customer_user_id=$1 OR customer_email IN (SELECT email FROM users WHERE id=$1) OR customer_phone IN (SELECT phone FROM users WHERE id=$1) ORDER BY created_at DESC LIMIT $2',
      [userId, limit]
    ));
    return q.rows;
  },
  async statsForUser(userId) {
    const q = await queryWithRetry(() => pool.query(
      `SELECT COUNT(*)::int AS total_orders,
              COUNT(*) FILTER (WHERE status <> 'Cancelled')::int AS active_orders,
              COALESCE(SUM(total) FILTER (WHERE status <> 'Cancelled'),0) AS total_spent,
              MAX(order_date) AS last_order_date
       FROM orders
       WHERE customer_user_id=$1 OR customer_email IN (SELECT email FROM users WHERE id=$1) OR customer_phone IN (SELECT phone FROM users WHERE id=$1)`,
      [userId]
    ));
    return q.rows[0];
  },
  async orderStatsForCustomer(identity) {
    const { clause, params } = identityWhere(identity);
    const q = await pool.query(
      `SELECT COUNT(*)::int AS total_orders,
              COUNT(*) FILTER (WHERE status <> 'Cancelled')::int AS active_orders,
              COALESCE(SUM(total) FILTER (WHERE status <> 'Cancelled'),0) AS total_spent,
              MAX(order_date) AS last_order_date
       FROM orders WHERE ${clause}`,
      params
    );
    return q.rows[0];
  },
  // Marketing recipients: only customers who explicitly opted in for the
  // channel (consent IS TRUE) and have contact details for it.
  async campaignRecipients(audience, channel) {
    const consentColumn = {
      SMS: 'marketing_sms_consent',
      WhatsApp: 'marketing_whatsapp_consent',
      Email: 'marketing_email_consent',
    }[channel] || 'marketing_sms_consent';
    const contactColumn = channel === 'Email' ? 'email' : 'phone';
    const audienceClauses = {
      'Repeat customers': 'orders_count > 1',
      'New customers': 'orders_count <= 1',
      'Inactive customers': "orders_count > 0 AND updated_at < NOW() - INTERVAL '30 days'",
    };
    const audienceClause = audienceClauses[audience] || 'TRUE';
    const q = await pool.query(
      `SELECT * FROM customers
       WHERE ${consentColumn} IS TRUE
         AND NULLIF(TRIM(${contactColumn}),'') IS NOT NULL
         AND (${audienceClause})
       ORDER BY created_at LIMIT 500`
    );
    return q.rows;
  },
  async create({ name, email = '', phone = '' }) {
    const q = await pool.query('INSERT INTO customers(name,email,phone) VALUES($1,$2,$3) RETURNING *', [name, email, phone]);
    return q.rows[0];
  },
  async findByPhone(phone) {
    const q = await pool.query('SELECT id FROM customers WHERE phone=$1 ORDER BY created_at LIMIT 1', [phone]);
    return q.rows[0] || null;
  },
  async adjustLoyalty(id, points, reason) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const upd = await client.query('UPDATE customers SET loyalty_points=loyalty_points+$2, updated_at=NOW() WHERE id=$1 RETURNING *', [id, points]);
      if (!upd.rowCount) { await client.query('ROLLBACK'); return null; }
      await client.query('INSERT INTO loyalty_transactions(customer_id,points,reason) VALUES($1,$2,$3)', [id, points, reason]);
      await client.query('COMMIT');
      return upd.rows[0];
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  },
  // Bookkeeping after a placed order: upsert customer + credit loyalty (1pt / ₦100).
  async recordOrder({ name, phone, email = '', userId = null, total }) {
    const points = Math.floor(total / 100);
    const existing = userId ? await this.findByUserId(userId) : await this.findByPhone(phone);
    if (existing) {
      await pool.query(
        `UPDATE customers SET user_id=COALESCE(user_id,$2),name=$3,
         email=COALESCE(NULLIF(email,''),$4),phone=COALESCE(NULLIF(phone,''),$5),
         orders_count=orders_count+1,total_spent=total_spent+$6,
         loyalty_points=loyalty_points+$7,updated_at=NOW() WHERE id=$1`,
        [existing.id, userId, name, email, phone, total, points]
      );
      return;
    }
    const ins = await pool.query('INSERT INTO customers(user_id,name,email,phone,orders_count,total_spent,loyalty_points) VALUES($1,$2,$3,$4,1,$5,$6) RETURNING id', [userId, name, email, phone, total, points]);
    await pool.query('INSERT INTO loyalty_transactions(customer_id,points,reason) VALUES($1,$2,$3)', [ins.rows[0].id, points, 'Order placed']);
  },
  async loyaltyStats() {
    const stats = await pool.query(
      `SELECT (SELECT COUNT(*) FROM customers)::int AS members,
              (SELECT COALESCE(SUM(loyalty_points),0) FROM customers)::int AS points_outstanding,
              (SELECT COUNT(*) FROM loyalty_transactions WHERE points<0)::int AS redemptions`
    );
    const tiers = await pool.query(
      `SELECT CASE WHEN loyalty_points>=1500 THEN 'VIP foodie' WHEN loyalty_points>=500 THEN 'Regular' ELSE 'Foodie' END AS tier, COUNT(*)::int AS members FROM customers GROUP BY tier`
    );
    return { stats: stats.rows[0], tiers: tiers.rows };
  },
};

export const feedbackModel = {
  async list(limit = 200) {
    const q = await pool.query('SELECT * FROM feedback ORDER BY created_at DESC LIMIT $1', [limit]);
    return q.rows;
  },
  async stats() {
    const q = await pool.query("SELECT COUNT(*)::int AS total, COALESCE(AVG(rating),0) AS avg_rating, COUNT(*) FILTER (WHERE status='new')::int AS pending FROM feedback");
    return q.rows[0];
  },
  async create({ customerName, phone, orderId, rating, comment }) {
    const q = await pool.query(
      'INSERT INTO feedback(customer_name,phone,order_id,rating,comment) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [customerName, phone, orderId, rating, comment]
    );
    return q.rows[0];
  },
  async updateStatus(id, status) {
    const q = await pool.query('UPDATE feedback SET status=$2 WHERE id=$1 RETURNING *', [id, status]);
    return q.rows[0] || null;
  },
};
