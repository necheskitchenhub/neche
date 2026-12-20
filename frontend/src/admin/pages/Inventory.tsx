import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Save, Trash2, AlertTriangle } from 'lucide-react';
import { inventoryApi, outletsApi } from '../../lib/api';
import type { InventoryItem, StockItem } from '../../types/admin';

type InventoryProps = { flash: (msg: string) => void };

type StockRow = StockItem & {
  min_level: number;
  qty: number;
};

const money = (n: number) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');

export function InventoryPage({ flash }: InventoryProps) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [outlets, setOutlets] = useState<{ id: string; name: string }[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [receiving, setReceiving] = useState(false);
  const [selOutlet, setSelOutlet] = useState('');
  const [selItem, setSelItem] = useState('');
  const [qty, setQty] = useState('');
  const [minLevel, setMinLevel] = useState('0');
  const [busyCell, setBusyCell] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([inventoryApi.listItems(), outletsApi.list()])
      .then(([rows, outletRows]) => {
        if (cancelled) return;
        setItems(rows);
        setOutlets((outletRows || []).filter((o) => !o.archived_at).map((o) => ({ id: o.id, name: o.name })));
        setLoadError('');
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Could not load inventory.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    inventoryApi.listStock()
      .then((rows) => {
        if (!cancelled) {
          setStock(
            rows.map((r) => ({
              ...r,
              qty: Number(r.qty),
              min_level: Number(r.min_level ?? 0),
            }))
          );
        }
      })
      .catch((err) => { if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Could not load stock levels.'); });
    return () => { cancelled = true; };
  }, []);

  const stockFor = (itemId: string, outletId: string) =>
    stock.find((s) => s.inventory_item_id === itemId && s.outlet_id === outletId);

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selOutlet || !selItem || !qty.trim()) {
      flash('Select an outlet, an item and enter a quantity.');
      return;
    }
    const parsed = Number(qty);
    if (!Number.isFinite(parsed) || parsed < 0) {
      flash('Enter a valid quantity greater than or equal to zero.');
      return;
    }
    const parsedMin = Number(minLevel);
    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      flash('Enter a valid minimum level.');
      return;
    }
    setReceiving(true);
    try {
      const targetOutlets = selOutlet === 'ALL' ? outlets : [{ id: selOutlet, name: '' }];
      for (const o of targetOutlets) {
        await inventoryApi.setStock({
          outletId: o.id,
          inventoryItemId: selItem,
          qty: parsed,
          minLevel: parsedMin,
        });
      }
      const rows = await inventoryApi.listStock();
      setStock(
        rows.map((r) => ({
          ...r,
          qty: Number(r.qty),
          min_level: Number(r.min_level ?? 0),
        }))
      );
      setQty('');
      setMinLevel('0');
      flash(selOutlet === 'ALL' ? 'Stock level updated for all outlets.' : 'Stock level updated.');
    } catch (err) {
      flash(`Could not update stock: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setReceiving(false);
    }
  };

  const handleSaveCell = async (itemId: string, outletId: string, value: string) => {
    if (!value.trim()) return;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      flash('Enter a valid quantity.');
      return;
    }
    const key = `${outletId}|${itemId}`;
    setBusyCell(key);
    try {
      const row = stockFor(itemId, outletId);
      await inventoryApi.setStock({
        outletId,
        inventoryItemId: itemId,
        qty: parsed,
        minLevel: row?.min_level ?? 0,
      });
      const rows = await inventoryApi.listStock();
      setStock(
        rows.map((r) => ({
          ...r,
          qty: Number(r.qty),
          min_level: Number(r.min_level ?? 0),
        }))
      );
      flash('Stock level updated.');
    } catch (err) {
      flash(`Could not update stock: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setBusyCell(null);
    }
  };

  const handleSaveMinLevel = async (itemId: string, outletId: string, value: string) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      flash('Enter a valid minimum level.');
      return;
    }
    const key = `min-${outletId}|${itemId}`;
    setBusyCell(key);
    try {
      const row = stockFor(itemId, outletId);
      await inventoryApi.setStock({
        outletId,
        inventoryItemId: itemId,
        qty: row?.qty ?? 0,
        minLevel: parsed,
      });
      const rows = await inventoryApi.listStock();
      setStock(
        rows.map((r) => ({
          ...r,
          qty: Number(r.qty),
          min_level: Number(r.min_level ?? 0),
        }))
      );
      flash('Minimum level updated.');
    } catch (err) {
      flash(`Could not update minimum level: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setBusyCell(null);
    }
  };

  const addItem = async () => {
    const name = window.prompt('Inventory item name (e.g. Rice):');
    if (!name || !name.trim()) return;
    const unit = window.prompt('Unit (e.g. kg, pcs, bottles):', 'pcs');
    if (unit === null) return;
    try {
      await inventoryApi.createItem({ name: name.trim(), unit: unit.trim() || 'pcs' });
      const rows = await inventoryApi.listItems();
      setItems(rows);
      flash(`Added inventory item "${name.trim()}".`);
    } catch (err) {
      flash(`Could not add item: ${err instanceof Error ? err.message : 'network error'}`);
    }
  };

  const itemNames = useMemo(() => new Map(items.map((i) => [i.id, i.name])), [items]);
  const unitFor = (itemId: string) => items.find((i) => i.id === itemId)?.unit || 'pcs';

  const lowStock = useMemo(() => {
    const alerts: { outlet: string; item: string; required: number; available: number }[] = [];
    for (const s of stock) {
      if (s.min_level > 0 && s.qty < s.min_level) {
        const outlet = outlets.find((o) => o.id === s.outlet_id)?.name || s.outlet_name;
        const item = items.find((i) => i.id === s.inventory_item_id)?.name || s.inventory_item_name;
        alerts.push({ outlet, item, required: s.min_level, available: s.qty });
      }
    }
    return alerts;
  }, [stock, outlets, items]);

  return (
    <div className="page-content">
      <div className="page-actions">
        <div>
          <span className="eyebrow">INVENTORY MANAGEMENT</span>
          <h2>Inventories</h2>
          <p>Track stock levels per outlet and record ingredients used to prepare each dish.</p>
        </div>
        <button className="primary-btn" type="button" onClick={addItem} disabled={loading}>
          <Plus size={15} /> Add inventory item
        </button>
      </div>

      {loadError && <p className="form-notice">{loadError}</p>}
      {loading && <p style={{ color: '#9aaa9f' }}>Loading inventory…</p>}
      {!loading && !loadError && (
        <>
          {lowStock.length > 0 && (
            <section className="panel" style={{ marginTop: 16, borderLeft: '4px solid #b3402e', background: '#fdf3f2' }}>
              <div style={{ display: 'flex', alignItems: 'start', gap: 10, padding: 12 }}>
                <AlertTriangle size={18} style={{ color: '#b3402e', marginTop: 2 }} />
                <div>
                  <strong style={{ color: '#b3402e' }}>Low stock alert</strong>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Available is below required for:
                  </p>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13, color: '#6b7a72' }}>
                    {lowStock.map((a, i) => (
                      <li key={i}>{a.outlet} — {a.item}: available {a.available} {unitFor(items.find((it) => it.name === a.item)?.id || '')}, required {a.required}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          <section className="panel" style={{ marginTop: 16 }}>
            <div className="panel-heading">
              <div><h3>Receive stock</h3><p>Record a new stock delivery for an outlet.</p></div>
            </div>
            <form onSubmit={handleReceive} className="campaign-fields" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
              <label>
                <span>Outlet</span>
                <select value={selOutlet} onChange={(e) => setSelOutlet(e.target.value)} disabled={receiving}>
                  <option value="">Select outlet</option>
                  <option value="ALL">All outlets</option>
                  {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
              <label>
                <span>Item</span>
                <select value={selItem} onChange={(e) => setSelItem(e.target.value)} disabled={receiving}>
                  <option value="">Select item</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </label>
              <label>
                <span>Quantity</span>
                <input type="number" min="0" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" disabled={receiving} />
              </label>
              <label>
                <span>Minimum level</span>
                <input type="number" min="0" step="0.01" value={minLevel} onChange={(e) => setMinLevel(e.target.value)} placeholder="0" disabled={receiving} />
              </label>
              <button className="primary-btn" type="submit" disabled={receiving || !selOutlet || !selItem || !qty.trim()}>
                <Save size={14} /> {receiving ? 'Recording…' : 'Receive stock'}
              </button>
            </form>
          </section>

          <section className="panel table-panel" style={{ marginTop: 20 }}>
            <div className="panel-heading">
              <div><h3>Stock levels by outlet</h3><p>Current on-hand quantity vs required minimum per item at each outlet.</p></div>
            </div>
            {!outlets.length || !items.length ? (
              <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>Add outlets and inventory items to begin tracking stock.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '2px solid #126344' }}>
                      <th style={{ padding: 10, color: '#6b7a72' }}>Outlet</th>
                      <th style={{ padding: 10, color: '#6b7a72' }}>Inventory item</th>
                      <th style={{ padding: 10, color: '#6b7a72' }}>Unit</th>
                      <th style={{ padding: 10, color: '#6b7a72' }}>Required</th>
                      <th style={{ padding: 10, color: '#6b7a72' }}>Available</th>
                      <th style={{ padding: 10, color: '#6b7a72' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outlets.flatMap((outlet) =>
                      items.map((item) => {
                        const row = stockFor(item.id, outlet.id);
                        const available = row ? Number(row.qty || 0) : 0;
                        const required = row ? Number(row.min_level || 0) : 0;
                        const below = required > 0 && available < required;
                        const editingQty = busyCell === `${outlet.id}|${item.id}`;
                        const editingMin = busyCell === `min-${outlet.id}|${item.id}`;
                        return (
                          <tr
                            key={`${outlet.id}|${item.id}`}
                            style={{
                              borderBottom: '1px solid #f2f5f3',
                              background: below ? '#fdf3f2' : '#fff',
                            }}
                          >
                            <td style={{ padding: 10 }}><b>{outlet.name}</b></td>
                            <td style={{ padding: 10 }}>{item.name}</td>
                            <td style={{ padding: 10, color: '#6b7a72' }}>{item.unit}</td>
                            <td style={{ padding: 10 }}>
                              {editingMin ? (
                                <input
                                  autoFocus
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  defaultValue={String(required)}
                                  onBlur={(e) => void handleSaveMinLevel(item.id, outlet.id, e.target.value)}
                                  onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.blur(); if (ev.key === 'Escape') { setBusyCell(null); } }}
                                  style={{ width: 90, padding: 4, fontSize: 13 }}
                                />
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontWeight: 600, color: below ? '#b3402e' : '#126344' }}>{required}</span>
                                  <button
                                    type="button"
                                    className="outline-btn"
                                    onClick={() => setBusyCell(`min-${outlet.id}|${item.id}`)}
                                    disabled={busyCell !== null}
                                    aria-label={`Edit required level for ${item.name} at ${outlet.name}`}
                                    style={{ padding: '2px 8px', fontSize: 12 }}
                                  >
                                    Set
                                  </button>
                                </div>
                              )}
                            </td>
                            <td style={{ padding: 10 }}>
                              {editingQty ? (
                                <input
                                  autoFocus
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  defaultValue={String(available)}
                                  onBlur={(e) => void handleSaveCell(item.id, outlet.id, e.target.value)}
                                  onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.blur(); if (ev.key === 'Escape') { setBusyCell(null); } }}
                                  style={{ width: 90, padding: 4, fontSize: 13 }}
                                />
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontWeight: 700, color: below ? '#b3402e' : '#126344' }}>{available}</span>
                                  <button
                                    type="button"
                                    className="outline-btn"
                                    onClick={() => setBusyCell(`${outlet.id}|${item.id}`)}
                                    disabled={busyCell !== null}
                                    aria-label={`Edit available stock for ${item.name} at ${outlet.name}`}
                                    style={{ padding: '2px 8px', fontSize: 12 }}
                                  >
                                    Set
                                  </button>
                                </div>
                              )}
                            </td>
                            <td style={{ padding: 10 }}>
                              {below ? (
                                <span style={{ color: '#b3402e', fontWeight: 700, fontSize: 12 }}>⚠ Below required</span>
                              ) : required === 0 ? (
                                <span style={{ color: '#9aaa9f', fontSize: 12 }}>No minimum set</span>
                              ) : (
                                <span style={{ color: '#126344', fontSize: 12 }}>OK</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
