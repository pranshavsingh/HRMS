import "dotenv/config";

export const config = {
  port: Number(process.env.PORT || 8000),
  jwtSecret: process.env.JWT_SECRET || "change-me-node-secret",
  dbClient: process.env.DB_CLIENT || "mysql",
  dbPath: process.env.DB_PATH || "./db.sqlite3",
  mysqlHost: process.env.MYSQL_HOST || "",
  mysqlPort: Number(process.env.MYSQL_PORT || 3306),
  mysqlUser: process.env.MYSQL_USER || "",
  mysqlPassword: process.env.MYSQL_PASSWORD || "",
  mysqlDatabase: process.env.MYSQL_DATABASE || "",
  mysqlConnectionLimit: Number(
    process.env.MYSQL_CONNECTION_LIMIT || (process.env.IS_WORKER === "true" ? 5 : 15)
  ),
  mysqlQueueLimit: Number(
    process.env.MYSQL_QUEUE_LIMIT ?? (process.env.NODE_ENV === "production" ? 500 : 0)
  ),
  redisUrl: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  smtpHost: process.env.SMTP_HOST || "smtp.hostinger.com",
  smtpPort: Number(process.env.SMTP_PORT || 465),
  smtpSecure: String(process.env.SMTP_SECURE || "true") === "true",
  smtpUser: process.env.SMTP_USER || "noreply@hrms.internal",
  smtpPass: process.env.SMTP_PASS || "",
  mailFrom: process.env.MAIL_FROM || "HRMS <noreply@hrms.internal>",
  otpSecret: process.env.OTP_SECRET || "change-me-otp-secret",
  otpExpiryMinutes: Number(process.env.OTP_EXPIRY_MINUTES || 10),
  mediaRoot: process.env.MEDIA_ROOT || "./src/uploads",
  corsOrigin: process.env.CORS_ORIGIN || "*",
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || "",
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || "",
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || "",
  cloudinaryAttendancePreset: process.env.CLOUDINARY_ATTENDANCE_PRESET || "attendance_preset",
  cloudinaryDocumentsPreset: process.env.CLOUDINARY_DOCUMENTS_PRESET || "documents_preset",

  // Concurrency & Token Lifecycle Configuration
  refreshGraceWindowSeconds: Number(process.env.REFRESH_GRACE_WINDOW_SECONDS || 15),

  // Phase 3 — Distributed Queue & Outbox Configuration
  queueRedisUrl: process.env.QUEUE_REDIS_URL || process.env.REDIS_URL || "redis://127.0.0.1:6379",
  queuePrefix: process.env.QUEUE_PREFIX || "hrms",
  queueDefaultAttempts: Number(process.env.QUEUE_DEFAULT_ATTEMPTS || 5),
  queueDefaultBackoffMs: Number(process.env.QUEUE_DEFAULT_BACKOFF_MS || 1000),
  queueJobRemoveOnComplete: Number(process.env.QUEUE_JOB_REMOVE_ON_COMPLETE || 100),
  queueJobRemoveOnFail: Number(process.env.QUEUE_JOB_REMOVE_ON_FAIL || 500),
  outboxEncryptionKey: process.env.OUTBOX_ENCRYPTION_KEY || "",

  // Reverse Geocoding (free providers only, backend-only credentials)
  geoapifyApiKey: process.env.GEOAPIFY_API_KEY || "",
  geocodingProvider: process.env.GEOCODING_PROVIDER || "auto",
  geocodingCacheDays: Number(process.env.GEOCODING_CACHE_DAYS || 30),

  // GPS Accuracy & Freshness Policy
  gpsGoodAccuracyMeters: Number(process.env.GPS_GOOD_ACCURACY_METERS || 25),
  gpsWarnAccuracyMeters: Number(process.env.GPS_WARN_ACCURACY_METERS || 50),
  gpsMaxAccuracyMeters: Number(process.env.GPS_MAX_ACCURACY_METERS || 100),
  gpsMaxLocationAgeMs: Number(process.env.GPS_MAX_LOCATION_AGE_MS || 120000),

  // Unified Web Push (VAPID)
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || "",
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || "",
  vapidSubject: process.env.VAPID_SUBJECT || "mailto:admin@hrms.local",

  // Biometric Face Recognition & Plant Kiosk
  faceEncryptionKey: process.env.FACE_DESCRIPTOR_ENCRYPTION_KEY || "",
  faceMatchMaxDistance: Number(process.env.FACE_MATCH_MAX_DISTANCE || 0.48),
  faceMatchMinMargin: Number(process.env.FACE_MATCH_MIN_MARGIN || 0.06),
  faceModelVersion: process.env.FACE_MODEL_VERSION || "vladmandic_face_recognition_v1",
  kioskConfirmationTtlSeconds: Number(process.env.KIOSK_CONFIRMATION_TTL_SECONDS || 60),
  kioskScanCooldownSeconds: Number(process.env.KIOSK_SCAN_COOLDOWN_SECONDS || 60),
  kioskPinMaxAttempts: Number(process.env.KIOSK_PIN_MAX_ATTEMPTS || 5),
  kioskPinLockoutMinutes: Number(process.env.KIOSK_PIN_LOCKOUT_MINUTES || 15),
};

export function validateProductionEnv(env = process.env) {
  const errors = [];

  // 1. JWT Secret Validation
  const jwtSecret = env.JWT_SECRET || "";
  if (!jwtSecret || jwtSecret.includes("change-me") || jwtSecret.length < 32) {
    errors.push("JWT_SECRET must be configured with a cryptographically strong secret of at least 32 characters.");
  }

  // 2. OTP Secret Validation
  const otpSecret = env.OTP_SECRET || "";
  if (!otpSecret || otpSecret.includes("change-me") || otpSecret.length < 32) {
    errors.push("OTP_SECRET must be configured with a cryptographically strong secret of at least 32 characters.");
  }

  // 3. Secret Separation
  if (jwtSecret && otpSecret && jwtSecret === otpSecret) {
    errors.push("JWT_SECRET and OTP_SECRET must not be identical.");
  }

  // 4. Database Credentials Validation
  if (!env.MYSQL_HOST) errors.push("MYSQL_HOST is required in production.");
  if (!env.MYSQL_USER) errors.push("MYSQL_USER is required in production.");
  if (!env.MYSQL_PASSWORD) errors.push("MYSQL_PASSWORD is required in production.");
  if (!env.MYSQL_DATABASE) errors.push("MYSQL_DATABASE is required in production.");

  // 5. Strict Production CORS Allowlist (No Wildcard)
  const corsOrigin = env.CORS_ORIGIN || "";
  if (!corsOrigin || corsOrigin.trim() === "*" || corsOrigin.includes("*")) {
    errors.push("CORS_ORIGIN must be explicitly configured with allowed domain(s) in production. Wildcards (*) are strictly forbidden.");
  }

  // 6. Outbox Payload Encryption Key Validation (if enabled/configured in production)
  const outboxKey = env.OUTBOX_ENCRYPTION_KEY || "";
  if (outboxKey && outboxKey.length < 32) {
    errors.push("OUTBOX_ENCRYPTION_KEY must be a cryptographically secure key of at least 32 characters (256-bit).");
  }

  const faceKey = env.FACE_DESCRIPTOR_ENCRYPTION_KEY || "";
  if (faceKey.length < 32 || faceKey === jwtSecret || faceKey === otpSecret) {
    errors.push("FACE_DESCRIPTOR_ENCRYPTION_KEY must be at least 32 characters and independent of authentication secrets.");
  }
  if (env.IS_WORKER === "true") {
    if ((env.BACKUP_ENCRYPTION_KEY || "").trim().length < 32) errors.push("BACKUP_ENCRYPTION_KEY must contain at least 32 characters.");
    if (!env.BACKUP_REMOTE?.includes(":")) errors.push("BACKUP_REMOTE must identify an offsite rclone destination.");
    if (!env.BACKUP_ALERT_WEBHOOK_URL) errors.push("BACKUP_ALERT_WEBHOOK_URL is required for backup failure alerts.");
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

// Security Check: Fail-fast in production if secrets are unconfigured or default placeholders
if (process.env.NODE_ENV === "production") {
  const check = validateProductionEnv(process.env);
  if (!check.valid) {
    console.error(`\x1b[31m[SECURITY FATAL] Production startup rejected!\n- ${check.errors.join("\n- ")}\x1b[0m`);
    process.exit(1);
  }
}
