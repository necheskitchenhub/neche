import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { submitReview, listReviews, deleteReview } from '../controllers/reviewController.js';
import { requireAuth, requireRole, optionalAuth } from '../middleware/authMiddleware.js';

const r = Router();

const STAFF = requireRole('super-admin', 'boss', 'chef', 'dispatch');

// Public: submit a review for a completed order (auth optional - guests allowed).
r.post('/reviews', optionalAuth, asyncHandler(submitReview));
// Public: list recent reviews (for home page / public display).
r.get('/reviews', asyncHandler(listReviews));
// Super-admin only: delete a review that violates community standards.
r.delete('/reviews/:id', requireAuth, requireRole('super-admin'), asyncHandler(deleteReview));

export default r;
