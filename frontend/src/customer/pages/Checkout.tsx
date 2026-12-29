import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, ChefHat, Copy, Download, Map, PackageCheck, ShoppingBag, Truck, X, ChevronDown } from 'lucide-react';
import { AddressAutocomplete } from './AddressAutocomplete';
import { downloadReceiptPdf } from '../../lib/receiptPdf';

export type ReceiptSnapshot = {
  orderId: string;
  trackingCode: string;
  customerName: string;
  phone: string;
  outlet: string;
  fulfilment: string;
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  createdAt: string;
  qrCode?: string;
};

type CheckoutPageProps = {
  outlet: string;
  storeSelected: boolean;
  setStoreSelected: (v: boolean) => void;
  setOutlet: (o: string) => void;
  outletMenu: boolean;
  setOutletMenu: (m: boolean) => void;
  fulfilment: 'Pickup' | 'Delivery';
  customerName: string;
  phone: string;
  address: string;
  addressLat?: number | null;
  addressLon?: number | null;
  hostel?: string;
  blockRoom?: string;
  landmark?: string;
  deliveryInstructions?: string;
  notes: string;
  setNotes: (v: string) => void;
  subtotal: number;
  delivery: number;
  notice: string;
  onClose: () => void;
  onSetFulfilment: (f: 'Pickup' | 'Delivery') => void;
  onSetCustomerName: (v: string) => void;
  onSetPhone: (v: string) => void;
  onSetAddress: (v: string) => void;
  onSetAddressLat: (v: number | null) => void;
  onSetAddressLon: (v: number | null) => void;
  onSetHostel: (v: string) => void;
  onSetBlockRoom: (v: string) => void;
  onSetLandmark: (v: string) => void;
  onSetDeliveryInstructions: (v: string) => void;
  geoapifyApiKey?: string;
  addressSuggestions?: string[];
  onPlaceOrder: () => void | Promise<void>;
  onBack: () => void;
  orderPlaced: boolean;
  trackingCode?: string;
  placingOrder?: boolean;
  outlets?: { id: string; name: string }[];
  email?: string;
  onSetEmail?: (v: string) => void;
  paymentEnabled?: boolean;
  onPayNow?: () => void | Promise<void>;
  promoCode?: string;
  onSetPromoCode?: (v: string) => void;
  paymentVerified?: boolean;
  paymentReference?: string;
  receipt?: ReceiptSnapshot | null;
  isGuest?: boolean;
  verifyingPayment?: boolean;
}

const money = (n: number) => '₦' + n.toLocaleString('en-NG');

export function CheckoutPage({
  outlet,
  storeSelected,
  setStoreSelected,
  setOutlet,
  outletMenu,
  setOutletMenu,
  fulfilment,
  customerName,
  phone,
  address,
  addressLat = null,
  addressLon = null,
  hostel = '',
  blockRoom = '',
  landmark = '',
  deliveryInstructions = '',
  notes,
  setNotes,
  subtotal,
  delivery,
  notice,
  onClose,
  onSetFulfilment,
  onSetCustomerName,
  onSetPhone,
  onSetAddress,
  onSetAddressLat,
  onSetAddressLon,
  onSetHostel,
  onSetBlockRoom,
  onSetLandmark,
  onSetDeliveryInstructions,
  geoapifyApiKey = '',
  addressSuggestions = [],
  onPlaceOrder,
  onBack,
  orderPlaced,
  trackingCode,
  placingOrder,
  outlets,
  email = '',
  onSetEmail,
  paymentEnabled,
  onPayNow,
  promoCode = '',
  onSetPromoCode,
  paymentVerified,
  paymentReference,
  receipt,
  isGuest = false,
  verifyingPayment = false,
}: CheckoutPageProps) {
  const navigate = useNavigate();
  const outletNames = outlets && outlets.length ? outlets.map((o) => o.name) : ['UI Main Gate', 'UI Second Gate'];
  // Show the verified order receipt immediately. Guest registration is
  // offered only after the customer dismisses the receipt.
  const [showReceipt, setShowReceipt] = useState(Boolean(paymentVerified && receipt));
  const [showAccountPrompt, setShowAccountPrompt] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [trackingCopied, setTrackingCopied] = useState(false);
  const [trackingCopyError, setTrackingCopyError] = useState(false);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  const handleDownloadReceipt = async () => {
    if (!receipt || downloadingReceipt) return;
    setDownloadingReceipt(true);
    setDownloadError('');
    try {
      await downloadReceiptPdf({
        ...receipt,
        email: email || undefined,
        address: address || undefined,
        paymentReference: paymentReference || undefined,
      });
    } catch (err) {
      console.error('Receipt download failed:', err);
      setDownloadError('Could not download receipt. Please try again.');
    } finally {
      setDownloadingReceipt(false);
    }
  };

  useEffect(() => {
    if (!paymentVerified) {
      setShowReceipt(false);
      setShowAccountPrompt(false);
      setDismissed(false);
      return;
    }

    setShowReceipt(Boolean(receipt));
    setShowAccountPrompt(false);
    setDismissed(false);
    setTrackingCopied(false);
    setTrackingCopyError(false);
  }, [paymentVerified, receipt?.orderId]);

  const dismissReceipt = () => {
    setDismissed(true);
    if (isGuest) {
      setShowAccountPrompt(true);
      return;
    }
    navigate('/dashboard');
  };

  const copyTrackingCode = async () => {
    try {
      await navigator.clipboard.writeText(receipt?.trackingCode ?? '');
      setTrackingCopied(true);
      setTrackingCopyError(false);
    } catch {
      setTrackingCopied(false);
      setTrackingCopyError(true);
    }
  };

  return (
    <div className="overlay">
      <section className={`checkout-modal${paymentVerified && !dismissed ? ' checkout-modal-receipt' : ''}`}>
        <div className="panel-head">
          <div>
            <span className="eyebrow">ALMOST THERE</span>
            <h2>Checkout</h2>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X />
          </button>
        </div>
        {orderPlaced ? (
          paymentVerified ? (
            !dismissed ? (
              <div className="receipt-success-state">
                {showReceipt && receipt ? (
                  <>
                    <article className="receipt-box" aria-label="Payment receipt">
                      <header className="receipt-header">
                        <div className="receipt-brand-mark"><img src="/logo.png" alt="Neche's Kitchen" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: '50%' }} /></div>
                        <div className="receipt-brand">NECHE'S KITCHEN</div>
                        <p className="receipt-tagline">Deliciously Made, Beautifully Served</p>
                        <p className="receipt-location">{receipt.outlet}<span>University of Ibadan</span></p>
                        <div className="receipt-divider" />
                      </header>

                      <section className="receipt-success">
                        <span className="receipt-success-icon"><Check size={23} strokeWidth={2.5} /></span>
                        <div>
                          <h3>PAYMENT SUCCESSFUL</h3>
                          <p>Your payment has been received and your order is confirmed.</p>
                        </div>
                        <span className="receipt-paid-badge">PAID</span>
                      </section>

                      <section className="receipt-meta" aria-label="Order information">
                        <div className="receipt-meta-card receipt-tracking">
                          <span>TRACKING CODE</span>
                          <div>
                            <strong>{receipt.trackingCode}</strong>
                            <button type="button" onClick={() => void copyTrackingCode()} aria-label="Copy tracking code" aria-live="polite">
                              <Copy size={14} /> {trackingCopied ? 'Copied' : trackingCopyError ? 'Copy failed' : 'Copy'}
                            </button>
                          </div>
                        </div>
                        <div className="receipt-meta-card"><span>ORDER REFERENCE</span><strong>{receipt.orderId}</strong></div>
                        <div className="receipt-meta-card"><span>ORDER DATE &amp; TIME</span><strong>{new Date(receipt.createdAt).toLocaleString('en-NG')}</strong></div>
                        <div className="receipt-meta-card"><span>CUSTOMER</span><strong>{receipt.customerName}</strong></div>
                        <div className="receipt-meta-card"><span>PHONE</span><strong>{receipt.phone}</strong></div>
                        {email && <div className="receipt-meta-card"><span>EMAIL</span><strong>{email}</strong></div>}
                        <div className="receipt-meta-card"><span>OUTLET</span><strong>{receipt.outlet}</strong></div>
                        <div className="receipt-meta-card"><span>FULFILMENT</span><strong>{receipt.fulfilment}</strong></div>
                        {receipt.fulfilment === 'Delivery' && address && (
                          <div className="receipt-meta-card receipt-meta-wide"><span>DELIVERY ADDRESS</span><strong>{address}</strong></div>
                        )}
                      </section>

                      <section className="receipt-items" aria-label="Ordered items">
                        <div className="receipt-item-row receipt-item-heading">
                          <span>ITEM</span><span>QTY</span><span>UNIT PRICE</span><span>TOTAL</span>
                        </div>
                        {receipt.items.map((it, i) => (
                          <div className="receipt-item-row" key={`${it.name}-${i}`}>
                            <span className="receipt-item-name">{it.name}</span>
                            <span className="receipt-item-qty">{it.qty}</span>
                            <span className="receipt-item-money">{money(it.price)}</span>
                            <span className="receipt-item-money">{money(it.qty * it.price)}</span>
                          </div>
                        ))}
                      </section>

                      <section className="receipt-summary" aria-label="Payment summary">
                        <div className="receipt-row"><span>Subtotal</span><span>{money(receipt.subtotal)}</span></div>
                        <div className="receipt-row"><span>Delivery fee</span><span>{money(receipt.deliveryFee)}</span></div>
                        {receipt.discount > 0 && <div className="receipt-row"><span>Discount</span><span>−{money(receipt.discount)}</span></div>}
                        <div className="receipt-total receipt-row"><span>TOTAL PAID</span><strong>{money(receipt.total)}</strong></div>
                      </section>

                      <section className="receipt-payment">
                        <div><span>PAYMENT STATUS</span><strong>PAID</strong></div>
                        {paymentReference && <div><span>PAYMENT REFERENCE</span><strong>{paymentReference}</strong></div>}
                      </section>

                      <p className="receipt-thanks">Thank you for choosing Neche's Kitchen. We appreciate your order!</p>
                      {receipt.qrCode && (
                        <section className="receipt-qr">
                          <img src={receipt.qrCode} alt="Order confirmation QR code" />
                          <div><strong>ORDER CONFIRMATION QR</strong><span>Present this code for pickup or delivery confirmation.</span></div>
                        </section>
                      )}
                      {isGuest && <p className="receipt-account-note">Don't have an account with us yet? Create one to track your orders and check out faster.</p>}
                      <footer className="receipt-footer">
                        <strong>NECHE'S KITCHEN</strong>
                        <span>Thank you for dining with us.</span>
                        <small>Please retain this receipt for order tracking.</small>
                      </footer>
                    </article>
                    {downloadError && <p className="form-notice" role="alert" style={{ marginTop: 10 }}>{downloadError}</p>}
                    <div className="receipt-actions">
                      <button type="button" className="receipt-print-button" onClick={() => void handleDownloadReceipt()} disabled={downloadingReceipt}>
                        <Download size={16} /> {downloadingReceipt ? 'DOWNLOADING…' : 'DOWNLOAD RECEIPT'}
                      </button>
                      <button className="receipt-done-button" onClick={dismissReceipt}>
                        DONE <ArrowRight size={16} />
                      </button>
                    </div>
                  </>
        ) : verifyingPayment ? (
          <div className="success-state">
            <span className="success-icon">
              <ArrowRight size={34} />
            </span>
            <h2>Verifying payment…</h2>
            <p>Please wait while we confirm your payment. You’ll be taken to your receipt shortly.</p>
          </div>
        ) : (
                  <>
                    <span className="success-icon"><PackageCheck size={34} /></span>
                    <h2>Payment successful</h2>
                    <p>Your payment has been confirmed and your order is being prepared.</p>
                    <div className="receipt-actions">
                      <button className="receipt-done-button" onClick={dismissReceipt}>DONE <ArrowRight size={16} /></button>
                    </div>
                  </>
                )}
              </div>
            ) : showAccountPrompt ? (
              <div className="receipt-account-prompt" role="dialog" aria-modal="true" aria-labelledby="receipt-account-title">
                <span className="receipt-account-icon"><ChefHat size={22} /></span>
                <span className="receipt-account-eyebrow">A LITTLE SOMETHING EXTRA</span>
                <h2 id="receipt-account-title">Make your next order even easier</h2>
                <p>Create an account to track orders and check out faster. Your receipt is ready whenever you need it.</p>
                <button className="receipt-print-button" onClick={() => navigate('/register')}>
                  CREATE AN ACCOUNT <ArrowRight size={16} />
                </button>
                <button className="receipt-done-button" onClick={onBack}>CONTINUE TO MENU <ArrowRight size={16} /></button>
              </div>
            ) : null
          ) : (
          <div className="success-state">
            <span className="success-icon">
              <PackageCheck size={34} />
            </span>
            <h2>Order details received!</h2>
            <p>
              Your order has been sent to the kitchen
              {trackingCode ? (
                <>
                  {' '}— tracking code <b>{trackingCode}</b>. Use it on the
                  Track an order page to follow preparation and delivery.
                </>
              ) : (
                '.'
              )}{' '}
              Payment is confirmed automatically by the app when you pay online. For pay-at-outlet orders, staff mark it paid at the counter.
            </p>
            {notice && <p className="form-notice">{notice}</p>}
            {paymentEnabled && onPayNow && (
              <button className="primary-btn" onClick={() => void onPayNow()} style={{ marginBottom: 10 }}>
                Pay now securely <ArrowRight size={16} />
              </button>
            )}
            <button
              className="primary-btn"
              onClick={onBack}
            >
              Back to menu <ArrowRight size={16} />
            </button>
          </div>
          )
        ) : (
          <>
            <div className="checkout-outlet">
              <Map size={16} />
              <button
                className="outlet-picker"
                onClick={() => setOutletMenu(!outletMenu)}
              >
                <span>{storeSelected ? outlet : 'Select your outlet'}</span>
                <ChevronDown size={15} />
              </button>
              {outletMenu && (
                <div className="outlet-dropdown">
                  {outletNames.map((name) => (
                    <button key={name} onClick={() => { setOutlet(name); setStoreSelected(true); setOutletMenu(false); }}>
                      {name} <small>University of Ibadan</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="fulfilment-toggle">
              <button
                className={fulfilment === 'Pickup' ? 'selected' : ''}
                onClick={() => onSetFulfilment('Pickup')}
              >
                <ShoppingBag size={17} /> Pickup
              </button>
              <button
                className={fulfilment === 'Delivery' ? 'selected' : ''}
                onClick={() => onSetFulfilment('Delivery')}
              >
                <Truck size={17} /> Delivery
              </button>
            </div>
            <small className="fulfilment-hint">
              {fulfilment === 'Pickup'
                ? 'You collect your order yourself at the selected outlet. No rider is dispatched.'
                : 'A rider delivers to the address you provide. A delivery fee applies.'}
            </small>
            <div className="form-grid">
              <label>
                Your name
                <input
                  value={customerName}
                  onChange={e => onSetCustomerName(e.target.value)}
                  placeholder="e.g. Seyi Olatunji"
                />
              </label>
              <label>
                Phone number
                <input
                  value={phone}
                  onChange={e => onSetPhone(e.target.value)}
                  placeholder="080..."
                />
              </label>
              <label>
                Email (optional, for order updates)
                <input
                  type="email"
                  value={email}
                  onChange={e => onSetEmail?.(e.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <label>
                Promo code (optional)
                <input
                  value={promoCode}
                  onChange={e => onSetPromoCode?.(e.target.value)}
                  placeholder="e.g. WELCOME10"
                />
              </label>
              {fulfilment === 'Delivery' && (
                <>
                  <label className="full-field">
                    Delivery address
                    <AddressAutocomplete
                      value={address}
                      onChange={onSetAddress}
                      onSelect={(sel) => {
                        onSetAddress(sel.formatted);
                        onSetAddressLat(sel.lat);
                        onSetAddressLon(sel.lon);
                      }}
                      apiKey={geoapifyApiKey}
                      customOptions={addressSuggestions}
                    />
                  </label>
                </>
              )}
              <label className="full-field">
                Order notes (optional)
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="e.g. Extra pepper, package separately..."
                  rows={2}
                />
              </label>
            </div>
            <div className="checkout-total">
              <span>Order total (estimate)</span>
              <b>{money(subtotal + delivery)}</b>
            </div>
            {notice && <p className="form-notice">{notice}</p>}
            <button
              className="primary-btn checkout-btn"
              onClick={() => void onPlaceOrder()}
              disabled={placingOrder}
            >
              {placingOrder ? 'Sending to the kitchen…' : 'Place order'} <ArrowRight size={17} />
            </button>
            <p className="secure-note">
              Your order goes straight to the kitchen. Payment details are confirmed at the outlet.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
