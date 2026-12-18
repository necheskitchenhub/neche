import { pool } from '../config/db.js';

export const campaignModel = {
  async list(limit = 200) {
    const q = await pool.query('SELECT * FROM campaigns ORDER BY created_at DESC LIMIT $1', [limit]);
    return q.rows;
  },
  async findById(id) {
    const q = await pool.query('SELECT * FROM campaigns WHERE id=$1', [id]);
    return q.rows[0] || null;
  },
  async findByIdempotencyKey(key) {
    if (!key) return null;
    const q = await pool.query('SELECT * FROM campaigns WHERE idempotency_key=$1', [key]);
    return q.rows[0] || null;
  },
  async findQueued(limit = 20) {
    const q = await pool.query(
      `SELECT * FROM campaigns
       WHERE status='queued' OR (status='scheduled' AND scheduled_at <= NOW())
       ORDER BY COALESCE(scheduled_at, created_at) LIMIT $1`,
      [limit]
    );
    return q.rows;
  },
  async create(data) {
    const q = await pool.query(
      `INSERT INTO campaigns(name,channel,audience,subject,message,status,scheduled_at,provider,idempotency_key)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [data.name || '', data.channel, data.audience, data.subject || '', data.message, data.status,
       data.scheduledAt || null, data.provider || '', data.idempotencyKey || null]
    );
    return q.rows[0];
  },
  async updateStatus(id, status) {
    const q = await pool.query('UPDATE campaigns SET status=$2, updated_at=NOW() WHERE id=$1 RETURNING *', [id, status]);
    return q.rows[0] || null;
  },
  // Atomically claim a due campaign for sending. Only one worker/run can
  // win a given campaign, which prevents duplicate sends on retry races.
  async claim(id) {
    const q = await pool.query(
      `UPDATE campaigns
       SET status='sending', attempts=attempts+1, started_at=COALESCE(started_at,NOW()), updated_at=NOW()
       WHERE id=$1 AND (status='queued' OR (status='scheduled' AND scheduled_at <= NOW()))
       RETURNING *`,
      [id]
    );
    return q.rows[0] || null;
  },
  async recordDelivery(id, { status, recipientCount, sentCount, failedCount, lastError = '', providerResponse = {} }) {
    const q = await pool.query(
      `UPDATE campaigns
       SET status=$2, recipient_count=$3, sent_count=$4, failed_count=$5, last_error=$6,
           provider_response=$7,            provider=COALESCE(NULLIF(provider,''),'whatsapp'),
           sent_at=CASE WHEN $2 IN ('sent','partial') THEN NOW() ELSE sent_at END,
           updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [id, status, recipientCount, sentCount, failedCount, lastError, JSON.stringify(providerResponse)]
    );
    return q.rows[0] || null;
  },
  async resetForRetry(id) {
    const q = await pool.query(
      `UPDATE campaigns
       SET status='queued', scheduled_at=NULL, last_error='', updated_at=NOW()
       WHERE id=$1 AND status IN ('failed','partial','queued','scheduled')
       RETURNING *`,
      [id]
    );
    return q.rows[0] || null;
  },
};
