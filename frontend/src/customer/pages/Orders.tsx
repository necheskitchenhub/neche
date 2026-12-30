import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../lib/AuthContext';
import { customersApi, formatOrderItems, reviewsApi } from '../../lib/api';
import type { ApiOrder } from '../../lib/api';
import { ArrowRight, CalendarDays, LoaderCircle, MapPin, PackageCheck, ReceiptText, ShoppingBag, Star } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ReviewPopup } from '../../shared/ReviewPopup';

const money = (n: number) => '₦' + Number(n).toLocaleString('en-NG');

export function OrdersPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [reviewTrackingCode, setReviewTrackingCode] = useState<string | null>(null);
  const [reviewedOrderIds, setReviewedOrderIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    Promise.all([customersApi.me(), reviewsApi.list()])
      .then(([data, reviewData]) => {
        const orderList = data.orders || [];
        const reviewOrderIds = new Set((reviewData.reviews || []).map((r: Record<string, unknown>) => String(r.order_id)));
        setOrders(orderList);
        setReviewedOrderIds(reviewOrderIds);
      })
      .catch(() => setError('We could not load your orders. Please refresh and try again.'))
      .finally(() => setLoading(false));
  }, [user?.id]);
  if (!user) return <p style={{ padding: 24 }}>Please log in.</p>;
  const activeOrders = orders.filter((order) => !['Delivered', 'Completed', 'Cancelled'].includes(order.status)).length;
  const handleReview = (order: ApiOrder) => {
    setReviewOrderId(order.id);
    setReviewTrackingCode(order.tracking_code || order.id);
    setReviewOpen(true);
  };
  const handleReviewSubmitted = () => {
    setReviewOpen(false);
    setReviewOrderId(null);
    setReviewTrackingCode(null);
    if (reviewOrderId) setReviewedOrderIds((prev) => new Set([...prev, reviewOrderId]));
  };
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
          const alreadyReviewed = reviewedOrderIds.has(order.id);
          const canReview = order.status === 'Completed' && !alreadyReviewed;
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
              {canReview && (
                <button type="button" className="customer-order-track" onClick={() => handleReview(order)} style={{ marginTop: 8, background: '#f5f2e6', color: '#7a5a00', borderColor: '#e4d6a3' }}>
                  <Star size={14} /> Drop a review
                </button>
              )}
              {alreadyReviewed && (
                <span style={{ marginTop: 8, fontSize: 11, color: '#4a5f54' }}>✓ Review posted</span>
              )}
            </article>
          );
        })}
      </div>

      {reviewOpen && (
        <ReviewPopup
          mode="logged-in"
          orderId={reviewOrderId || undefined}
          trackingCode={reviewTrackingCode || undefined}
          onClose={() => setReviewOpen(false)}
          onSubmitted={handleReviewSubmitted}
        />
      )}
    </section>
  );
}
