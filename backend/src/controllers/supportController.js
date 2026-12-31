import { asyncHandler } from '../utils/asyncHandler.js';
import { notificationModel } from '../models/notificationModel.js';
import { supportModel } from '../models/supportModel.js';

export const createTicket = asyncHandler(async (req, res) => {
  const b = req.body || {};
  const ticket = await supportModel.createTicket({
    customerId: req.user?.sub || null,
    customerName: req.user?.name || b.customer_name,
    customerEmail: req.user?.email || b.customer_email,
    customerPhone: req.user?.phone || b.customer_phone,
    subject: b.subject,
    category: b.category,
    description: b.description,
    orderNumber: b.order_number,
    outletName: b.outlet_name,
    priority: b.priority,
  });
  await supportModel.addMessage({ ticketId: ticket.id, senderType: 'customer', senderId: req.user?.sub || null, senderName: ticket.customer_name, body: ticket.description });
  await supportModel.addActivity({ ticketId: ticket.id, actorId: req.user?.sub, actorType: req.user?.role || 'customer', action: 'created' });
  try {
    await notificationModel.create({
      title: 'New support ticket',
      message: `${ticket.customer_name || 'Guest'} — ${ticket.subject} (${ticket.ticket_ref})`,
      recipientRole: 'boss',
      eventType: 'support_ticket',
      link: `/support/tickets/${ticket.id}`,
      entityType: 'support_ticket',
      entityId: ticket.id,
    });
    await notificationModel.create({
      title: 'New support ticket',
      message: `${ticket.customer_name || 'Guest'} — ${ticket.subject} (${ticket.ticket_ref})`,
      recipientRole: 'super-admin',
      eventType: 'support_ticket',
      link: `/support/tickets/${ticket.id}`,
      entityType: 'support_ticket',
      entityId: ticket.id,
    });
  } catch { /* notification must not block ticket creation */ }
  res.status(201).json(ticket);
});

export const listTickets = asyncHandler(async (req, res) => {
  const isAdmin = req.user && ['boss','super-admin'].includes(req.user.role);
  const customerId = isAdmin ? (req.query.customer_id ? Number(req.query.customer_id) : undefined) : req.user?.sub;
  const rows = await supportModel.listTickets({
    customerId,
    status: req.query.status,
    priority: req.query.priority,
    category: req.query.category,
    search: req.query.search,
    limit: Number(req.query.limit) || 50,
    offset: Number(req.query.offset) || 0,
  });
  res.json(rows);
});

export const getTicket = asyncHandler(async (req, res) => {
  const t = await supportModel.getTicket(Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'Ticket not found' });
  const isAdmin = req.user && ['boss','super-admin'].includes(req.user.role);
  if (!isAdmin && req.user && t.customer_id !== req.user?.sub) return res.status(403).json({ error: 'Ticket not found' });
  const includeInternal = isAdmin;
  const messages = await supportModel.listMessages(t.id, includeInternal);
  await supportModel.markRead(t.id, isAdmin ? 'admin' : 'customer');
  res.json({ ticket: t, messages });
});

export const replyTicket = asyncHandler(async (req, res) => {
  const t = await supportModel.getTicket(Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'Ticket not found' });
  const isAdmin = req.user && ['boss','super-admin'].includes(req.user.role);
  if (!isAdmin && req.user && t.customer_id !== req.user?.sub) return res.status(403).json({ error: 'Forbidden' });
  const senderType = isAdmin ? 'admin' : 'customer';
  const msg = await supportModel.addMessage({
    ticketId: t.id,
    senderType,
    senderId: req.user?.sub || null,
    senderName: req.user?.name || t.customer_name,
    body: req.body.body,
    isInternal: false,
  });
  if (isAdmin && t.status === 'open') await supportModel.updateTicket(t.id, { status: 'in-progress' });
  await supportModel.addActivity({ ticketId: t.id, actorId: req.user?.sub, actorType: req.user?.role || 'customer', action: 'reply' });
  if (!isAdmin) {
    try {
      await notificationModel.create({
        title: 'New support message',
        message: `${t.customer_name} replied to ${t.ticket_ref}: ${t.subject}`,
        recipientRole: 'boss',
        eventType: 'support_message',
        link: `/support/tickets/${t.id}`,
        entityType: 'support_ticket',
        entityId: t.id,
      });
      await notificationModel.create({
        title: 'New support message',
        message: `${t.customer_name} replied to ${t.ticket_ref}: ${t.subject}`,
        recipientRole: 'super-admin',
        eventType: 'support_message',
        link: `/support/tickets/${t.id}`,
        entityType: 'support_ticket',
        entityId: t.id,
      });
    } catch { /* notification must not block reply */ }
  }
  res.status(201).json(msg);
});

export const addInternalNote = asyncHandler(async (req, res) => {
  const t = await supportModel.getTicket(Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'Ticket not found' });
  const msg = await supportModel.addMessage({
    ticketId: t.id,
    senderType: 'admin',
    senderId: req.user?.sub || null,
    senderName: req.user?.name,
    body: req.body.body,
    isInternal: true,
  });
  await supportModel.addActivity({ ticketId: t.id, actorId: req.user?.sub, actorType: req.user?.role, action: 'internal_note' });
  res.status(201).json(msg);
});

export const updateStatus = asyncHandler(async (req, res) => {
  const t = await supportModel.updateTicket(Number(req.params.id), { status: req.body.status });
  if (req.body.status === 'resolved') await supportModel.updateTicket(Number(req.params.id), { resolved_at: new Date() });
  await supportModel.addActivity({ ticketId: t.id, actorId: req.user?.sub, actorType: req.user?.role, action: 'status_change', details: { status: req.body.status } });
  res.json(t);
});

export const updatePriority = asyncHandler(async (req, res) => {
  const t = await supportModel.updateTicket(Number(req.params.id), { priority: req.body.priority });
  await supportModel.addActivity({ ticketId: t.id, actorId: req.user?.sub, actorType: req.user?.role, action: 'priority_change', details: { priority: req.body.priority } });
  res.json(t);
});

export const getStats = asyncHandler(async (_req, res) => {
  const s = await supportModel.stats();
  res.json(s);
});

export const markRead = asyncHandler(async (req, res) => {
  const role = req.user?.role === 'customer' ? 'customer' : 'admin';
  await supportModel.markRead(Number(req.params.id), role);
  res.json({ ok: true });
});