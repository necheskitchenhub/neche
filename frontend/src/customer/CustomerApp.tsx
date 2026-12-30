import { useMemo, useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CookingPot,
  CircleUserRound,
  ShoppingBag,
  Menu as MenuIcon,
  X,
  Instagram,
  Facebook,
  Map,
} from 'lucide-react';
import { NavLink, Routes, Route, useNavigate, Navigate, useLocation } from 'react-router-dom';
import { HomePage } from './pages/Home';
import { MenuPage } from './pages/Menu';
import { CartPage } from './pages/Cart';
import { CheckoutPage } from './pages/Checkout';
import type { ReceiptSnapshot } from './pages/Checkout';
import { TrackingPage } from './pages/Tracking';
import { AccountPage } from './pages/Account';
import { DashboardPage } from './pages/Dashboard';
import { OrdersPage } from './pages/Orders';
import { LoyaltyPage } from './pages/Loyalty';
import { LocationsPage } from './pages/Locations';
import type { CartLine, Food, OutletOption } from './types';
import { menuApi, outletsApi, ordersApi, paymentsApi, cartApi, mapMenuItemToFood } from '../lib/api';
import { loadSiteContent, getSiteContent } from '../shared/siteContent';
import type { SiteContent } from '../shared/siteContent';
import { useAuth } from '../lib/AuthContext';
import { ReviewPopup } from '../shared/ReviewPopup';
import { WhatsAppJoinPopup, useWhatsAppPopup } from '../shared/WhatsAppJoinPopup';
import { OnboardingGuide, useOnboarding } from '../shared/OnboardingGuide';
import { SupportWidget } from '../shared/SupportWidget';

const foods: Food[] = [
  {
    id: 1,
    name: 'Jollof Rice & Chicken',
    description: 'Smoky party jollof, grilled chicken and fresh slaw.',
    price: 4200,
    category: 'Rice',
    tag: 'Bestseller',
    image:
      'https://images.unsplash.com/photo-1604329760661-e71dc83f8f26?auto=format&fit=crop&w=900&q=85',
    popular: true,
  },
  {
    id: 2,
    name: 'Ofada Rice & Ayamase',
    description: 'Local ofada rice with our signature green pepper sauce.',
    price: 4800,
    category: 'Rice',
    image:
      'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=900&q=85',
    popular: true,
  },
  {
    id: 3,
    name: 'Fried Rice & Turkey',
    description: 'Colourful vegetable fried rice with tender turkey.',
    price: 5200,
    category: 'Rice',
    tag: 'Popular',
    image:
      'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=900&q=85',
  },
  {
    id: 4,
    name: 'Chicken Shawarma',
    description: 'Warm flatbread, seasoned chicken, crunchy vegetables.',
    price: 3500,
    category: 'Small chops',
    image:
      'https://images.unsplash.com/photo-1529006557810-274b9b2fc783?auto=format&fit=crop&w=900&q=85',
  },
  {
    id: 5,
    name: 'Peppered Gizzard',
    description: 'Sautéed gizzard tossed in a rich pepper mix.',
    price: 3000,
    category: 'Small chops',
    image:
      'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=900&q=85',
  },
  {
    id: 6,
    name: 'Pounded Yam & Egusi',
    description: 'Soft pounded yam served with rich melon seed soup.',
    price: 5500,
    category: 'Swallow',
    image:
      'https://images.unsplash.com/photo-1604329760661-e71dc83f8f26?auto=format&fit=crop&w=900&q=85',
  },
  {
    id: 7,
    name: 'Amala & Ewedu',
    description: 'Classic amala with ewedu, gbegiri and stew.',
    price: 4500,
    category: 'Swallow',
    image:
      'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=85',
  },
  {
    id: 8,
    name: 'Zobo',
    description: 'Chilled hibiscus drink with a hint of ginger.',
    price: 1000,
    category: 'Drinks',
    image:
      'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=900&q=85',
  },
  {
    id: 9,
    name: 'Chapman',
    description: 'Our refreshing Nigerian fruit cocktail.',
    price: 1800,
    category: 'Drinks',
    image:
      'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=900&q=85',
  },
];

const money = (n: number) => '₦' + n.toLocaleString('en-NG');
const categories = ['All', 'Rice', 'Swallow', 'Small chops', 'Drinks'];

export function CustomerApp() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout, ready } = useAuth();
  const accountHome = user?.role === 'customer' ? '/dashboard' : '/';
  const isCartOrCheckout = location.pathname === '/cart' || location.pathname === '/checkout';
  const isAccountPage = user
    ? ['/dashboard', '/orders', '/loyalty', '/account', '/menu'].includes(location.pathname)
    : false;
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [foodsState, setFoodsState] = useState<Food[]>(foods);
  const [outlets, setOutlets] = useState<OutletOption[]>([]);
  const [siteContent, setSiteContent] = useState<SiteContent>(() => getSiteContent());
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartReady, setCartReady] = useState(false);
  const cartSessionRef = useRef<string | null>(null);
  const [outlet, setOutlet] = useState('');
  const [storeSelected, setStoreSelected] = useState(false);
  const [outletMenu, setOutletMenu] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!mobileMenu) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (navRef.current && !navRef.current.contains(target)) {
        setMobileMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [mobileMenu]);
  const [accountOpen, setAccountOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const UI_HOSTELS = ['Independence Hall', 'Queen Idia Hall', 'Tedder Hall', 'Mellanby Hall', 'Kuti Hall', 'Bello Hall', 'Alexander Brown Hall', 'Sultan Bello Hall', 'Amina Hall', 'Obafemi Awolowo Hall'];

  const [address, setAddress] = useState('');
  const [addressLat, setAddressLat] = useState<number | null>(null);
  const [addressLon, setAddressLon] = useState<number | null>(null);
  const [hostel, setHostel] = useState('');
  const [blockRoom, setBlockRoom] = useState('');
  const [landmark, setLandmark] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [notes, setNotes] = useState('');
  const [fulfilment, setFulfilment] = useState<'Pickup' | 'Delivery'>('Pickup');
  const [notice, setNotice] = useState('');
  const [isExiting, setIsExiting] = useState(false);
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [trackingCode, setTrackingCode] = useState('');
  const [lastOrderId, setLastOrderId] = useState('');
  const [paymentEnabled, setPaymentEnabled] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [paymentReference, setPaymentReference] = useState('');
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptSnapshot | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const onboarding = useOnboarding(Boolean(user));
  const prevOnboardingOpen = useRef(onboarding.open);
  useEffect(() => {
    if (prevOnboardingOpen.current && !onboarding.open && user) {
      const seen = localStorage.getItem('neches-whatsapp-popup-seen') === '1';
      if (!seen) setWhatsappOpen(true);
    }
    prevOnboardingOpen.current = onboarding.open;
  }, [onboarding.open, user]);

  // Show WhatsApp join popup once after first login.
  useEffect(() => {
    if (!user) return;
    const seenOnboarding = localStorage.getItem('neches-onboarding-seen') === '1';
    if (!seenOnboarding) return;
    const seen = localStorage.getItem('neches-whatsapp-popup-seen') === '1';
    if (!seen) setWhatsappOpen(true);
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    setCustomerName(user.name || '');
    setPhone(user.phone || '');
    setEmail(user.email || '');
  }, [user?.id, user?.name, user?.phone, user?.email]);

  // Load live catalog, outlets and site content from the backend.
  // Any failure keeps the built-in demo catalog so the site never breaks offline.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [menu, outletList] = await Promise.all([menuApi.list(), outletsApi.list()]);
        if (cancelled) return;
        const available = (menu || []).filter((m) => m.available !== false);
        setFoodsState(available.map(mapMenuItemToFood));
        if (outletList && outletList.length) {
          const active = outletList.filter((o) => !o.archived_at && o.status !== 'Archived');
          setOutlets(active.map((o) => ({ id: o.id, name: o.name, address: o.address, phone: o.phone, hours: o.hours, status: o.status })));
        }
      } catch { /* offline/demo fallback stays active */ }
      try {
        const content = await loadSiteContent();
        if (!cancelled) setSiteContent(content);
      } catch { /* local defaults stay */ }
      try {
        const pay = await paymentsApi.config();
        if (!cancelled) setPaymentEnabled(Boolean(pay.enabled));
      } catch { /* online payment stays hidden offline */ }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setCartReady(false);
    cartApi.get(cartSessionRef.current).then((saved) => {
      if (cancelled) return;
      cartSessionRef.current = saved.sessionId;
      setCart((saved.items || []).map((line) => ({
        food: {
          id: String(line.food.id),
          name: String(line.food.name || ''),
          description: String(line.food.description || ''),
          price: Number(line.food.price) || 0,
          category: String(line.food.category || ''),
          tag: line.food.tag ? String(line.food.tag) : undefined,
          image: String(line.food.image || ''),
          popular: Boolean(line.food.popular),
        },
        qty: Number(line.qty) || 1,
      })));
      const checkout = saved.checkout || {};
      if (typeof checkout.customerName === 'string') setCustomerName(checkout.customerName);
      if (typeof checkout.phone === 'string') setPhone(checkout.phone);
      if (typeof checkout.email === 'string') setEmail(checkout.email);
      if (typeof checkout.address === 'string') setAddress(checkout.address);
      if (typeof checkout.outlet === 'string') setOutlet(checkout.outlet);
      if (typeof checkout.outlet === 'string' && checkout.outlet) setStoreSelected(true);
      setFulfilment(saved.fulfilment);
      setCartReady(true);
    }).catch(() => {
      if (!cancelled) {
        setNotice('Could not load your saved order. Please try again.');
        setCartReady(true);
      }
    });
    return () => { cancelled = true; };
  }, [user?.id]);

  useEffect(() => {
    if (!cartReady) return;
    const timer = window.setTimeout(() => {
      cartApi.save({
        items: cart,
        outlet,
        fulfilment,
        checkout: { customerName, phone, email, address },
      }, cartSessionRef.current).then((saved) => {
        cartSessionRef.current = saved.sessionId;
      }).catch(() => setNotice('Could not save your order. Please check your connection.'));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [cart, outlet, fulfilment, customerName, phone, email, address, cartReady]);

  // Returning from the payment provider: verify server-side and load the
  // authoritative receipt from the database.
  useEffect(() => {
    let cancelled = false;
    setVerifyingPayment(true);
    const params = new URLSearchParams(location.search);
    const referenceFromUrl = params.get('reference') || params.get('trref');
    // If no URL reference, check sessionStorage (Paystack redirect may strip query params).
    const pending = referenceFromUrl
      ? null
      : (() => {
          try { return JSON.parse(sessionStorage.getItem('neche_pending_payment') || 'null'); } catch { return null; }
        })();
    const reference = referenceFromUrl || pending?.reference;
    if (!reference) {
      setVerifyingPayment(false);
      return;
    }
    paymentsApi.verify(reference).then(async (res) => {
      if (cancelled) return;
      if (res.verified) {
        setPaymentVerified(true);
        setPaymentReference(reference);
        setNotice('');
        const result = await paymentsApi.receipt(reference);
        const order = result.order;
        const items = Array.isArray(order.items)
          ? (order.items as { name?: string; qty?: number; price?: number }[]).map((item) => ({
            name: String(item.name || 'Item'),
            qty: Number(item.qty) || 1,
            price: Number(item.price) || 0,
          }))
          : [];
        setReceipt({
          orderId: order.id,
          trackingCode: order.tracking_code || order.id,
          customerName: order.customer_name,
          phone: order.customer_phone || '',
          outlet: order.outlet_name,
          fulfilment: order.fulfilment || 'Pickup',
          items,
          subtotal: Number(order.subtotal) || 0,
          deliveryFee: Number(order.delivery_fee) || 0,
          discount: Number(order.discount) || 0,
          total: Number(order.total) || 0,
          createdAt: order.created_at || order.order_date || new Date().toISOString(),
          qrCode: order.qr_code || '',
        });
        setTrackingCode(order.tracking_code || order.id);
        setLastOrderId(order.id);
        setOrderPlaced(true);
        try { sessionStorage.removeItem('neche_pending_payment'); } catch { /* ignore */ }
      } else {
        setNotice('Payment could not be confirmed yet. You can complete it with the button below or pay at the outlet.');
      }
    }).catch(() => {
      setNotice('We could not confirm that payment yet. Please pay at the outlet or contact us.');
    }).finally(() => {
      if (cancelled) return;
      navigate(location.pathname, { replace: true });
      setVerifyingPayment(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fresh checkout every time the checkout page is entered — never show a
  // stale receipt from a previous order.
  useEffect(() => {
    if (location.pathname === '/checkout') {
      setOrderPlaced(false);
      setPaymentVerified(false);
      setPaymentReference('');
      setReceipt(null);
      setTrackingCode('');
      setVerifyingPayment(false);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (notice && !isExiting) {
      const timer = setTimeout(() => {
        setIsExiting(true);
        const exitTimer = setTimeout(() => {
          setNotice('');
          setIsExiting(false);
        }, 300);
        return () => clearTimeout(exitTimer);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [notice, isExiting]);

  const filtered = useMemo(
    () =>
      foodsState.filter(
        food =>
          (category === 'All' || food.category === category) &&
          (food.name.toLowerCase().includes(query.toLowerCase()) ||
            food.description.toLowerCase().includes(query.toLowerCase()))
      ),
    [category, query, foodsState]
  );
  const count = cart.reduce((sum, line) => sum + line.qty, 0);
  const subtotal = cart.reduce(
    (sum, line) => sum + line.food.price * line.qty,
    0
  );
  const delivery = fulfilment === 'Delivery' ? 1000 : 0;

  const add = (food: Food) =>
    setCart(current => {
      const found = current.find(line => line.food.id === food.id);
      return found
        ? current.map(line =>
            line.food.id === food.id ? { ...line, qty: line.qty + 1 } : line
          )
        : [...current, { food, qty: 1 }];
    });

  const changeQty = (id: string | number, delta: number) =>
    setCart(current =>
      current
        .map(line =>
          line.food.id === id ? { ...line, qty: line.qty + delta } : line
        )
        .filter(line => line.qty > 0)
    );

  const removeItem = (id: string | number) =>
    setCart(current => current.filter(line => line.food.id !== id));

  const placeOrder = async () => {
    if (
      !customerName.trim() ||
      !phone.trim() ||
      (fulfilment === 'Delivery' && !address.trim())
    ) {
      setNotice(
        'Please complete your name, phone number and delivery address (if applicable).'
      );
      return;
    }
    if (cart.length === 0) {
      setNotice('Your order is empty. Add items before checking out.');
      return;
    }
    if (!storeSelected) {
      setNotice('Please select your store before placing your order.');
      return;
    }
    setNotice('');
    setPlacingOrder(true);
    // Reset any stale checkout state from a previous order so the form starts fresh.
    setOrderPlaced(false);
    setPaymentVerified(false);
    setPaymentReference('');
    setReceipt(null);
    setTrackingCode('');
    setVerifyingPayment(false);
    try {
      const order = await ordersApi.create({
        customer_name: customerName.trim(),
        customer_phone: phone.trim(),
        customer_email: email.trim(),
        customer_address: address.trim(),
        address: address.trim(),
        fulfilment,
        notes: [notes.trim(), hostel.trim() && `Hostel/Building: ${hostel.trim()}`, blockRoom.trim() && `Block/Room: ${blockRoom.trim()}`, landmark.trim() && `Landmark: ${landmark.trim()}`, deliveryInstructions.trim() && `Delivery instructions: ${deliveryInstructions.trim()}`].filter(Boolean).join(' | '),
        channel: 'Website',
        outlet_name: outlet,
        promo_code: promoCode.trim() || undefined,
        idempotency_key: idempotencyKey,
        customer_lat: addressLat,
        customer_lng: addressLon,
        items: cart.map((line) => ({ id: line.food.id, name: line.food.name, qty: line.qty, price: line.food.price })),
      });
      const tracking = order.tracking_code || order.id;
      setTrackingCode(tracking);
      setLastOrderId(order.id);
      const snapshot: ReceiptSnapshot = {
        orderId: order.id,
        trackingCode: tracking,
        customerName: customerName.trim(),
        phone: phone.trim(),
        outlet,
        fulfilment,
        items: cart.map((line) => ({ name: line.food.name, qty: line.qty, price: line.food.price })),
        subtotal,
        deliveryFee: delivery,
        discount: Number(order.discount) || 0,
        total: Number(order.total) || subtotal + delivery,
        createdAt: new Date().toISOString(),
      };
      setReceipt(snapshot);
      setPromoCode('');
      setIdempotencyKey(`web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
      setCart([]);
      try {
        await cartApi.clear(cartSessionRef.current);
      } catch {
        setNotice('Your order was placed, but the saved basket could not be cleared.');
      }
      if (paymentEnabled) {
        try {
          const started = await paymentsApi.initialize({ order_id: order.id, email: email.trim() || undefined });
          // Persist pending payment state so the receipt loads immediately on
          // return from Paystack without flashing the checkout form.
          try {
            sessionStorage.setItem('neche_pending_payment', JSON.stringify({
              orderId: order.id,
              reference: started.authorization_url?.split('reference=').pop() || '',
              trackingCode: tracking,
              total: Number(order.total) || subtotal + delivery,
            }));
          } catch { /* sessionStorage unavailable */ }
          window.location.href = started.authorization_url;
          return;
        } catch {
          setNotice('Your order is placed, but online payment could not start. You can pay below or at the outlet.');
        }
      }
      setOrderPlaced(true);
    } catch (err) {
      setNotice(err instanceof Error ? `Could not place your order: ${err.message}` : 'Could not place your order. Please try again.');
    } finally {
      setPlacingOrder(false);
    }
  };

  return (
    <div className="site-shell">
      <div className="top-strip">
        <span>
          <span>🔥</span> Freshly prepared. Always worth the wait.
        </span>
        <span className="strip-right">
          Serving the University of Ibadan community
        </span>
      </div>
      <header className="header">
        <a className="brand" href={accountHome} onClick={e => { e.preventDefault(); navigate(accountHome); }} aria-label="Neche's Kitchen home">
          <span className="brand-mark">
            <img src="/logo.png" alt="Neche's Kitchen" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />
          </span>
          <span>
            neche's<span className="brand-second">kitchen</span>
            <small>GOOD FOOD. GOOD MOOD.</small>
          </span>
        </a>
        <nav ref={navRef} className={mobileMenu ? 'nav nav-open' : 'nav'}>
          {!user && (
            <>
              <NavLink to="/menu" onClick={() => setMobileMenu(false)} end>
                Our Menu
              </NavLink>
              <NavLink to="/story" onClick={() => setMobileMenu(false)}>
                Our Story
              </NavLink>
              <NavLink to="/locations" onClick={() => setMobileMenu(false)}>
                Locations
              </NavLink>
              <button
                className="nav-track"
                onClick={() => {
                  setReviewOpen(true);
                  setMobileMenu(false);
                }}
              >
                Drop a review <span>↗</span>
              </button>
              <button
                className="nav-track"
                onClick={() => {
                  navigate('/tracking');
                  setMobileMenu(false);
                }}
              >
                Track an order <span>↗</span>
              </button>
            </>
          )}
        </nav>
        <div className="header-actions">
            <button
              className="account-btn"
              onClick={() => user ? setAccountOpen((v) => !v) : navigate('/login')}
            >
              <span>👤</span>
              <span>{user ? user.name.split(' ')[0] : 'Account'}</span>
            </button>
            {user && accountOpen && (
              <div className="account-dropdown">
                <NavLink to="/dashboard" onClick={() => setAccountOpen(false)}>My Dashboard</NavLink>
                <NavLink to="/menu" onClick={() => setAccountOpen(false)}>Menu</NavLink>
                <NavLink to="/orders" onClick={() => setAccountOpen(false)}>My Orders</NavLink>
                <NavLink to="/loyalty" onClick={() => setAccountOpen(false)}>Loyalty & Rewards</NavLink>
                <NavLink to="/account" onClick={() => setAccountOpen(false)}>My Profile</NavLink>
                <button onClick={() => { logout(); setAccountOpen(false); navigate('/'); }}>Logout</button>
              </div>
            )}
          <NavLink to="/cart" className="cart-btn">
            <ShoppingBag size={18} />
            <span>My order</span>
            {count > 0 ? (
              <span className="cart-count">{count}</span>
            ) : (
              <span className="cart-count">0</span>
            )}
          </NavLink>
          {!user && (
            <button
              className="mobile-toggle"
              onClick={() => setMobileMenu(!mobileMenu)}
              aria-label="Toggle navigation"
            >
              {mobileMenu ? <X /> : <span>☰</span>}
            </button>
          )}
        </div>
      </header>

      <main>
        {notice && (
          <div className={`toast${isExiting ? ' exit' : ''}`} role="status">
            <span>✓</span>
            {notice}
            <button onClick={() => setNotice('')}>
              <X size={15} />
            </button>
          </div>
        )}
        {siteContent.announcement && (
          <div className="top-strip" role="status" style={{ justifyContent: 'center', textAlign: 'center' }}>
            <span>{siteContent.announcement}</span>
          </div>
        )}
        <Routes>
          <Route
            path="/"
            element={
              <HomePage
                foods={foodsState}
                outlets={outlets}
                content={siteContent}
                outlet={outlet}
                setOutlet={setOutlet}
                category={category}
                setCategory={setCategory}
                query={query}
                setQuery={setQuery}
                outletMenu={outletMenu}
                setOutletMenu={setOutletMenu}
                onAddToCart={add}
                onSetNotice={setNotice}
              />
            }
          />
          <Route
            path="/menu"
            element={
              <MenuPage
                foods={foodsState}
                outlets={outlets}
                content={siteContent}
                category={category}
                setCategory={setCategory}
                query={query}
                setQuery={setQuery}
                outlet={outlet}
                setOutlet={setOutlet}
                outletMenu={outletMenu}
                setOutletMenu={setOutletMenu}
                onAddToCart={add}
                onSetNotice={setNotice}
              />
            }
          />
          <Route
            path="/cart"
            element={
              <CartPage
                cart={cart}
                count={count}
                subtotal={subtotal}
                delivery={delivery}
                outlet={outlet}
                fulfilment={fulfilment}
                onChangeQty={changeQty}
                onRemove={removeItem}
                onCheckout={() => navigate('/checkout')}
                onClose={() => navigate(accountHome)}
                onExploreMenu={() => navigate('/menu')}
                onSetFulfilment={setFulfilment}
              />
            }
          />
          <Route
            path="/checkout"
            element={
              <CheckoutPage
                outlet={outlet}
                storeSelected={storeSelected}
                setStoreSelected={setStoreSelected}
                setOutlet={setOutlet}
                outletMenu={outletMenu}
                setOutletMenu={setOutletMenu}
                fulfilment={fulfilment}
                customerName={customerName}
                phone={phone}
                address={address}
                addressLat={addressLat}
                addressLon={addressLon}
                hostel={hostel}
                blockRoom={blockRoom}
                landmark={landmark}
                deliveryInstructions={deliveryInstructions}
                subtotal={subtotal}
                delivery={delivery}
                notice={notice}
                onClose={() => navigate(accountHome)}
                onSetFulfilment={setFulfilment}
                onSetCustomerName={setCustomerName}
                onSetPhone={setPhone}
                onSetAddress={setAddress}
                onSetAddressLat={setAddressLat}
                onSetAddressLon={setAddressLon}
                onSetHostel={setHostel}
                onSetBlockRoom={setBlockRoom}
                onSetLandmark={setLandmark}
                onSetDeliveryInstructions={setDeliveryInstructions}
                geoapifyApiKey={import.meta.env.VITE_GEOAPIFY_API_KEY || ''}
                addressSuggestions={UI_HOSTELS}
                notes={notes}
                setNotes={setNotes}
                onPlaceOrder={placeOrder}
                trackingCode={trackingCode}
                placingOrder={placingOrder}
                outlets={outlets}
                email={email}
                onSetEmail={setEmail}
                paymentEnabled={paymentEnabled}
                promoCode={promoCode}
                onSetPromoCode={setPromoCode}
                onPayNow={async () => {
                  if (!lastOrderId) { setNotice('Place your order first, then pay.'); return; }
                  try {
                    const started = await paymentsApi.initialize({ order_id: lastOrderId, email: email.trim() || undefined });
                    window.location.href = started.authorization_url;
                  } catch (err) {
                    setNotice(err instanceof Error ? `Could not start payment: ${err.message}` : 'Could not start payment. Please pay at the outlet.');
                  }
                }}
                paymentVerified={paymentVerified}
                paymentReference={paymentReference}
                receipt={receipt}
                verifyingPayment={verifyingPayment}
                onBack={() => {
                  navigate(accountHome);
                  setOrderPlaced(false);
                  setPaymentVerified(false);
                  setPaymentReference('');
                  setReceipt(null);
                }}
                orderPlaced={orderPlaced}
                isGuest={!user}
              />
            }
          />
          <Route
            path="/story"
            element={
              <HomePage
                foods={foodsState}
                outlets={outlets}
                content={siteContent}
                outlet={outlet}
                setOutlet={setOutlet}
                category={category}
                setCategory={setCategory}
                query={query}
                setQuery={setQuery}
                outletMenu={outletMenu}
                setOutletMenu={setOutletMenu}
                onAddToCart={add}
                onSetNotice={setNotice}
              />
            }
          />
          <Route
            path="/locations"
            element={
              <LocationsPage outlet={outlet} setOutlet={setOutlet} outlets={outlets} title={siteContent.locationsTitle} />
            }
          />
          <Route
            path="/tracking"
            element={<TrackingPage onClose={() => {
              if (user?.role !== 'customer' && window.history.state?.idx > 0) {
                navigate(-1);
                return;
              }
              navigate(accountHome);
            }} />}
          />
          <Route path="/dashboard" element={!ready ? <p className="customer-account-loading">Loading your account…</p> : user?.role === 'customer' ? <DashboardPage /> : user ? <Navigate to={`/admin/${user.role}`} replace /> : <Navigate to="/login" replace />} />
          <Route path="/orders" element={!ready ? <p className="customer-account-loading">Loading your account…</p> : user?.role === 'customer' ? <OrdersPage /> : user ? <Navigate to={`/admin/${user.role}`} replace /> : <Navigate to="/login" replace />} />
          <Route path="/loyalty" element={!ready ? <p className="customer-account-loading">Loading your account…</p> : user?.role === 'customer' ? <LoyaltyPage /> : user ? <Navigate to={`/admin/${user.role}`} replace /> : <Navigate to="/login" replace />} />
          <Route path="/account" element={!ready ? <p className="customer-account-loading">Loading your account…</p> : user?.role === 'customer' ? <AccountPage /> : user ? <Navigate to={`/admin/${user.role}`} replace /> : <Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to={accountHome} replace />} />
        </Routes>
      </main>

      {cart.length > 0 && !isCartOrCheckout && (
        <div className="floating-cart-bar">
          <div>
            <strong>{count} item{count > 1 ? 's' : ''} in cart</strong>
            <span>{money(subtotal)}</span>
          </div>
          <button className="floating-cart-btn" onClick={() => navigate('/cart')}>
            Checkout <span>→</span>
          </button>
        </div>
      )}

      {!isAccountPage && (
        <footer className="footer">
          <div className="footer-top">
            <a className="brand brand-light" href={accountHome} onClick={e => { e.preventDefault(); navigate(accountHome); }}>
              <span className="brand-mark">
                <img src="/logo.png" alt="Neche's Kitchen" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />
              </span>
              <span>
                neche's<span className="brand-second">kitchen</span>
                <small>GOOD FOOD. GOOD MOOD.</small>
              </span>
            </a>
            <p>
              Good food has a way of
              <br />
              bringing everyone together.
            </p>
            <div className="socials">
              <a href="#" aria-label="Instagram">
                <span>📷</span>
              </a>
              <a href="#" aria-label="Facebook">
                <span>📘</span>
              </a>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 Neche's Kitchen. All rights reserved.</span>
            <span>Made for good food lovers at UI.</span>
          </div>
        </footer>
      )}
      {reviewOpen && (
        <ReviewPopup
          mode="guest"
          onClose={() => setReviewOpen(false)}
          onSubmitted={() => setReviewOpen(false)}
        />
      )}
      {whatsappOpen && (
        <WhatsAppJoinPopup onClose={() => setWhatsappOpen(false)} />
      )}
      <OnboardingGuide open={onboarding.open} onClose={onboarding.close} />
      <SupportWidget />
    </div>
  );
}
