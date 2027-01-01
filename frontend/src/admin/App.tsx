import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import type { ReactNode } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  Bell,
  Bike,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChefHat,
  Clock3,
  Shield,
  Coffee,
  CreditCard,
  Download,
  Eye,
  Filter,
  Flame,
  Gift,
  Heart,
  Home,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Package,
  Plus,
  Search,
  Send,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Star,
  Store,
  Tag,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { Link, NavLink, Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { DashboardPage } from './pages/Dashboard';
import { OrdersPage } from './pages/Orders';
import { PosPage } from './pages/POS';
import { KitchenPage } from './pages/Kitchen';
import { DeliveryPage } from './pages/Delivery';
import { CustomersPage } from './pages/Customers';
import { LoyaltyPage } from './pages/Loyalty';
import { FeedbackPage } from './pages/Feedback';
import { ReviewsPage } from './pages/Reviews';
import { SupportAdminPage } from './pages/SupportAdmin';
import { StaffRecordsPage } from './pages/StaffRecords';
import { CampaignsPage } from './pages/Campaigns';
import { MenuPage } from './pages/Menu';
import { OutletsPage } from './pages/Outlets';
import { InventoryPage } from './pages/Inventory';
import { RecipesPage } from './pages/Recipes';
import { ReportsPage } from './pages/Reports';
import { SettingsPage } from './pages/Settings';
import { OutletSelect } from './components/OutletSelect';
import { StorefrontPage } from './pages/Storefront';
import { OrdersTable } from './pages/OrdersTable';
import type { Order, MenuItem } from '../types/admin';
import type { PortalConfig, PortalPageKey } from './roles/types';
import { superAdminPortal } from './roles/super-admin/App';
import { bossPortal } from './roles/boss/App';
import { chefPortal } from './roles/chef/App';
import { dispatchPortal } from './roles/dispatch/App';
import { ReadyOrdersPage } from './roles/dispatch/pages/ReadyOrders';
import { MyDeliveriesPage } from './roles/dispatch/pages/MyDeliveries';
import { RiderHistoryPage } from './roles/dispatch/pages/History';
import { RiderEarningsPage } from './roles/dispatch/pages/Earnings';
import { RiderNotificationsPage } from './roles/dispatch/pages/Notifications';
import { RiderProfilePage } from './roles/dispatch/pages/Profile';
import { ChefProfilePage } from './roles/chef/pages/Profile';
import { ChefReadyPage } from './roles/chef/pages/Ready';
import { PaymentsPage } from './pages/Payments';
import { AuditPage } from './pages/Audit';
import { ContentStudioPage } from './pages/ContentStudio';
import { useAuth } from '../lib/AuthContext';
import { ordersApi, menuApi, outletsApi, notificationsApi, paymentsApi, mapApiOrder, mapMenuItemToAdmin, isUuid } from '../lib/api';
import type { ApiNotification } from '../lib/api';

const initialOrders: Order[] = [];

const menuItems: MenuItem[] = [
  { name: 'Smoky party jollof', category: 'Rice meals', price: 3200, description: 'Long-grain jollof, signature smoky flavour', tag: 'Bestseller' },
  { name: 'Ofada rice & ayamase', category: 'Rice meals', price: 4200, description: 'Local rice with rich green pepper sauce' },
  { name: 'Native rice', category: 'Rice meals', price: 2800, description: 'Palm-oil rice with seasonal vegetables' },
  { name: 'Grilled chicken', category: 'Proteins', price: 2500, description: 'Marinated, flame-grilled chicken' },
  { name: 'Peppered turkey', category: 'Proteins', price: 3500, description: 'Tender turkey in house pepper sauce' },
  { name: 'Dodo', category: 'Sides', price: 900, description: 'Sweet ripe plantain, freshly fried' },
  { name: 'Fresh zobo', category: 'Drinks', price: 700, description: 'Chilled hibiscus and fruit infusion' },
  { name: 'Pounded yam & egusi', category: 'Swallow', price: 4600, description: 'Smooth pounded yam with rich egusi' },
];

const money = (n: number) => '₦' + n.toLocaleString('en-NG');
const statusClass = (s: string) => s.toLowerCase().replace(/ /g, '-');

const portals: Record<string, PortalConfig> = {
  'super-admin': superAdminPortal,
  boss: bossPortal,
  chef: chefPortal,
  dispatch: dispatchPortal,
};

export function AdminApp() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const [orders, setOrders] = useState(initialOrders);
  const seenOrderIds = useRef<Set<string>>(new Set());
  const alertInitialized = useRef(false);

  // Incoming order alert: 3 rings + speech "incoming order please" for each
  // new order (status New / awaiting prep) that arrives while the portal is
  // open. Skips the first load so existing orders don't trigger it.
  useEffect(() => {
    if (!orders.length) return;
    if (!alertInitialized.current) {
      orders.forEach((o) => seenOrderIds.current.add(o.id));
      alertInitialized.current = true;
      return;
    }
    const fresh = orders.filter((o) => !seenOrderIds.current.has(o.id));
    if (!fresh.length) return;
    if (document.hidden) {
      fresh.forEach((o) => seenOrderIds.current.add(o.id));
      return;
    }
    fresh.forEach((o) => seenOrderIds.current.add(o.id));
    const isNewOrder = fresh.some((o) => o.status === 'New' || o.status === 'Preparing');
    if (!isNewOrder) return;
    const speech = window.speechSynthesis;
    if (speech) {
      const utter = new SpeechSynthesisUtterance('Incoming order please.');
      utter.rate = 1;
      utter.pitch = 1;
      speech.cancel();
      speech.speak(utter);
    }
    for (let i = 0; i < 3; i += 1) {
      window.setTimeout(() => {
        try {
          const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.frequency.value = i % 2 === 0 ? 880 : 660;
          gain.gain.value = 0.15;
          osc.start(); osc.stop(ctx.currentTime + 0.12);
        } catch { /* ignore */ }
      }, i * 400);
    }
  }, [orders]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [ordersDate, setOrdersDate] = useState(new Date().toISOString().slice(0, 10));
  const [notice, setNotice] = useState('');
  const [bellItems, setBellItems] = useState<ApiNotification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [cart, setCart] = useState<{ item: MenuItem; qty: number }[]>([]);
  const [editableMenuItems, setEditableMenuItems] = useState<MenuItem[]>([]);
  const [category, setCategory] = useState('All');
  const [outlet, setOutlet] = useState('All outlets');
  const [mobileNav, setMobileNav] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [outletNames, setOutletNames] = useState<string[]>([]);
  const chefOutlet = user?.role === 'chef' ? (user.outlet_name || '') : '';

  const visibleOrders = useMemo(
    () =>
      orders.filter(o => {
        const matches = (o.id + o.customer + o.items + o.outlet)
          .toLowerCase()
          .includes(query.toLowerCase());
        return (
          matches &&
          (filter === 'All' || o.status === filter) &&
          (outlet === 'All outlets' || o.outlet === outlet) &&
          (!ordersDate || (o.date ?? new Date().toISOString().slice(0, 10)) === ordersDate)
        );
      }),
    [orders, query, filter, outlet, ordersDate]
  );

  const addToCart = (item: MenuItem) =>
    setCart(old => {
      const found = old.find(x => x.item.name === item.name);
      return found
        ? old.map(x =>
            x.item.name === item.name ? { ...x, qty: x.qty + 1 } : x
          )
        : [...old, { item, qty: 1 }];
    });

  const cartTotal = cart.reduce((sum, x) => sum + x.item.price * x.qty, 0);

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 2600);
  };

  type PosReceipt = { order: Order; paymentMethod: string; channel: string; discount: number; outletName: string; reference: string };
  const createOrder = async (opts: { outletName?: string; discount?: number; paymentMethod?: string; channel?: string; customerName?: string; customerPhone?: string; stayOnPos?: boolean } = {}): Promise<PosReceipt | null> => {
    if (!cart.length) {
      flash('Add at least one item to the order.');
      return null;
    }
    const activeOutlet = user?.role === 'chef'
      ? chefOutlet
      : opts.outletName || (outlet === 'All outlets' ? 'UI Main Gate' : outlet);
    const discount = Math.max(0, Math.min(Number(opts.discount) || 0, cartTotal));
    const paymentMethod = opts.paymentMethod || 'Cash';
    const channel = opts.channel || 'Walk-in';
    const isPos = channel === 'Walk-in';
    try {
      const created = await ordersApi.create({
        customer_name: opts.customerName || customerName || 'Walk-in customer',
        customer_phone: opts.customerPhone || '',
        channel,
        is_pos: isPos,
        fulfilment: 'Pickup',
        outlet_name: activeOutlet,
        discount,
        items: cart.map((x) => ({ id: x.item.id, name: x.item.name, qty: x.qty, price: x.item.price })),
      });
      const mapped = mapApiOrder(created);
      // Record the staff-confirmed payment against the same order.
      const reference = `POS-${mapped.tracking_code || mapped.id}-${Date.now()}`;
      try {
        const payment = await paymentsApi.create({ order_id: mapped.id, provider: paymentMethod.toLowerCase().replaceAll(' ', '-'), reference, amount: mapped.total });
        await paymentsApi.markStatus(String(payment.id), 'paid');
      } catch (payErr) {
        throw new Error(`The order was created but its payment could not be recorded: ${payErr instanceof Error ? payErr.message : 'network error'}`);
      }
      setOrders((old) => [mapped, ...old]);
      setCart([]);
      setCustomerName('');
      if (!opts.stayOnPos) {
        navigate(`/admin/${portal?.key ?? user?.role ?? 'super-admin'}/orders`);
      }
      flash('Order ' + (mapped.tracking_code || mapped.id) + ' created successfully.');
      return { order: mapped, paymentMethod, channel, discount, outletName: activeOutlet, reference };
    } catch (err) {
      flash('Could not record the sale: ' + (err instanceof Error ? err.message : 'network error'));
      return null;
    }
  };

  const changeStatus = (id: string, status: string, prepMinutes?: number) => {
    const previousOrder = orders.find(o => o.id === id);
    const optimisticEta = status === 'Preparing' && typeof prepMinutes === 'number'
      ? new Date(Date.now() + prepMinutes * 60000).toISOString()
      : previousOrder?.estimated_ready_at;
    setOrders(old => old.map(o => (o.id === id ? { ...o, status, ...(typeof prepMinutes === 'number' ? { prep_minutes: prepMinutes, estimated_ready_at: optimisticEta } : {}) } : o)));
    flash(status === 'Preparing' && typeof prepMinutes === 'number'
      ? `Order started — estimated ready in ${prepMinutes} min.`
      : `${id} moved to ${status}.`);
    if (isUuid(id)) {
      ordersApi.setStatus(id, status, undefined, prepMinutes)
        .then((updated) => {
          setOrders(old => old.map(o => (o.id === id ? {
            ...o,
            status: updated?.status || o.status,
            prep_minutes: updated?.prep_minutes ?? o.prep_minutes,
            estimated_ready_at: updated?.estimated_ready_at ?? o.estimated_ready_at,
          } : o)));
        })
        .catch((err) => {
          if (previousOrder) {
            setOrders(old => old.map(o => (o.id === id ? previousOrder : o)));
          }
          flash('Server rejected the status change: ' + (err instanceof Error ? err.message : 'network error'));
        });
    }
  };

  const updateOrderEta = useCallback(async (id: string, body: { prep_minutes?: number; add_minutes?: number }) => {
    const updated = await ordersApi.updateEta(id, body);
    setOrders((old) => old.map((o) => (o.id === id ? {
      ...o,
      prep_minutes: updated.prep_minutes ?? o.prep_minutes,
      estimated_ready_at: updated.estimated_ready_at ?? o.estimated_ready_at,
    } : o)));
  }, []);

  const recordQrConfirmation = useCallback((id: string, status: string) => {
    setOrders((old) => old.map((order) => order.id === id ? { ...order, status } : order));
  }, []);

  // Load live data from the backend; demo seed data remains only as offline fallback.
  // Polls every 30s while the tab is visible so new orders and notifications
  // appear without a manual refresh.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const loadLive = async () => {
      try {
        // Kitchen (chef) and dispatch must only see paid orders so unpaid
        // orders are never prepared or delivered. Boss/super-admin see all.
        const paidOnly = user.role === 'chef' || user.role === 'dispatch';
        const rows = await ordersApi.list({
          payment_status: paidOnly ? 'paid' : undefined,
          outlet: user.role === 'chef' && chefOutlet ? chefOutlet : undefined,
        });
        if (!cancelled) setOrders(rows.map(mapApiOrder));
      } catch {
        if (user.role === 'chef') setOrders([]);
      }
      try {
        const notes = await notificationsApi.list();
        if (!cancelled) setBellItems(notes);
      } catch { /* keep last bell items */ }
    };
    (async () => {
      await loadLive();
      try {
        const items = await menuApi.list();
        if (!cancelled) {
          // Keep ALL items (including unavailable) for kitchen/menu management;
          // POS and storefront filter availability at render time.
          setEditableMenuItems(items.map(mapMenuItemToAdmin));
        }
      } catch { /* keep demo menu offline */ }
      try {
        const list = await outletsApi.list();
        if (!cancelled) setOutletNames(list.filter((o) => !o.archived_at).map((o) => o.name));
      } catch {
        if (!cancelled) setOutletNames([]);
      }
    })();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadLive();
    }, 5000);
    return () => { cancelled = true; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, chefOutlet]);

  // Close mobile nav when clicking outside the sidebar.
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (!mobileNav) return;
      if (sidebarRef.current && !sidebarRef.current.contains(e.target as Node)) {
        setMobileNav(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [mobileNav]);

  const portal = portals[location.pathname.split('/')[2]];
  const portalBase = portal ? `/admin/${portal.key}` : '';
  const currentPage = portal?.navigation.find(item =>
    location.pathname === (item.path ? `${portalBase}/${item.path}` : portalBase)
  );
  const pageTitle = currentPage?.label ?? portal?.name ?? 'Admin portals';
  const pageSub = currentPage?.path
    ? `Manage ${currentPage.label.toLowerCase()} for your ${portal?.name.toLowerCase()} workspace.`
    : portal?.description ?? 'Open the workspace assigned to your role.';

  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'customer') return <Navigate to="/dashboard" replace />;
  if (portal && user.role !== 'super-admin' && portal.key !== user.role) {
    return <Navigate to={`/admin/${user.role}`} replace />;
  }

  if (!portal) {
    if (location.pathname !== '/admin' && location.pathname !== '/admin/') {
      return <Navigate to="/admin" replace />;
    }

    return (
      <div className="app-shell">
        <main className="main-area" style={{ minHeight: '100vh', padding: '48px 6%' }}>
          <div className="page-heading" style={{ marginBottom: 28 }}>
            <div>
              <span className="eyebrow">NECHE'S KITCHEN</span>
              <h1>Staff portals</h1>
              <p>Each role has a dedicated workspace and its own set of tools.</p>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 18 }}>
            {Object.values(portals).map(item => (
              <Link
                key={item.key}
                to={`/admin/${item.key}`}
                className="panel"
                style={{ display: 'block', padding: 24, textDecoration: 'none', color: 'inherit' }}
              >
                <span className="eyebrow">{item.name.toUpperCase()} PORTAL</span>
                <h2 style={{ margin: '10px 0' }}>{item.name}</h2>
                <p>{item.description}</p>
                <span className="primary-btn" style={{ marginTop: 16 }}>Open portal <ArrowRight size={16} /></span>
              </Link>
            ))}
          </div>
          <p style={{ marginTop: 24, color: '#77736b' }}>
            Signed in as {user.name} ({user.role}).{user.role !== 'super-admin' ? ' Your workspace is highlighted above; other portals are restricted by your role.' : ''}
          </p>
          <button className="outline-btn" onClick={() => { logout(); navigate('/login'); }}>
            <LogOut size={15} /> Sign out
          </button>
        </main>
      </div>
    );
  }

  const sidebar = (
    <aside ref={sidebarRef} className={'sidebar ' + (mobileNav ? 'sidebar-open' : '')}>
      <div className="brand">
        <div className="brand-mark">
          <img src="/logo.png" alt="Neche's Kitchen" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />
        </div>
        <div>
          <strong>neche’s kitchen</strong>
          <small>{portal.name.toUpperCase()} PORTAL</small>
        </div>
        <button className="close-nav icon-btn" onClick={() => setMobileNav(false)}>
          <X size={18} />
        </button>
      </div>
      <div className="nav-scroll">
        <div className="nav-group">
          <p>{portal.name.toUpperCase()} WORKSPACE</p>
          {portal.navigation.map(item => {
            const Icon = item.icon;
            const target = item.path ? `${portalBase}/${item.path}` : portalBase;
            return (
              <NavLink
                key={item.page}
                to={target}
                end={!item.path}
                onClick={() => setMobileNav(false)}
                className={({ isActive }) => 'nav-item ' + (isActive ? 'active' : '')}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </div>
      <div className="sidebar-bottom">
        <div className="profile-row">
          <div className="profile-avatar">{(user.name || 'NK').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
          <div>
            <b>{user.name}</b>
            <small>{portal.name} portal · {user.email}</small>
          </div>
          <button className="icon-btn" title="Sign out" aria-label="Sign out" onClick={() => { logout(); navigate('/login'); }}>
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </aside>
  );

  const topbar = (
    <header className="topbar">
      <button className="icon-btn mobile-menu" onClick={() => setMobileNav(!mobileNav)} aria-label="Open navigation">
        <Menu size={19} />
      </button>
      <div className="crumb">
        <span>Workspace</span>
        <ChevronRight size={14} />
        <strong>{pageTitle}</strong>
      </div>
      <div className="top-actions">
        {(portal.key === 'super-admin') && (
          <OutletSelect value={outlet} onChange={setOutlet} outlets={outletNames} label="OUTLET" />
        )}
        {user.role !== 'chef' && (
          <div className="notification-wrap">
            <button className="icon-btn notification-btn" onClick={() => setShowNotifications(v => !v)} aria-label="Notifications" aria-expanded={showNotifications}>
              <Bell size={18} />
              {bellItems.some(n => !n.read_at) && <i />}
            </button>
            {showNotifications && <div className="notification-popover"><div className="notification-popover-head"><b>Notifications</b><button onClick={() => { notificationsApi.markAllRead().then(() => setBellItems(old => old.map(n => ({ ...n, read_at: new Date().toISOString() })))).catch(() => {}); }}>Mark all read</button></div>{bellItems.length ? bellItems.slice(0, 20).map((n) => <button className="notification-item" key={n.id} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => { notificationsApi.markRead(n.id).catch(() => {}); setBellItems(old => old.map(x => x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)); if (n.link) navigate(`/admin/${portal?.key ?? user?.role}/${n.link}`); setShowNotifications(false); }}><span/><p><b>{n.title}</b><br/>{n.message}</p></button>) : <p className="notification-empty">No notifications yet.</p>}</div>}
          </div>
        )}
        <div className="avatar">NK</div>
      </div>
    </header>
  );

  const routePages: Partial<Record<PortalPageKey, ReactNode>> = {
    orders: portal?.key === 'dispatch' ? <ReadyOrdersPage orders={orders} changeStatus={changeStatus} flash={flash} /> : <OrdersPage visibleOrders={visibleOrders} query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} outlet={outlet} setOutlet={setOutlet} outletNames={outletNames} changeStatus={changeStatus} navigate={navigate} ordersDate={ordersDate} setOrdersDate={setOrdersDate} />,
    pos: <PosPage menuItems={editableMenuItems} category={category} setCategory={setCategory} query={query} setQuery={setQuery} cart={cart} addToCart={addToCart} setCart={setCart} customerName={customerName} setCustomerName={setCustomerName} createOrder={createOrder} cartTotal={cartTotal} money={money} outletNames={user?.role === 'chef' && chefOutlet ? [chefOutlet] : outletNames} flash={flash} />,
    kitchen: <KitchenPage menuItems={editableMenuItems} setMenuItems={setEditableMenuItems} money={money} flash={flash} />,
    ready: <ChefReadyPage orders={orders} />,
    delivery: <DeliveryPage orders={orders} changeStatus={changeStatus} money={money} statusClass={statusClass} />,
    'my-deliveries': <MyDeliveriesPage orders={orders} changeStatus={changeStatus} flash={flash} onOrderConfirmed={recordQrConfirmation} />,
    history: <RiderHistoryPage />,
    earnings: <RiderEarningsPage flash={flash} />,
    profile: portal?.key === 'chef' ? <ChefProfilePage flash={flash} /> : <RiderProfilePage flash={flash} />,
    payments: <PaymentsPage flash={flash} />,
    audit: <AuditPage flash={flash} />,
    customers: <CustomersPage query={query} setQuery={setQuery} flash={flash} />,
    staff: <StaffRecordsPage flash={flash} />,
    loyalty: <LoyaltyPage flash={flash} />,
    feedback: <FeedbackPage flash={flash} />,
    reviews: <ReviewsPage flash={flash} canDelete={portal?.key === 'super-admin'} />,
    support: <SupportAdminPage flash={flash} />,
    campaigns: <CampaignsPage flash={flash} />,
    menu: <MenuPage setMenuItems={setEditableMenuItems} category={category} setCategory={setCategory} money={money} flash={flash} />,
    content: <ContentStudioPage flash={flash} />,
    outlets: <OutletsPage setOutlet={setOutlet} flash={flash} />,
    inventory: <InventoryPage flash={flash} />,
    recipes: <RecipesPage flash={flash} />,
    reports: <ReportsPage flash={flash} />,
    settings: <SettingsPage flash={flash} />,
    storefront: <StorefrontPage category={category} setCategory={setCategory} menuItems={editableMenuItems.filter((m) => m.available !== false)} money={money} cart={cart} cartTotal={cartTotal} addToCart={addToCart} setShowNewOrder={setShowNewOrder} />,
  };

  return (
    <div className={`app-shell role-${portal.key}`}>
      {mobileNav && <div className="sidebar-backdrop" onClick={() => setMobileNav(false)} />}
      {sidebar}
      <main className="main-area">
        {topbar}
        <div className="page-heading">
          <div>
            <h1>{pageTitle}</h1>
            <p>{pageSub}</p>
          </div>
          <div className="heading-date">
            <CalendarDays size={15} /> {new Date().toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
          </div>
        </div>
        <Routes>
          {portal.navigation.map(item => (
            <Route
              key={item.page}
              path={`${portal.key}${item.path ? `/${item.path}` : ''}`}
              element={item.page === 'dashboard'
                ? <portal.overview flash={flash} orders={orders} changeStatus={changeStatus} updateOrderEta={updateOrderEta} onOrderConfirmed={recordQrConfirmation} />
                : routePages[item.page] ?? <Navigate to={portalBase} replace />}
            />
          ))}
          <Route path="*" element={<Navigate to={portalBase} replace />} />
        </Routes>
        <footer className="footer">
          <span>© 2026 Neche’s Kitchen</span>
          <span>{portal.name} portal</span>
        </footer>
      </main>
      {showNewOrder && (
        <div className="modal-backdrop" onClick={() => setShowNewOrder(false)}>
          <div className="checkout-modal" onClick={e => e.stopPropagation()}>
            <button className="modal-close icon-btn" onClick={() => setShowNewOrder(false)}>
              <X size={18} />
            </button>
            <div className="modal-icon"><ShoppingBag size={23} /></div>
            <h2>Complete your order</h2>
            <p>Review your basket and add your details.</p>
            <label className="field-label">Your name</label>
            <input className="field-input" value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Enter your name" />
            <div className="modal-lines">
              {cart.map(x => (
                <div key={x.item.name}>
                  <span>{x.qty} × {x.item.name}</span>
                  <b>{money(x.item.price * x.qty)}</b>
                </div>
              ))}
            </div>
            <div className="modal-total">
              <span>Total due</span>
              <strong>{money(cartTotal)}</strong>
            </div>
              <button className="primary-btn full-btn" onClick={() => void createOrder()}>
                <span>→</span> Place order
              </button>
          </div>
        </div>
      )}
      {notice && (
        <div className="toast"><Check size={16} /> {notice}</div>
      )}
    </div>
  );
}
