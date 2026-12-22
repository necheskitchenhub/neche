import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, FileText } from 'lucide-react';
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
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
    }     finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-content">
      <div className="page-actions">
        <div>
          <span className="eyebrow">RECIPE MANAGEMENT</span>
          <h2>Recipes</h2>
          <p>Set the ingredients required to prepare each dish. Stock is deducted automatically when a chef starts preparing an order.</p>
        </div>
        <button className="primary-btn" type="button" onClick={() => { setSelectedId(null); setIngredients([]); }} disabled={loading || Boolean(loadError)}>
          <FileText size={15} /> New recipe
        </button>
      </div>

      {loadError && <p className="form-notice">{loadError}</p>}
      {loading && <p style={{ color: '#9aaa9f' }}>Loading…</p>}
      {!loading && !loadError && (
        <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: 20, alignItems: 'start' }}>
          <section className="panel" style={{ height: 560, display: 'flex', flexDirection: 'column' }}>
            <div className="panel-heading">
              <div><h3>Menu items</h3><p>Choose a dish to define its recipe.</p></div>
            </div>
            <div style={{ overflow: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 6, padding: 10 }}>
              {menuItems.length === 0 && <p style={{ color: '#9aaa9f', padding: '0 10px 10px' }}>No menu items found. Add dishes on the Menu & products page first.</p>}
              {menuItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={selectedId === item.id ? 'chosen' : ''}
                  onClick={() => selectItem(item)}
                  style={{
                    width: '100%', textAlign: 'left', padding: 10,
                    border: selectedId === item.id ? '1px solid #cfe0d6' : '1px solid #dce5df',
                    borderRadius: 8, cursor: 'pointer', fontSize: 14,
                    background: selectedId === item.id ? '#1b3a2c' : '#fff',
                  }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <b style={{ color: selectedId === item.id ? '#eaf4ef' : undefined }}>{item.name}</b>
                    <span style={{ fontSize: 12, color: selectedId === item.id ? '#cfe0d6' : '#6b7a72' }}>{item.category}</span>
                  </div>
                  <small style={{ color: selectedId === item.id ? '#cfe0d6' : '#6b7a72' }}>{money(item.price)}</small>
                </button>
              ))}
            </div>
          </section>

          <section className="panel" style={{ height: 560, display: 'flex', flexDirection: 'column' }}>
            <div className="panel-heading">
              <div>
                <h3>{selected ? `Recipe for "${selected.name}"` : 'Select a menu item'}</h3>
                <p>Ingredients and quantities needed to prepare one order.</p>
              </div>
            </div>
            <div style={{ overflow: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 8, padding: 10 }}>
              {!selected ? (
                <p style={{ color: '#9aaa9f', padding: '0 20px 18px' }}>Pick a menu item from the list to start editing its recipe.</p>
              ) : (
                <>
                  {ingredients.length === 0 && <p style={{ color: '#9aaa9f', padding: '0 20px 10px' }}>No ingredients yet. Add one below.</p>}
                  {ingredients.map((ing, index) => (
                    <div key={index} style={{ display: 'grid', gridTemplateColumns: '1fr 120px 90px auto', gap: 8, alignItems: 'end', border: '1px solid #e4eae9', padding: 10, borderRadius: 8, background: '#fff' }}>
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
                </>
              )}
            </div>
            <form onSubmit={handleSave} style={{ marginTop: 'auto', padding: 10, borderTop: '1px solid #dce5df' }}>
              <button
                className="primary-btn"
                type="submit"
                disabled={saving || busyId === selected?.id || ingredients.length === 0}
                style={{ padding: '8px 16px', fontSize: 14 }}
              >
                <Save size={14} /> {saving ? 'Saving…' : 'Save recipe'}
              </button>
              {selected && busyId === selected.id && <span style={{ marginLeft: 10, fontSize: 12, color: '#126344', fontWeight: 600 }}>Saved</span>}
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
