import { useEffect, useState } from 'react';
import { useAuth } from '../../lib/AuthContext';
import { customersApi, formatOrderItems } from '../../lib/api';
import type { ApiOrder } from '../../lib/api';
import { ArrowRight, CalendarDays, LoaderCircle, MapPin, PackageCheck, ReceiptText, ShoppingBag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export function OrdersPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    customersApi.me()
      .then((data) => setOrders(data.orders || []))
      .catch(() => setError('We could not load your orders. Please refresh and try again.'))
      .finally(() => setLoading(false));
  }, [user?.id]);
  if (!user) return <p style={{ padding: 24 }}>Please log in.</p>;
  const activeOrders = orders.filter((order) => !['Delivered', 'Completed', 'Cancelled'].includes(order.status)).length;
  return (
    <section className="customer-account-page">
      <header className="customer-orders-header">
        <div>
          <span>ORDER HISTORY</span>
          <h1>My orders</h1>
          <p>Follow every meal from the kitchen to your table.</p>
        </div>
        <button className="primary-btn" onClick={() => navigate('/menu')}>
          <ShoppingBag size={15} /> Order again
        </button>
      </header>

      {!loading && !error && orders.length > 0 && (
        <div className="customer-orders-summary">
          <div><span>Total orders</span><strong>{orders.length}</strong></div>
          <div><span>In progress</span><strong>{activeOrders}</strong></div>
          <div><span>Completed</span><strong>{orders.length - activeOrders}</strong></div>
        </div>
      )}

      <div className="customer-orders-list">
        {loading ? (
          <div className="customer-orders-state"><LoaderCircle className="customer-orders-spinner" size={28} /><h3>Loading your orders</h3><p>Fetching your latest order history...</p></div>
        ) : error ? (
          <div className="customer-orders-state customer-orders-error"><ReceiptText size={28} /><h3>Orders unavailable</h3><p>{error}</p></div>
        ) : orders.length === 0 ? (
          <div className="customer-orders-state">
            <ShoppingBag size={30} />
            <h3>No orders yet</h3>
            <p>Your first delicious order will appear here.</p>
            <button className="primary-btn" onClick={() => navigate('/menu')}>
              View menu <ArrowRight size={15} />
            </button>
          </div>
        ) : orders.map((order) => {
          const orderDate = order.created_at || order.order_date;
          return (
            <article className="customer-order-card" key={order.id}>
              <div className="customer-order-card-top">
                <div className="customer-order-card-main">
                  <span className="customer-order-icon"><PackageCheck size={19} /></span>
                  <div>
                    <small>TRACKING CODE</small>
                    <b>{order.tracking_code || order.id}</b>
                    <span>{formatOrderItems(order.items)}</span>
                  </div>
                </div>
                <div className="customer-order-card-actions">
                  <span className={`customer-order-status status-${String(order.status).toLowerCase().replaceAll(' ', '-')}`}>{order.status}</span>
                  <button
                    type="button"
                    className="customer-order-track customer-order-track-mobile"
                    onClick={() => navigate(`/tracking?code=${order.tracking_code || order.id}`)}
                  >
                    Track <ArrowRight size={14} />
                  </button>
                </div>
              </div>

              <div className="customer-order-card-details">
                <div><MapPin size={14} /><span><small>OUTLET & FULFILMENT</small><b>{order.outlet_name} · {order.fulfilment}</b></span></div>
                <div><CalendarDays size={14} /><span><small>ORDERED</small><b>{orderDate ? new Date(orderDate).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date unavailable'}</b></span></div>
                <div className="customer-order-card-value"><small>TOTAL</small><strong>₦{Number(order.total).toLocaleString('en-NG')}</strong></div>
              </div>

              {order.qr_code && order.status !== 'Completed' && order.status !== 'Cancelled' && (
                <div className="customer-order-qr">
                  <img src={order.qr_code} alt={`QR code for order ${order.tracking_code || order.id}`} />
                  <div>
                    <span>ORDER CONFIRMATION QR</span>
                    <strong>{order.fulfilment === 'Pickup' ? 'Show this code at pickup' : 'Show this code when your order arrives'}</strong>
                    <small>One-time code. It expires {order.qr_expires_at ? new Date(order.qr_expires_at).toLocaleDateString('en-NG') : 'after use'}.</small>
                  </div>
                </div>
              )}

              <button className="customer-order-track" onClick={() => navigate(`/tracking?code=${order.tracking_code || order.id}`)}>
                Track this order <ArrowRight size={15} />
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
