import { inventoryModel } from '../models/inventoryModel.js';
import { audit } from '../middleware/authMiddleware.js';
import { badRequest, notFound } from '../utils/errors.js';
import { cleanString } from '../validators/primitives.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(value, label) {
  if (!UUID_RE.test(String(value || ''))) throw badRequest(`${label} must be a valid UUID`);
  return value;
}

function parseIngredients(body) {
  const raw = body.ingredients ?? body.items;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw badRequest('ingredients must be a non-empty array');
  }
  const seen = new Set();
  const ingredients = raw.map((ing) => {
    const inventoryItemId = requireUuid(ing?.inventoryItemId || ing?.inventory_item_id, 'inventoryItemId');
    if (seen.has(inventoryItemId)) throw badRequest('duplicate ingredient in recipe');
    seen.add(inventoryItemId);
    const qty = Number(ing?.qty);
    if (!Number.isFinite(qty) || qty <= 0) throw badRequest('Each ingredient qty must be greater than 0');
    return {
      inventoryItemId,
      qty: Math.round(qty * 1000) / 1000,
      unit: cleanString(ing?.unit || 'pcs', 50) || 'pcs',
    };
  });
  return ingredients;
}

export async function listItems(req, res) {
  res.json(await inventoryModel.listInventoryItems(null));
}

export async function createItem(req, res) {
  const name = cleanString(req.body?.name, 200);
  if (!name) throw badRequest('name is required');
  const unit = cleanString(req.body?.unit || 'pcs', 50) || 'pcs';
  const item = await inventoryModel.createInventoryItem(null, { name, unit });
  await audit(req, 'inventory.item.create', 'inventory_item', item.id);
  res.status(201).json(item);
}

export async function listStock(req, res) {
  const outletId = req.query.outletId ? requireUuid(req.query.outletId, 'outletId') : null;
  res.json(await inventoryModel.listStockLevels(null, { outletId }));
}

export async function setStock(req, res) {
  const outletId = requireUuid(req.body?.outletId, 'outletId');
  const inventoryItemId = requireUuid(req.body?.inventoryItemId, 'inventoryItemId');
  const qty = Number(req.body?.qty);
  if (!Number.isFinite(qty) || qty < 0) throw badRequest('qty must be zero or greater');
  const minLevelRaw = req.body?.minLevel;
  let minLevel = 0;
  if (minLevelRaw !== undefined && minLevelRaw !== null && minLevelRaw !== '') {
    minLevel = Number(minLevelRaw);
    if (!Number.isFinite(minLevel) || minLevel < 0) throw badRequest('minLevel must be zero or greater');
  }
  const row = await inventoryModel.setStockLevel(null, {
    outletId,
    inventoryItemId,
    qty: Math.round(qty * 1000) / 1000,
    minLevel: Math.round(minLevel * 1000) / 1000,
  });
  await audit(req, 'inventory.stock_adjust', 'stock_item', row.id);
  res.json(row);
}

export async function listRecipe(req, res) {
  const menuItemId = requireUuid(req.params.menuItemId, 'menuItemId');
  res.json(await inventoryModel.listRecipe(null, menuItemId));
}

export async function setRecipe(req, res) {
  const menuItemId = requireUuid(req.params.menuItemId, 'menuItemId');
  const ingredients = parseIngredients(req.body || {});
  await inventoryModel.setRecipe(null, menuItemId, ingredients);
  await audit(req, 'inventory.recipe_update', 'menu_item', menuItemId);
  res.json(await inventoryModel.listRecipe(null, menuItemId));
}

export async function listDeduction(req, res) {
  const orderId = requireUuid(req.params.orderId, 'orderId');
  const deduction = await inventoryModel.getDeduction(null, orderId);
  if (!deduction) throw notFound('No stock deduction found for this order');
  res.json(deduction);
}

export async function listMovements(req, res) {
  const orderId = req.query.orderId ? requireUuid(req.query.orderId, 'orderId') : null;
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
  res.json(await inventoryModel.listMovements(null, { orderId, limit }));
}