import { pool } from '../config/db.js';
import { ApiError } from '../utils/errors.js';

const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

function parseItems(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
}

export class InsufficientStockError extends ApiError {
  constructor(shortfalls) {
    super(409, 'Insufficient stock to start preparing', { shortfalls });
    this.name = 'InsufficientStockError';
  }
}

export class MissingRecipesError extends ApiError {
  constructor(missing) {
    super(409, 'Cannot start preparing: some items have no recipe', { missing });
    this.name = 'MissingRecipesError';
  }
}

export class DuplicateDeductionError extends ApiError {
  constructor() {
    super(409, 'Stock has already been deducted for this order');
    this.name = 'DuplicateDeductionError';
  }
}

/**
 * Deduct recipe ingredients for an order from its outlet and record the
 * movements. MUST be called inside the caller's transaction (the order status
 * update) so the deduction, the movement ledger and the status change commit
 * or roll back together. The unique order_stock_deductions.order_id key makes
 * a double deduction impossible even if the hook is invoked twice.
 */
export async function deductForOrder(client, order, { actor = null, overrideReason = null } = {}) {
  const items = parseItems(order.items);
  if (!items.length) throw new ApiError(409, 'Cannot start preparing: order has no line items');

  let outletId = order.outlet_id || null;
  if (!outletId) {
    const { rows } = await client.query('SELECT id FROM outlets WHERE name=$1', [order.outlet_name]);
    outletId = rows[0]?.id || null;
  }
  if (!outletId) throw new ApiError(409, 'Cannot start preparing: order has no outlet assigned');

  const existing = await client.query('SELECT 1 FROM order_stock_deductions WHERE order_id=$1', [order.id]);
  if (existing.rowCount) throw new DuplicateDeductionError();

  // Aggregate ordered quantity per menu item.
  const demand = new Map(); // menuItemId -> qty
  const missing = [];
  for (const it of items) {
    const qty = Math.max(1, Math.trunc(Number(it.qty) || 1));
    if (!it.id) {
      missing.push({ menu_item_id: null, name: String(it.name || 'Unknown item'), qty, reason: 'no_menu_item_id' });
      continue;
    }
    const id = String(it.id);
    demand.set(id, (demand.get(id) || 0) + qty);
  }

  // Load recipes for every demanded menu item. Kept as one small query per
  // item (rather than ANY($1::uuid[])) so behavior is identical on pg-mem and
  // PostgreSQL; orders carry only a handful of distinct menu items.
  const recipesByMenu = new Map();
  for (const mid of demand.keys()) {
    const r = await client.query(
      `SELECT r.inventory_item_id, r.qty, r.unit,
              i.name AS inventory_name, i.unit AS inventory_unit
       FROM menu_recipes r
       JOIN inventory_items i ON i.id = r.inventory_item_id
       WHERE r.menu_item_id = $1
       ORDER BY i.name`,
      [mid]
    );
    if (r.rows.length) {
      recipesByMenu.set(mid, r.rows.map((row) => ({
        inventoryItemId: String(row.inventory_item_id),
        qty: Number(row.qty),
        unit: row.ingredient_unit || row.unit || 'pcs',
        name: row.inventory_name,
      })));
    }
  }

  // Any demanded menu item without a recipe blocks preparation and is flagged.
  for (const mid of demand.keys()) {
    if (!recipesByMenu.has(mid)) {
      const { rows } = await client.query('SELECT name FROM menu_items WHERE id=$1', [mid]);
      missing.push({
        menu_item_id: mid,
        name: rows[0]?.name || 'Menu item',
        qty: demand.get(mid),
        reason: 'no_recipe',
      });
    }
  }
  if (missing.length) throw new MissingRecipesError(missing);

  // Aggregate required quantity per inventory item across all lines.
  const required = new Map(); // inventoryItemId -> { qty, unit, name, menuItems:Set }
  for (const [menuId, qty] of demand) {
    for (const ing of recipesByMenu.get(menuId) || []) {
      const need = round3(ing.qty * qty);
      const cur = required.get(ing.inventoryItemId) || {
        qty: 0,
        unit: ing.unit,
        name: ing.name,
        menuItems: new Set(),
      };
      cur.qty = round3(cur.qty + need);
      cur.menuItems.add(menuId);
      required.set(ing.inventoryItemId, cur);
    }
  }

  // Lock stock rows for this outlet, one inventory item at a time in a
  // deterministic order (deadlock-safe and driver-agnostic).
  const invIds = [...required.keys()].sort();
  const stockByInv = new Map();
  for (const invId of invIds) {
    const stockRes = await client.query(
      `SELECT id, inventory_item_id, qty
       FROM stock_items
       WHERE outlet_id=$1 AND inventory_item_id=$2
       FOR UPDATE`,
      [outletId, invId]
    );
    for (const row of stockRes.rows) stockByInv.set(String(row.inventory_item_id), row);
  }

  const shortfalls = [];
  for (const invId of invIds) {
    const req = required.get(invId);
    const row = stockByInv.get(invId);
    const available = row ? Number(row.qty) : 0;
    if (available + 1e-9 < req.qty) {
      shortfalls.push({
        inventory_item_id: invId,
        name: req.name,
        unit: req.unit,
        required: round3(req.qty),
        available: round3(available),
        stock_item_id: row ? row.id : null,
      });
    }
  }

  if (shortfalls.length && !overrideReason) throw new InsufficientStockError(shortfalls);

  const deductions = [];
  for (const invId of invIds) {
    const req = required.get(invId);
    const row = stockByInv.get(invId);
    const available = row ? Number(row.qty) : 0;
    const take = Math.min(req.qty, available);
    if (take > 0 && row) {
      await client.query('UPDATE stock_items SET qty = qty - $2, updated_at = NOW() WHERE id = $1', [row.id, take]);
      await client.query(
        `INSERT INTO stock_movements
           (order_id, stock_item_id, inventory_item_id, inventory_item_name, qty_change, reason, actor_id, actor_role, note)
         VALUES ($1,$2,$3,$4,$5,'order_preparation',$6,$7,$8)`,
        [order.id, row.id, invId, req.name, round3(-take), actor?.id || null, actor?.role || '', overrideReason || '']
      );
    }
    deductions.push({
      inventory_item_id: invId,
      name: req.name,
      unit: req.unit,
      required: round3(req.qty),
      deducted: round3(take),
      shortfall: round3(Math.max(0, req.qty - take)),
      stock_item_id: row ? row.id : null,
    });
  }

  const ins = await client.query(
    `INSERT INTO order_stock_deductions
       (order_id, actor_id, actor_role, override_reason, items, shortfalls)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (order_id) DO NOTHING
     RETURNING *`,
    [
      order.id,
      actor?.id || null,
      actor?.role || '',
      overrideReason || '',
      JSON.stringify(deductions),
      JSON.stringify(shortfalls),
    ]
  );
  if (!ins.rowCount) throw new DuplicateDeductionError();

  if (overrideReason && shortfalls.length) {
    await client.query(
      `INSERT INTO audit_logs(actor_id, actor_role, action, entity, entity_id, meta)
       VALUES ($1,$2,'inventory.stock_override','order',$3,$4)`,
      [
        actor?.id || null,
        actor?.role || '',
        order.id,
        JSON.stringify({
          reason: overrideReason,
          at: new Date().toISOString(),
          actor: actor ? { id: actor.id, role: actor.role, name: actor.name } : null,
          shortfalls,
          deducted: deductions,
        }),
      ]
    );
  }

  return { deductions, shortfalls, overridden: Boolean(overrideReason && shortfalls.length) };
}