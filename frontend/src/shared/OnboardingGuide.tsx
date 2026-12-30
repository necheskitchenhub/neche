import { useState, useEffect } from 'react';
import { X, ChevronRight, ChevronLeft, ShoppingBag, UtensilsCrossed, Store, CreditCard, Package } from 'lucide-react';

const STEPS = [
  { icon: Store, title: 'Pick your store', text: 'Choose the outlet closest to you from the store selector before ordering.' },
  { icon: UtensilsCrossed, title: 'Browse the menu', text: 'Explore categories, search dishes, and tap "Add" to build your order.' },
  { icon: ShoppingBag, title: 'Review your cart', text: 'Open "My order" to adjust quantities or remove items.' },
  { icon: CreditCard, title: 'Checkout & pay', text: 'Enter your details, pick pickup or delivery, then place and pay for your order.' },
  { icon: Package, title: 'Track your order', text: 'Use "Track an order" with your tracking code to follow progress.' },
];

export function OnboardingGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState(0);
  useEffect(() => { if (open) setStep(0); }, [open]);
  if (!open) return null;
  const current = STEPS[step];
  const Icon = current.icon;
  const isLast = step === STEPS.length - 1;
  return (
    <div className="onboard-overlay" role="dialog" aria-modal="true">
      <div className="onboard-card">
        <button className="onboard-close" onClick={onClose} aria-label="Close guide"><X size={16} /></button>
        <div className="onboard-progress">{step + 1} / {STEPS.length}</div>
        <div className="onboard-icon"><Icon size={28} /></div>
        <h3 className="onboard-title">{current.title}</h3>
        <p className="onboard-text">{current.text}</p>
        <div className="onboard-dots">
          {STEPS.map((_, i) => (
            <span key={i} className={`onboard-dot${i === step ? ' active' : ''}`} />
          ))}
        </div>
        <div className="onboard-actions">
          <button className="onboard-btn ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
            <ChevronLeft size={16} /> Back
          </button>
          {isLast ? (
            <button className="onboard-btn primary" onClick={onClose}>Get started <ChevronRight size={16} /></button>
          ) : (
            <button className="onboard-btn primary" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
              Next <ChevronRight size={16} />
            </button>
          )}
        </div>
        <button className="onboard-skip" onClick={onClose}>Skip guide</button>
      </div>
    </div>
  );
}

export function useOnboarding(openCondition: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!openCondition) return;
    const seen = localStorage.getItem('neches-onboarding-seen') === '1';
    if (!seen) setOpen(true);
  }, [openCondition]);
  const close = () => {
    try { localStorage.setItem('neches-onboarding-seen', '1'); } catch { /* ignore */ }
    setOpen(false);
  };
  return { open, close };
}
