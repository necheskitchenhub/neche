import { useMemo, useState, useEffect } from 'react';
import { ArrowRight, Search, X, ShoppingBag, Printer, CheckCircle2, Minus, Plus, Phone, CreditCard, Store } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import type { MenuItem, Order } from '../../types/admin';

type PosReceipt = { order: Order; paymentMethod: string; channel: string; discount: number; outletName: string; reference: string };

type PosProps = {
  menuItems: MenuItem[];
  category: string;
  setCategory: (v: string) => void;
  query: string;
  setQuery: (v: string) => void;
  cart: { item: MenuItem; qty: number }[];
  addToCart: (item: MenuItem) => void;
  setCart: Dispatch<SetStateAction<{ item: MenuItem; qty: number }[]>>;
  customerName: string;
  setCustomerName: (v: string) => void;
  createOrder: (opts?: { outletName?: string; discount?: number; paymentMethod?: string; channel?: string; customerName?: string; customerPhone?: string; stayOnPos?: boolean }) => Promise<PosReceipt | null>;
  cartTotal: number;
  money: (n: number) => string;
  outletNames?: string[];
  flash?: (m: string) => void;
};

const PAYMENT_METHODS = ['Cash & carry', 'Card (POS terminal)', 'Bank transfer'];
const ORDER_CHANNELS = ['Walk-in', 'Glovo', 'Heyfood', 'Other food apps'];

export function PosPage({ menuItems, category, setCategory, query, setQuery, cart, addToCart, setCart, customerName, setCustomerName, createOrder, cartTotal, money, outletNames = [], flash }: PosProps) {
  const available = useMemo(() => menuItems.filter((m) => m.available !== false), [menuItems]);
  const categories = useMemo(() => ['All', ...Array.from(new Set(available.map((m) => m.category).filter(Boolean)))], [available]);
  const [outletName, setOutletName] = useState(outletNames[0] || 'UI Main Gate');
  const [paymentMethod, setPaymentMethod] = useState('Cash & carry');
  const [channel, setChannel] = useState('Walk-in');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discount, setDiscount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<PosReceipt | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  useEffect(() => {
    if (receipt) {
      const t = setTimeout(() => window.print(), 500);
      return () => clearTimeout(t);
    }
  }, [receipt]);

  const discountNum = Math.max(0, Math.min(Number(discount) || 0, cartTotal));
  const totalDue = Math.max(cartTotal - discountNum, 0);

  const checkout = async () => {
    if (!cart.length || submitting) return;
    setSubmitting(true);
    try {
      const result = await createOrder({
        outletName: outletName || outletNames[0] || 'UI Main Gate',
        discount: discountNum,
        paymentMethod,
        channel,
        customerName: customerName || undefined,
        customerPhone: customerPhone || undefined,
        stayOnPos: true,
      });
      if (result) {
        setReceipt(result);
        setDiscount('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-content chef-pos-page">
      <div className="chef-page-heading">
        <div><span className="chef-kicker">CHEF · POINT OF SALE</span><h2>Walk-in sale</h2><p>Choose items, review the cart and complete a cash & carry order.</p></div>
        <span className="chef-pos-live"><span>●</span> Live menu</span>
      </div>
      <div className="chef-pos-layout">
        <section className="panel menu-picker chef-pos-menu">
          <div className="chef-pos-heading">
            <div>
              <h3>Build an order</h3>
              <p>Select items to add them to the order.</p>
            </div>
            <span>{available.length} available</span>
          </div>
          <div className="searchbox menu-search">
            <Search size={16} />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a dish..." />
          </div>
          <div className="category-pills">
            {categories.map(c => (
              <button className={category === c ? 'chosen' : ''} onClick={() => setCategory(c)} key={c}>
                {c}
              </button>
            ))}
          </div>
          <div className="menu-grid chef-pos-menu-grid">
            {available.filter(m => (category === 'All' || m.category === category) && m.name.toLowerCase().includes(query.toLowerCase())).map((m, i) => (
              <button className="menu-card" key={m.id || m.name} onClick={() => addToCart(m)}>
                {m.image_url
                  ? <img src={m.image_url} alt={m.name} style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 8 }} />
                  : <div className={'menu-emoji emoji-' + i}>{['🍛', '🍚', '🥘', '🍗', '🍖', '🍌', '🥤', '🍲'][i]}</div>}
                <div className="menu-card-copy"><b>{m.name}</b><small>{m.description}</small><strong>{money(m.price)}</strong></div>
                <span className="add-circle"><span>+</span></span>
              </button>
            ))}
          </div>
          {available.length === 0 && <p style={{ color: '#9aaa9f' }}>No available products. Mark items available in Kitchen display first.</p>}
        </section>

      </div>

      {cart.length > 0 && !cartOpen && (
        <button className="chef-pos-floating-cart" onClick={() => setCartOpen(true)}>
          <span><ShoppingBag size={18} /><b>{cart.reduce((n, item) => n + item.qty, 0)} items</b></span>
          <strong>{money(cartTotal)}</strong>
          <span>Checkout <ArrowRight size={16} /></span>
        </button>
      )}

      {cartOpen && (
        <div className="chef-pos-drawer-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}>
          <section className="chef-pos-drawer" role="dialog" aria-modal="true" aria-label="Walk-in checkout">
            <div className="chef-pos-drawer-head"><div><span>CASH & CARRY</span><h3>Checkout</h3><p>{cart.reduce((n, item) => n + item.qty, 0)} items selected</p></div><button onClick={() => setCartOpen(false)} aria-label="Close checkout"><X size={18} /></button></div>
            <div className="chef-pos-fields">
              <label><span>Outlet</span><select value={outletName} onChange={(e) => setOutletName(e.target.value)} disabled={outletNames.length <= 1}>{(outletNames.length ? outletNames : ['UI Main Gate', 'UI Second Gate']).map((o) => <option key={o}>{o}</option>)}</select>{outletNames.length <= 1 && <small>Fixed outlet</small>}</label>
              <label><span>Customer name <small>optional</small></span><input value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Walk-in customer" /></label>
              <label><span><Phone size={14} /> Customer phone</span><input value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="08012345678" /></label>
              <label><span>Payment method</span><select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
              <label><span><Store size={14} /> Order source</span><select value={channel} onChange={(e) => setChannel(e.target.value)}>{ORDER_CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label><span>Discount <small>₦</small></span><input type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></label>
            </div>
            <div className="chef-pos-drawer-items">
              {cart.map((line) => (
                <div className="chef-pos-drawer-line" key={line.item.name}>
                  <div><b>{line.item.name}</b><small>{money(line.item.price)} each</small></div>
                  <div className="qty-control"><button onClick={() => setCart(old => old.map(item => item.item.name === line.item.name ? { ...item, qty: Math.max(0, item.qty - 1) } : item).filter(item => item.qty > 0))}><Minus size={13} /></button><b>{line.qty}</b><button onClick={() => addToCart(line.item)}><Plus size={13} /></button></div>
                  <strong>{money(line.item.price * line.qty)}</strong>
                </div>
              ))}
            </div>
            <div className="cart-summary"><div><span>Subtotal</span><b>{money(cartTotal)}</b></div><div><span>Discount</span><b>−{money(discountNum)}</b></div><div className="cart-total"><span>Total due</span><strong>{money(totalDue)}</strong></div></div>
            <button className="chef-pos-submit" onClick={() => void checkout()} disabled={!cart.length || submitting}><CheckCircle2 size={16} /> {submitting ? 'Recording sale…' : `Complete ${paymentMethod} payment`}</button>
            <p className="chef-pos-note">The walk-in sale and payment are saved to the live database.</p>
          </section>
        </div>
      )}

      {receipt && (
        <div className="chef-pos-receipt-overlay">
          <section className="chef-pos-receipt" id="pos-receipt">
            <span className="chef-pos-receipt-icon"><CheckCircle2 size={26} /></span>
            <span>SALE COMPLETE</span>
            <h3>POS Receipt</h3>
            <div className="chef-pos-receipt-meta">
              <div><span>Ref</span><b>{receipt.reference}</b></div>
              <div><span>Outlet</span><b>{receipt.outletName}</b></div>
              <div><span>Channel</span><b>{receipt.channel}</b></div>
              <div><span>Payment</span><b>{receipt.paymentMethod}</b></div>
            </div>
            <div style={{ borderBottom: '1px solid #ccc', paddingBottom: 6, marginBottom: 6 }}>
              {Array.isArray(receipt.order.items) ? receipt.order.items.map((it: any) => (
                <div key={it.name} style={{ fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                  <span>{it.qty}x {it.name}</span><strong>{money(it.price * it.qty)}</strong>
                </div>
              )) : <span>{receipt.order.items}</span>}
            </div>
            {receipt.discount > 0 && <div><span>Discount</span><b>−{money(receipt.discount)}</b></div>}
            <div className="chef-pos-receipt-total"><span>Total paid</span><strong>{money(receipt.order.total)}</strong></div>
            <p className="chef-pos-receipt-note">Thank you for your purchase — Neche's Kitchen</p>
            <button className="chef-pos-submit" onClick={() => setTimeout(() => window.print(), 300)}><Printer size={15} /> Print receipt</button>
            <button className="chef-pos-next" onClick={() => { setReceipt(null); setCartOpen(false); flash?.('Ready for the next customer.'); }}>Done — next customer <ArrowRight size={15} /></button>
          </section>
        </div>
      )}
    </div>
  );
}
