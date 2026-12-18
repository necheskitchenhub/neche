import { useState, useEffect } from 'react';
import { Search, Download, Plus } from 'lucide-react';
import { customersApi } from '../../lib/api';

type CustomersProps = { query: string; setQuery: (v: string) => void; flash: (message: string) => void };
type Row = {
  id: string | null; name: string; email: string; phone: string;
  orders: number; spent: number; lastOrderDate: string | null; category: string; loyaltyPoints: number;
};

const money = (n: number) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'NK';
const categoryFor = (orders: number) => (orders >= 10 ? 'VIP Customer' : orders >= 3 ? 'Regular Customer' : 'New Customer');
const formatDate = (value: string | null) => {
  if (!value) return '—';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
};

export function CustomersPage({ query, setQuery, flash }: CustomersProps) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formError, setFormError] = useState('');
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');

  useEffect(() => {
    let cancelled = false;
    customersApi.list().then((res) => {
      if (cancelled) return;
      const directory = (res.customers || []) as Record<string, unknown>[];
      const mapped: Row[] = directory.map((c) => {
        const orders = Number(c.total_orders ?? c.orders_count) || 0;
        return {
          id: (c.id as string) || null,
          name: String(c.name || 'Customer'),
          email: String(c.email || ''),
          phone: String(c.phone || ''),
          orders,
          spent: Number(c.total_spent) || 0,
          lastOrderDate: (c.last_order_date as string) || null,
          category: String(c.category || categoryFor(orders)),
          loyaltyPoints: Number(c.loyalty_points) || 0,
        };
      });
      setRows(mapped);
      setLoadError('');
    }).catch((err) => {
      if (!cancelled) {
        setRows([]);
        setLoadError(err instanceof Error ? err.message : 'Could not load customers.');
      }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const addCustomer = async () => {
    if (!newName.trim()) {
      setFormError('Enter the customer\'s name.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const customer = await customersApi.create({ name: newName.trim(), email: newEmail.trim(), phone: newPhone.trim() });
      const created: Row = {
        id: String(customer.id || ''),
        name: String(customer.name || newName.trim()),
        email: String(customer.email || newEmail.trim()),
        phone: String(customer.phone || newPhone.trim()),
        orders: 0,
        spent: 0,
        lastOrderDate: null,
        category: categoryFor(0),
        loyaltyPoints: Number(customer.loyalty_points) || 0,
      };
      setRows((current) => [created, ...current]);
      setNewName('');
      setNewEmail('');
      setNewPhone('');
      setAdding(false);
      flash(`${created.name || newName.trim()} added to the customer directory.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add customer.');
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    const header = ['Customer', 'Phone', 'Email', 'Total orders', 'Total spent', 'Last order date', 'Category', 'Loyalty points'];
    const data = rows.map((r) => [r.name, r.phone, r.email, String(r.orders), String(Math.round(r.spent)), r.lastOrderDate || '', r.category, String(r.loyaltyPoints)]);
    const csv = [header, ...data].map((row) => row.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'neches-kitchen-customers.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalSpent = rows.reduce((sum, r) => sum + r.spent, 0);
  const vipCount = rows.filter((r) => r.category === 'VIP Customer').length;
  const regularCount = rows.filter((r) => r.category === 'Regular Customer').length;
  const metricsReady = !loading && !loadError;

  return (
    <div className="page-content">
      <div className="stat-grid compact-stats">
        <div className="stat-card"><span>Total customers</span><strong>{loading ? '—' : rows.length.toLocaleString('en-NG')}</strong><small>{loading ? 'Loading customer directory' : 'Live from the database'}</small></div>
        <div className="stat-card"><span>VIP customers</span><strong>{metricsReady ? vipCount.toLocaleString('en-NG') : '—'}</strong><small>10+ orders, calculated automatically</small></div>
        <div className="stat-card"><span>Regular customers</span><strong>{metricsReady ? regularCount.toLocaleString('en-NG') : '—'}</strong><small>3–9 orders</small></div>
        <div className="stat-card"><span>Average lifetime spend</span><strong>{metricsReady ? (rows.length ? money(totalSpent / rows.length) : money(0)) : '—'}</strong><small>Across all listed customers</small></div>
      </div>

      <section className="panel table-panel">
        <div className="panel-heading">
          <div><h3>Customer directory</h3><p>Categories are calculated automatically from each customer's total orders.</p></div>
          <div className="customer-directory-actions">
            <button type="button" className="outline-btn" onClick={() => { setAdding((current) => !current); setFormError(''); }} disabled={loading}><Plus size={15} /> Add customer</button>
            <button type="button" className="outline-btn" onClick={exportCsv} disabled={loading || Boolean(loadError)}><Download size={15} /> Export customers</button>
          </div>
        </div>
        {loadError && <p className="form-notice" style={{ margin: '0 20px 16px' }}>{loadError}</p>}
        {adding && <div className="campaign-fields customer-create-fields" style={{ padding: '0 20px 18px' }}>
          {formError && <p className="form-notice customer-create-error">{formError}</p>}
          <label><span>Customer name</span><input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full name" autoComplete="name" /></label>
          <label><span>Email (optional)</span><input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="customer@example.com" autoComplete="email" /></label>
          <label><span>Phone (optional)</span><input type="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Phone number" autoComplete="tel" /></label>
          <div className="customer-create-actions"><button type="button" className="primary-btn" onClick={() => void addCustomer()} disabled={saving}>{saving ? 'Saving…' : 'Create customer'}</button><button type="button" className="outline-btn" onClick={() => setAdding(false)} disabled={saving}>Cancel</button></div>
        </div>}
        <div className="searchbox menu-search">
          <Search size={16} />
          <input placeholder="Search name, phone or email..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="customer-list">
          {loading && <p style={{ padding: 18, color: '#9aaa9f' }}>Loading customers…</p>}
          {!loading && !loadError && rows.length === 0 && <p style={{ padding: 18, color: '#9aaa9f' }}>No customers yet — customers appear here when an account is created or an order is placed.</p>}
          {rows
            .filter((r) => `${r.name} ${r.phone} ${r.email} ${r.category}`.toLowerCase().includes(query.toLowerCase()))
            .map((r) => (
              <div
                className="customer-row"
                key={r.id || `${r.name}-${r.phone}-${r.email}`}
              >
                <div className="customer-avatar">{initials(r.name)}</div>
                <div className="customer-name">
                  <b>{r.name}</b>
                  <small>{r.phone && r.email ? `${r.phone} · ${r.email}` : r.phone || r.email || '—'}</small>
                </div>
                <span>{r.orders} orders</span>
                <strong>{money(r.spent)}</strong>
                <span className="loyalty-tag">{r.category}{r.loyaltyPoints > 0 ? ` · ${r.loyaltyPoints} pts` : ''}</span>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}