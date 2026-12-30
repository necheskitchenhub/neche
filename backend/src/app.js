import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config, emailEnabled, paystackEnabled, whatsappEnabled } from './config/index.js';
import { pool } from './config/db.js';
import { requestLogger } from './middleware/requestLogger.js';
import { rateLimit } from './middleware/rateLimit.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { getDocsPage, getOpenapiSpec } from './controllers/docsController.js';
import authRoutes from './routes/auth.js';
import ordersRoutes from './routes/orders.js';
import menuRoutes from './routes/menu.js';
import inventoryRoutes from './routes/inventory.js';
import outletsRoutes from './routes/outlets.js';
import locationsRoutes from './routes/locations.js';
import campaignsRoutes from './routes/campaigns.js';
import notificationsRoutes from './routes/notifications.js';
import customersRoutes from './routes/customers.js';
import settingsRoutes from './routes/settings.js';
import paymentsRoutes from './routes/payments.js';
import uploadsRoutes, { uploadsRoot } from './routes/uploads.js';
import whatsappRoutes from './routes/whatsapp.js';
import cartRoutes from './routes/cart.js';
import reviewsRoutes from './routes/reviews.js';
import supportRoutes from './routes/support.js';

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (config.frontendOrigins.includes(origin)) return true;
  if (config.frontendUrl && origin === config.frontendUrl) return true;
  // Allow the Vercel frontend explicitly during setup.
  if (origin === 'https://nechekitchen.vercel.app' || origin === 'https://neche-wine.vercel.app') return true;
  try {
    const url = new URL(origin);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return true;
    return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname);
  } catch {
    return false;
  }
}

// --- Simple gzip/deflate compression middleware (no extra dependency) ---
function compression() {
  return (req, res, next) => {
    const send = res.send;
    res.send = function (body) {
      if (typeof body === 'string' || Buffer.isBuffer(body)) {
        const acceptEncoding = req.headers['accept-encoding'] || '';
        if (acceptEncoding.includes('gzip')) {
          res.setHeader('Content-Encoding', 'gzip');
          res.removeHeader('Content-Length');
          return send.call(this, zlib.gzipSync(body));
        }
        if (acceptEncoding.includes('deflate')) {
          res.setHeader('Content-Encoding', 'deflate');
          res.removeHeader('Content-Length');
          return send.call(this, zlib.deflateSync(body));
        }
      }
      return send.call(this, body);
    };
    next();
  };
}

// --- Request timeout middleware ---
function timeoutMiddleware(ms = 10000) {
  return (req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(504).json({ error: 'Request timeout' });
      }
    }, ms);
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}

// --- Health check cache (don't hit DB on every request) ---
let healthCache = null;
let healthCacheTs = 0;
const HEALTH_CACHE_MS = 10000; // 10s cache

function getCachedHealth() {
  const now = Date.now();
  if (healthCache && now - healthCacheTs < HEALTH_CACHE_MS) return healthCache;
  return null;
}
function setCachedHealth(data) {
  healthCache = data;
  healthCacheTs = Date.now();
}

// --- Per-route rate limiters ---
const rateLimitAuth = rateLimit({ windowMs: 60000, max: 30, key: 'auth' });      // login/register
const rateLimitOrders = rateLimit({ windowMs: 60000, max: Number(process.env.RATE_LIMIT_ORDERS_MAX || 60), key: 'orders' });  // place order
const rateLimitPayments = rateLimit({ windowMs: 60000, max: 30, key: 'payments' }); // payment verify
const rateLimitGlobal = rateLimit({ windowMs: 60000, max: 300, key: 'global' });

// Express application assembly (no listen() here — see server.js).
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(compression());
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin(origin, callback) {
      callback(isAllowedOrigin(origin) ? null : new Error('Origin not allowed by CORS'), isAllowedOrigin(origin));
    },
    credentials: true,
  }));
  app.use(express.json({
    limit: '1mb',
    // Keep raw body for webhook signature verification (e.g. Paystack HMAC).
    verify: (req, _res, buf) => { req.rawBody = buf; },
  }));
  app.use(requestLogger);
  app.use(timeoutMiddleware(10000)); // 10s request timeout
  app.use(rateLimitGlobal);

  app.get('/api/health', async (_req, res) => {
    const cached = getCachedHealth();
    if (cached) return res.json(cached);
    try {
      await pool.query('SELECT 1');
      const data = {
        ok: true,
        service: 'neches-kitchen-api',
        database: 'connected',
        integrations: {
          email: emailEnabled(),
          whatsapp: whatsappEnabled(),
          payments: paystackEnabled(),
          cloudinary: Boolean(process.env.CLOUDINARY_URL || (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)),
        },
        port: config.port,
        env: config.env,
        pool: {
          total: pool.totalCount,
          idle: pool.idleCount,
          waiting: pool.waitingCount,
        },
      };
      setCachedHealth(data);
      return res.json(data);
    } catch {
      res.status(503).json({ ok: false, database: 'unavailable' });
    }
  });

  // API documentation (OpenAPI JSON + browsable page).
  app.get('/api/docs.json', getOpenapiSpec);
  app.get('/api/docs', getDocsPage);

  // Uploaded files (menu images). Only validated image uploads land here.
  fs.mkdirSync(uploadsRoot, { recursive: true });
  app.use('/uploads', express.static(uploadsRoot, { maxAge: '7d', index: false }));

  // WhatsApp Cloud API webhook (customer-initiated messages).
  // Meta calls this directly — no auth/rate limiting.
  app.use('/api/whatsapp', whatsappRoutes);

  // Per-route rate limiting (stricter on expensive/write endpoints).
  app.use('/api/auth', rateLimitAuth, authRoutes);
  app.use('/api/orders', rateLimitOrders, ordersRoutes);
  app.use('/api/cart', cartRoutes);
  app.use('/api/menu', menuRoutes);
app.use('/api/inventory', inventoryRoutes);
  app.use('/api/outlets', outletsRoutes);
  app.use('/api/locations', locationsRoutes);
  app.use('/api/campaigns', campaignsRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/customers', customersRoutes);
  app.use('/api', settingsRoutes);
  app.use('/api/payments', rateLimitPayments, paymentsRoutes);
  app.use('/api/uploads', uploadsRoutes);
  app.use('/api', reviewsRoutes);
app.use('/api', supportRoutes);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}

export default createApp();
