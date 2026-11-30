const intFromEnv = (name, fallback) => {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? value : fallback;
};

const config = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: parseInt(process.env.PORT, 10) || 3000,

  database: {
    host: process.env.DB_HOST || "localhost",
    port: parseInt(process.env.DB_PORT, 10) || 5432,
    database: process.env.DB_NAME || "rides_delivery",
    user: process.env.DB_USER || "postgres",
    password: process.env.DB_PASSWORD || "",
  },

  ridesPlatform: {
    apiUrl: process.env.RIDES_PLATFORM_API_URL || "http://localhost:4000",
    jwtSecret: process.env.RIDES_PLATFORM_JWT_SECRET || "",
  },

  jwt: {
    secret: process.env.JWT_SECRET || "your-secret-key",
    expiresIn: process.env.JWT_EXPIRES_IN || "24h",
  },

  redis: {
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT, 10) || 6379,
    password: process.env.REDIS_PASSWORD || "",
  },

  mobileMoney: {
    // All outcomes still arrive through the signed webhook; "mock" only
    // simulates the provider's callback for local development.
    mode: process.env.MOBILE_MONEY_MODE || "mock",
    webhookSecret: process.env.MOBILE_MONEY_WEBHOOK_SECRET || "mock-webhook-secret",
    mockDelayMs: intFromEnv("MOBILE_MONEY_MOCK_DELAY_MS", 300),
    mtn: {
      apiUrl: process.env.MTN_MOMO_API_URL || "",
      apiKey: process.env.MTN_MOMO_API_KEY || "",
      apiSecret: process.env.MTN_MOMO_API_SECRET || "",
    },
    airtel: {
      apiUrl: process.env.AIRTEL_MONEY_API_URL || "",
      apiKey: process.env.AIRTEL_MONEY_API_KEY || "",
      apiSecret: process.env.AIRTEL_MONEY_API_SECRET || "",
    },
  },

  // Server-owned pricing. Every money value is a whole number of RWF.
  pricing: {
    parcel: {
      baseFare: intFromEnv("PARCEL_BASE_FARE_RWF", 1_000),
      perKm: intFromEnv("PARCEL_PER_KM_RWF", 350),
      perMinute: intFromEnv("PARCEL_PER_MINUTE_RWF", 20),
      minimum: intFromEnv("PARCEL_MINIMUM_FARE_RWF", 1_500),
      sizeSurcharge: { Small: 0, Medium: 500, Large: 1_500 },
    },
    cargo: {
      baseFare: intFromEnv("CARGO_BASE_FARE_RWF", 5_000),
      perKm: intFromEnv("CARGO_PER_KM_RWF", 600),
      perMinute: intFromEnv("CARGO_PER_MINUTE_RWF", 30),
      minimum: intFromEnv("CARGO_MINIMUM_FARE_RWF", 8_000),
      sizeSurcharge: { Small: 0, Medium: 2_000, Large: 5_000 },
    },
    serviceFeeMinimum: intFromEnv("SERVICE_FEE_MINIMUM_RWF", 300),
    serviceFeeRate: 0.1,
    taxRate: 0.18,
    packagingFee: { Small: 500, Medium: 1_000, Large: 2_000 },
    maximumTip: intFromEnv("MAXIMUM_TIP_RWF", 100_000),
  },

  // Negotiation, payment and proof-photo rules owned by the server.
  handover: {
    offerExpirySeconds: intFromEnv("OFFER_EXPIRY_SECONDS", 20),
    paymentExpirySeconds: intFromEnv("PAYMENT_EXPIRY_SECONDS", 120),
    maximumMessagesPerSide: 3,
    proofPhotoMaxBytes: intFromEnv("PROOF_PHOTO_MAX_BYTES", 5 * 1024 * 1024),
    proofPhotoRetentionDays: intFromEnv("PROOF_PHOTO_RETENTION_DAYS", 90),
    sweepIntervalMs: intFromEnv("HANDOVER_SWEEP_INTERVAL_MS", 5_000),
    proofPhotoDirectory: process.env.PROOF_PHOTO_DIRECTORY || "uploads/proof-photos",
  },

  rateLimit: {
    authenticated: parseInt(process.env.RATE_LIMIT_AUTHENTICATED, 10) || 100,
    unauthenticated: parseInt(process.env.RATE_LIMIT_UNAUTHENTICATED, 10) || 20,
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 60000,
  },

  logging: {
    level: process.env.LOG_LEVEL || "info",
  },
};

export default config;
