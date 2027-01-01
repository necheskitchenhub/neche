import { useState, useEffect } from 'react';
import { Search, Download, Phone, CheckCircle2, Clock, Store, UserRound } from 'lucide-react';
import { authApi } from '../../lib/api';

type StaffRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  outlet: string;
  active: boolean;
  orders: number;
  total: number;
  lastActive: string | null;
};

const money = (n: number) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'NK';
const formatDate = (value: string | null) => {
  if (!value) return '—';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
};
const roleLabel = (r: string) => {
  switch (r) {
    case 'chef': return 'Chef';
    case 'dispatch': return 'Dispatch Rider';
    case 'boss': return 'Boss';
    case 'super-admin': return 'Super Admin';
    default: return r;
  }
};
const roleColor = (r: string) => {
  switch (r) {
    case 'chef': return '#D85C32';
    case 'dispatch': return '#3975A8';
    case 'boss': return '#27231F';
    case 'super-admin': return '#82766C';
    default: return '#82766C';
  }
};

export function StaffRecordsPage({ flash }: { flash: (message: string) => void }) {
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const load = () => {
    setLoading(true);
    authApi.staff().then((res) => {
      const list = Array.isArray(res) ? res : (res as any)?.staff || [];
      const mapped: StaffRow[] = list
        .filter((s: any) => ['chef', 'dispatch'].includes(String(s.role || '')))
        .map((s: any) => ({
          id: String(s.id || ''),
          name: String(s.name || 'Staff'),
          email: String(s.email || ''),
          phone: String(s.phone || ''),
          role: String(s.role || 'staff'),
          outlet: String(s.outlet_name || '—'),
          active: s.active !== false,
          orders: Number(s.orders_count || s.total_orders || 0),
          total: Number(s.total_spent || s.total || 0),
          lastActive: (s.last_active_at || s.last_login_at || null) as string | null,
        }));
      setRows(mapped);
      setLoading(false);
    }).catch((err) => {
      setRows([]);
      setLoading(false);
      flash('Could not load staff records: ' + (err instanceof Error ? err.message : 'network error'));
    });
  };

  useEffect(() => { load(); }, [flash]);

  const filtered = rows.filter((r) => {
    const q = search.toLowerCase();
    return r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.role.toLowerCase().includes(q) || r.outlet.toLowerCase().includes(q);
  });

  const totalOrders = rows.reduce((s, r) => s + r.orders, 0);
  const totalSales = rows.reduce((s, r) => s + r.total, 0);
  const activeCount = rows.filter((r) => r.active).length;

  return (
    <div className="admin-support-page support-system">
      <div className="admin-support-header">
        <div>
          <h1 className="admin-support-title">Staff Records</h1>
          <p className="admin-support-subtitle">Chefs, dispatch riders and outlet staff performance</p>
        </div>
        <div className="searchbox menu-search" style={{ width: 320 }}>
          <Search size={16} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search staff by name, email, role or outlet" />
        </div>
      </div>

      <div className="support-stats-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
        <div className="support-stat-card">
          <div className="support-stat-icon"><UserRound size={20} /></div>
          <div className="support-stat-label">Total staff</div>
          <div className="support-stat-value">{rows.length}</div>
        </div>
        <div className="support-stat-card">
          <div className="support-stat-icon"><CheckCircle2 size={20} /></div>
          <div className="support-stat-label">Active</div>
          <div className="support-stat-value">{activeCount}</div>
        </div>
        <div className="support-stat-card">
          <div className="support-stat-icon"><Clock size={20} /></div>
          <div className="support-stat-label">Total orders</div>
          <div className="support-stat-value">{totalOrders}</div>
        </div>
        <div className="support-stat-card">
          <div className="support-stat-icon"><Store size={20} /></div>
          <div className="support-stat-label">Total sales</div>
          <div className="support-stat-value">{money(totalSales)}</div>
        </div>
      </div>

      <div className="support-table-container">
        <table className="support-table">
          <thead>
            <tr>
              <th>Staff</th><th>Role</th><th>Outlet</th><th>Phone</th><th>Orders</th><th>Sales</th><th>Last active</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', color: '#82766C', padding: 24 }}>No staff records found.</td></tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#F8F3EA', color: roleColor(r.role), display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{initials(r.name)}</div>
                      <div><div style={{ fontWeight: 600 }}>{r.name}</div><div style={{ fontSize: 11, color: '#82766C' }}>{r.email}</div></div>
                    </div>
                  </td>
                  <td><span style={{ color: roleColor(r.role), fontWeight: 700, fontSize: 11, textTransform: 'uppercase' }}>{roleLabel(r.role)}</span></td>
                  <td>{r.outlet}</td>
                  <td><Phone size={12} /> {r.phone}</td>
                  <td>{r.orders}</td>
                  <td>{money(r.total)}</td>
                  <td>{formatDate(r.lastActive)}</td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: r.active ? '#25845B' : '#82766C' }} />
                      <span style={{ fontSize: 11, fontWeight: 600 }}>{r.active ? 'Active' : 'Inactive'}</span>
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}