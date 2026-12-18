// OpenAPI 3.0 spec for the Neche's Kitchen API.
// Served at GET /api/docs.json; GET /api/docs renders a browsable page.
const security = [{ bearerAuth: [] }];
const ok = (description) => ({ description, content: { 'application/json': { schema: { type: 'object' } } } });
const err = (description) => ({ description, content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' } } } } } });
const body = (schema) => ({ required: true, content: { 'application/json': { schema } } });
const obj = (properties, required = []) => ({ type: 'object', properties, required });

export const openapiSpec = {
  openapi: '3.0.3',
  info: {
    title: "Neche's Kitchen API",
    version: '2.0.0',
    description: 'Restaurant ordering and management API. Authenticated staff endpoints require a JWT from POST /auth/login. All database access is server-side (PostgreSQL); payment verification is server-side (Paystack).',
  },
  servers: [{ url: '/api' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: obj({ error: { type: 'string' } }),
      Order: obj({
        id: { type: 'string', format: 'uuid' }, customer_name: { type: 'string' }, customer_phone: { type: 'string' },
        customer_email: { type: 'string' }, customer_address: { type: 'string' }, fulfilment: { type: 'string', enum: ['Pickup', 'Delivery'] },
        items: { type: 'array', items: { type: 'object' } }, subtotal: { type: 'number' }, delivery_fee: { type: 'number' }, discount: { type: 'number' }, total: { type: 'number' },
        status: { type: 'string', enum: ['New', 'Preparing', 'Ready', 'Assigned', 'Picked up', 'Out for delivery', 'Delivered', 'Completed', 'Cancelled'] },
        rider_id: { type: 'string' }, rider_name: { type: 'string' }, cancelled_reason: { type: 'string' },
        channel: { type: 'string' }, outlet_name: { type: 'string' }, payment_status: { type: 'string' }, payment_method: { type: 'string' },
        tracking_code: { type: 'string' }, order_date: { type: 'string', format: 'date' },
      }),
      MenuItem: obj({
        id: { type: 'string' }, name: { type: 'string' }, category: { type: 'string' }, price: { type: 'number' },
        description: { type: 'string' }, image_url: { type: 'string' }, tag: { type: 'string' }, popular: { type: 'boolean' }, available: { type: 'boolean' },
      }),
      User: obj({
        id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string', format: 'email' },
        role: { type: 'string', enum: ['super-admin', 'boss', 'chef', 'dispatch', 'customer'] },
      }),
    },
  },
  paths: {
    '/health': { get: { summary: 'Health check (includes DB connectivity)', responses: { 200: ok('Service status'), 503: err('Database unavailable') } } },
    '/auth/login': { post: { summary: 'Sign in (staff or customer)', requestBody: body(obj({ email: { type: 'string' }, password: { type: 'string' } }, ['email', 'password'])), responses: { 200: ok('JWT + user'), 401: err('Invalid credentials') } } },
    '/auth/register': { post: { summary: 'Register a customer account', requestBody: body(obj({ name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, phone: { type: 'string' } }, ['name', 'email', 'password'])), responses: { 201: ok('JWT + user'), 409: err('Email already registered') } } },
    '/auth/me': { get: { summary: 'Current signed-in user', security, responses: { 200: ok('User'), 401: err('Unauthorized') } } },
    '/auth/staff': {
      get: { summary: 'List staff accounts (boss+)', security, responses: { 200: ok('Staff list') } },
      post: { summary: 'Create staff account (super-admin)', security, requestBody: body(obj({ name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, role: { type: 'string' }, phone: { type: 'string' }, outlet_name: { type: 'string' } })), responses: { 201: ok('Created user') } },
    },
    '/auth/staff/{id}': {
      patch: { summary: 'Update staff account (super-admin)', security, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: ok('Updated user') } },
      delete: { summary: 'Delete staff account (super-admin)', security, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 204: { description: 'Deleted' } } },
    },
    '/orders': {
      get: { summary: 'List orders (staff). Filters: date, status, outlet', security, responses: { 200: ok('Orders') } },
      post: { summary: 'Place an order (public; prices re-computed server-side)', requestBody: body(obj({ customer_name: { type: 'string' }, customer_phone: { type: 'string' }, customer_email: { type: 'string' }, fulfilment: { type: 'string' }, address: { type: 'string' }, outlet_name: { type: 'string' }, items: { type: 'array' } }, ['customer_name', 'items'])), responses: { 201: ok('Created order with tracking_code') } },
    },
    '/orders/track': { get: { summary: 'Track an order by ?code=NK-XXXXXXXX or ?phone=...', responses: { 200: ok('Order(s) with status events'), 404: err('Not found') } } },
    '/orders/{id}': { get: { summary: 'Get one order with events (staff)', security, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: ok('Order') } } },
    '/orders/{id}/status': { patch: { summary: 'Enforced workflow NEW->PREPARING (chef) ->READY (chef) ->ASSIGNED (dispatch claims atomically) ->PICKED UP ->OUT FOR DELIVERY ->DELIVERED ->COMPLETED (automatic). Cancellation (chef/boss/super-admin, before pickup) requires note/reason.', security, requestBody: body(obj({ status: { type: 'string' }, note: { type: 'string' }, reason: { type: 'string' } })), responses: { 200: ok('Updated order'), 403: err('Role cannot set this status'), 409: err('Invalid transition or order already claimed') } } },
    '/orders/{id}/confirm-qr': { post: { summary: 'Atomically confirm pickup or delivery with a one-time QR payload (chef or assigned dispatch)', security, requestBody: body(obj({ qr_payload: { type: 'string' } }, ['qr_payload'])), responses: { 200: ok('Confirmed order'), 403: err('Role or outlet/rider mismatch'), 409: err('Invalid, expired or reused QR') } } },
    '/menu': {
      get: { summary: 'List menu items (public)', responses: { 200: ok('Menu items') } },
      post: { summary: 'Create menu item (chef/boss)', security, responses: { 201: ok('Created item') } },
    },
    '/menu/{id}': {
      get: { summary: 'Get one menu item', responses: { 200: ok('Menu item') } },
      put: { summary: 'Update menu item (chef/boss)', security, responses: { 200: ok('Updated item') } },
      delete: { summary: 'Delete menu item (chef/boss/super-admin)', security, responses: { 204: { description: 'Deleted' } } },
    },
    '/menu/{id}/availability': { patch: { summary: 'Toggle menu availability (chef/boss)', security, responses: { 200: ok('Updated item') } } },
    '/outlets': {
      get: { summary: 'List outlets (public)', responses: { 200: ok('Outlets') } },
      post: { summary: 'Create outlet (boss+)', security, responses: { 201: ok('Created outlet') } },
    },
    '/outlets/{id}': {
      patch: { summary: 'Update outlet (boss+)', security, responses: { 200: ok('Updated outlet') } },
      delete: { summary: 'Delete outlet (super-admin)', security, responses: { 204: { description: 'Deleted' } } },
    },
    '/campaigns': {
      get: { summary: 'List campaigns (boss+)', security, responses: { 200: ok('Campaigns') } },
      post: { summary: 'Queue a WhatsApp campaign (boss+)', security, requestBody: body(obj({ channel: { type: 'string', enum: ['WhatsApp'] }, audience: { type: 'string' }, subject: { type: 'string' }, message: { type: 'string' } }, ['channel', 'audience', 'message'])), responses: { 201: ok('Queued campaign') } },
    },
    '/campaigns/{id}/status': { patch: { summary: 'Update campaign status (boss+)', security, responses: { 200: ok('Campaign') } } },
    '/notifications': {
      get: { summary: 'List notifications for your role (staff)', security, responses: { 200: ok('Notifications') } },
      post: { summary: 'Create a notification (staff)', security, responses: { 201: ok('Notification') } },
    },
    '/notifications/{id}/read': { patch: { summary: 'Mark notification read (staff)', security, responses: { 200: ok('Notification') } } },
    '/customers': {
      get: { summary: 'Customer directory + order aggregates (boss+)', security, responses: { 200: ok('Customers') } },
      post: { summary: 'Create customer record (boss+)', security, responses: { 201: ok('Customer') } },
    },
    '/customers/me': {
      get: { summary: 'Get the signed-in customer profile, loyalty and orders', security, responses: { 200: ok('Customer account') } },
    },
    '/customers/{id}/loyalty': { patch: { summary: 'Adjust loyalty points (boss+)', security, responses: { 200: ok('Customer') } } },
    '/customers/loyalty': { get: { summary: 'Loyalty programme overview (boss+)', security, responses: { 200: ok('Loyalty stats') } } },
    '/customers/feedback': {
      get: { summary: 'List feedback + stats (boss+)', security, responses: { 200: ok('Feedback') } },
      post: { summary: 'Submit feedback (public)', responses: { 201: ok('Feedback created') } },
    },
    '/customers/feedback/{id}': { patch: { summary: 'Update feedback status (boss+)', security, responses: { 200: ok('Feedback') } } },
    '/settings': {
      get: { summary: 'Public restaurant settings', responses: { 200: ok('Settings') } },
      put: { summary: 'Update settings (boss+)', security, responses: { 200: ok('Settings') } },
    },
    '/content': {
      get: { summary: 'Public site content', responses: { 200: ok('Content') } },
      put: { summary: 'Update site content (boss+)', security, responses: { 200: ok('Content') } },
    },
    '/reports': { get: { summary: 'Sales/order aggregates ?days=1 (boss+)', security, responses: { 200: ok('Report') } } },
    '/payments/config': { get: { summary: 'Whether online payment is enabled (public, no secrets)', responses: { 200: ok('Payment config') } } },
    '/payments': {
      get: { summary: 'List payments (boss+)', security, responses: { 200: ok('Payments') } },
      post: { summary: 'Record manual/POS payment (boss/chef)', security, responses: { 201: ok('Payment') } },
    },
    '/payments/initialize': { post: { summary: 'Initialize Paystack payment server-side; returns hosted page URL', requestBody: body(obj({ order_id: { type: 'string' }, email: { type: 'string' } }, ['order_id'])), responses: { 200: ok('Authorization URL'), 503: err('Payments not configured') } } },
    '/payments/verify/{reference}': { get: { summary: 'Verify a payment reference with Paystack server-side', responses: { 200: ok('Verification result') } } },
    '/payments/webhook/paystack': { post: { summary: 'Paystack webhook (HMAC-SHA512 signature verified server-side)', responses: { 200: ok('Received'), 401: err('Invalid signature') } } },
    '/payments/{id}/verify': { patch: { summary: 'Manually mark payment paid/failed/refunded (boss/chef)', security, responses: { 200: ok('Payment') } } },
    '/uploads/menu-image': { post: { summary: 'Upload a menu image (multipart field "image", JPEG/PNG/WebP ≤5MB; chef/boss)', security, responses: { 201: ok('Uploaded file URL') } } },
    '/whatsapp/webhook': {
      get: { summary: 'WhatsApp webhook verification (Meta subscription)', responses: { 200: ok('Challenge string'), 403: err('Token mismatch') } },
      post: { summary: 'Incoming customer WhatsApp message webhook (free 24-hr reply window)', responses: { 200: ok('Received') } },
    },
  },
};
