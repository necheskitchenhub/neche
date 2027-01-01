import { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Clock3, Printer, Activity, ChefHat, PackageCheck, ClipboardList, X } from 'lucide-react';
import type { Order } from '../../../../types/admin';
import { ordersApi } from '../../../../lib/api';
import { QrScannerModal } from '../../../../shared/QrScannerModal';
import { useAuth } from '../../../../lib/AuthContext';
import { announceOrderCycle } from '../../../../lib/alarm';

const money = (n: number) => '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');
const statusClass = (s?: string) => String(s || 'new').toLowerCase().replace(/ /g, '-');
const ETA_PRESETS = [15, 20, 30, 45, 60];

// Module-level (not localStorage): survives in-app remounts but resets on a full
// page reload/refresh/login so incoming orders re-announce after the chef returns.
const notifiedNewOrdersThisSession = new Set<string>();

function formatEtaBadge(estimatedReadyAt?: string | null, nowMs = Date.now()) {
  if (!estimatedReadyAt) return '';
  const target = new Date(estimatedReadyAt);
  if (Number.isNaN(target.getTime())) return '';
  const minsLeft = Math.ceil((target.getTime() - nowMs) / 60000);
  const clock = target.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' });
  return minsLeft > 0 ? `Ready ~${clock} (${minsLeft} min left)` : `Ready ~${clock} (finishing up)`;
}

type ActivityRow = Record<string, unknown>;
type EtaModalState = { mode: 'accept' | 'update'; order: Order };

export function ChefPortal({
  flash,
  orders = [],
  changeStatus = () => {},
  updateOrderEta,
  onOrderConfirmed,
}: {
  flash: (msg: string) => void;
  orders?: Order[];
  changeStatus?: (id: string, status: string, prepMinutes?: number) => void;
  updateOrderEta?: (id: string, body: { prep_minutes?: number; add_minutes?: number }) => Promise<void>;
  onOrderConfirmed?: (id: string, status: string) => void;
}) {
  const active = orders.filter((o) => ['New', 'Preparing'].includes(o.status));
  const recent = orders.slice(0, 8);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [scanOrder, setScanOrder] = useState<Order | null>(null);
  const [scanError, setScanError] = useState('');
  const [etaModal, setEtaModal] = useState<EtaModalState | null>(null);
  const [selectedMinutes, setSelectedMinutes] = useState<number>(20);
  const [customMinutes, setCustomMinutes] = useState<string>('');
  const [etaSaving, setEtaSaving] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cycleTimerRef = useRef<number | null>(null);
  const { user } = useAuth();

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // ETA-passed alarm: rings repeatedly until the chef sends the order to dispatch.
  useEffect(() => {
    const chefId = user?.id;
    const cycleDueOrders = () =>
      orders
        .filter((o) => o.status === 'Preparing' && o.estimated_ready_at && o.accepted_by === chefId)
        .filter((o) => new Date(o.estimated_ready_at!).getTime() <= Date.now())
        .map((o) => o.tracking_code || o.id)
        .filter(Boolean);

    if (cycleTimerRef.current) {
      window.clearInterval(cycleTimerRef.current);
      cycleTimerRef.current = null;
    }

    const runCycle = async () => {
      const codes = cycleDueOrders();
      if (codes.length > 0) {
        await announceOrderCycle(codes);
      }
    };
    runCycle();
    cycleTimerRef.current = window.setInterval(runCycle, 5000);

    return () => {
      if (cycleTimerRef.current) {
        window.clearInterval(cycleTimerRef.current);
        cycleTimerRef.current = null;
      }
    };
  }, [orders, nowMs, user?.id]);

  // New-order alarm: poll for orders that just came in and ring once per new order.
  useEffect(() => {
    const chefId = user?.id;
    if (!chefId) return;

    let cancelled = false;
    let timer: number | null = null;

    const poll = async () => {
      try {
        const rows = await ordersApi.notifications();
        const newOrders = rows.filter((o) => o.status === 'New');
        const due: string[] = [];
        for (const o of newOrders) {
          const key = o.id || o.tracking_code || '';
          if (!key || notifiedNewOrdersThisSession.has(key)) continue;
          notifiedNewOrdersThisSession.add(key);
          due.push(o.tracking_code || o.id);
        }
        if (due.length > 0) {
          await announceOrderCycle(due, 'incoming');
        }
      } catch {
        /* poll failures are silent — the kitchen UI still works offline */
      }
    };

    poll();
    timer = window.setInterval(poll, 5000);

    return () => { cancelled = true; if (timer) window.clearInterval(timer); };
  }, [user?.id]);

  useEffect(() => {
    if (!etaModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !etaSaving) setEtaModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [etaModal, etaSaving]);

  const openAcceptModal = (order: Order) => {
    setSelectedMinutes(20);
    setCustomMinutes('');
    setEtaModal({ mode: 'accept', order });
  };

  const openUpdateEtaModal = (order: Order) => {
    setSelectedMinutes(order.prep_minutes && order.prep_minutes >= 1 ? order.prep_minutes : 20);
    setCustomMinutes('');
    setEtaModal({ mode: 'update', order });
  };

  const resolvedMinutes = () => {
    const raw = customMinutes.trim() ? Number(customMinutes) : selectedMinutes;
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 1 || raw > 240) return null;
    return raw;
  };

  const submitEtaModal = async () => {
    if (!etaModal) return;
    const mins = resolvedMinutes();
    if (!mins) {
      flash('Enter a whole number of minutes between 1 and 240.');
      return;
    }
    if (etaModal.mode === 'accept') {
      changeStatus(etaModal.order.id, 'Preparing', mins);
      setEtaModal(null);
      return;
    }
    if (!updateOrderEta) return;
    setEtaSaving(true);
    try {
      await updateOrderEta(etaModal.order.id, { prep_minutes: mins });
      flash(`Updated ready time for ${etaModal.order.tracking_code || etaModal.order.id} to ${mins} min.`);
      setEtaModal(null);
    } catch (err) {
      flash('Could not update time: ' + (err instanceof Error ? err.message : 'network error'));
    } finally {
      setEtaSaving(false);
    }
  };

  const quickExtendEta = async (addMinutes: number) => {
    if (!etaModal || etaModal.mode !== 'update' || !updateOrderEta) return;
    setEtaSaving(true);
    try {
      await updateOrderEta(etaModal.order.id, { add_minutes: addMinutes });
      flash(`Added +${addMinutes} min to ${etaModal.order.tracking_code || etaModal.order.id}.`);
      setEtaModal(null);
    } catch (err) {
      flash('Could not extend time: ' + (err instanceof Error ? err.message : 'network error'));
    } finally {
      setEtaSaving(false);
    }
  };

  const confirmPickup = useCallback(async (payload: string) => {
    if (!scanOrder) return;
    try {
      const result = await ordersApi.confirmQr(scanOrder.id, payload);
      if (!result.confirmed) throw new Error('The pickup QR code could not be validated.');
      onOrderConfirmed?.(result.order.id, result.order.status);
      flash(`Pickup confirmed for ${scanOrder.tracking_code || scanOrder.id}.`);
      setScanError('');
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Pickup could not be confirmed.');
    }
  }, [flash, onOrderConfirmed, scanOrder]);

  useEffect(() => {
    let cancelled = false;
    ordersApi.activity(12)
      .then((rows) => { if (!cancelled) setActivity(rows); })
      .catch(() => { /* activity panel stays empty offline */ });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="page-content chef-dashboard">
      <div className="chef-page-heading">
        <div>
          <span className="chef-kicker">CHEF · KITCHEN OPERATIONS</span>
          <h2>Kitchen overview</h2>
          <p>Accept orders, set preparation time and hand off ready meals.</p>
        </div>
        <button className="chef-secondary-action" onClick={() => window.print()}><Printer size={15} /> Print tickets</button>
      </div>

      <div className="chef-summary-grid">
        <div className="chef-summary-card chef-summary-new"><ClipboardList size={19} /><span>New orders</span><strong>{orders.filter(o => o.status === 'New').length}</strong><small>Awaiting acceptance</small></div>
        <div className="chef-summary-card chef-summary-preparing"><ChefHat size={19} /><span>Preparing</span><strong>{orders.filter(o => o.status === 'Preparing').length}</strong><small>Currently in the kitchen</small></div>
        <div className="chef-summary-card chef-summary-ready"><Flame size={19} /><span>Ready for dispatch</span><strong>{orders.filter(o => o.status === 'Ready' && o.fulfilment === 'Delivery').length}</strong><small>Waiting for a rider</small></div>
        <div className="chef-summary-card chef-summary-pickup"><PackageCheck size={19} /><span>Pickup orders</span><strong>{orders.filter(o => o.fulfilment === 'Pickup' && o.status === 'Ready').length}</strong><small>Ready for customer pickup</small></div>
      </div>

      <section className="chef-pickup-section">
        <div className="chef-panel-heading"><div><h3>Pickup orders</h3><p>Ready orders waiting for customer collection.</p></div><span>{orders.filter((order) => order.fulfilment === 'Pickup' && order.status === 'Ready').length} ready</span></div>
        <div className="chef-pickup-grid">
          {orders.filter((order) => order.fulfilment === 'Pickup' && order.status === 'Ready').map((order) => (
            <article className="chef-pickup-card" key={order.id}>
              <div><b>{order.tracking_code || order.id}</b><span>{order.customer}</span></div>
              <p>{order.items}</p>
              <div><span>{order.outlet}</span><strong>{money(order.total)}</strong></div>
              <button onClick={() => { setScanError(''); setScanOrder(order); }}><PackageCheck size={15} /> Confirm pickup</button>
            </article>
          ))}
          {orders.filter((order) => order.fulfilment === 'Pickup' && order.status === 'Ready').length === 0 && <p className="chef-panel-empty">No pickup orders are ready yet.</p>}
        </div>
      </section>

      <div className="chef-kanban">
        {['New', 'Preparing'].map((status) => (
          <section className={`chef-kanban-column chef-column-${statusClass(status)}`} key={status}>
            <div className="chef-kanban-heading"><div><span className={'chef-kanban-dot ' + statusClass(status)} /><b>{status}</b></div><em>{active.filter(o => o.status === status).length}</em></div>
            {active.filter(o => o.status === status).map((o) => {
              const etaText = status === 'Preparing' ? formatEtaBadge(o.estimated_ready_at, nowMs) : '';
              return (
                <article className="chef-order-card" key={o.id}>
                  <div className="chef-order-card-head"><b>{o.tracking_code || o.id}</b><small><Clock3 size={12} /> {o.time}</small></div>
                  <span className={`chef-fulfilment-badge ${(o.fulfilment || 'Pickup').toLowerCase()}`}>{(o.fulfilment || 'Pickup').toUpperCase()}</span>
                  <h4>{o.customer}</h4>
                  <p className="chef-order-items">{o.items}</p>
                  {o.notes && <p className="chef-order-note"><b>Note:</b> {o.notes}</p>}
                  {etaText && (
                    <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 600, color: '#126344', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Clock3 size={13} /> {etaText}
                    </p>
                  )}
                  <div className="chef-order-meta"><span>{o.outlet}</span><b>{money(o.total)}</b></div>
                  {status === 'New' && <button className="chef-order-action" onClick={() => openAcceptModal(o)}><ChefHat size={15} /> Accept &amp; start preparing</button>}
                  {status === 'Preparing' && (
                    <div style={{ display: 'grid', gap: 8 }}>
                      <button
                        type="button"
                        className="outline-btn"
                        style={{ width: '100%', justifyContent: 'center', fontSize: 12 }}
                        onClick={() => openUpdateEtaModal(o)}
                      >
                        <Clock3 size={14} /> {etaText ? 'Update ready time' : 'Set ready time'}
                      </button>
                      <button className="chef-order-action" onClick={() => changeStatus(o.id, 'Ready')}><PackageCheck size={15} /> Mark ready for dispatch</button>
                    </div>
                  )}
                  {status === 'Ready' && <div className="chef-ready-note"><Flame size={15} /> Ready for dispatch pickup.</div>}
                </article>
              );
            })}
            {active.filter(o => o.status === status).length === 0 && <div className="chef-empty-column">No {status.toLowerCase()} orders</div>}
          </section>
        ))}
      </div>

      <div className="chef-detail-grid chef-detail-grid-single">
        <section className="chef-panel">
          <div className="chef-panel-heading"><div><h3>Recent orders</h3><p>Latest activity across the kitchen.</p></div></div>
          {recent.length === 0 && <p className="chef-panel-empty">No orders yet.</p>}
          {recent.map((o) => (
            <div className="chef-recent-row" key={o.id}>
              <div><b>{o.tracking_code || o.id}</b><span>{o.customer}</span></div>
              <div><span className={'status ' + statusClass(o.status)}>{o.status}</span><strong>{money(o.total)}</strong></div>
              <small>{o.items} · {o.outlet} · {o.time}</small>
            </div>
          ))}
        </section>

        <section className="chef-panel">
          <div className="chef-panel-heading"><div><h3><Activity size={16} /> Kitchen activity</h3><p>Most recent status changes.</p></div></div>
          {activity.length === 0 && <p className="chef-panel-empty">No recent kitchen activity.</p>}
          {activity.map((a) => (
            <div className="chef-activity-row" key={String(a.event_id)}>
              <div><b>{String(a.tracking_code || a.order_id)}</b><span>{String(a.status)}</span></div>
              <small>{a.created_at ? new Date(String(a.created_at)).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' }) : ''}</small>
              <small>{String(a.actor_name || a.actor_role || '')}{a.note ? ` · ${String(a.note)}` : ''}</small>
            </div>
          ))}
        </section>
      </div>

      <section className="chef-panel chef-completed-panel">
        <div className="chef-panel-heading"><div><h3>Sent to dispatch</h3><p>Orders handed over to dispatch for delivery.</p></div></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>ORDER</th><th>CUSTOMER</th><th>ITEMS</th><th>OUTLET</th><th>DATE</th><th>TOTAL</th><th>STATUS</th></tr></thead>
            <tbody>
              {orders.filter(o => o.status === 'Ready' && o.fulfilment === 'Delivery').map((o) => (
                <tr key={o.id}>
                  <td><b className="order-id">{o.tracking_code || o.id}</b></td>
                  <td><b>{o.customer}</b></td>
                  <td>{o.items}</td>
                  <td>{o.outlet}</td>
                  <td>{o.date || '—'}</td>
                  <td><b>{money(o.total)}</b></td>
                  <td><span className="status ready">Ready</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {orders.filter(o => o.status === 'Ready' && o.fulfilment === 'Delivery').length === 0 && <p className="chef-panel-empty">No orders sent to dispatch yet.</p>}
      </section>

      {etaModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => { if (!etaSaving) setEtaModal(null); }}
        >
          <div
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chef-eta-modal-title"
            onClick={(e) => e.stopPropagation()}
            style={{ width: 'min(440px, 100%)' }}
          >
            <div className="modal-head">
              <div>
                <h3 id="chef-eta-modal-title">
                  {etaModal.mode === 'accept' ? 'Set estimated ready time' : 'Update estimated ready time'}
                </h3>
                <p>
                  {etaModal.order.tracking_code || etaModal.order.id} · {etaModal.order.customer}
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setEtaModal(null)} disabled={etaSaving} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: '18px 22px', display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {ETA_PRESETS.map((mins) => {
                  const activePreset = !customMinutes.trim() && selectedMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => { setSelectedMinutes(mins); setCustomMinutes(''); }}
                      disabled={etaSaving}
                      style={{
                        padding: '10px 14px',
                        borderRadius: 10,
                        border: activePreset ? '1px solid #126344' : '1px solid #dce5df',
                        background: activePreset ? '#126344' : '#fff',
                        color: activePreset ? '#fff' : '#1b3a2c',
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: 'pointer',
                      }}
                    >
                      {mins} min
                    </button>
                  );
                })}
              </div>

              {etaModal.mode === 'update' && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="outline-btn"
                    onClick={() => void quickExtendEta(10)}
                    disabled={etaSaving}
                    style={{ color: '#126344', borderColor: '#cfe0d6' }}
                  >
                    +10 min
                  </button>
                  <button
                    type="button"
                    className="outline-btn"
                    onClick={() => void quickExtendEta(15)}
                    disabled={etaSaving}
                    style={{ color: '#126344', borderColor: '#cfe0d6' }}
                  >
                    +15 min
                  </button>
                </div>
              )}

              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 600, color: '#4a5f54' }}>
                <span>Or enter custom minutes (1–240)</span>
                <input
                  type="number"
                  min={1}
                  max={240}
                  step={1}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  placeholder="e.g. 35"
                  disabled={etaSaving}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 9,
                    border: '1px solid #dce5df',
                    fontSize: 14,
                    color: '#1b3a2c',
                    background: '#fff',
                  }}
                />
              </label>
            </div>
            <div className="modal-foot" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="outline-btn"
                onClick={() => setEtaModal(null)}
                disabled={etaSaving}
                style={{ color: '#4a5f54', borderColor: '#dce5df' }}
              >
                Close
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void submitEtaModal()}
                disabled={etaSaving}
              >
                <Clock3 size={15} />{' '}
                {etaSaving
                  ? 'Saving…'
                  : etaModal.mode === 'accept'
                    ? 'Start preparing'
                    : 'Save time'}
              </button>
            </div>
          </div>
        </div>
      )}

      {scanOrder && (
        <QrScannerModal
          title="Confirm customer pickup"
          description={`Scan the QR code for ${scanOrder.tracking_code || scanOrder.id}.`}
          onClose={() => setScanOrder(null)}
          onScan={confirmPickup}
        />
      )}
      {scanError && <p className="qr-scanner-error" role="alert">{scanError}</p>}
    </div>
  );
}
