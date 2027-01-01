import { UserPlus, Users, Trash2, Pencil, Shield, Activity, Store, Save, X, Download, KeyRound } from 'lucide-react';
import { useState, useEffect, useMemo } from 'react';
import { authApi, isUuid, outletsApi, ordersApi, settingsApi, customersApi } from '../../../../lib/api';

type StaffRow = { id: string; name: string; role: string; outlet: string; email: string; phone: string; status: string; joined: string };
const ROLE_LABEL: Record<string, string> = { boss: 'Boss', chef: 'Chef', dispatch: 'Dispatch', 'super-admin': 'Super Admin', customer: 'Customer' };
const ROLE_VALUE: Record<string, string> = { Boss: 'boss', Chef: 'chef', Dispatch: 'dispatch', 'Super Admin': 'super-admin' };
const money = (n: number) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');

type PlatformStats = {
  outletsTotal: number; outletsOperating: number; staffTotal: number; customersTotal: number;
  totalOrders: number; totalSales: number; activeDeliveries: number; completedOrders: number; cancelledOrders: number;
};

export function SuperAdminPortal({ flash }: { flash: (msg: string) => void }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [newStaff, setNewStaff] = useState({ name: '', role: 'Chef', outlet: '', email: '', phone: '', password: '' });
  const [query, setQuery] = useState('');
  const [outletNames, setOutletNames] = useState<string[]>([]);
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [activity, setActivity] = useState<Record<string, unknown>[]>([]);
  const [editingId, setEditingId] = useState('');
  const [edit, setEdit] = useState({ name: '', email: '', phone: '', role: 'Chef', outlet: '', password: '' });

  useEffect(() => {
    let cancelled = false;
    authApi.staff().then((rows) => {
      if (cancelled) return;
      setStaff(rows.map((r) => ({
        id: String(r.id), name: String(r.name || ''), role: ROLE_LABEL[String(r.role)] || String(r.role || ''),
        outlet: String(r.outlet_name || ''), email: String(r.email || ''), phone: String(r.phone || ''),
        status: r.active === false ? 'Inactive' : 'Active',
        joined: r.created_at ? new Date(String(r.created_at)).toLocaleDateString('en-NG', { month: 'short', year: 'numeric' }) : 'Just now',
      })));
    }).catch(() => { /* staff list stays empty until API reachable */ });

    outletsApi.list().then((rows) => {
      if (cancelled || !rows.length) return;
      const active = rows.filter((o) => !o.archived_at);
      setOutletNames(active.map((o) => o.name));
      setNewStaff((s) => (s.outlet ? s : { ...s, outlet: active[0]?.name || '' }));
      setStats((prev) => ({
        outletsTotal: rows.length,
        outletsOperating: active.filter((o) => o.status !== 'Closed').length,
        staffTotal: prev?.staffTotal || 0, customersTotal: prev?.customersTotal || 0,
        totalOrders: prev?.totalOrders || 0, totalSales: prev?.totalSales || 0,
        activeDeliveries: prev?.activeDeliveries || 0, completedOrders: prev?.completedOrders || 0, cancelledOrders: prev?.cancelledOrders || 0,
      }));
    }).catch(() => {});

    const today = new Date().toISOString().slice(0, 10);
    settingsApi.reports({ from: '2020-01-01', to: today }).then((res) => {
      if (cancelled) return;
      const m = (res.metrics || {}) as Record<string, unknown>;
      setStats((prev) => ({
        outletsTotal: prev?.outletsTotal || 0, outletsOperating: prev?.outletsOperating || 0,
        staffTotal: prev?.staffTotal || 0, customersTotal: prev?.customersTotal || 0,
        totalOrders: Number(m.totalOrders) || 0, totalSales: Number(m.totalSales) || 0,
        activeDeliveries: prev?.activeDeliveries || 0,
        completedOrders: Number(m.completedOrders) || 0, cancelledOrders: Number(m.cancelledOrders) || 0,
      }));
    }).catch(() => {});

    ordersApi.list().then((rows) => {
      if (cancelled) return;
      const active = rows.filter((o) => ['Assigned', 'Picked up', 'Out for delivery'].includes(o.status)).length;
      setStats((prev) => prev ? { ...prev, activeDeliveries: active } : prev);
    }).catch(() => {});

    customersApi.list().then((res) => {
      if (cancelled) return;
      const total = (res.customers || []).length || (res.orderAggregates || []).length;
      setStats((prev) => prev ? { ...prev, customersTotal: total } : prev);
    }).catch(() => {});

    ordersApi.activity(10).then((rows) => { if (!cancelled) setActivity(rows); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setStats((prev) => (prev ? { ...prev, staffTotal: staff.length } : prev));
  }, [staff.length]);

  const visibleStaff = useMemo(
    () => staff.filter((s) => `${s.name} ${s.email} ${s.role} ${s.outlet} ${s.phone}`.toLowerCase().includes(query.toLowerCase())),
    [staff, query]
  );

  const addStaff = async () => {
    if (!newStaff.name || !newStaff.email) { flash('Please fill in name and email.'); return; }
    if (newStaff.password.length < 8) { flash('Set a temporary password of at least 8 characters for this staff account.'); return; }
    try {
      const created = await authApi.createStaff({
        name: newStaff.name, email: newStaff.email, password: newStaff.password, phone: newStaff.phone,
        role: ROLE_VALUE[newStaff.role] || 'chef', outlet_name: newStaff.outlet,
      });
      setStaff((old) => [...old, {
        id: String(created.id), name: String(created.name), role: newStaff.role,
        outlet: newStaff.outlet, email: String(created.email), phone: newStaff.phone, status: 'Active', joined: 'Just now',
      }]);
      flash('Added ' + newStaff.name + ' as ' + newStaff.role + ' (backend account created).');
    } catch (err) {
      flash('Could not create staff: ' + (err instanceof Error ? err.message : 'network error'));
      return;
    }
    setShowAddStaff(false);
    setNewStaff({ name: '', role: 'Chef', outlet: outletNames[0] || '', email: '', phone: '', password: '' });
  };

  const startEdit = (s: StaffRow) => {
    setEditingId(s.id);
    setEdit({ name: s.name, email: s.email, phone: s.phone, role: s.role, outlet: s.outlet, password: '' });
  };

  const saveEdit = async (s: StaffRow) => {
    const body: Record<string, unknown> = {
      name: edit.name, email: edit.email, phone: edit.phone,
      role: ROLE_VALUE[edit.role] || 'chef', outlet_name: edit.outlet,
    };
    if (edit.password) {
      if (edit.password.length < 8) { flash('Reset password must be at least 8 characters.'); return; }
      body.password = edit.password;
    }
    try {
      await authApi.updateStaff(s.id, body);
      setStaff((old) => old.map((x) => x.id === s.id ? { ...x, name: edit.name, email: edit.email, phone: edit.phone, role: edit.role, outlet: edit.outlet } : x));
      flash(edit.password ? `${s.name}'s details updated and password reset.` : `${s.name}'s details updated.`);
      setEditingId('');
    } catch (err) {
      flash('Update failed: ' + (err instanceof Error ? err.message : 'network error'));
    }
  };

  const deleteStaff = async (id: string) => {
    if (!isUuid(id)) { setStaff(staff.filter((s) => s.id !== id)); return; }
    try {
      await authApi.deleteStaff(id);
      setStaff(staff.filter((s) => s.id !== id));
      flash('Staff member removed.');
    } catch (err) {
      flash('Delete failed: ' + (err instanceof Error ? err.message : 'network error'));
    }
  };

  const toggleStatus = async (id: string) => {
    const target = staff.find((s) => s.id === id);
    if (!target) return;
    const next = target.status !== 'Active';
    setStaff(staff.map((s) => s.id === id ? { ...s, status: next ? 'Active' : 'Inactive' } : s));
    if (isUuid(id)) {
      try {
        await authApi.updateStaff(id, { active: next });
        flash(`${target.name} ${next ? 'reactivated' : 'deactivated'}.`);
      } catch (err) {
        setStaff(staff);
        flash('Status update failed: ' + (err instanceof Error ? err.message : 'network error'));
      }
    }
  };

  const exportCsv = () => {
    const header = ['Name', 'Email', 'Phone', 'Role', 'Outlet', 'Status', 'Joined'];
    const data = visibleStaff.map((s) => [s.name, s.email, s.phone, s.role, s.outlet, s.status, s.joined]);
    const csv = [header, ...data].map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'staff-directory.csv'; a.click();
    URL.revokeObjectURL(url);
    flash('Staff directory exported.');
  };

  const tiles: { label: string; value: string; note: string }[] = [
    { label: 'Total outlets', value: String(stats?.outletsTotal ?? '—'), note: `${stats?.outletsOperating ?? 0} operating` },
    { label: 'Total staff', value: String(stats?.staffTotal ?? staff.length), note: `${staff.filter((s) => s.status === 'Active').length} active` },
    { label: 'Total customers', value: String(stats?.customersTotal ?? '—'), note: 'From customer order history' },
    { label: 'Total orders', value: String(stats?.totalOrders ?? '—'), note: 'All time, all outlets' },
    { label: 'Total sales', value: money(stats?.totalSales ?? 0), note: 'Excludes cancelled orders' },
    { label: 'Active deliveries', value: String(stats?.activeDeliveries ?? '—'), note: 'Assigned or out for delivery' },
    { label: 'Completed orders', value: String(stats?.completedOrders ?? '—'), note: 'Delivered and completed' },
    { label: 'Cancelled orders', value: String(stats?.cancelledOrders ?? '—'), note: 'Cancelled before completion' },
  ];

  return (
    <div className="page-content">
      <div className="page-actions">
        <div>
          <span className="eyebrow">SUPER ADMIN · PLATFORM</span>
          <h2>Platform dashboard</h2>
          <p>Platform-wide totals, staff control and recent activity.</p>
        </div>
        <button className="primary-btn" onClick={() => setShowAddStaff(true)}>
          <UserPlus size={16} /> Add Staff Member
        </button>
      </div>

      <div className="stat-grid compact-stats">
        {tiles.map((t) => (
          <div className="stat-card" key={t.label}><span>{t.label}</span><strong>{t.value}</strong><small>{t.note}</small></div>
        ))}
      </div>

      <section className="panel table-panel" style={{ marginTop: 20 }}>
        <div className="panel-heading">
          <div><h3><Activity size={16} style={{ verticalAlign: 'middle' }} /> Recent activities</h3><p>Latest order activity across all outlets.</p></div>
        </div>
        {activity.length === 0 && <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>No recent activity yet.</p>}
        {activity.map((a) => (
          <div className="campaign-history-row" key={String(a.event_id)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <b>{String(a.tracking_code || a.order_id)} → {String(a.status)}</b>
              <small>{a.created_at ? new Date(String(a.created_at)).toLocaleString('en-NG') : ''}</small>
            </div>
            <small>{String(a.channel || '')} · {String(a.outlet_name || '')} · by {String(a.actor_name || a.actor_role || 'system')}</small>
          </div>
        ))}
      </section>

      {showAddStaff && (
        <div className="panel" style={{ marginTop: '20px', padding: '20px' }}>
          <div className="panel-heading">
            <div><h3>Add New Staff Member</h3><p>Enter details, assign a role and outlet. An invite email is sent.</p></div>
          </div>
          <div className="settings-fields">
            <label><span>Full name</span><input value={newStaff.name} onChange={e => setNewStaff({ ...newStaff, name: e.target.value })} placeholder="e.g. Adebayo Samuel" /></label>
            <label><span>Email address</span><input value={newStaff.email} onChange={e => setNewStaff({ ...newStaff, email: e.target.value })} placeholder="e.g. adebayo@email.com" /></label>
            <label><span>Phone</span><input value={newStaff.phone} onChange={e => setNewStaff({ ...newStaff, phone: e.target.value })} placeholder="0800 000 0000" /></label>
            <label><span>Temporary password</span><input type="password" value={newStaff.password} onChange={e => setNewStaff({ ...newStaff, password: e.target.value })} placeholder="Min. 8 characters" /></label>
            <label><span>Role</span>
              <select value={newStaff.role} onChange={e => setNewStaff({ ...newStaff, role: e.target.value })}>
                <option>Boss</option><option>Chef</option><option>Dispatch</option><option>Super Admin</option>
              </select>
            </label>
            <label><span>Outlet</span>
              <select value={newStaff.outlet} onChange={e => setNewStaff({ ...newStaff, outlet: e.target.value })}>
                {outletNames.map((o) => <option key={o}>{o}</option>)}
              </select>
            </label>
          </div>
          <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
            <button className="primary-btn" onClick={() => void addStaff()}>Add Staff</button>
            <button className="outline-btn" onClick={() => setShowAddStaff(false)}>Cancel</button>
          </div>
        </div>
      )}

      <section className="panel table-panel" style={{ marginTop: 20 }}>
        <div className="panel-heading">
          <div>
            <h3><Users size={16} style={{ verticalAlign: 'middle' }} /> Staff Directory</h3>
            <p>Create accounts, assign roles and outlets, edit details, reset passwords, disable or reactivate accounts.</p>
          </div>
          <button className="outline-btn" onClick={exportCsv}><Download size={15} /> Export directory</button>
        </div>
        <div className="searchbox menu-search">
          <span>🔍</span>
          <input placeholder="Search staff by name, role, outlet or email..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="customer-list">
          {visibleStaff.map((s) => (
            <div key={s.id}>
              <div className="customer-row">
                <div className="customer-avatar">{s.name.charAt(0)}</div>
                <div className="customer-name">
                  <b>{s.name}</b>
                  <small>{s.email} · {s.phone || 'no phone'}</small>
                </div>
                <span>{s.role}</span>
                <span>{s.outlet || 'All outlets'}</span>
                <span className={`loyalty-tag ${s.status === 'Active' ? 'positive' : ''}`}>{s.status}</span>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button className="dots-btn" onClick={() => void toggleStatus(s.id)} title={s.status === 'Active' ? 'Disable account' : 'Reactivate account'}>
                    {s.status === 'Active' ? '⏸' : '▶'}
                  </button>
                  <button className="dots-btn" onClick={() => startEdit(s)} title="Edit / reset password"><Pencil size={16} /></button>
                  <button className="dots-btn" onClick={() => void deleteStaff(s.id)} title="Delete staff"><Trash2 size={18} /></button>
                </div>
              </div>
              {editingId === s.id && (
                <div className="panel" style={{ margin: '0 18px 14px', padding: 16 }}>
                  <div className="settings-fields">
                    <label><span>Full name</span><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
                    <label><span>Email</span><input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
                    <label><span>Phone</span><input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
                    <label><span>Role</span>
                      <select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                        <option>Boss</option><option>Chef</option><option>Dispatch</option><option>Super Admin</option><option>Customer</option>
                      </select>
                    </label>
                    <label><span>Outlet</span>
                      <select value={edit.outlet} onChange={(e) => setEdit({ ...edit, outlet: e.target.value })}>
                        <option value="">All outlets</option>
                        {outletNames.map((o) => <option key={o}>{o}</option>)}
                      </select>
                    </label>
                    <label><span><KeyRound size={12} /> Reset password (blank = keep)</span><input type="password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} placeholder="Min. 8 characters" /></label>
                  </div>
                  <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                    <button className="primary-btn" onClick={() => void saveEdit(s)}><Save size={14} /> Save changes</button>
                    <button className="outline-btn" onClick={() => setEditingId('')}><X size={14} /> Cancel</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {visibleStaff.length === 0 && <p style={{ padding: 18 }}>No staff members found. Add your first staff account above.</p>}
        </div>
        <p style={{ padding: '0 18px 16px', color: '#9aaa9f', display: 'flex', gap: 8, alignItems: 'center' }}>
          <Shield size={14} /> Business-wide settings (delivery fee, promos, contact info) live in Settings; platform activity is in Audit logs.
          <Store size={14} /> {stats?.outletsOperating ?? outletNames.length} outlets operating.
        </p>
      </section>
    </div>
  );
}
