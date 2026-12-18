import { useEffect, useMemo, useState } from 'react';
import { Download, SlidersHorizontal, Filter } from 'lucide-react';
import { settingsApi, ordersApi, outletsApi, mapApiOrder, padDateRange } from '../../lib/api';
import { generateSalesSummaryPdf, generateSalesBookPdf } from '../../lib/salesBookPdf';
import { OutletSelect } from '../../admin/components/OutletSelect';
import { DateRangePicker } from '../../admin/components/DateRangePicker';
import type { DateRange } from '../../admin/components/DateRangePicker';

type ReportsProps = { flash: (msg: string) => void };
const money = (n: unknown) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

type Preset = { label: string; range: () => { from: string; to: string } };
const PRESETS: Preset[] = [
  { label: 'Today', range: () => { const t = new Date(); return { from: iso(t), to: iso(t) }; } },
  { label: 'Last 7 days', range: () => ({ from: iso(new Date(Date.now() - 6 * 86400000)), to: iso(new Date()) }) },
  { label: 'Last 30 days', range: () => ({ from: iso(new Date(Date.now() - 29 * 86400000)), to: iso(new Date()) }) },
  { label: 'This month', range: () => { const t = new Date(); return { from: iso(new Date(t.getFullYear(), t.getMonth(), 1)), to: iso(t) }; } },
  { label: 'Last 12 months', range: () => ({ from: iso(new Date(Date.now() - 364 * 86400000)), to: iso(new Date()) }) },
];

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v) || 0;

export function ReportsPage({ flash }: ReportsProps) {
  const [presetIdx, setPresetIdx] = useState(2);
  const [selectedOutlet, setSelectedOutlet] = useState('All outlets');
  const [outletNames, setOutletNames] = useState<string[]>([]);
  const [outletLoadError, setOutletLoadError] = useState('');
  const [customRange, setCustomRange] = useState<DateRange | null>(null);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [orders, setOrders] = useState<ReturnType<typeof mapApiOrder>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    outletsApi.list()
      .then((res) => {
        if (!cancelled) setOutletNames(res.filter((o) => !o.archived_at).map((o) => o.name).filter(Boolean));
        if (!cancelled) setOutletLoadError('');
      })
      .catch((err) => {
        if (!cancelled) setOutletLoadError(err instanceof Error ? err.message : 'Could not load outlets.');
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setData(null);
    setOrders([]);
    
    // Determine date range: custom range overrides preset
    const { from, to } = customRange || PRESETS[presetIdx].range();

    // Fetch report data and orders in parallel
    const reportPromise = settingsApi.reports({
      from,
      to,
      outlet: selectedOutlet === 'All outlets' ? undefined : selectedOutlet,
    });

    const wide = padDateRange(from, to);
    const ordersPromise = ordersApi.list({
      from: wide.from,
      to: wide.to,
      outlet: selectedOutlet === 'All outlets' ? undefined : selectedOutlet,
    });

    Promise.allSettled([reportPromise, ordersPromise])
      .then(([reportResult, ordersResult]) => {
        if (cancelled) return;
        if (reportResult.status === 'fulfilled') {
          setData(reportResult.value);
        } else {
          setError(reportResult.reason instanceof Error
            ? `Could not load reports: ${reportResult.reason.message}`
            : 'Could not load reports from the server.');
        }
        if (ordersResult.status === 'fulfilled') {
          setOrders(ordersResult.value.map(mapApiOrder));
        } else {
          setOrders([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [presetIdx, selectedOutlet, customRange]);

  // Helper to get the active range for PDF exports
  const getActiveRange = useMemo(() => {
    return customRange || PRESETS[presetIdx].range();
  }, [presetIdx, customRange]);

  const metrics = (data?.metrics || {}) as Row;
  const byOutlet = ((data?.byOutlet || []) as Row[]);
  const trend = ((data?.trend || []) as Row[]);
  const trendWeekly = ((data?.trendWeekly || []) as Row[]);
  const trendMonthly = ((data?.trendMonthly || []) as Row[]);
  const paymentSummary = (data?.paymentSummary || {}) as Row;
  const payByStatus = ((paymentSummary.byStatus || []) as Row[]);
  const payByMethod = ((paymentSummary.byMethod || []) as Row[]);
  const bestSelling = ((data?.bestSelling || []) as Row[]);
  const customerStats = (data?.customerStats || {}) as Row;
  const range = (data?.range || {}) as Row;

  const cards = useMemo(() => [
    { label: 'Total sales', value: money(metrics.totalSales), note: 'Excludes cancelled orders' },
    { label: 'Total orders', value: String(num(metrics.totalOrders)), note: 'Including cancelled' },
    { label: 'Average order value', value: money(metrics.averageOrderValue), note: 'Per active order' },
    { label: 'Completed orders', value: String(num(metrics.completedOrders)), note: 'Delivered & completed' },
    { label: 'Cancelled orders', value: String(num(metrics.cancelledOrders)), note: 'Cancelled before completion' },
    { label: 'Paid revenue', value: money(paymentSummary.paidRevenue), note: 'Paid + refunded orders' },
    { label: 'Customers in period', value: String(num(customerStats.customers)), note: `${num(customerStats.repeat_customers)} repeat` },
    { label: 'VIP customers', value: String(num(customerStats.vip_customers)), note: '10+ orders (all time basis in range builder)' },
  ], [metrics, paymentSummary, customerStats]);

  const exportSalesSummaryPdf = () => {
    if (!data || orders.length === 0) return;
    try {
      const { from, to } = getActiveRange;
      const range = (from && to) ? { from, to } : null;
      generateSalesSummaryPdf(orders, selectedOutlet, range).save(
        `neches-kitchen-sales-summary-${from || 'all'}-to-${to || 'all'}.pdf`
      );
      flash('Sales summary PDF downloaded.');
    } catch (err) {
      console.error('PDF generation failed:', err);
      flash('Failed to generate sales summary PDF.');
    }
  };

  const exportSalesBookPdf = () => {
    if (!data || orders.length === 0) return;
    try {
      const { from, to } = getActiveRange;
      const range = (from && to) ? { from, to } : null;
      generateSalesBookPdf(orders, selectedOutlet, range).save(
        `neches-kitchen-sales-book-${from || 'all'}-to-${to || 'all'}.pdf`
      );
      flash('Sales book PDF downloaded.');
    } catch (err) {
      console.error('PDF generation failed:', err);
      flash('Failed to generate sales book PDF.');
    }
  };

  const trendTable = (title: string, rows: Row[], keyName: string) => (
    <div className="table-wrap">
      <table>
        <thead><tr><th>{title.toUpperCase()}</th><th>ORDERS</th><th>REVENUE</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[keyName])}><td><b>{String(r[keyName])}</b></td><td>{num(r.orders)}</td><td><b>{money(r.revenue)}</b></td></tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>No sales in this period.</p>}
    </div>
  );

  return (
    <div className="page-content">
      <div className="page-actions">
        <div>
          <span className="eyebrow">REPORTS · ANALYTICS</span>
          <h2>Business reports</h2>
          <p>Daily, weekly and monthly sales, outlet comparison, payments, best-sellers and customer statistics.</p>
        </div>
      </div>

      {outletLoadError && <p className="form-notice">Could not load outlet filters: {outletLoadError}</p>}
      <section className="boss-filter-row" aria-label="Business report filters">
        <div className="boss-filter-heading">
          <span><Filter size={17} /></span>
          <div><b>Filter report</b><small>Choose an outlet and reporting period</small></div>
        </div>
        <div className="boss-filter-controls">
          <OutletSelect value={selectedOutlet} onChange={setSelectedOutlet} outlets={outletNames} />
          <DateRangePicker value={customRange} onApply={setCustomRange} placeholder="Select date range" />
        </div>
        <div className="boss-filter-quick">
          <span>QUICK RANGE</span>
          <div className="boss-preset-row">
            {PRESETS.map((p, i) => (
              <button key={p.label} type="button" className={presetIdx === i && !customRange ? 'active' : ''} onClick={() => { setPresetIdx(i); setCustomRange(null); }}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {loading && <p style={{ color: '#9aaa9f' }}>Loading report…</p>}
      {error && <p className="form-notice">{error}</p>}

      {data && <>
        <div className="stat-grid compact-stats">
          {cards.map((c) => <div className="stat-card" key={c.label}><span>{c.label}</span><strong>{c.value}</strong><small>{c.note}</small></div>)}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20, marginTop: 20 }}>
          <section className="panel table-panel">
            <div className="panel-heading"><div><h3>Daily sales</h3></div></div>
            {trendTable('Date', trend, 'date')}
          </section>
          <section className="panel table-panel">
            <div className="panel-heading"><div><h3>Weekly sales</h3><p>Weeks starting Monday</p></div></div>
            {trendTable('Week of', trendWeekly, 'period')}
          </section>
          <section className="panel table-panel">
            <div className="panel-heading"><div><h3>Monthly sales</h3></div></div>
            {trendTable('Month', trendMonthly, 'period')}
          </section>
          <section className="panel table-panel">
            <div className="panel-heading"><div><h3>Outlet comparison</h3></div></div>
            <div className="table-wrap"><table>
              <thead><tr><th>OUTLET</th><th>ORDERS</th><th>REVENUE</th><th>COMPLETED</th><th>CANCELLED</th></tr></thead>
              <tbody>{byOutlet.map((o) => (<tr key={String(o.outlet_name)}><td><b>{String(o.outlet_name)}</b></td><td>{num(o.orders)}</td><td><b>{money(o.revenue)}</b></td><td>{num(o.completed_orders)}</td><td>{num(o.cancelled_orders)}</td></tr>))}</tbody>
            </table></div>
            {byOutlet.length === 0 && <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>No outlet sales in this period.</p>}
          </section>
          <section className="panel table-panel">
            <div className="panel-heading"><div><h3>Payment summaries</h3></div></div>
            <p style={{ padding: '0 20px', color: '#9aaa9f' }}>By payment status</p>
            <div className="table-wrap"><table>
              <thead><tr><th>STATUS</th><th>ORDERS</th><th>AMOUNT</th></tr></thead>
              <tbody>{payByStatus.map((p) => (<tr key={String(p.status)}><td><b>{String(p.status)}</b></td><td>{num(p.orders)}</td><td><b>{money(p.amount)}</b></td></tr>))}</tbody>
            </table></div>
            <p style={{ padding: '0 20px', color: '#9aaa9f' }}>Paid orders by method</p>
            <div className="table-wrap"><table>
              <thead><tr><th>METHOD</th><th>ORDERS</th><th>AMOUNT</th></tr></thead>
              <tbody>{payByMethod.map((p) => (<tr key={String(p.method)}><td><b>{String(p.method)}</b></td><td>{num(p.orders)}</td><td><b>{money(p.amount)}</b></td></tr>))}</tbody>
            </table></div>
            {payByStatus.length === 0 && <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>No payment data in this period.</p>}
          </section>
          <section className="panel table-panel">
            <div className="panel-heading"><div><h3>Best-selling products</h3><p>By quantity sold in period</p></div></div>
            <div className="table-wrap"><table>
              <thead><tr><th>PRODUCT</th><th>QTY</th><th>REVENUE</th></tr></thead>
              <tbody>{bestSelling.map((p) => (<tr key={String(p.name)}><td><b>{String(p.name)}</b></td><td>{num(p.qty)}</td><td><b>{money(p.revenue)}</b></td></tr>))}</tbody>
            </table></div>
            {bestSelling.length === 0 && <p style={{ padding: '0 20px 18px', color: '#9aaa9f' }}>No product sales in this period.</p>}
          </section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {data && (
            <>
              <button
                type="button"
                className="export-pdf-card"
                onClick={exportSalesSummaryPdf}
                disabled={orders.length === 0}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 12,
                  padding: '18px 24px',
                  background: 'linear-gradient(90deg, #126344 0%, #1a7a52 100%)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 10,
                  cursor: orders.length === 0 ? 'not-allowed' : 'pointer',
                  opacity: orders.length === 0 ? 0.6 : 1,
                  transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                  boxShadow: '0 4px 14px rgba(18, 99, 68, 0.25)',
                  fontSize: 15,
                  fontWeight: 600,
                  textAlign: 'center',
                }}
                onMouseEnter={(e) => { if (orders.length > 0) { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(18, 99, 68, 0.35)'; } }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 4px 14px rgba(18, 99, 68, 0.25)'; }}
              >
                <Download size={20} />
                <span>Download Sales Summary PDF</span>
                <span style={{ opacity: 0.8, fontSize: 13, fontWeight: 400 }}>
                  ({orders.length} orders in selected period)
                </span>
              </button>

              <button
                type="button"
                className="export-pdf-card"
                onClick={exportSalesBookPdf}
                disabled={orders.length === 0}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 12,
                  padding: '18px 24px',
                  background: 'linear-gradient(90deg, #0f4d35 0%, #126344 100%)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 10,
                  cursor: orders.length === 0 ? 'not-allowed' : 'pointer',
                  opacity: orders.length === 0 ? 0.6 : 1,
                  transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                  boxShadow: '0 4px 14px rgba(15, 77, 53, 0.25)',
                  fontSize: 15,
                  fontWeight: 600,
                  textAlign: 'center',
                }}
                onMouseEnter={(e) => { if (orders.length > 0) { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(15, 77, 53, 0.35)'; } }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 4px 14px rgba(15, 77, 53, 0.25)'; }}
              >
                <Download size={20} />
                <span>Download Sales Book PDF</span>
                <span style={{ opacity: 0.8, fontSize: 13, fontWeight: 400 }}>
                  (Detailed orders · {orders.length} records)
                </span>
              </button>
            </>
          )}
        </div>

      </>}
    </div>
  );
}
