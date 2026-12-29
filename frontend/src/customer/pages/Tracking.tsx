import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PackageCheck, Search, X, Bike, ChefHat, CheckCircle2, ClipboardList, Truck, Clock3 } from 'lucide-react';
import { ordersApi, formatOrderItems } from '../../lib/api';
import { toWaNumber } from '../../lib/phone';
import type { ApiOrder } from '../../lib/api';

const STEPS = ['New', 'Preparing', 'Ready', 'Assigned', 'Picked up', 'Out for delivery', 'Delivered', 'Completed'];
const PICKUP_STEPS = ['New', 'Preparing', 'Ready', 'Completed'];
const stepIndex = (s: string, steps: string[]) => {
  if (s === 'Cancelled') return -1;
  const deliveredish = ['Delivered', 'Completed'].includes(s);
  return deliveredish ? steps.length - 1 : Math.max(0, steps.indexOf(s));
};
const STEP_LABEL: Record<string, string> = {
  'New': 'Order received',
  'Preparing': 'Preparing your food',
  'Ready': 'Ready for pickup',
  'Assigned': 'Rider assigned — on its way',
  'Picked up': 'Picked up — on its way',
  'Out for delivery': 'Out for delivery — on its way',
  'Delivered': 'Delivered',
  'Completed': 'Completed',
};
const STEP_ICON: Record<string, React.ReactNode> = {
  'New': <ClipboardList size={14} />,
  'Preparing': <ChefHat size={14} />,
  'Ready': <PackageCheck size={14} />,
  'Assigned': <Bike size={14} />,
  'Picked up': <Bike size={14} />,
  'Out for delivery': <Truck size={14} />,
  'Delivered': <CheckCircle2 size={14} />,
  'Completed': <CheckCircle2 size={14} />,
};

export function TrackingPage({ onClose }: { onClose: () => void }) {
  const [searchParams] = useSearchParams();
  const [method, setMethod] = useState<'code' | 'phone'>('code');
  const [trackingCode, setTrackingCode] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<ApiOrder[]>([]);
  const [searched, setSearched] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoTrackedCode = useRef('');
  const trackingInFlight = useRef(false);
  const lastQueryRef = useRef<{ method: 'code' | 'phone'; value: string } | null>(null);

  const track = useCallback(async (selectedMethod: 'code' | 'phone', value: string) => {
    setError('');
    if (!value) {
      setError(selectedMethod === 'code' ? 'Please enter your tracking code.' : 'Please enter your phone number.');
      return;
    }
    if (trackingInFlight.current) return;
    trackingInFlight.current = true;
    setLoading(true);
    setSearched(false);
    try {
      const res = await ordersApi.track(
        selectedMethod === 'code' ? value : undefined,
        selectedMethod === 'phone' ? value : undefined
      );
      setResults(res.orders);
      setSearched(true);
      lastQueryRef.current = { method: selectedMethod, value };
      if (!res.orders.length) setError('We couldn\'t find an order with those details. Please check and try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the kitchen. Please try again.');
      setResults([]);
      setSearched(true);
    } finally {
      trackingInFlight.current = false;
      setLoading(false);
    }
  }, []);

  const submit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const value = method === 'code' ? trackingCode.trim() : phone.trim();
    await track(method, value);
  };

  useEffect(() => {
    const code = searchParams.get('code')?.trim();
    if (code && autoTrackedCode.current !== code) {
      autoTrackedCode.current = code;
      setMethod('code');
      setTrackingCode(code);
      void track('code', code);
    }
  }, [searchParams, track]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const refresh = window.setInterval(() => {
      if (document.hidden || !lastQueryRef.current) return;
      const { method: m, value } = lastQueryRef.current;
      ordersApi.track(m === 'code' ? value : undefined, m === 'phone' ? value : undefined)
        .then((res) => { if (res.orders.length) setResults(res.orders); })
        .catch(() => { /* keep last known state on transient failure */ });
    }, 20000);
    return () => window.clearInterval(refresh);
  }, []);

  return (
    <div className="tracking-overlay">
      <section className="tracking-panel" role="dialog" aria-modal="true" aria-labelledby="tracking-title">
        <button className="tracking-close" type="button" onClick={onClose} aria-label="Close tracking">×</button>

        <div className="tracking-header">
          <span className="tracking-eyebrow">ORDER UPDATES</span>
          <h1 id="tracking-title">Track your order</h1>
          <p>Follow your Neche's Kitchen order from our kitchen to your doorstep.</p>
        </div>

        <div className="tracking-method" role="tablist">
          <button type="button" role="tab" aria-selected={method === 'code'} className={method === 'code' ? 'active' : ''} onClick={() => { setMethod('code'); setError(''); }}>
            Tracking Code
          </button>
          <button type="button" role="tab" aria-selected={method === 'phone'} className={method === 'phone' ? 'active' : ''} onClick={() => { setMethod('phone'); setError(''); }}>
            Phone Number
          </button>
        </div>

        <form onSubmit={submit} className="tracking-form">
          <div className="tracking-field">
            <label htmlFor="tracking-value">{method === 'code' ? 'Your tracking code' : 'Your phone number'}</label>
            <input
              id="tracking-value"
              type={method === 'code' ? 'text' : 'tel'}
              value={method === 'code' ? trackingCode : phone}
              onChange={(e) => {
                if (method === 'code') setTrackingCode(e.target.value); else setPhone(e.target.value);
                setError('');
              }}
              placeholder={method === 'code' ? 'NK-XXXXXXX' : '0800 000 0000'}
              autoComplete={method === 'code' ? 'off' : 'tel'}
              required
              disabled={loading}
            />
            <small>{method === 'code' ? 'Your tracking code is shown after checkout.' : 'Use the phone number entered during checkout.'}</small>
          </div>

          {error && <div className="tracking-error" role="alert">{error}</div>}

          <button className="tracking-submit" type="submit" disabled={loading}>
            {loading ? 'Finding your order...' : 'Track my order'}
            <span aria-hidden="true">→</span>
          </button>
        </form>

        {results.length === 0 && !searched && (
          <div className="tracking-empty">
            <div className="tracking-empty-icon"><span aria-hidden="true">⌕</span></div>
            <h2>Ready to find your order?</h2>
            <p>Enter your tracking details above and we'll show you the latest update on your order.</p>
          </div>
        )}

        {results.map((o) => {
          const steps = o.fulfilment === 'Delivery' ? STEPS : PICKUP_STEPS;
          const idx = stepIndex(o.status, steps);
          const cancelled = o.status === 'Cancelled';
          return (
            <div key={o.id} className="tracking-result">
              <div className="tracking-result-head">
                <div>
                  <span className="tracking-code">{o.tracking_code || o.id}</span>
                  <span className={`status-pill ${o.status.toLowerCase().replace(/ /g, '-')}`}>{o.status}</span>
                </div>
                <span className="tracking-total">₦{Number(o.total).toLocaleString('en-NG')}</span>
              </div>
              <p className="tracking-items">{formatOrderItems(o.items)}</p>
              <p className="tracking-meta">{o.outlet_name} · {o.fulfilment === 'Delivery' ? `Delivery to ${o.customer_address || 'your address'}` : 'Pickup at outlet'}{o.payment_status ? ` · Payment: ${o.payment_status}` : ''}</p>

              {cancelled ? (
                <div className="tracking-cancelled">This order was cancelled. Please contact the outlet if you need help.</div>
              ) : (
                <>
                  {o.status === 'Preparing' && o.estimated_ready_at && (() => {
                    const target = new Date(o.estimated_ready_at);
                    if (Number.isNaN(target.getTime())) return null;
                    const minsLeft = Math.ceil((target.getTime() - nowMs) / 60000);
                    const clock = target.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' });
                    const prefix = o.fulfilment === 'Delivery' ? 'Ready for dispatch' : 'Estimated ready';
                    return (
                      <div
                        role="status"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          margin: '12px 0',
                          padding: '12px 14px',
                          borderRadius: 12,
                          background: '#f0f7f3',
                          border: '1px solid #cfe0d6',
                          color: '#174c35',
                          fontSize: 13,
                        }}
                      >
                        <Clock3 size={18} style={{ flexShrink: 0 }} />
                        <div>
                          <strong style={{ display: 'block', fontSize: 13 }}>
                            {minsLeft > 0 ? `${prefix} in ~${minsLeft} min${minsLeft === 1 ? '' : 's'}` : 'Finishing up — almost ready'}
                          </strong>
                          <span style={{ fontSize: 12, color: '#4a5f54' }}>
                            Target time: around {clock}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                  <ol className={`tracking-steps${o.fulfilment !== 'Delivery' ? ' pickup' : ''}`}>
                    {steps.map((s, i) => {
                      const done = i <= idx;
                      const active = i === idx;
                      return (
                        <li key={s} className={`tracking-step${done ? ' done' : ''}${active ? ' active' : ''}`}>
                          <span className="tracking-step-dot">{STEP_ICON[s]}</span>
                          <span className="tracking-step-label">{STEP_LABEL[s]}</span>
                        </li>
                      );
                    })}
                  </ol>
                  {o.customer_phone && (
                    <a
                      href={`https://wa.me/${toWaNumber(o.customer_phone)}?text=${encodeURIComponent(`Hello Neche's Kitchen, I am checking on my order ${o.tracking_code || o.id}.`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="wa-track-btn"
                    >
                      Message on WhatsApp
                    </a>
                  )}
                </>
              )}
            </div>
          );
        })}

        <div className="tracking-footer">
          <span>Need help with your order?</span>
          <a href="/contact">Contact us</a>
        </div>
      </section>
    </div>
  );
}
