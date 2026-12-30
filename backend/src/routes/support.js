import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import * as c from '../controllers/supportController.js';

const router = Router();

router.post('/support/tickets', requireAuth, c.createTicket);
router.get('/support/tickets', requireAuth, c.listTickets);
router.get('/support/tickets/stats', requireAuth, requireRole('boss','super-admin'), c.getStats);
router.get('/support/tickets/:id', requireAuth, c.getTicket);
router.post('/support/tickets/:id/reply', requireAuth, c.replyTicket);
router.post('/support/tickets/:id/notes', requireAuth, requireRole('boss','super-admin'), c.addInternalNote);
router.patch('/support/tickets/:id/status', requireAuth, requireRole('boss','super-admin'), c.updateStatus);
router.patch('/support/tickets/:id/priority', requireAuth, requireRole('boss','super-admin'), c.updatePriority);

export default router;