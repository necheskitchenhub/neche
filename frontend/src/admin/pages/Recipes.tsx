import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';
import { menuApi, inventoryApi } from '../../lib/api';
import type { MenuItem, InventoryItem } from '../../types/admin';

type RecipesProps = { flash: (msg: string) => void };

type IngredientRow = {
  inventoryItemId: string;
  inventoryItemName: string;
  unit: string;
  qty: string;
};

const money = (n: number) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');

export function RecipesPage({ flash }: RecipesProps) {
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([menuApi.list(), inventoryApi.listItems()])
      .then(([rows, items]) => {
        if (cancelled) return;
        setMenuItems(
          rows.map((m) => ({
            id: m.id,
            name: m.name,
            category: m.category,
            price: Number(m.price) || 0,
            description: m.description || '',
            image_url: m.image_url,
            available: m.available !== false,
          }))
        );
        setInventoryItems(items);
        setLoadError('');
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Could not load menu items and inventory.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const selected = menuItems.find((m) => m.id === selectedId) || null;

  useEffect(() => {
    if (!selected || !selected.id) {
      setIngredients([]);
      return;
    }
    let cancelled = false;
    inventoryApi.listRecipe(selected.id)
      .then((rows) => {
        if (cancelled) return;
        setIngredients(
          rows.map((r) => ({
            inventoryItemId: r.inventory_item_id,
            inventoryItemName: r.inventory_item_name || '',
            unit: r.unit || 'pcs',
            qty: String(Number(r.qty) || 0),
          }))
        );
      })
      .catch((err) => {
        if (!cancelled) flash(`Could not load recipe: ${err instanceof Error ? err.message : 'network error'}`);
      });
    return () => { cancelled = true; };
  }, [selected]);

  const selectItem = (item: MenuItem) => {
    if (!item.id) return;
    setSelectedId(item.id);
    setBusyId(null);
  };

  const closeRecipe = () => {
    setSelectedId(null);
    setIngredients([]);
  };

  const addIngredient = () => {
    setIngredients([...ingredients, { inventoryItemId: '', inventoryItemName: '', unit: 'pcs', qty: '' }]);
  };

  const removeIngredient = (index: number) => {
    setIngredients(ingredients.filter((_, i) => i !== index));
  };

  const changeIngredient = (index: number, field: keyof IngredientRow, value: string) => {
    const next = [...ingredients];
    next[index] = { ...next[index], [field]: value };
    if (field === 'inventoryItemId') {
      const item = inventoryItems.find((i) => i.id === value);
      next[index].inventoryItemName = item?.name || '';
      next[index].unit = item?.unit || 'pcs';
    }
    setIngredients(next);
  };

  const saveRecipe = async () => {
    if (!selected || !selected.id) return;
    const valid = ingredients.every((ing) => ing.inventoryItemId && Number(ing.qty) > 0);
    if (!valid) {
      flash('Every ingredient needs an inventory item and a quantity greater than zero.');
      return;
    }
    const seen = new Set<string>();
    let dup = false;
    for (const ing of ingredients) {
      if (seen.has(ing.inventoryItemId)) { dup = true; break; }
      seen.add(ing.inventoryItemId);
    }
    if (dup) {
      flash('Duplicate inventory item in recipe.');
      return;
    }
    setSaving(true);
    try {
      await inventoryApi.setRecipe(selected.id, {
        ingredients: ingredients.map((ing) => ({
          inventoryItemId: ing.inventoryItemId,
          qty: Number(ing.qty),
          unit: ing.unit || 'pcs',
        })),
      });
      setBusyId(selected.id);
      flash(`Recipe saved for "${selected.name}".`);
    } catch (err) {
      flash(`Could not save recipe: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-content">
      <div className="page-actions">
        <div>
          <span className="eyebrow">RECIPE MANAGEMENT</span>
          <h2>Recipes</h2>
          <p>Pick a menu item to define the ingredients required to prepare it. Stock is deducted automatically when a chef starts preparing an order.</p>
        </div>
      </div>

      {loadError && <p className="form-notice">{loadError}</p>}
      {loading && <p style={{ color: '#9aaa9f' }}>Loading…</p>}
      {!loading && !loadError && (
        <>
          <div className="recipes-grid">
            {menuItems.length === 0 && <p style={{ color: '#9aaa9f', padding: '0 4px' }}>No menu items found. Add dishes on the Menu & products page first.</p>}
            {menuItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="recipe-menu-card"
                onClick={() => selectItem(item)}
              >
                <span className="recipe-menu-card-top">
                  <b>{item.name}</b>
                  <span className="recipe-menu-card-cat">{item.category}</span>
                </span>
                <small>{money(item.price)}</small>
              </button>
            ))}
          </div>

          {selected && (
            <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Recipe for ${selected.name}`} onClick={closeRecipe}>
              <div className="modal-panel recipe-modal" onClick={(e) => e.stopPropagation()}>
                <div className="modal-head">
                  <div>
                    <h3>Recipe for "{selected.name}"</h3>
                    <p>Ingredients and quantities needed to prepare one order.</p>
                  </div>
                  <button type="button" className="icon-btn modal-close" onClick={closeRecipe} aria-label="Close recipe">
                    <X size={18} />
                  </button>
                </div>

                <div className="recipe-modal-body">
                  {ingredients.length === 0 && <p style={{ color: '#9aaa9f' }}>No ingredients yet. Add one below.</p>}
                  {ingredients.map((ing, index) => (
                    <div key={index} className="ingredient-row">
                      <select
                        value={ing.inventoryItemId}
                        onChange={(e) => changeIngredient(index, 'inventoryItemId', e.target.value)}
                        disabled={saving || busyId === selected?.id}
                        style={{ padding: 6, fontSize: 13 }}
                      >
                        <option value="">Select inventory item</option>
                        {inventoryItems.map((i) => (
                          <option key={i.id} value={i.id}>{i.name}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={ing.qty}
                        onChange={(e) => changeIngredient(index, 'qty', e.target.value)}
                        placeholder="Qty"
                        disabled={saving || busyId === selected?.id}
                        style={{ padding: 6, fontSize: 13 }}
                      />
                      <span style={{ fontSize: 12, color: '#6b7a72', whiteSpace: 'nowrap' }}>{ing.unit || 'pcs'}</span>
                      <button
                        type="button"
                        className="outline-btn danger-action"
                        onClick={() => removeIngredient(index)}
                        disabled={saving || busyId === selected?.id}
                        aria-label="Remove ingredient"
                        style={{ padding: '4px 8px', fontSize: 12 }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="outline-btn"
                    onClick={addIngredient}
                    disabled={saving || busyId === selected?.id || !inventoryItems.length}
                    style={{ width: 'fit-content', padding: '6px 12px', fontSize: 13 }}
                  >
                    <Plus size={13} /> Add ingredient
                  </button>
                </div>

                <div className="modal-foot">
                  <button
                    className="primary-btn"
                    type="button"
                    disabled={saving || busyId === selected?.id || ingredients.length === 0 || !ingredients.every((i) => i.inventoryItemId && Number(i.qty) > 0)}
                    onClick={saveRecipe}
                  >
                    <Save size={14} /> {saving ? 'Saving…' : 'Save recipe'}
                  </button>
                  {busyId === selected.id && <span style={{ fontSize: 12, color: '#126344', fontWeight: 600 }}>Saved</span>}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
