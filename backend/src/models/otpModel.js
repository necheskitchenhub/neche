import { pool } from '../config/db.js';

export const otpModel = {
  async findLatestByPhone(phone, purpose = 'register') {
    const q = await pool.query(
      `SELECT * FROM phone_otps
       WHERE phone=$1 AND purpose=$2
       ORDER BY created_at DESC
       LIMIT 1`,
      [phone, purpose]
    );
    return q.rows[0] || null;
  },
  async findLatestActive(phone, purpose = 'register') {
    const q = await pool.query(
      `SELECT * FROM phone_otps
       WHERE phone=$1 AND purpose=$2 AND consumed_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [phone, purpose]
    );
    return q.rows[0] || null;
  },
  async invalidatePending(phone, purpose = 'register') {
    await pool.query(
      `UPDATE phone_otps
       SET expires_at = NOW(), updated_at = NOW()
       WHERE phone=$1 AND purpose=$2 AND consumed_at IS NULL AND verified_at IS NULL AND expires_at > NOW()`,
      [phone, purpose]
    );
  },
  async create({ phone, codeHash, purpose = 'register', maxAttempts = 5, expiresAt }) {
    const q = await pool.query(
      `INSERT INTO phone_otps (phone, code_hash, purpose, max_attempts, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [phone, codeHash, purpose, maxAttempts, expiresAt]
    );
    return q.rows[0];
  },
  async incrementAttempts(id) {
    const q = await pool.query(
      `UPDATE phone_otps
       SET attempts = attempts + 1, updated_at = NOW()
       WHERE id=$1
       RETURNING *`,
      [id]
    );
    return q.rows[0] || null;
  },
  async markVerified(id, { tokenHash, expiresAt }) {
    const q = await pool.query(
      `UPDATE phone_otps
       SET verified_at = NOW(),
           verification_token_hash = $2,
           verification_expires_at = $3,
           updated_at = NOW()
       WHERE id=$1 AND consumed_at IS NULL
       RETURNING *`,
      [id, tokenHash, expiresAt]
    );
    return q.rows[0] || null;
  },
  async consumeByToken(tokenHash, { phone, purpose = 'register' }) {
    const q = await pool.query(
      `UPDATE phone_otps
       SET consumed_at = NOW(), updated_at = NOW()
       WHERE verification_token_hash=$1
         AND phone=$2
         AND purpose=$3
         AND verified_at IS NOT NULL
         AND consumed_at IS NULL
         AND verification_expires_at > NOW()
       RETURNING *`,
      [tokenHash, phone, purpose]
    );
    return q.rows[0] || null;
  },
  async remove(id) {
    await pool.query('DELETE FROM phone_otps WHERE id=$1', [id]);
  },
};
