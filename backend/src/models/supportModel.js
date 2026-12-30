import { pool } from '../config/db.js';

const genRef = () => 'TKT-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2,6).toUpperCase();

export const supportModel = {
  async createTicket(data) {
    const ref = genRef();
    const q = await pool.query(
      `INSERT INTO support_tickets(ticket_ref, customer_id, customer_name, customer_email, customer_phone, subject, category, description, order_id, order_number, outlet_id, outlet_name, priority, admin_unread)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,TRUE) RETURNING *`,
      [ref, data.customerId||null, data.customerName||null, data.customerEmail||null, data.customerPhone||null, data.subject, data.category, data.description, data.orderId||null, data.orderNumber||null, data.outletId||null, data.outletName||null, data.priority||'normal']
    );
    return q.rows[0];
  },
  async listTickets({ customerId, status, priority, category, search, limit=50, offset=0 }={}) {
    const where=[]; const params=[];
    if (customerId) { params.push(customerId); where.push(`t.customer_id=$${params.length}`); }
    if (status) { params.push(status); where.push(`t.status=$${params.length}`); }
    if (priority) { params.push(priority); where.push(`t.priority=$${params.length}`); }
    if (category) { params.push(category); where.push(`t.category=$${params.length}`); }
    if (search) { params.push(`%${search}%`); where.push(`(t.subject ILIKE $${params.length} OR t.ticket_ref ILIKE $${params.length} OR t.customer_name ILIKE $${params.length})`); }
    const w = where.length ? 'WHERE '+where.join(' AND ') : '';
    const q = await pool.query(
      `SELECT t.* FROM support_tickets t ${w} ORDER BY t.created_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
      [...params, limit, offset]
    );
    return q.rows;
  },
  async getTicket(id) {
    const q = await pool.query('SELECT * FROM support_tickets WHERE id=$1', [id]);
    return q.rows[0] || null;
  },
  async getTicketByRef(ref) {
    const q = await pool.query('SELECT * FROM support_tickets WHERE ticket_ref=$1', [ref]);
    return q.rows[0] || null;
  },
  async updateTicket(id, fields) {
    const sets=[]; const params=[];
    for (const [k,v] of Object.entries(fields)) {
      params.push(v); sets.push(`${k}=$${params.length}`);
    }
    params.push(id);
    const q = await pool.query(`UPDATE support_tickets SET ${sets.join(',')}, updated_at=NOW() WHERE id=$${params.length} RETURNING *`, params);
    return q.rows[0] || null;
  },
  async addMessage({ ticketId, senderType, senderId, senderName, body, isInternal=false }) {
    const q = await pool.query(
      `INSERT INTO support_messages(ticket_id, sender_type, sender_id, sender_name, body, is_internal) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [ticketId, senderType, senderId||null, senderName||null, body, isInternal]
    );
    if (senderType === 'customer') {
      await pool.query('UPDATE support_tickets SET admin_unread=TRUE, customer_unread=FALSE, last_response_at=NOW(), updated_at=NOW() WHERE id=$1', [ticketId]);
    } else {
      await pool.query('UPDATE support_tickets SET customer_unread=TRUE, admin_unread=FALSE, last_response_at=NOW(), updated_at=NOW() WHERE id=$1', [ticketId]);
    }
    return q.rows[0];
  },
  async listMessages(ticketId, includeInternal=false) {
    const q = await pool.query(
      `SELECT * FROM support_messages WHERE ticket_id=$1 ${includeInternal?'':'AND is_internal=FALSE'} ORDER BY created_at ASC`,
      [ticketId]
    );
    return q.rows;
  },
  async markRead(id, role) {
    if (role === 'customer') {
      await pool.query('UPDATE support_tickets SET customer_unread=FALSE, updated_at=NOW() WHERE id=$1', [id]);
    } else {
      await pool.query('UPDATE support_tickets SET admin_unread=FALSE, updated_at=NOW() WHERE id=$1', [id]);
    }
  },
  async stats() {
    const q = await pool.query(
      `SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status='open')::int AS open,
        COUNT(*) FILTER (WHERE status='in-progress')::int AS in_progress,
        COUNT(*) FILTER (WHERE status='awaiting-customer')::int AS awaiting_customer,
        COUNT(*) FILTER (WHERE status='resolved')::int AS resolved,
        COUNT(*) FILTER (WHERE priority='urgent')::int AS urgent
       FROM support_tickets`
    );
    return q.rows[0];
  },
  async addActivity({ ticketId, actorId, actorType, action, details }) {
    await pool.query(
      `INSERT INTO support_activity_logs(ticket_id, actor_id, actor_type, action, details) VALUES($1,$2,$3,$4,$5)`,
      [ticketId, actorId||null, actorType||null, action, details?JSON.stringify(details):null]
    );
  },
};

export default supportModel;