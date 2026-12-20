import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  listItems, createItem, listStock, setStock, listRecipe, setRecipe, listDeduction, listMovements,
} from '../controllers/inventoryController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const r = Router();
const ADMIN = requireRole('super-admin', 'boss');
const READ = requireRole('super-admin', 'boss', 'chef');

r.use(requireAuth);

r.get('/items', READ, asyncHandler(listItems));
r.post('/items', ADMIN, asyncHandler(createItem));

r.get('/stock', READ, asyncHandler(listStock));
r.put('/stock', ADMIN, asyncHandler(setStock));

r.get('/recipes/:menuItemId', READ, asyncHandler(listRecipe));
r.put('/recipes/:menuItemId', ADMIN, asyncHandler(setRecipe));

r.get('/orders/:orderId/deduction', READ, asyncHandler(listDeduction));
r.get('/movements', READ, asyncHandler(listMovements));

export default r;