import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, SlidersHorizontal } from 'lucide-react';
import { mapApiOrder, ordersApi, outletsApi, padDateRange } from '../../../../lib/api';
import { generateSalesSummaryPdf } from '../../../../lib/salesBookPdf';
import type { Order } from '../../../../types/admin';
import { OutletSelect } from '../../../../admin/components/OutletSelect';
import { DateRangePicker } from '../../../../admin/components/DateRangePicker';
import type { DateRange } from '../../../../admin/components/DateRangePicker';
import { OrdersTable } from '../../../../admin/pages/OrdersTable';

type BossPortalProps = { flash: (msg: string) => void };

const money = (n: number) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const displayMoney = (value: number, available: boolean) => available ? money(value) : '—';
const dayOffset = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return isoDay(d);
};
const lastDays = (days: number): DateRange => ({ from: dayOffset(-(days - 1)), to: dayOffset(0) });
const thisMonth = (): DateRange => {
  const now = new Date();
  return { from: isoDay(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDay(now) };
};

type OutletPerf = { outlet_name: string; orders: number; revenue: number; avg_order: number; completed_orders: number; cancelled_orders: number };
type TrendRow = { date: string; orders: number; revenue: number };
type CustomerStats = { customers: number; repeat_customers: number; vip_customers: number };
type Report = {
  metrics: { totalSales: number; totalOrders: number; averageOrderValue: number; completedOrders: number; cancelledOrders: number };
  byOutlet: OutletPerf[];
  trend: TrendRow[];
  customerStats: CustomerStats;
  recentOrders: Order[];
};

const COMPLETED = new Set(['Delivered', 'Completed']);
const LIVE_REFRESH_MS = 15000;

// Every card, chart and table on this page is built from the orders that match
// the selected outlet and date range, so they always agree with the Orders page.
function buildReport(all: Order[], range: DateRange, outlet: string): Report {
  const orders = all.filter((o) => {
    if (range && o.date && (o.date < range.from || o.date > range.to)) return false;
    if (outlet !== 'All outlets' && o.outlet !== outlet) return false;
    return true;
  });
  const active = orders.filter((o) => o.status !== 'Cancelled');
  const totalSales = active.reduce((sum, o) => sum + (Number(o.total) || 0), 0);

  const outletMap = new Map<string, OutletPerf>();
  const trendMap = new Map<string, TrendRow>();
  const customerOrders = new Map<string, number>();
  for (const o of orders) {
    const cancelled = o.status === 'Cancelled';
    const value = cancelled ? 0 : Number(o.total) || 0;

    const name = o.outlet || 'Unassigned';
    const row = outletMap.get(name) || { outlet_name: name, orders: 0, revenue: 0, avg_order: 0, completed_orders: 0, cancelled_orders: 0 };
    row.orders += 1;
    row.revenue += value;
    if (COMPLETED.has(o.status)) row.completed_orders += 1;
    if (cancelled) row.cancelled_orders += 1;
    outletMap.set(name, row);

    const day = o.date || '';
    if (day) {
      const t = trendMap.get(day) || { date: day, orders: 0, revenue: 0 };
      t.orders += 1;
      t.revenue += value;
      trendMap.set(day, t);
    }

    const key = (o.phone || o.email || o.customer || '').trim().toLowerCase();
    if (key) customerOrders.set(key, (customerOrders.get(key) || 0) + 1);
  }
  const byOutlet = Array.from(outletMap.values())
    .map((r) => {
      const activeCount = r.orders - r.cancelled_orders;
      return { ...r, avg_order: activeCount ? r.revenue / activeCount : 0 };
    })
    .sort((a, b) => b.revenue - a.revenue);
  const counts = Array.from(customerOrders.values());

  return {
    metrics: {
      totalSales,
      totalOrders: orders.length,
      averageOrderValue: active.length ? totalSales / active.length : 0,
      completedOrders: orders.filter((o) => COMPLETED.has(o.status)).length,
      cancelledOrders: orders.length - active.length,
    },
    byOutlet,
    trend: Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    customerStats: {
      customers: counts.length,
      repeat_customers: counts.filter((n) => n > 1).length,
      vip_customers: counts.filter((n) => n >= 10).length,
    },
    recentOrders: [...orders]
      .sort((a, b) => `${b.date || ''} ${b.time}`.localeCompare(`${a.date || ''} ${a.time}`))
      .slice(0, 10),
  };
}

export function BossPortal({ flash }: BossPortalProps) {
  const [selectedOutlet, setSelectedOutlet] = useState('All outlets');
  const [outletNames, setOutletNames] = useState<string[]>([]);
  const [outletLoadError, setOutletLoadError] = useState('');
  const [range, setRange] = useState<DateRange>(() => lastDays(7));
  const [fetched, setFetched] = useState<Order[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);

  useEffect(() => {
    let cancelled = false;
    outletsApi.list()
      .then((res) => {
        if (cancelled) return;
        setOutletNames(res.filter((o) => !o.archived_at).map((o) => o.name).filter(Boolean));
        setOutletLoadError('');
      })
      .catch((err) => {
        if (!cancelled) setOutletLoadError(err instanceof Error ? err.message : 'Could not load outlets.');
      });
    return () => { cancelled = true; };
  }, []);

  // Fetch live orders for the chosen outlet + date range. Runs again whenever a
  // filter changes, and quietly refreshes in the background while the tab is open.
  const load = useCallback(async (isCancelled: () => boolean, silent: boolean) => {
    if (!silent) {
      setLoading(true);
      setFetched(null);
      setLoadError('');
    }
    try {
      const wide = padDateRange(range?.from, range?.to);
      const rows = await ordersApi.list({
        from: wide.from,
        to: wide.to,
        outlet: selectedOutlet === 'All outlets' ? undefined : selectedOutlet,
      });
      if (isCancelled()) return;
      setFetched(rows.map(mapApiOrder));
      setRefreshedAt(new Date());
      setLoadError('');
    } catch (err) {
      if (isCancelled()) return;
      if (!silent) setFetched(null);
      setLoadError(`Live analytics are unavailable right now: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      if (!isCancelled() && !silent) setLoading(false);
    }
  }, [range, selectedOutlet]);

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    void load(isCancelled, false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(isCancelled, true);
    }, LIVE_REFRESH_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [load]);

  const report = useMemo(() => (fetched ? buildReport(fetched, range, selectedOutlet) : null), [fetched, range, selectedOutlet]);

  const metrics = report?.metrics;
  const totalSales = metrics?.totalSales ?? 0;
  const totalOrders = metrics?.totalOrders ?? 0;
  const avgOrder = metrics?.averageOrderValue ?? 0;
  const completed = metrics?.completedOrders ?? 0;
  const cancelledOrders = metrics?.cancelledOrders ?? 0;
  const outlets = report?.byOutlet || [];
  const maxOutletRevenue = Math.max(1, ...outlets.map((o) => o.revenue));
  const trend = (report?.trend || []).slice(-31);
  const maxTrendRevenue = Math.max(1, ...trend.map((t) => t.revenue));
  const customerStats = report?.customerStats;
  const recentOrders = report?.recentOrders || [];

  const presets: { label: string; range: DateRange }[] = [
    { label: 'Today', range: lastDays(1) },
    { label: 'Yesterday', range: { from: dayOffset(-1), to: dayOffset(-1) } },
    { label: 'Last 7 days', range: lastDays(7) },
    { label: 'Last 30 days', range: lastDays(30) },
    { label: 'This month', range: thisMonth() },
  ];
  const activePreset = presets.find((p) => p.range?.from === range?.from && p.range?.to === range?.to)?.label;

  const downloadSalesSummary = () => {
    if (!report) return;
    try {
      generateSalesSummaryPdf(fetched || [], selectedOutlet, range).save(
        `neches-kitchen-sales-summary-${range?.from || 'all'}-to-${range?.to || 'all'}.pdf`
      );
      flash('Sales summary PDF downloaded for the selected filters.');
    } catch (err) {
      console.error('PDF generation failed:', err);
      flash('Failed to generate sales summary PDF.');
    }
  };

  return (
    <div className="page-content">
      <div className="page-actions">
        <div>
          <span className="eyebrow">BOSS · BUSINESS MANAGEMENT</span>
          <h2>Business Overview</h2>
          <p>Live performance from your orders, by outlet and date range{refreshedAt ? ` · updated ${refreshedAt.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' })}` : ''}.</p>
        </div>
        <button className="primary-btn" onClick={downloadSalesSummary} disabled={!report || loading}>
          <Download size={15} /> Download Sales Summary
        </button>
      </div>

      {outletLoadError && <p className="form-notice">Could not load outlet filters: {outletLoadError}</p>}
      <section className="boss-filter-row" aria-label="Business report filters">
        <div className="boss-filter-heading">
          <span><SlidersHorizontal size={17} /></span>
          <div><b>Filter report</b><small>Choose an outlet and reporting period</small></div>
        </div>
        <div className="boss-filter-controls">
          <OutletSelect value={selectedOutlet} onChange={setSelectedOutlet} outlets={outletNames} />
          <DateRangePicker value={range} onApply={setRange} placeholder="Select date range" />
        </div>
        <div className="boss-filter-quick">
          <span>QUICK RANGE</span>
          <div className="boss-preset-row">
          {presets.map((p) => (
            <button key={p.label} type="button" className={activePreset === p.label ? 'active' : ''} onClick={() => setRange(p.range)}>
              {p.label}
            </button>
          ))}
          </div>
        </div>
      </section>
      {loadError && <p className="form-notice">{loadError}</p>}
      {loading && <p style={{ color: '#9aaa9f' }}>Loading live figures…</p>}
      <div className="stat-grid">
        <div className="stat-card"><span>Total sales</span><strong>{displayMoney(totalSales, Boolean(report))}</strong><small>Non-cancelled orders in range</small></div>
        <div className="stat-card"><span>Total orders</span><strong>{report ? totalOrders.toLocaleString('en-NG') : '—'}</strong><small>All statuses in range</small></div>
        <div className="stat-card"><span>Average order value</span><strong>{displayMoney(avgOrder, Boolean(report))}</strong><small>Per non-cancelled order</small></div>
        <div className="stat-card"><span>Completed orders</span><strong>{report ? completed.toLocaleString('en-NG') : '—'}</strong><small>Delivered and completed</small></div>
      </div>

      <div className="stat-grid compact-stats" style={{ marginTop: 16 }}>
        <div className="stat-card"><span>Cancelled orders</span><strong>{report ? cancelledOrders.toLocaleString('en-NG') : '—'}</strong><small>Cancelled in range</small></div>
        <div className="stat-card"><span>Customers in period</span><strong>{report ? customerStats?.customers ?? 0 : '—'}</strong><small>Distinct ordering customers</small></div>
        <div className="stat-card"><span>Repeat customers</span><strong>{report ? customerStats?.repeat_customers ?? 0 : '—'}</strong><small>More than one order in range</small></div>
        <div className="stat-card"><span>VIP (10+ orders)</span><strong>{report ? customerStats?.vip_customers ?? 0 : '—'}</strong><small>In this period</small></div>
      </div>

      <section className="panel" style={{ marginTop: 20 }}>
        <div className="panel-heading">
          <div><h3>Sales trend</h3><p>Daily sales for the selected outlet and date range.</p></div>
        </div>
        {trend.length ? (
          <div className="boss-trend">
            {trend.map((t) => {
              const revenue = t.revenue;
              return (
                <div className="boss-trend__col" key={t.date}>
                  <b>{money(revenue)}</b>
                  <div className="boss-trend__bar" style={{ height: `${Math.max(3, Math.round((revenue / maxTrendRevenue) * 120))}px` }} />
                  <small>{t.date.slice(5)}</small>
                </div>
              );
            })}
          </div>
        ) : <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>{report ? 'No sales recorded for these filters yet.' : 'Sales trend is unavailable until analytics load.'}</p>}
      </section>

      <section className="panel table-panel" style={{ marginTop: 20 }}>
        <div className="panel-heading">
          <div>
            <h3>Outlet Performance</h3>
            <p>Sales and order comparison by location for the selected range.</p>
          </div>
          <button className="outline-btn" onClick={downloadSalesSummary}>
            <Download size={15} /> Download Sales Summary
          </button>
        </div>
        <div className="report-bars">
          {outlets.map((o) => (
            <div key={o.outlet_name} className="report-row">
              <div className="report-info">
                <div>
                  <b>{o.outlet_name}</b>
                  <small>{o.completed_orders} completed · {o.cancelled_orders} cancelled</small>
                </div>
                <div className="mini-bar">
                  <i style={{ width: `${Math.round(((o.revenue) / maxOutletRevenue) * 100)}%` }} />
                </div>
              </div>
              <div className="report-metrics">
                <div><small>Orders</small><strong>{o.orders}</strong></div>
                <div><small>Sales</small><strong>{money(o.revenue)}</strong></div>
                <div><small>Avg order</small><strong>{money(o.avg_order)}</strong></div>
              </div>
            </div>
          ))}
          {outlets.length === 0 && <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>{report ? 'No outlet sales for these filters yet.' : 'Outlet performance is unavailable until analytics load.'}</p>}
        </div>
      </section>

      <section className="panel table-panel" style={{ marginTop: 20 }}>
        <div className="panel-heading">
          <div><h3>Recent orders</h3><p>Latest orders in the selected outlet and date range.</p></div>
        </div>
        <OrdersTable orders={recentOrders} readOnly />
      </section>
    </div>
  );
}
