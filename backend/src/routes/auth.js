import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  login, sendOtp, verifyOtp, register, me, updateMe, setMyOnlineStatus, changePassword,
  forgotPassword, resetPassword, listStaff, createStaff, updateStaff, assignStaffOutlet, deleteStaff,
} from '../controllers/authController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { rateLimit } from '../middleware/rateLimit.js';

const r = Router();
r.post('/login', rateLimit({ windowMs: 60000, max: 20, key: 'login' }), asyncHandler(login));
r.post('/otp/send', rateLimit({ windowMs: 60000, max: 10, key: 'otp-send' }), asyncHandler(sendOtp));
r.post('/otp/verify', rateLimit({ windowMs: 60000, max: 20, key: 'otp-verify' }), asyncHandler(verifyOtp));
r.post('/register', rateLimit({ windowMs: 60000, max: 10, key: 'register' }), asyncHandler(register));
r.post('/forgot-password', rateLimit({ windowMs: 60000, max: 5, key: 'forgot-password' }), asyncHandler(forgotPassword));
r.post('/reset-password', rateLimit({ windowMs: 60000, max: 10, key: 'reset-password' }), asyncHandler(resetPassword));
r.get('/me', requireAuth, asyncHandler(me));
r.patch('/me', requireAuth, asyncHandler(updateMe));
r.patch('/me/online', requireAuth, asyncHandler(setMyOnlineStatus));
r.post('/me/change-password', requireAuth, asyncHandler(changePassword));
r.get('/staff', requireAuth, requireRole('boss'), asyncHandler(listStaff));
r.post('/staff', requireAuth, requireRole('super-admin'), asyncHandler(createStaff));
r.patch('/staff/:id', requireAuth, requireRole('super-admin'), asyncHandler(updateStaff));
r.patch('/staff/:id/outlet', requireAuth, requireRole('boss', 'super-admin'), asyncHandler(assignStaffOutlet));
r.delete('/staff/:id', requireAuth, requireRole('super-admin'), asyncHandler(deleteStaff));
export default r;
