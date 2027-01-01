import { pool } from '../config/db.js';
import { buildPatch } from './queryHelpers.js';

export const userModel = {
  async findByEmail(email) {
    const q = await pool.query('SELECT * FROM users WHERE email=$1', [email]);
    return q.rows[0] || null;
  },
  async findByPhone(phone) {
    const q = await pool.query('SELECT * FROM users WHERE phone=$1', [phone]);
    return q.rows[0] || null;
  },
  async findById(id) {
    const q = await pool.query('SELECT * FROM users WHERE id=$1', [id]);
    return q.rows[0] || null;
  },
  async create({ name, email, passwordHash, role, phone = '', outletName = '', phoneVerifiedAt = null, birthMonth = null, birthYear = null }) {
    const q = await pool.query(
      'INSERT INTO users(name,email,password_hash,role,phone,outlet_name,birth_month,birth_year,phone_verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
      [name, email, passwordHash, role, phone, outletName, birthMonth, birthYear, phoneVerifiedAt]
    );
    return q.rows[0];
  },
  async listStaff() {
    const q = await pool.query(
      `SELECT id,name,email,role,phone,outlet_name,active,online_status,created_at FROM users ORDER BY created_at DESC`
    );
    const staff = q.rows;
    if (!staff.length) return staff;
    const ids = staff.map((s) => s.id);
    const agg = await pool.query(
      `SELECT o.accepted_by AS user_id, COUNT(*)::int AS orders,
              COALESCE(SUM(o.total),0) AS sales
       FROM orders o
       WHERE o.accepted_by = ANY($1::uuid[])
         AND o.status IN ('Delivered','Completed')
       GROUP BY o.accepted_by
       UNION ALL
       SELECT o.rider_id AS user_id, COUNT(*)::int AS orders,
              COALESCE(SUM(o.total),0) AS sales
       FROM orders o
       WHERE o.rider_id = ANY($1::uuid[])
         AND o.status IN ('Delivered','Completed')
       GROUP BY o.rider_id`,
      [ids]
    );
    const byId = new Map(agg.rows.map((r) => [String(r.user_id), r]));
    return staff.map((s) => {
      const a = byId.get(String(s.id));
      return { ...s, orders_count: a ? Number(a.orders) : 0, total_spent: a ? Number(a.sales) : 0 };
    });
  },
  async update(id, fields) {
    // birth_month and birth_year are immutable after account creation.
    const { birth_month: _bm, birth_year: _by, ...safeFields } = fields;
    const { sets, values } = buildPatch(safeFields);
    if (!sets.length) return null;
    sets.push('updated_at=NOW()');
    const q = await pool.query(`UPDATE users SET ${sets.join(',')} WHERE id=$1 RETURNING id,name,email,role,phone,outlet_name,birth_month,birth_year,profile_image,active,online_status,created_at`, [id, ...values]);
    return q.rows[0] || null;
  },
  async setOnlineStatus(id, online) {
    const q = await pool.query(
      'UPDATE users SET online_status=$2,updated_at=NOW() WHERE id=$1 RETURNING id,name,email,role,phone,outlet_name,profile_image,active,online_status,created_at',
      [id, Boolean(online)]
    );
    return q.rows[0] || null;
  },
  async setPasswordReset(id, tokenHash, expiresAt) {
    await pool.query(
      'UPDATE users SET password_reset_token=$2,password_reset_expires=$3,updated_at=NOW() WHERE id=$1',
      [id, tokenHash, expiresAt]
    );
  },
  async findByResetToken(tokenHash) {
    const q = await pool.query(
      'SELECT * FROM users WHERE password_reset_token=$1 AND password_reset_expires > NOW()',
      [tokenHash]
    );
    return q.rows[0] || null;
  },
  async clearPasswordReset(id) {
    await pool.query(
      'UPDATE users SET password_reset_token=NULL,password_reset_expires=NULL,updated_at=NOW() WHERE id=$1',
      [id]
    );
  },
  async remove(id) {
    const q = await pool.query('DELETE FROM users WHERE id=$1 RETURNING id', [id]);
    return q.rowCount > 0;
  },
};

export const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, role: u.role,
  phone: u.phone || '', outlet_name: u.outlet_name || '',
  birth_month: u.birth_month || null, birth_year: u.birth_year || null,
  profile_image: u.profile_image || '',
  phone_verified: Boolean(u.phone_verified_at),
  active: u.active !== false, online_status: Boolean(u.online_status),
});
