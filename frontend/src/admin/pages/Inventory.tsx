import { useEffect, useMemo, useState } from 'react';
import { Plus, Save, Trash2, AlertTriangle, Download } from 'lucide-react';
import { inventoryApi, outletsApi } from '../../lib/api';
import type { InventoryItem, StockItem } from '../../types/admin';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

type InventoryProps = { flash: (msg: string) => void };

type StockRow = StockItem & {
  min_level: number;
  qty: number;
};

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
    setReceiving(true);
    try {
      const targetOutlets = selOutlet === 'ALL' ? outlets : [{ id: selOutlet, name: '' }];
      for (const o of targetOutlets) {
        await inventoryApi.setStock({
          outletId: o.id,
          inventoryItemId: selItem,
          qty: parsed,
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
      flash(selOutlet === 'ALL' ? 'Stock level updated for all outlets.' : 'Stock level updated.');
    } catch (err) {
      flash(`Could not update stock: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setReceiving(false);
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

  const downloadLowStockPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    let firstPage = true;
    for (const outlet of outlets) {
      const rows: any[] = [];
      for (const item of items) {
        const s = stockFor(item.id, outlet.id);
        const available = s ? Number(s.qty || 0) : 0;
        const required = s ? Number(s.min_level || 0) : 0;
        if (required > 0 && available < required) {
          rows.push([item.name, item.unit, required, available, required - available]);
        }
      }
      if (rows.length === 0) continue;
      if (!firstPage) doc.addPage();
      firstPage = false;
      doc.setFontSize(14);
      doc.text(`Low Stock Report — ${outlet.name}`, 14, 16);
      doc.setFontSize(10);
      doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 22);
      autoTable(doc, {
        startY: 28,
        head: [['Item', 'Unit', 'Required', 'Available', 'To Order']],
        body: rows,
        theme: 'grid',
        headStyles: { fillColor: [18, 99, 68], textColor: [255, 255, 255] },
        styles: { fontSize: 9 },
      });
    }
    if (firstPage) {
      flash('No low-stock items found.');
      return;
    }
    doc.save('low-stock-report.pdf');
  };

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
        <button className="primary-btn" type="button" onClick={downloadLowStockPdf} disabled={loading || lowStock.length === 0} style={{ marginLeft: 8 }}>
          <Download size={15} /> Download low-stock report (PDF)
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

          <section className="panel" style={{ marginTop: 16, background: '#EAF4EF', border: '1px solid #cfe0d6' }}>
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
                        const rowBg = below ? '#1b3a2c' : '#fff';
                        const rowBorder = below ? '1px solid #cfe0d6' : '1px solid #f2f5f3';
                        const warnColor = below ? '#ffd9c9' : '#b3402e';
                        const normalColor = below ? '#eaf4ef' : '#126344';
                        return (
                          <tr
                            key={`${outlet.id}|${item.id}`}
                            style={{
                              borderBottom: rowBorder,
                              background: rowBg,
                            }}
                          >
                            <td style={{ padding: 10, color: below ? '#eaf4ef' : undefined }}><b>{outlet.name}</b></td>
                            <td style={{ padding: 10, color: below ? '#eaf4ef' : undefined }}>{item.name}</td>
                            <td style={{ padding: 10, color: below ? '#cfe0d6' : '#6b7a72' }}>{item.unit}</td>
                            <td style={{ padding: 10 }}>
                              <span style={{ fontWeight: 600, color: below ? normalColor : (required > 0 && available < required ? warnColor : '#126344') }}>{required}</span>
                            </td>
                            <td style={{ padding: 10 }}>
                              <span style={{ fontWeight: 700, color: below ? normalColor : (required > 0 && available < required ? warnColor : '#126344') }}>{available}</span>
                            </td>
                            <td style={{ padding: 10 }}>
                              {below ? (
                                <span style={{ color: '#ffd9c9', fontWeight: 700, fontSize: 12 }}>⚠ Below required</span>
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
