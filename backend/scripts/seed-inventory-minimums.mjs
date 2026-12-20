import 'dotenv/config';
import { Pool } from 'pg';
import { config } from '../src/config/index.js';

const pool = new Pool({
  connectionString: config.databaseUrl || undefined,
  ssl: config.databaseUrl && !/localhost|127\.0\.0\.1/.test(config.databaseUrl)
    ? { rejectUnauthorized: false }
    : undefined,
});

// (itemName, requirementDisplay, unit, minLevelNumeric)
const INVENTORY = [
  ['Sausage', '24', 'pcs', 24],
  ['Shawrama chicken', '900g', 'g', 900],
  ['Grilled Chicken', '10 small, 5 big', 'pcs', 15],
  ['Shawarma bread', '16', 'pcs', 16],
  ['Cream', '1500g', 'g', 1500],
  ['Cabbage', '2000g', 'g', 2000],
  ['Spaghetti sauce', '6 packs', 'packs', 6],
  ['Foil', '2', 'pcs', 2],
  ['Egg', '30', 'pcs', 30],
  ['Carrot for shawarma', '300g', 'g', 300],
  ['Burger parties', '5', 'pcs', 5],
  ['Burger buns', '6', 'pcs', 6],
  ['Cheese', '6', 'pcs', 6],
  ['Sweet Potatoes', '8000g', 'g', 8000],
  ['Irish potatoes', '2000g', 'g', 2000],
  ['Ketchup', '2 liters', 'liters', 2],
  ['Veggies for noodles', '600g', 'g', 600],
  ['Oil', '2 bottles', 'bottles', 2],
  ['Charcoal', '2 sacks', 'sacks', 2],
  ['Ketchup can', '50', 'pcs', 50],
  ['Nylon', '100', 'pcs', 100],
  ['Nylon gloves', '1 pack', 'packs', 1],
  ['Green beans for spaghetti', '6 packs / 300g', 'packs', 6],
  ['Carrot for spaghetti', '6 packs / 360g', 'packs', 6],
  ['Serviet', '2 full pack', 'packs', 2],
  ['Rubber band', '2 full bundle', 'bundles', 2],
  ['Cooking Net', '6', 'pcs', 6],
  ['Sugar', '200g', 'g', 200],
  ['Spaghetti', '3', 'packs', 3],
  ['Big bread', '4', 'pcs', 4],
  ['Small bread', '4', 'pcs', 4],
  ['Yam', '4000g', 'g', 4000],
  ['Plantain', '1000g', 'g', 1000],
  ['Shawarma Beef', '350g', 'g', 350],
  ['Veggies for spaghetti', '600g', 'g', 600],
  ['Small takeaway', '50 packs', 'packs', 50],
  ['Big takeaway', '50', 'pcs', 50],
  ['Paper bag', '20', 'pcs', 20],
  ['Onions', '300g', 'g', 300],
  ['Soy sauce', '200g', 'g', 200],
  ['Ginger garlic', '1 pack', 'packs', 1],
  ['Fresh pepper', '1000g', 'g', 1000],
  ['Curry', '1 pack', 'packs', 1],
  ['Thyme', '1 pack', 'packs', 1],
  ['Ginger and garlic', '1 pack', 'packs', 1],
  ['Maggi', '1 pack', 'packs', 1],
  ['Dry pepper', '1 jar', 'jars', 1],
  ['Salt', '1 pack', 'packs', 1],
  ['Bell pepper', '200g', 'g', 200],
  ['Black pepper', '1 can', 'cans', 1],
  ['Gas', '1 backup cylinder', 'cylinders', 1],
  ['Lighter', '2', 'pcs', 2],
  ['Water', '12', 'pcs', 12],
  ['Coke', '6', 'pcs', 6],
  ['Fanta', '6', 'pcs', 6],
  ['Bigi cola', '6', 'pcs', 6],
  ['American cola', '6', 'pcs', 6],
  ['Sprite', '6', 'pcs', 6],
  ['Nutri Milk', '6', 'pcs', 6],
  ['Viju choco', '6', 'pcs', 6],
  ['Viju milk', '6', 'pcs', 6],
  ['Viju Wheat', '6', 'pcs', 6],
  ['Nutri choco', '6', 'pcs', 6],
  ['Hollandian yogurt big', '3', 'pcs', 3],
  ['Hollandian yogurt medium', '6', 'pcs', 6],
  ['Chivita', '3', 'pcs', 3],
  ['Sosa (small)', '6', 'pcs', 6],
  ['Sosa big', '3', 'pcs', 3],
  ['Pulpy', '6', 'pcs', 6],
  ['freshyo', '6', 'pcs', 6],
  ['Nutri yogurt', '6', 'pcs', 6],
  ['Viju yogurt', '6', 'pcs', 6],
  ['Viju baked yogurt', '6', 'pcs', 6],
];

async function main() {
  let client;
  try {
    client = await pool.connect();
    console.log('Connected to database');

    // Get all active outlets
    const outletsRes = await client.query("SELECT id, name FROM outlets WHERE archived_at IS NULL");
    const outlets = outletsRes.rows;
    console.log(`Found ${outlets.length} outlets:`, outlets.map((o) => o.name).join(', '));

    if (outlets.length === 0) {
      console.error('No outlets found. Please create outlets first.');
      return;
    }

    let itemsCreated = 0;
    let itemsSkipped = 0;
    let stockRowsCreated = 0;

    for (const [name, display, unit, minLevel] of INVENTORY) {
      // Check if item already exists (case-insensitive)
      const existing = await client.query(
        'SELECT id FROM inventory_items WHERE lower(name) = lower($1)',
        [name]
      );

      let itemId;
      if (existing.rows.length > 0) {
        itemId = existing.rows[0].id;
        itemsSkipped++;
        console.log(`SKIP (exists): ${name}`);
      } else {
        const ins = await client.query(
          'INSERT INTO inventory_items(name, unit) VALUES($1, $2) RETURNING id',
          [name, unit]
        );
        itemId = ins.rows[0].id;
        itemsCreated++;
        console.log(`CREATED: ${name} (unit: ${unit}, min: ${minLevel})`);
      }

      // Create/update stock_items for each outlet with qty=0 and min_level
      for (const outlet of outlets) {
        await client.query(
          `INSERT INTO stock_items(outlet_id, inventory_item_id, qty, min_level)
           VALUES($1, $2, $3, $4)
           ON CONFLICT (outlet_id, inventory_item_id)
           DO UPDATE SET min_level = EXCLUDED.min_level, updated_at = NOW()`,
          [outlet.id, itemId, 0, minLevel]
        );
        stockRowsCreated++;
      }
    }

    console.log('\n=== Summary ===');
    console.log(`Items created: ${itemsCreated}`);
    console.log(`Items skipped (already exist): ${itemsSkipped}`);
    console.log(`Stock rows created/updated: ${stockRowsCreated}`);
    console.log(`\nAll inventory items now have min_level set across all ${outlets.length} outlets.`);
    console.log('Initial stock qty is 0 — use the Inventory page to receive stock.');
  } catch (e) {
    console.error('Error:', e.message);
    process.exit(1);
  } finally {
    if (client) client.release();
    await pool.end();
  }
}

main();
