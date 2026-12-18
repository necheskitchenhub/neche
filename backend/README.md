# Neche's Kitchen API backend

Express + PostgreSQL API for Neche's Kitchen. Frontend and API are separate:
the API can be hosted on Render (see `../render.yaml`), the database on Neon,
or the whole stack via Docker Compose (`../docker-compose.yml`). Full runbook:
[`../DEPLOYMENT.md`](../DEPLOYMENT.md).

## Run locally

```bash
cd backend
npm install
cp .env.example .env   # set DATABASE_URL + JWT_SECRET
npm run migrate
npm run seed           # schema + staff + outlets + menu
cd ..
npm run dev            # frontend + API, with automatic LAN IP detection
```

## Seed

`sql/seeds/seed.js` applies `sql/schema.sql` (idempotent v2), then upserts:

- Staff accounts: `superadmin@`, `boss@`, `chef@`, `dispatch@necheskitchen.local`
  (passwords from `SEED_*_PASSWORD` env, local-dev defaults otherwise — override in production).
- Outlets: UI Main Gate, UI Second Gate.
- Menu items matching the customer/admin catalogs, restaurant `settings` (delivery fee ₦1000).

## Auth & roles

Passwords are hashed with scrypt; sessions are HS256 JWTs signed with
`JWT_SECRET` (built-in `node:crypto`, no extra dependency). Roles:
`super-admin` (all access), `boss`, `chef`, `dispatch`, `customer`.
Staff routes require `Authorization: Bearer <token>`; role rules are enforced
per-route (e.g. chefs can only advance orders to Preparing/Ready, dispatch only
to Assigned/Out for delivery/Delivered). Write operations are audit-logged.
Rate limiting is in-memory per instance.

## Routes

Public:

- `GET /api/health`
- `GET /api/menu`, `GET /api/menu/:id`, `GET /api/outlets`
- `POST /api/orders` (server re-prices items from the menu; returns `tracking_code`)
- `GET /api/orders/track?code=NK-XXXXXX` or `?phone=0800...`
- `GET /api/settings`, `GET /api/content`
- `POST /api/customers/feedback`
- `POST /api/auth/login`, `POST /api/auth/register`

Staff (JWT):

- `GET /api/auth/me`; staff CRUD: `GET/POST /api/auth/staff`, `PATCH/DELETE /api/auth/staff/:id`
- `GET /api/orders?date=&status=&outlet=`, `GET /api/orders/:id`, `PATCH /api/orders/:id/status`
- `POST/PUT/DELETE /api/menu`, `PATCH /api/menu/:id/availability`
- `POST/PATCH/DELETE /api/outlets`
- `GET/POST /api/campaigns`, `PATCH /api/campaigns/:id/status`
- `GET/POST /api/notifications`, `PATCH /api/notifications/:id/read`
- `GET/POST /api/customers`, `PATCH /api/customers/:id/loyalty`, `GET /api/customers/loyalty`
- `GET /api/customers/feedback`, `PATCH /api/customers/feedback/:id`
- `PUT /api/settings`, `PUT /api/content` (boss/super-admin)
- `GET /api/reports?days=1` (boss/super-admin aggregates)
- `GET/POST /api/payments`, `PATCH /api/payments/:id/verify`
- `GET /api/payments/config`, `POST /api/payments/initialize`, `GET /api/payments/verify/:reference`, `POST /api/payments/webhook/paystack`
- `POST /api/uploads/menu-image` (multipart `image`, JPEG/PNG/WebP ≤ 5MB; chef/boss)

## Before public launch

- WhatsApp: set `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, and
  `WHATSAPP_VERIFY_TOKEN` from Meta for Developers. Configure the webhook URL
  `POST /api/whatsapp/webhook` in the WhatsApp dashboard. Customers message
  you first (free 24-hr reply window, first 1,000 conversations/month free).
  Business-initiated broadcasts/campaigns are disabled to avoid template
  charges.
- Campaigns are queued/tracked but not auto-delivered (delivery disabled).
- Payments: set `PAYMENT_PROVIDER=paystack` + `PAYSTACK_SECRET_KEY` to enable
  server-side Paystack initialize/verify/webhook (`src/controllers/paymentsController.js`,
  `src/services/paymentService.js`).
  Until then staff record manual/POS payments.
- Email: set `EMAIL_SERVICE_URL` + `EMAIL_SERVICE_SECRET` to enable the
  Fly.io email service (`../email-service`) for order/welcome emails.
- Rotate seeded staff passwords after first sign-in.

## Structure & operations

Layered layout (routes stay thin; logic lives in controllers/services/models):

- `src/config/` env + DB pool; `src/middleware/` auth, rate-limit, logging,
  uploads (multer), central errors; `src/validators/`, `src/utils/`
- `src/models/` all PostgreSQL queries; `src/services/` email/WhatsApp/Paystack
  clients + server-side order pricing; `src/jobs/` campaign worker
- `src/controllers/` endpoint logic; `src/routes/` wiring; `src/app.js`
  assembles the Express app, `src/server.js` only listens
- `sql/migrations/` versioned migrations (`npm run migrate`, tracked in
  `schema_migrations`); `sql/seeds/seed.js` initial data
- `uploads/menu/` uploaded menu images, served at `/uploads/menu/<file>`

Docs: interactive listing at `GET /api/docs`, OpenAPI JSON at
`GET /api/docs.json` (`src/docs/openapi.js`).

Tests & checks:

```bash
npm test     # node:test unit + pg-mem integration suite (tests/)
npm run check  # syntax-check every backend source file
```
