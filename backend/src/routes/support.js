import { Router } from 'express';
import { optionalAuth, requireAuth, requireRole } from '../middleware/authMiddleware.js';
import * as c from '../controllers/supportController.js';

const router = Router();

router.post('/support/tickets', optionalAuth, c.createTicket);
router.get('/support/tickets', requireAuth, c.listTickets);
router.get('/support/tickets/stats', requireAuth, requireRole('boss','super-admin'), c.getStats);
router.get('/support/tickets/:id', optionalAuth, c.getTicket);
router.post('/support/tickets/:id/reply', optionalAuth, c.replyTicket);
router.post('/support/tickets/:id/notes', requireAuth, requireRole('boss','super-admin'), c.addInternalNote);
router.patch('/support/tickets/:id/status', requireAuth, requireRole('boss','super-admin'), c.updateStatus);
router.patch('/support/tickets/:id/priority', requireAuth, requireRole('boss','super-admin'), c.updatePriority);
router.patch('/support/tickets/:id/read', requireAuth, c.markRead);

export default router;