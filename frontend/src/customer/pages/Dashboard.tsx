import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, PackageCheck, ShoppingBag, Sparkles, Star, Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/AuthContext';
import { customersApi, reviewsApi } from '../../lib/api';
import { ReviewPopup } from '../../shared/ReviewPopup';

const money = (n: number) => '₦' + Number(n).toLocaleString('en-NG');

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  useEffect(() => {
    if (user?.id) {
      Promise.all([customersApi.me(), reviewsApi.list()])
        .then(([customerData, reviewData]) => {
          setData(customerData);
          setReviews(reviewData.reviews || []);
        })
        .catch(() => {});
    }
  }, [user?.id]);
  if (!user) return <p style={{ padding: 24 }}>Please log in.</p>;
  const orders = data?.orders || [];
  const customer = data?.customer || {};
  const handleReview = () => { setReviewOpen(true); };
  return (
    <section className="customer-account-page">
      <header className="customer-account-hero">
        <div>
          <span>YOUR KITCHEN ACCOUNT</span>
          <h1>Welcome back, {user.name.split(' ')[0]}.</h1>
          <p>Everything about your orders, rewards and account details in one place.</p>
        </div>
        <div className="customer-account-avatar">{user.name.charAt(0).toUpperCase()}</div>
      </header>
      <div className="customer-account-stats">
        <article><ShoppingBag size={19} /><span>Total orders</span><strong>{Number(customer.orders_count) || orders.length}</strong></article>
        <article><PackageCheck size={19} /><span>Active orders</span><strong>{Number(customer.active_orders) || 0}</strong></article>
        <article><Sparkles size={19} /><span>Loyalty points</span><strong>Coming soon</strong></article>
      </div>
      <div className="customer-account-panel">
        <div className="customer-account-panel-head">
          <div className="customer-account-panel-copy">
            <h2>Recent orders</h2>
            <p>Your latest orders and their current status.</p>
          </div>
          <Link className="customer-view-all" to="/orders">
            View all <ArrowRight size={14} />
          </Link>
        </div>
        {orders.length === 0 ? (
          <div className="customer-account-empty">
            <ShoppingBag size={28} />
            <h3>No orders yet</h3>
            <p>Your first delicious order will appear here.</p>
            <Link className="primary-btn" to="/menu">
              View menu <ArrowRight size={15} />
            </Link>
          </div>
        ) : (
          <>
            {orders.slice(0, 5).map((o: any) => {
              const code = o.tracking_code || o.id;
              return (
                <div
                  className="customer-order-row"
                  key={o.id}
                  role="link"
                  tabIndex={0}
                  onClick={() => navigate('/orders')}
                  onKeyDown={(e) => { if (e.key === 'Enter') navigate('/orders'); }}
                  style={{ cursor: 'pointer' }}
                >
                  <span className="customer-order-icon"><ShoppingBag size={16} /></span>
                  <span><b>{code}</b><small>{o.fulfilment} · {o.outlet_name}</small></span>
                  <span className={`customer-order-status status-${String(o.status).toLowerCase().replaceAll(' ', '-')}`}>{o.status}</span>
                  <strong>₦{Number(o.total).toLocaleString('en-NG')}</strong>
                  <button
                    type="button"
                    className="customer-order-track"
                    onClick={(e) => { e.stopPropagation(); navigate(`/tracking?code=${code}`); }}
                    style={{ width: 'auto', padding: '6px 11px', borderRadius: 8, background: '#eaf4ef', color: '#1b3a2c', fontSize: 10, fontWeight: 800, border: '1px solid #cfe0d6' }}
                  >
                    Track <ArrowRight size={13} />
                  </button>
                </div>
              );
            })}
          </>
        )}
      </div>
      {orders.length > 0 && (
        <Link className="primary-btn" to="/menu" style={{ display: 'block', margin: '20px auto', maxWidth: 'fit-content', textDecoration: 'none' }}>View Menu <ArrowRight size={15} /></Link>
      )}

      <section className="customer-reviews-section">
        <div className="customer-reviews-header">
          <div>
            <span>CUSTOMER REVIEWS</span>
            <h2>What our customers say</h2>
          </div>
          <button className="text-link" onClick={handleReview}>
            <Plus size={14} /> Drop a review
          </button>
        </div>
        <div className="customer-reviews-grid">
          {reviews.length === 0 ? (
            <div className="reviews-empty">
              <Star size={24} />
              <p>No reviews yet. Be the first to share your experience.</p>
            </div>
          ) : (
            [...reviews.slice(0, 6), ...reviews.slice(0, 6)].map((r: any, i: number) => (
              <article key={`${r.id}-${i}`} className="customer-review-card">
                <div><span>{r.customer_name || 'A customer'}</span><span className="review-stars">{'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div>
                <p>{r.comment}</p>
                <small>{new Date(r.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
              </article>
            ))
          )}
        </div>
      </section>

      {reviewOpen && (
        <ReviewPopup
          mode="guest"
          onClose={() => setReviewOpen(false)}
          onSubmitted={() => { setReviewOpen(false); reviewsApi.list().then((d) => setReviews(d.reviews || [])); }}
        />
      )}
    </section>
  );
}
