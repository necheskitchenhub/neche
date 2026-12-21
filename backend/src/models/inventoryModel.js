import { pool } from '../config/db.js';

const q = (client, sql, params) => (client || pool).query(sql, params);

export const inventoryModel = {
  async listInventoryItems(client) {
    const r = await q(client, 'SELECT * FROM inventory_items ORDER BY name');
    return r.rows;
  },
  async createInventoryItem(client, { name, unit = 'pcs' }) {
    const r = await q(
      client,
      'INSERT INTO inventory_items(name,unit) VALUES($1,$2) RETURNING *',
      [name.trim(), unit]
    );
    return r.rows[0];
  },
  async listStockLevels(client, { outletId = null } = {}) {
    const r = await q(
      client,
      `SELECT s.id, s.outlet_id, o.name AS outlet_name, s.inventory_item_id,
              i.name AS inventory_item_name, i.unit, s.qty, s.min_level, s.updated_at
       FROM stock_items s
       JOIN outlets o ON o.id = s.outlet_id
       JOIN inventory_items i ON i.id = s.inventory_item_id
       WHERE ($1::uuid IS NULL OR s.outlet_id = $1)
       ORDER BY o.name, i.name`,
      [outletId]
    );
    return r.rows;
  },
  async setStockLevel(client, { outletId, inventoryItemId, qty, minLevel = 0 }) {
    const r = await q(
      client,
      `INSERT INTO stock_items(outlet_id, inventory_item_id, qty, min_level)
       VALUES($1,$2,$3,$4)
       ON CONFLICT (outlet_id, inventory_item_id)
       DO UPDATE SET qty = EXCLUDED.qty, min_level = EXCLUDED.min_level, updated_at = NOW()
       RETURNING *`,
      [outletId, inventoryItemId, qty, minLevel]
    );
    return r.rows[0];
  },
  async listRecipe(client, menuItemId) {
    const r = await q(
      client,
      `SELECT r.id, r.menu_item_id, r.inventory_item_id, i.name AS inventory_item_name,
              i.unit, r.qty, r.unit AS ingredient_unit
       FROM menu_recipes r
       JOIN inventory_items i ON i.id = r.inventory_item_id
       WHERE r.menu_item_id = $1
       ORDER BY i.name`,
      [menuItemId]
    );
    return r.rows;
  },
  async setRecipe(client, menuItemId, ingredients) {
    const c = client || pool;
    await c.query('BEGIN');
    try {
      await c.query('DELETE FROM menu_recipes WHERE menu_item_id = $1', [menuItemId]);
      for (const ing of ingredients) {
        await c.query(
          'INSERT INTO menu_recipes(menu_item_id, inventory_item_id, qty, unit) VALUES($1,$2,$3,$4)',
          [menuItemId, ing.inventoryItemId, ing.qty, ing.unit || 'pcs']
        );
      }
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    }
  },
  async getDeduction(client, orderId) {
    const r = await q(client, 'SELECT * FROM order_stock_deductions WHERE order_id = $1', [orderId]);
    return r.rows[0] || null;
  },
  async listMovements(client, { orderId = null, limit = 200 } = {}) {
    const r = await q(
      client,
      `SELECT m.*, o.tracking_code, o.customer_name
       FROM stock_movements m
       LEFT JOIN orders o ON o.id = m.order_id
       WHERE ($1::uuid IS NULL OR m.order_id = $1)
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $2`,
      [orderId, limit]
    );
    return r.rows;
  },
  async flagOrderMissingRecipes(orderId, missing) {
    await pool.query(
      `UPDATE orders
       SET inventory_flag = 'missing_recipe',
           inventory_flagged_at = COALESCE(inventory_flagged_at, NOW())
       WHERE id = $1`,
      [orderId]
    );
    await pool.query(
      `INSERT INTO audit_logs(actor_id, actor_role, action, entity, entity_id, meta)
       VALUES(NULL,'system','inventory.missing_recipe','order',$1,$2)`,
      [String(orderId), JSON.stringify({ missing, at: new Date().toISOString() })]
    );
  },
};