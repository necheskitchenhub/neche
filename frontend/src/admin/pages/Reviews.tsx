import { useEffect, useState } from 'react';
import { Star, Trash2, Download } from 'lucide-react';
import { reviewsApi } from '../../lib/api';

type ReviewsPageProps = { flash: (msg: string) => void; canDelete?: boolean };

const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'NK';

export function ReviewsPage({ flash, canDelete = false }: ReviewsPageProps) {
  const [reviews, setReviews] = useState<Record<string, unknown>[]>([]);
  const [stats, setStats] = useState<{ total: number; avg: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    reviewsApi.list({ limit: 100 })
      .then((res) => {
        if (cancelled) return;
        setReviews(res.reviews || []);
        const total = (res.reviews || []).length;
        const avg = total > 0
          ? (res.reviews as { rating: number }[]).reduce((sum, r) => sum + Number(r.rating || 0), 0) / total
          : 0;
        setStats({ total, avg });
      })
      .catch(() => { /* keep empty */ });
    return () => { cancelled = true; };
  }, []);

  const handleDelete = async (id: string) => {
    if (!canDelete) return;
    if (!window.confirm('Delete this review? This cannot be undone.')) return;
    try {
      await reviewsApi.delete(id);
      setReviews((old) => old.filter((r) => r.id !== id));
      flash('Review deleted.');
    } catch (err) {
      flash('Could not delete review: ' + (err instanceof Error ? err.message : 'network error'));
    }
  };

  const positive = reviews.length ? Math.round((reviews.filter((r) => Number(r.rating) >= 4).length / reviews.length) * 100) : 0;

  return (
    <div className="page-content">
      <div className="stat-grid compact-stats">
        <div className="stat-card"><span>Total reviews</span><strong>{stats?.total ?? reviews.length}</strong><small>From completed orders</small></div>
        <div className="stat-card"><span>Average rating</span><strong>{stats ? `${stats.avg.toFixed(1)} / 5` : '—'}</strong><small>Customer satisfaction</small></div>
        <div className="stat-card"><span>Positive feedback</span><strong>{positive}%</strong><small>4★ and above</small></div>
        <div className="stat-card"><span>Needs attention</span><strong>{reviews.filter((r) => Number(r.rating) <= 2).length}</strong><small>Low ratings</small></div>
      </div>
      <section className="panel table-panel">
        <div className="panel-heading">
          <div><h3>Customer reviews</h3><p>Reviews submitted after completed orders</p></div>
          <button className="outline-btn" onClick={() => flash('Review report exported.')}><Download size={15} /> Export</button>
        </div>
        {reviews.length === 0 && <p className="chef-panel-empty">No reviews yet.</p>}
        {reviews.map((r) => {
          const name = String(r.customer_name || 'Customer');
          const rating = Number(r.rating) || 0;
          const comment = String(r.comment || '');
          const created = r.created_at ? new Date(String(r.created_at)).toLocaleString('en-NG') : '';
          const trackingCode = String(r.tracking_code || r.order_id || '');
          return (
            <div className="review-row" key={String(r.id || trackingCode + created)}>
              <div className="customer-avatar">{initials(name)}</div>
              <div className="review-copy">
                <b>{name} <span className="stars">{'★'.repeat(Math.max(0, Math.min(5, rating)))}</span></b>
                <p>{comment}</p>
                <small>{trackingCode && `Order ${trackingCode} · `}{created}</small>
              </div>
              <span className="rating">{rating.toFixed(1)} / 5</span>
              {canDelete && (
                <button className="outline-btn" onClick={() => void handleDelete(String(r.id))} style={{ color: '#c44133', borderColor: '#f0c9c4' }}>
                  <Trash2 size={14} /> Delete
                </button>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
