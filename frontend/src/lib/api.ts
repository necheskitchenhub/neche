function detectApiBase(): string {
  const explicit = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL;
  if (explicit) return explicit.replace(/\/$/, '');
  return '/api';
}
const API_BASE = detectApiBase();

const TOKEN_KEY = 'neches-kitchen-token';
const USER_KEY = 'neches-kitchen-user';
export type Role = 'super-admin' | 'boss' | 'chef' | 'dispatch' | 'customer';
export type AuthUser = { id: string; name: string; email: string; role: Role; phone?: string; phone_verified?: boolean; outlet_name?: string; profile_image?: string; active?: boolean; online_status?: boolean };

const VALID_ROLES: Role[] = ['super-admin', 'boss', 'chef', 'dispatch', 'customer'];

function decodeTokenPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function isTokenExpired(token: string): boolean {
  const payload = decodeTokenPayload(token);
  if (!payload) return true;
  if (typeof payload.exp !== 'number') return false;
  return payload.exp * 1000 <= Date.now();
}

export function getToken(): string | null {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return null;
    if (isTokenExpired(token)) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      return null;
    }
    return token;
  } catch { return null; }
}
export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable */ }
}
export function getCachedUser(): AuthUser | null {
  const token = getToken();
  if (!token) return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuthUser;
      if (parsed && parsed.id && VALID_ROLES.includes(parsed.role)) return parsed;
    }
  } catch { /* ignore invalid cache */ }
  const payload = decodeTokenPayload(token);
  const role = payload?.role;
  if (payload && typeof payload.sub === 'string' && typeof role === 'string' && VALID_ROLES.includes(role as Role)) {
    return {
      id: payload.sub,
      name: typeof payload.name === 'string' ? payload.name : '',
      email: typeof payload.email === 'string' ? payload.email : '',
      role: role as Role,
    };
  }
  return null;
}
export function setCachedUser(user: AuthUser | null) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user)); else localStorage.removeItem(USER_KEY);
  } catch { /* storage unavailable */ }
}
export function clearAuth() { setToken(null); setCachedUser(null); }

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const response = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  if (response.status === 401) {
    // Do not auto-log out: users stay logged in until they explicitly log out.
    // Only dispatch the expiry event so individual components can react if needed.
    window.dispatchEvent(new CustomEvent('neche-auth-expired'));
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({} as Record<string, unknown>));
    let message = typeof body.error === 'string' ? body.error : `API request failed (${response.status})`;
    const details = body.details as { shortfalls?: Array<{ name: string; required: number; available: number; unit?: string }> } | undefined;
    const shortfalls = details?.shortfalls;
    if (Array.isArray(shortfalls) && shortfalls.length > 0) {
      message += ': ' + shortfalls
        .map((s) => `${s.name} needs ${s.required} ${s.unit || ''} but only ${s.available} available`)
        .join('; ');
    }
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
const get = <T,>(p: string, headers?: HeadersInit) => apiRequest<T>(p, { headers });
const post = <T,>(p: string, body: unknown) => apiRequest<T>(p, { method: 'POST', body: JSON.stringify(body) });
const patch = <T,>(p: string, body: unknown) => apiRequest<T>(p, { method: 'PATCH', body: JSON.stringify(body) });
const put = <T,>(p: string, body: unknown) => apiRequest<T>(p, { method: 'PUT', body: JSON.stringify(body) });
const del = <T,>(p: string) => apiRequest<T>(p, { method: 'DELETE' });

// ---------- Raw API shapes ----------
export type ApiMenuItem = { id: string; name: string; category: string; price: number | string; description?: string; image_url?: string; tag?: string; popular?: boolean; available?: boolean };
export type ApiOutlet = { id: string; name: string; address: string; phone?: string; email?: string; hours?: string; status?: string; archived_at?: string | null; delivery_fee?: number | null };
export type ApiInventoryItem = { id: string; name: string; unit: string };
export type ApiStockItem = { id: string; outlet_id: string; outlet_name: string; inventory_item_id: string; inventory_item_name: string; unit: string; qty: number | string; min_level?: number | string; updated_at?: string };
export type ApiRecipeIngredient = { id?: string; menu_item_id: string; inventory_item_id: string; inventory_item_name: string; unit: string; qty: number | string };
export type ApiOrder = {
  id: string; customer_name: string; customer_phone?: string; customer_email?: string; customer_address?: string; fulfilment?: string; notes?: string;
  items: unknown; total: number | string; subtotal?: number | string; delivery_fee?: number | string; discount?: number | string;
  status: string; channel: string; outlet_name: string; outlet_id?: string | null;
  rider_id?: string | null; rider_name?: string;
  payment_status?: string; tracking_code?: string; order_date?: string; created_at?: string;
  prep_minutes?: number | null; estimated_ready_at?: string | null;
  qr_code?: string; qr_expires_at?: string; qr_confirmed_at?: string;
  accepted_by?: string | null; accepted_at?: string | null;
  reviewed?: boolean;
};
export type OrderEvent = { id: string; status: string; previous_status?: string | null; actor_name?: string | null; actor_role?: string | null; note?: string | null; created_at: string };
export type ApiNotification = { id: string; title: string; message: string; recipient_role: string; recipient_user_id?: string | null; event_type?: string; link?: string; entity_type?: string; entity_id?: string; read_at?: string | null; created_at?: string };

// ---------- Adapters to existing frontend types (visual design unchanged) ----------
export function formatOrderItems(items: unknown): string {
  if (typeof items === 'string') return items;
  if (Array.isArray(items)) {
    return items.map((i) => {
      if (i && typeof i === 'object') {
        const it = i as Record<string, unknown>;
        const qty = it.qty ?? 1;
        return `${qty}× ${String(it.name ?? 'Item')}`;
      }
      return String(i);
    }).join(', ');
  }
  return '';
}
// The API may send order_date as a plain "YYYY-MM-DD" or as a full ISO timestamp
// (e.g. "2026-12-17T08:00:00.000Z"). Everything in the UI (range filters, date
// grouping, headings) expects a local "YYYY-MM-DD" day, so normalise it here.
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function normalizeOrderDate(orderDate?: string | null, created?: Date | null): string {
  if (created && !Number.isNaN(created.getTime())) return localDay(created);
  if (orderDate) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(orderDate)) return orderDate;
    const parsed = new Date(orderDate);
    if (!Number.isNaN(parsed.getTime())) return localDay(parsed);
    return orderDate.slice(0, 10);
  }
  return localDay(new Date());
}
// The server and the browser can disagree about which calendar day an order belongs
// to (different time zones). Ask the server for a window one day wider on each side,
// then let the UI filter precisely by the local day shown to the user.
export function padDateRange(from?: string, to?: string): { from?: string; to?: string } {
  const shift = (v: string | undefined, days: number) => {
    if (!v) return undefined;
    const [y, m, d] = v.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };
  return { from: shift(from, -1), to: shift(to, 1) };
}
export function mapApiOrder(o: ApiOrder) {
  const created = o.created_at ? new Date(o.created_at) : null;
  const itemCount = Array.isArray(o.items)
    ? (o.items as Record<string, unknown>[]).reduce((sum, i) => sum + (Math.trunc(Number(i?.qty)) || 1), 0)
    : 0;
  return {
    id: o.id,
    customer: o.customer_name,
    items: formatOrderItems(o.items),
    total: Number(o.total) || 0,
    status: o.status,
    channel: o.channel || 'Website',
    time: created ? created.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' }) : '',
    outlet: o.outlet_name,
    date: normalizeOrderDate(o.order_date, created),
    tracking_code: o.tracking_code || '',
    rider_id: o.rider_id || null,
    rider_name: o.rider_name || '',
    email: o.customer_email || '',
    payment_status: o.payment_status || 'unpaid',
    payment_method: (o as ApiOrder & { payment_method?: string }).payment_method || '',
    phone: o.customer_phone || '',
    address: o.customer_address || '',
    fulfilment: o.fulfilment || 'Pickup',
    notes: o.notes || '',
    item_count: itemCount,
    subtotal: Number(o.subtotal) || 0,
    delivery_fee: Number(o.delivery_fee) || 0,
    discount: Number(o.discount) || 0,
    prep_minutes: o.prep_minutes ?? null,
    estimated_ready_at: o.estimated_ready_at ?? null,
    accepted_by: o.accepted_by ?? null,
    accepted_at: o.accepted_at ?? null,
  };
}
export function resolveImageUrl(url?: string): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
  const origin = typeof window !== 'undefined'
    ? window.location.origin
    : API_BASE.replace(/\/api\/?$/, '');
  return url.startsWith('/') ? `${origin}${url}` : `${origin}/${url}`;
}
export function mapMenuItemToFood(m: ApiMenuItem) {
  return {
    id: m.id as string | number,
    name: m.name,
    description: m.description || '',
    price: Number(m.price) || 0,
    category: m.category,
    tag: m.tag || undefined,
    image: resolveImageUrl(m.image_url) || 'https://images.unsplash.com/photo-1555939594-58d7bb461f42?auto=format&fit=crop&w=900&q=85',
    popular: Boolean(m.popular),
  };
}
export function mapMenuItemToAdmin(m: ApiMenuItem) {
  return {
    id: m.id,
    name: m.name,
    category: m.category,
    price: Number(m.price) || 0,
    description: m.description || '',
    tag: m.tag || undefined,
    image_url: resolveImageUrl(m.image_url),
    available: m.available !== false,
  };
}
const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

// ---------- Endpoint helpers ----------
export const authApi = {
  login: (email: string, password: string) => post<{ token: string; user: AuthUser }>('/auth/login', { email, password }),
  sendOtp: (phone: string, purpose = 'register') => post<{ ok: boolean; phone: string; channel: string; expires_in_seconds: number; cooldown_seconds: number; dev_mode?: boolean }>('/auth/otp/send', { phone, purpose }),
  verifyOtp: (phone: string, code: string, purpose = 'register') => post<{ verified: boolean; phone: string; verification_token: string; expires_in_seconds: number }>('/auth/otp/verify', { phone, code, purpose }),
  register: (name: string, email: string, password: string, phone: string, otpVerificationToken: string, birthMonth?: number, birthYear?: number) => post<{ token: string; user: AuthUser }>('/auth/register', { name, email, password, phone, otp_verification_token: otpVerificationToken, birth_month: birthMonth, birth_year: birthYear }),
  me: () => get<{ user: AuthUser }>('/auth/me'),
  updateMe: (body: Record<string, unknown>) => patch<{ user: AuthUser }>('/auth/me', body),
  setOnline: (online: boolean) => patch<{ user: AuthUser }>('/auth/me/online', { online }),
  changePassword: (currentPassword: string, newPassword: string) => post<{ ok: boolean }>('/auth/me/change-password', { current_password: currentPassword, new_password: newPassword }),
  forgotPassword: (email: string) => post<{ ok: boolean; message: string }>('/auth/forgot-password', { email }),
  resetPassword: (token: string, newPassword: string) => post<{ ok: boolean }>('/auth/reset-password', { token, new_password: newPassword }),
  staff: () => get<Record<string, unknown>[]>('/auth/staff'),
  createStaff: (body: Record<string, unknown>) => post<Record<string, unknown>>('/auth/staff', body),
  updateStaff: (id: string, body: Record<string, unknown>) => patch<Record<string, unknown>>(`/auth/staff/${id}`, body),
  assignStaffOutlet: (id: string, outletName: string) => patch<Record<string, unknown>>(`/auth/staff/${id}/outlet`, { outlet_name: outletName }),
  deleteStaff: (id: string) => del(`/auth/staff/${id}`),
};
export const menuApi = {
  list: () => get<ApiMenuItem[]>('/menu'),
  create: (body: Record<string, unknown>) => post<ApiMenuItem>('/menu', body),
  update: (id: string, body: Record<string, unknown>) => put<ApiMenuItem>(`/menu/${id}`, body),
  setAvailability: (id: string, available: boolean) => patch<ApiMenuItem>(`/menu/${id}/availability`, { available }),
  remove: (id: string) => del(`/menu/${id}`),
};
export const inventoryApi = {
  listItems: () => get<ApiInventoryItem[]>('/inventory/items'),
  createItem: (body: Record<string, unknown>) => post<ApiInventoryItem>('/inventory/items', body),
  listStock: (outletId?: string | null) => {
    const qs = outletId ? `?outletId=${encodeURIComponent(outletId)}` : '';
    return get<ApiStockItem[]>(`/inventory/stock${qs}`);
  },
  setStock: (body: { outletId: string; inventoryItemId: string; qty: number; minLevel?: number }) =>
    put<ApiStockItem>('/inventory/stock', body),
  listRecipe: (menuItemId: string) => get<ApiRecipeIngredient[]>(`/inventory/recipes/${menuItemId}`),
  setRecipe: (menuItemId: string, body: Record<string, unknown>) =>
    put<ApiRecipeIngredient[]>(`/inventory/recipes/${menuItemId}`, body),
};
export const outletsApi = {
  list: () => get<ApiOutlet[]>('/outlets'),
  create: (body: Record<string, unknown>) => post<ApiOutlet>('/outlets', body),
  update: (id: string, body: Record<string, unknown>) => patch<ApiOutlet>(`/outlets/${id}`, body),
  archive: (id: string) => patch<ApiOutlet>(`/outlets/${id}/archive`, {}),
  restore: (id: string) => patch<ApiOutlet>(`/outlets/${id}/restore`, {}),
  stats: (id: string) => get<{ outlet: ApiOutlet; orders: Record<string, unknown>; staff: Record<string, unknown>[]; staff_count: number; recent_orders: ApiOrder[] }>(`/outlets/${id}/stats`),
  remove: (id: string) => del(`/outlets/${id}`),
};
export const ordersApi = {
  list: (params: { date?: string; from?: string; to?: string; status?: string; outlet?: string; payment_status?: string } = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
    return get<ApiOrder[]>(`/orders${qs ? `?${qs}` : ''}`);
  },
  create: (body: Record<string, unknown>) => post<ApiOrder>('/orders', body),
  get: (id: string) => get<ApiOrder & { events?: OrderEvent[]; payment_method?: string }>(`/orders/${id}`),
  activity: (limit = 30) => get<Record<string, unknown>[]>(`/orders/activity?limit=${limit}`),
  riderStats: (params: { from?: string; to?: string } = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
    return get<{ summary: Record<string, unknown>; history: ApiOrder[] }>(`/orders/rider/me/stats${qs ? `?${qs}` : ''}`);
  },
  setStatus: (id: string, status: string, note?: string, prepMinutes?: number) => {
    const body: Record<string, unknown> = { status };
    if (note) body.note = note;
    if (typeof prepMinutes === 'number' && Number.isFinite(prepMinutes)) body.prep_minutes = prepMinutes;
    return patch<ApiOrder>(`/orders/${id}/status`, body);
  },
  updateEta: (id: string, body: { prep_minutes?: number; add_minutes?: number; note?: string }) =>
    patch<ApiOrder>(`/orders/${id}/eta`, body),
  confirmQr: (id: string, qrPayload: string) => post<{ confirmed: boolean; order: ApiOrder }>(`/orders/${id}/confirm-qr`, { qr_payload: qrPayload }),
  notifications: () => get<ApiOrder[]>(`/orders/notifications`),
  track: (code?: string, phone?: string) => {
    const qs = new URLSearchParams();
    if (code) qs.set('code', code);
    if (phone) qs.set('phone', phone);
    return get<{ orders: (ApiOrder & { events?: { status: string; created_at: string }[] })[] }>(`/orders/track?${qs.toString()}`);
  },
};
export type ApiCart = {
  sessionId: string | null;
  items: { food: Record<string, unknown>; qty: number }[];
  outlet: string;
  fulfilment: 'Pickup' | 'Delivery';
  checkout: Record<string, unknown>;
};
export const cartApi = {
  get: (sessionId?: string | null) => get<ApiCart>('/cart', sessionId ? { 'X-Cart-Session': sessionId } : undefined),
  save: (body: Record<string, unknown>, sessionId?: string | null) => apiRequest<ApiCart>('/cart', {
    method: 'PUT',
    headers: sessionId ? { 'X-Cart-Session': sessionId } : undefined,
    body: JSON.stringify(body),
  }),
  clear: (sessionId?: string | null) => apiRequest<void>('/cart', {
    method: 'DELETE',
    headers: sessionId ? { 'X-Cart-Session': sessionId } : undefined,
  }),
};
export const notificationsApi = {
  list: () => get<ApiNotification[]>('/notifications'),
  unreadCount: () => get<{ count: number }>('/notifications/unread-count'),
  markRead: (id: string) => patch<ApiNotification>(`/notifications/${id}/read`, {}),
  markAllRead: () => patch<{ updated: number }>('/notifications/read-all', {}),
};
export const campaignsApi = {
  list: () => get<Record<string, unknown>[]>('/campaigns'),
  create: (body: Record<string, unknown>) => post<{ campaign: Record<string, unknown>; delivery: string; note?: string; duplicate?: boolean }>('/campaigns', body),
  retry: (id: string) => post<{ campaign: Record<string, unknown>; delivery: string; note?: string }>(`/campaigns/${id}/retry`, {}),
  setStatus: (id: string, status: string) => patch<Record<string, unknown>>(`/campaigns/${id}/status`, { status }),
};
export const reviewsApi = {
  submit: (body: Record<string, unknown>) => post<{ review: Record<string, unknown> }>('/reviews', body),
  list: (params: { limit?: number; offset?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)] as [string, string])
    ).toString();
    return get<{ reviews: Record<string, unknown>[] }>(`/reviews${qs ? `?${qs}` : ''}`);
  },
  delete: (id: string) => del<void>(`/reviews/${id}`),
};
export const supportApi = {
  create: (body: Record<string, unknown>) => post<Record<string, unknown>>('/support/tickets', body),
  list: (params: { status?: string; priority?: string; category?: string; search?: string; limit?: number; offset?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)] as [string, string])
    ).toString();
    return get<Record<string, unknown>[]>(`/support/tickets${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => get<{ ticket: Record<string, unknown>; messages: Record<string, unknown>[] }>(`/support/tickets/${id}`),
  reply: (id: string, body: string) => post<Record<string, unknown>>(`/support/tickets/${id}/reply`, { body }),
  note: (id: string, body: string) => post<Record<string, unknown>>(`/support/tickets/${id}/notes`, { body }),
  setStatus: (id: string, status: string) => patch<Record<string, unknown>>(`/support/tickets/${id}/status`, { status }),
  setPriority: (id: string, priority: string) => patch<Record<string, unknown>>(`/support/tickets/${id}/priority`, { priority }),
  markRead: (id: string) => patch<Record<string, unknown>>(`/support/tickets/${id}/read`, {}),
  stats: () => get<Record<string, unknown>>('/support/tickets/stats'),
};
export const customersApi = {
  list: () => get<{ customers: Record<string, unknown>[]; orderAggregates: Record<string, unknown>[] }>('/customers'),
  me: () => get<{ customer: Record<string, unknown>; orders: ApiOrder[] }>('/customers/me'),
  profile: (id: string) => get<{ customer: Record<string, unknown>; orders: ApiOrder[] }>(`/customers/${id}/profile`),
  create: (body: Record<string, unknown>) => post<Record<string, unknown>>('/customers', body),
  adjustLoyalty: (id: string, points: number, reason = '') => patch<Record<string, unknown>>(`/customers/${id}/loyalty`, { points, reason }),
  feedback: () => get<{ feedback: Record<string, unknown>[]; stats: Record<string, unknown> }>('/customers/feedback'),
  submitFeedback: (body: Record<string, unknown>) => post<Record<string, unknown>>('/customers/feedback', body),
  updateFeedback: (id: string, status: string) => patch<Record<string, unknown>>(`/customers/feedback/${id}`, { status }),
  loyalty: () => get<{ stats: Record<string, unknown>; tiers: Record<string, unknown>[] }>('/customers/loyalty'),
};
export const settingsApi = {
  get: () => get<{ settings: Record<string, unknown> }>('/settings'),
  update: (settings: Record<string, unknown>) => put<{ settings: Record<string, unknown> }>('/settings', { settings }),
  getContent: () => get<{ content: Record<string, string> }>('/content'),
  updateContent: (content: Record<string, string>) => put<{ content: Record<string, string> }>('/content', { content }),
  reports: (params: number | { days?: number; from?: string; to?: string; outlet?: string } = 1) => {
    const qs = typeof params === 'number'
      ? new URLSearchParams({ days: String(params) })
      : new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][]);
    return get<Record<string, unknown>>(`/reports?${qs.toString()}`);
  },
};
export const paymentsApi = {
  // Public: whether online payment is enabled on this deployment (no secrets).
  config: () => get<{ enabled: boolean; provider: string | null }>('/payments/config'),
  // Server-side: initializes a Paystack transaction, returns hosted page URL.
  initialize: (body: { order_id: string; email?: string }) => post<{ authorization_url: string; reference: string; provider: string }>('/payments/initialize', body),
  // Server-side verification of a payment reference.
  verify: (reference: string) => get<{ verified: boolean; status: string; reference: string; order_id: string | null }>(`/payments/verify/${reference}`),
  receipt: (reference: string) => get<{ payment: { status: string; reference: string; method: string; amount: number }; order: ApiOrder }>(`/payments/receipt/${reference}`),
  list: () => get<Record<string, unknown>[]>('/payments'),
  create: (body: Record<string, unknown>) => post<Record<string, unknown>>('/payments', body),
  markStatus: (id: string, status: string) => patch<Record<string, unknown>>(`/payments/${id}/verify`, { status }),
  refund: (id: string, body: { amount?: number; reason?: string } = {}) => post<Record<string, unknown>>(`/payments/${id}/refund`, body),
  reconcile: () => post<{ checked: number; paid: number; failed: number; still_pending: number; errors: { reference: string; error: string }[] }>('/payments/reconcile', {}),
};
export const auditApi = {
  list: (params: { limit?: number; offset?: number; action?: string; actor_role?: string; from?: string; to?: string } = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][]).toString();
    return get<{ logs: Record<string, unknown>[]; total: number; limit: number; offset: number }>(`/audit-logs${qs ? `?${qs}` : ''}`);
  },
  emailLogs: () => get<{ logs: Record<string, unknown>[]; jobs: Record<string, unknown>[] }>('/email-logs'),
};
async function uploadFile(path: string, file: File, field = 'image'): Promise<{ url: string; filename: string; size: number; mimetype: string }> {
  const token = getToken();
  const form = new FormData();
  form.append(field, file);
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (response.status === 401) { clearAuth(); window.dispatchEvent(new CustomEvent('neche-auth-expired')); }
  const body = await response.json().catch(() => ({} as Record<string, unknown>));
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : `Upload failed (${response.status})`);
  return body as { url: string; filename: string; size: number; mimetype: string };
}
export const uploadsApi = {
  menuImage: (file: File) => uploadFile('/uploads/menu-image', file, 'image'),
  profileImage: (file: File) => uploadFile('/uploads/profile-image', file, 'image'),
  outletImage: (file: File) => uploadFile('/uploads/outlet-image', file, 'image'),
  document: (file: File) => uploadFile('/uploads/document', file, 'file'),
};

export const locationsApi = {
  search: (q: string) => get<{ formatted: string; addressLine?: string | null; city?: string | null; state?: string | null; country?: string | null; lat?: number | null; lon?: number | null }[]>(`/locations/search?q=${encodeURIComponent(q)}`),
  save: (body: Record<string, unknown>) => post('/locations', body),
  list: () => get<{ formatted: string; lat?: number | null; lon?: number | null }[]>('/locations'),
};

export { isUuid };
