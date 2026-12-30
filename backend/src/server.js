import 'dotenv/config';
import os from 'node:os';
import app from './app.js';
import { config } from './config/index.js';
import { startCampaignWorker } from './jobs/campaignWorker.js';
import { startEmailWorker } from './jobs/emailWorker.js';
import { pool } from './config/db.js';
import { runMigrations } from '../sql/migrations/run-migrations.js';
import { cancelStaleOrders } from './controllers/ordersController.js';

runMigrations().catch((err) => {
  console.error('[migrations] failed to run migrations on boot:', err.message);
  process.exit(1);
});

startCampaignWorker();
startEmailWorker();

// Auto-cancel New orders not accepted within 24 hours: run on boot, then every hour.
cancelStaleOrders().then(({ cancelled, skipped }) => {
  console.log(`[auto-cancel] boot scan: cancelled=${cancelled} skipped=${skipped}`);
}).catch((err) => {
  console.error('[auto-cancel] boot scan failed:', err.message);
});
const autoCancelInterval = setInterval(() => {
  cancelStaleOrders().then(({ cancelled, skipped }) => {
    if (cancelled > 0) console.log(`[auto-cancel] hourly scan: cancelled=${cancelled} skipped=${skipped}`);
  }).catch((err) => {
    console.error('[auto-cancel] hourly scan failed:', err.message);
  });
}, 60 * 60 * 1000);
autoCancelInterval.unref();

// Detect a non-loopback LAN IPv4 so the startup log reflects the current Wi-Fi IP.
function lanAddress() {
  for (const iface of Object.values(os.networkInterfaces() || {})) {
    if (!iface) continue;
    for (const addr of iface) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('127.')) return addr.address;
    }
  }
  return 'localhost';
}

export const server = app.listen(config.port, '0.0.0.0', () => {
  const lan = lanAddress();
  console.log(`Neche's Kitchen API listening on http://0.0.0.0:${config.port} (LAN: http://${lan}:${config.port})`);
});

// Graceful shutdown: stop accepting new requests, finish in-flight, close DB pool.
async function shutdown(signal) {
  console.log(`[shutdown] received ${signal}, closing…`);
  server.close(async () => {
    try {
      await pool.end();
      console.log('[shutdown] DB pool closed');
    } catch (err) {
      console.error('[shutdown] error closing pool:', err.message);
    }
    process.exit(0);
  });
  // Force exit after 15s if connections hang.
  setTimeout(() => {
    console.error('[shutdown] forced exit after timeout');
    process.exit(1);
  }, 15000).unref();
}

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => shutdown(sig));
}

export default server;
