import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Star, X } from 'lucide-react';
import { reviewsApi } from '../lib/api';

type ReviewMode = 'logged-in' | 'guest';

type Props = {
  onClose: () => void;
  mode: ReviewMode;
  // For logged-in mode: the completed order to review
  orderId?: string;
  trackingCode?: string;
  onSubmitted?: () => void;
};

export function ReviewPopup({ onClose, mode, orderId, trackingCode, onSubmitted }: Props) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [guestOrderNumber, setGuestOrderNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = useCallback(async () => {
    if (rating < 1 || rating > 5) { setError('Please select a star rating.'); return; }
    if (!comment.trim()) { setError('Please write a short review.'); return; }

    let resolvedOrderId = orderId || null;
    let customerName = '';
    let customerEmail = '';

    if (mode === 'guest') {
      if (!guestOrderNumber.trim()) { setError('Please enter your order number.'); return; }
      customerName = 'Guest';
      customerEmail = '';
      resolvedOrderId = guestOrderNumber.trim();
    }

    setSubmitting(true);
    setError('');
    try {
      await reviewsApi.submit({
        order_id: resolvedOrderId,
        rating,
        comment: comment.trim(),
        customer_name: customerName || 'Guest',
        customer_email: customerEmail,
      });
      setSubmitted(true);
      onSubmitted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit review. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }, [mode, orderId, guestOrderNumber, rating, comment]);

  const stars = [1, 2, 3, 4, 5];

  return createPortal(
    <div className="review-popup-overlay" role="dialog" aria-modal="true" aria-labelledby="review-popup-title" onClick={onClose}>
      <section className="review-popup-modal" onClick={(e) => e.stopPropagation()}>
        <div className="review-popup-head">
          <div>
            <h2 id="review-popup-title">Drop a review</h2>
            <p>Tell us about your recent order.</p>
          </div>
          <button type="button" className="review-close" onClick={onClose} aria-label="Close review">
            <X size={18} />
          </button>
        </div>

        {!submitted ? (
          <div className="review-body">
            {mode === 'guest' ? (
              <div className="review-field">
                <label htmlFor="review-order-number">Order number</label>
                <input
                  id="review-order-number"
                  type="text"
                  value={guestOrderNumber}
                  onChange={(e) => setGuestOrderNumber(e.target.value)}
                  placeholder="e.g. NK-ABC123"
                />
              </div>
            ) : (
              <div className="review-field review-field-readonly">
                <label>Order number</label>
                <span className="review-order-display">{orderId || trackingCode || '—'}</span>
              </div>
            )}
            <div className="review-field">
              <label>How would you rate your experience?</label>
              <div className="review-stars">
                {stars.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`review-star ${rating >= s ? 'active' : ''}`}
                    onClick={() => setRating(s)}
                    aria-label={s + ' stars'}
                  >
                    <Star size={30} />
                  </button>
                ))}
              </div>
            </div>
            <div className="review-field">
              <label>Your review</label>
              <textarea
                className="review-textarea"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="What did you enjoy? Any feedback for the kitchen?"
              />
            </div>
            {error && (
              <p className="review-error" role="alert">{error}</p>
            )}
            <div className="review-actions">
              <button
                type="button"
                className="review-cancel"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="review-submit"
                onClick={handleSubmit}
                disabled={submitting || rating < 1 || !comment.trim()}
              >
                {submitting ? 'Submitting…' : 'Post review'}
              </button>
            </div>
          </div>
        ) : (
          <div className="review-thank-you">
            <Star size={32} className="review-thank-you-star" />
            <h3 className="review-thank-you-title">Thank you!</h3>
            <p className="review-thank-you-message">Your review has been posted.</p>
            <button type="button" className="review-submit" onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </section>
    </div>,
    document.body
  );
}
