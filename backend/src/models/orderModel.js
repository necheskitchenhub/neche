import { pool } from '../config/db.js';

const VALUE_PATCH_COLUMNS = new Set(['rider_id', 'rider_name', 'cancelled_by', 'cancelled_reason', 'prep_minutes', 'estimated_ready_at', 'accepted_by']);
const TIMESTAMP_PATCH_COLUMNS = new Set(['claimed_at', 'picked_up_at', 'delivered_at', 'completed_at', 'cancelled_at', 'accepted_at']);

export const orderModel = {
  async list({ date = null, dateFrom = null, dateTo = null, status = null, outlet = null, paymentStatus = null, excludeChannel = null, limit, offset }) {
    const q = await pool.query(
      `SELECT * FROM orders
       WHERE ($1::date IS NULL OR (order_date >= $1::date AND order_date < $1::date + INTERVAL '1 day'))
          AND ($6::date IS NULL OR order_date >= $6::date)
          AND ($7::date IS NULL OR order_date < $7::date + INTERVAL '1 day')
          AND ($2::text IS NULL OR status=$2) AND ($3::text IS NULL OR outlet_name=$3)
          AND ($8::text IS NULL OR payment_status=$8)
          AND ($9::text IS NULL OR channel<>$9)
       ORDER BY created_at DESC LIMIT $4 OFFSET $5`,
      [date, status, outlet, limit, offset, dateFrom, dateTo, paymentStatus, excludeChannel]
    );
    return q.rows;
  },
  async findById(id) {
    const q = await pool.query('SELECT * FROM orders WHERE id=$1', [id]);
    return q.rows[0] || null;
  },
  async findByTrackingCodeOrId(code) {
    const q = await pool.query('SELECT * FROM orders WHERE tracking_code=$1 OR id::text=$1 ORDER BY created_at DESC LIMIT 1', [code]);
    return q.rows[0] || null;
  },
  async findRecentByPhone(phone, limit = 5) {
    const q = await pool.query('SELECT * FROM orders WHERE customer_phone=$1 ORDER BY created_at DESC LIMIT $2', [phone, limit]);
    return q.rows;
  },
  async create(data) {
    const q = await pool.query(
      `INSERT INTO orders(id,customer_name,customer_phone,customer_email,customer_address,fulfilment,notes,items,total,subtotal,delivery_fee,discount,status,channel,outlet_name,outlet_id,tracking_code,idempotency_key,customer_user_id,qr_token_hash,qr_expires_at,is_pos)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'New',$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
      [data.orderId, data.customerName, data.customerPhone, data.customerEmail, data.customerAddress, data.fulfilment, data.notes,
       JSON.stringify(data.items), data.total, data.subtotal, data.deliveryFee, data.discount || 0, data.channel, data.outletName, data.outletId, data.trackingCode, data.idempotencyKey || null, data.customerUserId || null, data.qrTokenHash, data.qrExpiresAt, data.isPos || false]
    );
    return q.rows[0];
  },
  async findByIdempotencyKey(key) {
    if (!key) return null;
    const q = await pool.query('SELECT * FROM orders WHERE idempotency_key=$1', [key]);
    return q.rows[0] || null;
  },
  async recentActivity(limit = 30, outlet = null) {
    const q = await pool.query(
      `SELECT e.id AS event_id,e.order_id,e.previous_status,e.status,e.actor_role,e.actor_name,e.note,e.created_at,
              o.tracking_code,o.customer_name,o.outlet_name,o.total,o.channel
       FROM order_events e JOIN orders o ON o.id=e.order_id
       WHERE ($2::text IS NULL OR o.outlet_name=$2)
       ORDER BY e.created_at DESC LIMIT $1`,
      [limit, outlet]
    );
    return q.rows;
  },
  async riderStats(riderId, { from = null, to = null } = {}) {
    const params = [riderId, from, to];
    const [summaryQ, historyQ] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total_deliveries,
                COUNT(*) FILTER (WHERE status IN ('Assigned','Picked up','Out for delivery'))::int AS active_deliveries,
                COUNT(*) FILTER (WHERE status IN ('Delivered','Completed'))::int AS completed_deliveries,
                COUNT(*) FILTER (WHERE status IN ('Delivered','Completed') AND delivered_at::date = CURRENT_DATE)::int AS completed_today,
                COALESCE(SUM(delivery_fee) FILTER (WHERE status IN ('Delivered','Completed') AND delivered_at::date = CURRENT_DATE),0) AS earnings_today,
                COUNT(*) FILTER (WHERE status='Cancelled')::int AS cancelled_deliveries,
                COALESCE(SUM(delivery_fee) FILTER (WHERE status IN ('Delivered','Completed')),0) AS earnings_delivery_fees,
                COALESCE(SUM(total) FILTER (WHERE status IN ('Delivered','Completed')),0) AS completed_value
         FROM orders
         WHERE rider_id=$1::uuid
           AND ($2::date IS NULL OR order_date >= $2::date)
           AND ($3::date IS NULL OR order_date < $3::date + INTERVAL '1 day')`,
        params
      ),
      pool.query(
        `SELECT * FROM orders
         WHERE rider_id=$1::uuid AND status IN ('Delivered','Completed','Cancelled')
           AND ($2::date IS NULL OR order_date >= $2::date)
           AND ($3::date IS NULL OR order_date < $3::date + INTERVAL '1 day')
         ORDER BY COALESCE(delivered_at,completed_at,updated_at) DESC LIMIT 200`,
        params
      ),
    ]);
    return { summary: summaryQ.rows[0], history: historyQ.rows };
  },
  async setPaymentStatus(id, status, method) {
    await pool.query('UPDATE orders SET payment_status=$2, payment_method=$3, updated_at=NOW() WHERE id=$1', [id, status, method]);
  },
  async updateWhatsAppMessageTime(id) {
    await pool.query('UPDATE orders SET last_whatsapp_message_at=clock_timestamp() WHERE id=$1', [id]);
  },
  async insertEvent(orderId, status, actorRole, actorId = null, meta = {}) {
    await pool.query(
      `INSERT INTO order_events(order_id,previous_status,status,actor_role,actor_id,actor_name,note,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp())`,
      [orderId, meta.previousStatus ?? null, status, actorRole || '', actorId, meta.actorName || '', meta.note || '']
    );
  },
  async listEvents(orderId) {
    const q = await pool.query('SELECT * FROM order_events WHERE order_id=$1 ORDER BY created_at', [orderId]);
    return q.rows;
  },
  // Atomically move an order from expectedStatus to status and record the
  // transition (previous/new status, actor, note). The conditional UPDATE is
  // the concurrency guard: a rider claim only succeeds from Ready with no
  // rider attached, so a second claim cannot overwrite the first. A
  // Delivered transition automatically records the following Completed event
  // in the same transaction. beforeUpdate runs inside the same transaction
  // immediately after BEGIN and before the status UPDATE; throwing from it
  // leaves no writes (and, on PostgreSQL, rolls the whole thing back). It is
  // used for the one-time stock deduction on New -> Preparing, which must
  // happen before the status is committed. Returns the updated order, or null
  // when the order is no longer in expectedStatus.
  async transition({ orderId, expectedStatus, status, actorRole, actorId = null, actorName = '', note = '', patch = {}, beforeUpdate = null }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (beforeUpdate) await beforeUpdate(client);
      const values = [orderId, expectedStatus, status];
      const sets = ['status=$3', 'updated_at=NOW()'];
      for (const [column, value] of Object.entries(patch)) {
        if (TIMESTAMP_PATCH_COLUMNS.has(column)) {
          sets.push(`${column}=clock_timestamp()`);
        } else if (VALUE_PATCH_COLUMNS.has(column)) {
          values.push(value);
          sets.push(`${column}=$${values.length}`);
        }
      }
      const unclaimedGuard = patch.rider_id !== undefined ? " AND COALESCE(rider_id::text,'')=''": '';
      const upd = await client.query(
        `UPDATE orders SET ${sets.join(', ')} WHERE id=$1 AND status=$2${unclaimedGuard} RETURNING *`,
        values
      );
      if (!upd.rowCount) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        `INSERT INTO order_events(order_id,previous_status,status,actor_role,actor_id,actor_name,note,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp())`,
        [orderId, expectedStatus, status, actorRole || '', actorId, actorName || '', note || '']
      );
      let current = upd.rows[0];
      if (status === 'Delivered') {
        const done = await client.query(
          `UPDATE orders SET status='Completed', completed_at=clock_timestamp(), updated_at=clock_timestamp()
           WHERE id=$1 AND status='Delivered' RETURNING *`,
          [orderId]
        );
        if (!done.rowCount) throw new Error('Order changed while auto-completing delivery');
        await client.query(
          `INSERT INTO order_events(order_id,previous_status,status,actor_role,actor_id,actor_name,note,created_at)
           VALUES($1,'Delivered','Completed','system',NULL,'system','Automatically completed after delivery confirmation',clock_timestamp())`,
          [orderId]
        );
        current = done.rows[0];
      }
      await client.query('COMMIT');
      return current;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch {}
      throw err;
    } finally {
      client.release();
    }
  },

  async updateEta({ orderId, prepMinutes, estimatedReadyAt, actorRole, actorId = null, actorName = '', note = '' }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const upd = await client.query(
        `UPDATE orders
         SET prep_minutes=$2, estimated_ready_at=$3, updated_at=NOW()
         WHERE id=$1 AND status='Preparing'
         RETURNING *`,
        [orderId, prepMinutes, estimatedReadyAt]
      );
      if (!upd.rowCount) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        `INSERT INTO order_events(order_id,previous_status,status,actor_role,actor_id,actor_name,note,created_at)
         VALUES($1,'Preparing','Preparing',$2,$3,$4,$5,clock_timestamp())`,
        [orderId, actorRole || '', actorId, actorName || '', note || `Estimated ready time updated (${prepMinutes} min)`]
      );
      await client.query('COMMIT');
      return upd.rows[0];
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch {}
      throw err;
    } finally {
      client.release();
    }
  },

  async confirmQr({ orderId, qrTokenHash, actorRole, actorId, actorName, fulfilment, outletName = null, riderId = null }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const where = fulfilment === 'Pickup'
        ? `fulfilment='Pickup' AND status='Ready' AND outlet_name=$3`
        : `fulfilment='Delivery' AND status='Out for delivery' AND rider_id=$3::uuid`;
      const scopeValue = fulfilment === 'Pickup' ? outletName : riderId;
      const updated = await client.query(
        `UPDATE orders
         SET status='${fulfilment === 'Pickup' ? 'Completed' : 'Delivered'}',
             ${fulfilment === 'Pickup' ? 'completed_at=NOW()' : 'delivered_at=NOW()'},
             qr_confirmed_at=NOW(), qr_confirmed_by=$4, updated_at=NOW()
         WHERE id=$1 AND qr_token_hash=$2 AND qr_confirmed_at IS NULL
           AND qr_expires_at > NOW() AND ${where}
         RETURNING *`,
        [orderId, qrTokenHash, scopeValue, actorId]
      );
      if (!updated.rowCount) {
        await client.query('ROLLBACK');
        return null;
      }
      const previousStatus = fulfilment === 'Pickup' ? 'Ready' : 'Out for delivery';
      const confirmedStatus = fulfilment === 'Pickup' ? 'Completed' : 'Delivered';
      await client.query(
        `INSERT INTO order_events(order_id,previous_status,status,actor_role,actor_id,actor_name,note,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp())`,
        [orderId, previousStatus, confirmedStatus, actorRole, actorId, actorName, 'QR confirmation completed']
      );
      let current = updated.rows[0];
      if (fulfilment === 'Delivery') {
        const completed = await client.query(
          `UPDATE orders SET status='Completed', completed_at=NOW(), updated_at=NOW()
           WHERE id=$1 AND status='Delivered' RETURNING *`,
          [orderId]
        );
        if (!completed.rowCount) throw new Error('Order changed while completing QR delivery');
        await client.query(
          `INSERT INTO order_events(order_id,previous_status,status,actor_role,actor_id,actor_name,note,created_at)
           VALUES($1,'Delivered','Completed','system',NULL,'system','Automatically completed after QR delivery confirmation',clock_timestamp())`,
          [orderId]
        );
        current = completed.rows[0];
      }
      await client.query('COMMIT');
      return current;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch {}
      throw err;
    } finally {
      client.release();
    }
  },
};
