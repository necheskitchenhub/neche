// Central environment configuration. All values come from env vars
// (loaded from .env files by the npm scripts / hosting platform).
// Secrets must only ever be set server-side — never commit real values.
const list = (v, fallback) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : fallback);

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4001),
  databaseUrl: process.env.DATABASE_URL || '',
  frontendUrl: process.env.FRONTEND_URL || '',
  frontendOrigins: list(process.env.FRONTEND_ORIGIN, []),
  jwtSecret: process.env.JWT_SECRET || process.env.API_KEY || 'dev-only-change-me',
  emailService: {
    url: (process.env.EMAIL_SERVICE_URL || '').replace(/\/$/, ''),
    secret: process.env.EMAIL_SERVICE_SECRET || '',
  },
  whatsapp: {
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v18.0',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
    otpTemplateName: process.env.WHATSAPP_OTP_TEMPLATE_NAME || '',
    otpTemplateLang: process.env.WHATSAPP_OTP_TEMPLATE_LANG || 'en_US',
    otpTemplateIncludeButton: process.env.WHATSAPP_OTP_TEMPLATE_INCLUDE_BUTTON !== 'false',
    otpTtlMinutes: Math.max(1, Number(process.env.WHATSAPP_OTP_TTL_MINUTES || 10)),
    otpCooldownSeconds: Math.max(0, Number(process.env.WHATSAPP_OTP_COOLDOWN_SECONDS || 60)),
    otpMaxAttempts: Math.max(1, Number(process.env.WHATSAPP_OTP_MAX_ATTEMPTS || 5)),
    otpLogOnly: process.env.WHATSAPP_OTP_LOG_ONLY === 'true' && process.env.NODE_ENV !== 'production',
  },
  payments: {
    provider: (process.env.PAYMENT_PROVIDER || '').toLowerCase(),
    paystackSecretKey: process.env.PAYSTACK_SECRET_KEY || '',
  },
  campaignWorkerEnabled: process.env.CAMPAIGN_WORKER_ENABLED === 'true',
};

export const whatsappEnabled = () => Boolean(config.whatsapp.phoneNumberId && config.whatsapp.accessToken);
export const emailEnabled = () => Boolean(config.emailService.url && config.emailService.secret);
export const paystackEnabled = () => config.payments.provider === 'paystack' && Boolean(config.payments.paystackSecretKey);
// Local testing only: PAYMENT_PROVIDER=test simulates the hosted payment
// page (redirect back with a TEST- reference that verifies as paid).
// Never set this on a public deployment.
export const testPaymentsEnabled = () => config.payments.provider === 'test';
