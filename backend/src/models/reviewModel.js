import { pool } from '../config/db.js';

export const reviewModel = {
  async create({ orderId, customerUserId, customerName, customerEmail, rating, comment, isAnonymous = false }) {
    const q = await pool.query(
      `INSERT INTO reviews(order_id, customer_user_id, customer_name, customer_email, rating, comment, is_anonymous)
       VALUES($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (order_id) DO UPDATE SET
         customer_user_id = EXCLUDED.customer_user_id,
         customer_name = EXCLUDED.customer_name,
         customer_email = EXCLUDED.customer_email,
         rating = EXCLUDED.rating,
         comment = EXCLUDED.comment,
         is_anonymous = EXCLUDED.is_anonymous,
         created_at = NOW()
       RETURNING *`,
      [orderId, customerUserId || null, customerName, customerEmail || '', rating, comment, isAnonymous]
    );
    return q.rows[0];
  },
  async list(limit = 50, offset = 0) {
    const q = await pool.query(
      `SELECT r.*, o.tracking_code, o.customer_name AS order_customer_name, o.outlet_name
       FROM reviews r
       JOIN orders o ON o.id = r.order_id
       ORDER BY r.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return q.rows;
  },
  async delete(id) {
    const q = await pool.query('DELETE FROM reviews WHERE id=$1 RETURNING id', [id]);
    return q.rows[0] || null;
  },
  async stats() {
    const q = await pool.query(
      `SELECT COUNT(*)::int AS total,
              ROUND(AVG(rating)::numeric, 2) AS average_rating
       FROM reviews`
    );
    return q.rows[0];
  },
};
