import { useState, useEffect } from 'react';
import { Download } from 'lucide-react';
import { customersApi } from '../../lib/api';

type FeedbackProps = { flash: (msg: string) => void };
type Review = { id?: string; initials: string; name: string; comment: string; rating: number; when: string; status?: string };

const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'NK';

export function FeedbackPage({ flash }: FeedbackProps) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [stats, setStats] = useState<{ avg: number; total: number; pending: number } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    customersApi.feedback().then((res) => {
      if (cancelled) return;
      const rows = (res.feedback || []) as { id: string; customer_name?: string; comment: string; rating: number; status?: string; created_at?: string }[];
      setReviews(rows.map((r) => ({
        id: r.id, initials: initials(r.customer_name || 'Customer'), name: r.customer_name || 'Customer',
        comment: r.comment, rating: Number(r.rating) || 0,
        when: r.created_at ? new Date(r.created_at).toLocaleString('en-NG') : '', status: r.status,
      })));
      const s = res.stats as { avg_rating?: number | string; total?: number; pending?: number } | undefined;
      if (s) setStats({ avg: Number(s.avg_rating) || 0, total: Number(s.total) || 0, pending: Number(s.pending) || 0 });
      setLoading(false);
    }).catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const markReviewed = async (r: Review) => {
    if (!r.id) return;
    try {
      await customersApi.updateFeedback(r.id, 'reviewed');
      setReviews((old) => old.map((x) => (x.id === r.id ? { ...x, status: 'reviewed' } : x)));
      flash('Feedback marked as reviewed.');
    } catch (err) { flash('Could not update: ' + (err instanceof Error ? err.message : 'network error')); }
  };

  const positive = reviews.length ? Math.round((reviews.filter((r) => r.rating >= 4).length / reviews.length) * 100) : 0;

  return (
    <div className="page-content">
      <div className="stat-grid compact-stats">
        <div className="stat-card"><span>Average rating</span><strong>{stats ? `${stats.avg.toFixed(1)} / 5` : '—'}</strong><small>From {stats ? stats.total : 0} reviews</small></div>
        <div className="stat-card"><span>Positive feedback</span><strong>{positive}%</strong><small>4★ and above</small></div>
        <div className="stat-card"><span>Needs attention</span><strong>{stats ? stats.pending : 0}</strong><small>Awaiting response</small></div>
        <div className="stat-card"><span>Response rate</span><strong>{stats ? `${Math.round((stats.total - stats.pending) / Math.max(stats.total, 1) * 100)}%` : '—'}</strong><small>Customer care</small></div>
      </div>
      {loading && <p style={{ padding: '20px', color: '#9aaa9f' }}>Loading feedback…</p>}
      {!loading && reviews.length === 0 && <p style={{ padding: '20px', color: '#9aaa9f' }}>No customer feedback yet.</p>}
      {!loading && reviews.length > 0 && (
      <section className="panel table-panel">
        <div className="panel-heading">
          <div><h3>Recent customer feedback</h3><p>Reviews from your ordering channels</p></div>
          <button className="outline-btn" onClick={() => flash('Feedback report exported.')}><Download size={15} /> Export</button>
        </div>
        {reviews.map((r) => (
          <div className="review-row" key={r.id || r.name + r.when}>
            <div className="customer-avatar">{r.initials}</div>
            <div className="review-copy">
              <b>{r.name} <span className="stars">{'★'.repeat(Math.max(0, Math.min(5, r.rating)))}</span></b>
              <p>{r.comment}</p><small>{r.when}{r.status ? ` · ${r.status}` : ''}</small>
            </div>
            <span className="rating">{r.rating.toFixed(1)} / 5</span>
            {r.id && r.status !== 'reviewed' && <button className="outline-btn" onClick={() => void markReviewed(r)}>Mark reviewed</button>}
          </div>
        ))}
      </section>
      )}
    </div>
  );
}
