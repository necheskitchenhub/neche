# Neche's Kitchen — Email Service

Small Node.js/Express service that sends transactional email via Bizklux. It exists so email can be
deployed and scaled independently of the main API. **Only the backend calls it** — customers and the
frontend never do.

```
Customer checkout / staff events
        │
        ▼
Main API (Render) ──POST /send (Bearer EMAIL_SERVICE_SECRET)──▶ Email service ──Bizklux──▶ Inbox
```

## API

- `GET /health` → `{ ok, service, bizklux, port }`
- `POST /send` (auth: `Authorization: Bearer <EMAIL_SERVICE_SECRET>`)
  - Body: `{ to, template, subject?, data?, text?, html? }`
  - Templates: `order-confirmation`, `order-status-update`, `welcome`, `staff-invite`, or pass `text`/`html` directly.
  - Responses: `401` bad secret, `400` invalid recipient/template, `503` Bizklux not configured, `502` provider error.

## Deploy to Render

1. Create a new **Web Service** on Render from the `email-service/` folder.
2. Build command: `npm ci` | Start command: `npm start`
3. Add environment variables:
   - `EMAIL_SERVICE_SECRET` = same secret as your backend
   - `BIZKLUX_BASE_URL` = your Bizklux API base URL
   - `BIZKLUX_API_KEY` = your Bizklux API key
   - `BIZKLUX_SENDER` = `Neche's Kitchen <sender@yourdomain.com>`
   - `BIZKLUX_SEND_PATH` = `/messages/send` (or your Bizklux send path)
   - `PORT` = `8080`
4. Note the public URL (e.g. `https://neche-email.onrender.com`).

Then on the main backend (Render env):

```
EMAIL_SERVICE_URL=https://<your-email-service-url>
EMAIL_SERVICE_SECRET=<same-secret-as-email-service>
PAYMENT_PROVIDER=test   # or paystack with PAYSTACK_SECRET_KEY
```

## Local development

```bash
cd email-service
cp .env.example .env          # fill BIZKLUX_* + EMAIL_SERVICE_SECRET
npm install
npm run dev                   # http://localhost:8080
curl http://localhost:8080/health
```

Without `BIZKLUX_BASE_URL`/`BIZKLUX_API_KEY`, `/health` reports `bizklux: false` and `/send` returns 503 —
the main API treats email as best-effort and order flow is unaffected.