import { createPortal } from 'react-dom';
import { Mail, Smartphone, X, CheckCircle2 } from 'lucide-react';

const WHATSAPP_GROUP_LINK = 'https://chat.whatsapp.com/J4Db9LrYu9tJJ40ndiLenK';
const SEEN_KEY = 'neches-whatsapp-popup-seen';

export function WhatsAppJoinPopup({ onClose }: { onClose: () => void }) {
  const [submitted, setSubmitted] = useState<boolean>(false);

  const handleJoin = () => {
    window.open(WHATSAPP_GROUP_LINK, '_blank', 'noopener,noreferrer');
    setSubmitted(true);
    localStorage.setItem(SEEN_KEY, '1');
    window.setTimeout(onClose, 600);
  };

  const handleSkip = () => {
    localStorage.setItem(SEEN_KEY, '1');
    onClose();
  };

  return createPortal(
    <div className="whatsapp-popup-overlay" role="dialog" aria-modal="true" aria-labelledby="whatsapp-popup-title" onClick={handleSkip}>
      <section className="whatsapp-popup-card" onClick={(e) => e.stopPropagation()}>
        <div className="whatsapp-popup-head">
          <div>
            <h2 id="whatsapp-popup-title">Join our WhatsApp community</h2>
            <p>Get instant order updates, daily specials, promo alerts and direct kitchen support — all on WhatsApp.</p>
          </div>
          <button type="button" onClick={(e) => { e.stopPropagation(); handleSkip(); }} aria-label="Close"><X size={18} /></button>
        </div>

        {!submitted ? (
          <div style={{ padding: '20px 22px', display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#bbf7d0', fontSize: 13, marginBottom: 6 }}>
              <CheckCircle2 size={16} />
              <span>Already joined? You can still tap the button to reopen the group.</span>
            </div>
            <button
              type="button"
              className="primary-btn"
              onClick={handleJoin}
              style={{
                width: '100%',
                justifyContent: 'center',
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: 0.5,
                padding: '14px 20px',
                background: '#25d366',
                borderColor: '#25d366',
                color: '#fff',
              }}
            >
              <Smartphone size={16} style={{ marginRight: 8 }} />
              Join WhatsApp Group
            </button>
            <p style={{ margin: 0, fontSize: 12, color: '#8e9e93', textAlign: 'center' }}>
              Not now? You can join anytime from your account settings.
            </p>
          </div>
        ) : (
          <div style={{ padding: '20px 22px', display: 'grid', gap: 12, alignItems: 'center', textAlign: 'center' }}>
            <CheckCircle2 size={32} style={{ color: '#25d366' }} />
            <h3 style={{ margin: 0, fontSize: 18, color: '#1b3a2c' }}>Thanks for joining!</h3>
            <p style={{ margin: 0, fontSize: 14, color: '#4a5f54' }}>You’ll receive order updates and special offers on WhatsApp.</p>
            <button type="button" className="primary-btn" onClick={onClose} style={{ width: 'auto' }}>Continue</button>
          </div>
        )}
      </section>
    </div>,
    document.body
  );
}

import { useState } from 'react';

export function useWhatsAppPopup() {
  const [open, setOpen] = useState(false);
  const seen = localStorage.getItem(SEEN_KEY) === '1';
  const show = !seen && !open;
  return { open, setOpen, show };
}
