import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { listOrders, trackOrder, getOrder, listOrderActivity, getRiderStats, createOrder, setOrderStatus, updateOrderEta, confirmOrderQr, listNewOrders } from '../controllers/ordersController.js';
import { requireAuth, requireRole, optionalAuth } from '../middleware/authMiddleware.js';
import { rateLimit } from '../middleware/rateLimit.js';

const r = Router();
const STAFF = requireRole('super-admin', 'boss', 'chef', 'dispatch');
const RIDER = requireRole('super-admin', 'dispatch');

r.get('/', requireAuth, STAFF, asyncHandler(listOrders));
r.get('/notifications', requireAuth, STAFF, asyncHandler(listNewOrders));
r.get('/track', rateLimit({ windowMs: 60000, max: 60, key: 'track' }), asyncHandler(trackOrder));
r.get('/activity', requireAuth, STAFF, asyncHandler(listOrderActivity));
r.get('/rider/me/stats', requireAuth, RIDER, asyncHandler(getRiderStats));
r.get('/:id', requireAuth, STAFF, asyncHandler(getOrder));
r.post('/', optionalAuth, rateLimit({ windowMs: 60000, max: 30, key: 'orders' }), asyncHandler(createOrder));
r.post('/:id/confirm-qr', requireAuth, requireRole('chef', 'dispatch'), asyncHandler(confirmOrderQr));
r.patch('/:id/status', requireAuth, STAFF, asyncHandler(setOrderStatus));
r.patch('/:id/eta', requireAuth, requireRole('chef', 'super-admin'), asyncHandler(updateOrderEta));
export default r;
