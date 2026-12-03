import express from "express";
import crypto from "crypto";
import fs from "fs";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import compression from "compression";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "node:url";
import { config } from "./config/env.js";
import accountsRoutes from "./routes/accounts.routes.js";
import attendanceRoutes from "./routes/attendance.routes.js";
import leaveRoutes from "./routes/leave.routes.js";
import financialLeaveRoutes from "./routes/financial-leave.routes.js";
import shiftRoutes from "./routes/shift.routes.js";
import companyHolidayRoutes from "./routes/company-holiday.routes.js";
import timeHolidayRoutes from "./routes/time-holiday.routes.js";
import faceProfilesRoutes from "./routes/face-profiles.routes.js";
import kiosksRoutes from "./routes/kiosks.routes.js";
import kioskAttendanceRoutes from "./routes/kiosk-attendance.routes.js";
import companyPolicyRoutes from "./routes/company-policy.routes.js";
import weeklyOffPolicyRoutes from "./routes/weekly-off-policy.routes.js";
import shiftAssignmentRoutes from "./routes/shift-assignment.routes.js";
import rotationRoutes from "./routes/rotation.routes.js";
import rosterRoutes from "./routes/roster.routes.js";
import siteRoutes from "./routes/site.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import managerRoutes from "./routes/manager.routes.js";
import locationRoutes from "./routes/location.routes.js";
import { errorHandler, AppError } from "./middleware/errorHandler.js";
import { authenticate } from "./middleware/auth.js";
import { getDocumentDetailRedirect } from "./controllers/accounts.controller.js";
import { createApiLimiter, createLoginLimiter } from "./middleware/rateLimiter.js";
import { healthCheck } from "./db/index.js";
import redisService from "./services/redis.service.js";
import metricsService from "./services/metrics.service.js";

export function createApp() {
  const app = express();

  // Trust reverse proxy (Traefik) so req.ip reflects the real client IP for rate limiting
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
  app.set("trust proxy", Number.isFinite(trustProxyHops) ? trustProxyHops : 1);

  // 1. Helmet Security
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  // Observability: Collect Prometheus HTTP latency & throughput metrics
  app.use(metricsService.httpMetricsMiddleware());

  // 2. Strict Rate Limiter for Login & Password-Reset Routes (stops brute-force & OTP bombing)
  const loginLimiter = createLoginLimiter();
  app.use("/api/v1/auth/login", loginLimiter);
  app.use("/api/auth/login", loginLimiter);
  app.use("/api/v1/auth/forgot-password", loginLimiter);
  app.use("/api/auth/forgot-password", loginLimiter);

  // 3. Tiered High-Throughput API Limiter
  app.use(createApiLimiter());

  // 3. Enterprise CORS Configuration (Strict Production Allowlist)
  const isProduction = process.env.NODE_ENV === "production";
  const allowedOrigins = config.corsOrigin && config.corsOrigin !== "*"
    ? config.corsOrigin.split(",").map((s) => s.trim().toLowerCase())
    : [];

  const corsOptions = {
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile native apps, curl, server-to-server)
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.trim().toLowerCase();

      if (isProduction) {
        if (allowedOrigins.length > 0) {
          if (allowedOrigins.includes(normalizedOrigin)) {
            return callback(null, true);
          }
          const isDomainMatch = allowedOrigins.some((allowed) => {
            try {
              const allowedUrl = new URL(allowed);
              const requestUrl = new URL(normalizedOrigin);
              if (allowedUrl.protocol !== requestUrl.protocol || allowedUrl.port !== requestUrl.port) {
                return false;
              }
              const allowedHost = allowedUrl.hostname.replace(/^www\./, "");
              const requestHost = requestUrl.hostname.replace(/^www\./, "");
              return requestHost === allowedHost || requestHost.endsWith(`.${allowedHost}`);
            } catch {
              return false;
            }
          });
          if (isDomainMatch) {
            return callback(null, true);
          }
        }
        return callback(new AppError(`Origin '${origin}' is not permitted by CORS policy`, 403));
      } else {
        if (
          config.corsOrigin === "*" ||
          allowedOrigins.includes(normalizedOrigin) ||
          normalizedOrigin.includes("localhost") ||
          normalizedOrigin.includes("127.0.0.1")
        ) {
          return callback(null, true);
        }
        return callback(new AppError(`Origin '${origin}' is not permitted by CORS policy`, 403));
      }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-Platform"],
    maxAge: 86400,
  };
  app.use(cors(corsOptions));

  // Keep private preview tickets and internal polling out of access logs.
  app.use(
    morgan("combined", {
      skip: (req) => {
        const url = req.originalUrl || req.url || "";
        return (
          url === "/health" ||
          url.startsWith("/health/") ||
          url === "/metrics" ||
          url.startsWith("/metrics?") ||
          /^\/api\/(?:v1\/)?auth\/documents\/preview\/\d+\/[^/]/.test(url)
        );
      },
    })
  );

  // 5. Body Parsers, Cookie Parser & payload compression
  app.use(express.json({ limit: "5mb" }));
  app.use(cookieParser());
  app.use(compression());

  // Clean up any multer diskStorage temp files after response completes
  app.use((req, res, next) => {
    const cleanupTempUploads = () => {
      const files = [];
      if (req.file?.path) files.push(req.file.path);
      if (Array.isArray(req.files)) {
        for (const f of req.files) if (f?.path) files.push(f.path);
      } else if (req.files && typeof req.files === "object") {
        for (const list of Object.values(req.files)) {
          if (Array.isArray(list)) for (const f of list) if (f?.path) files.push(f.path);
        }
      }
      for (const p of files) {
        fs.promises.unlink(p).catch(() => {});
      }
    };
    res.on("finish", cleanupTempUploads);
    res.on("close", cleanupTempUploads);
    next();
  });

  // Request rewrite helper matching original setup
  app.use((req, _res, next) => {
    if (req.url.startsWith("/api/accounts/")) {
      req.url = req.url.replace("/api/accounts/", "/api/auth/");
    }
    next();
  });

  // Secure documents signed URL direct access route
  app.get("/api/documents/:id", authenticate, getDocumentDetailRedirect);

  // Protected Media files server: Prohibit public static access to confidential employee documents
  app.use("/media/documents", (_req, res) => {
    return res.status(403).json({ error: "Direct access to private employee documents is forbidden. Use authenticated document routes." });
  });
  if (isProduction) {
    app.use("/media", (_req, res) => {
      return res.status(410).json({ error: "Local media serving is retired in production. Use signed object-storage URLs." });
    });
  } else {
    app.use("/media", express.static(path.resolve(process.cwd(), config.mediaRoot)));
  }

  // Versioned API v1 Routes
  app.use("/api/v1/auth", accountsRoutes);
  app.use("/api/v1/attendance/kiosk", kioskAttendanceRoutes);
  app.use("/api/v1/attendance", attendanceRoutes);
  app.use("/api/v1/leave", leaveRoutes);
  app.use("/api/v1/leave/policy", financialLeaveRoutes);
  app.use("/api/v1/shifts", shiftRoutes);
  app.use("/api/v1/workforce/shifts", shiftRoutes);
  app.use("/api/v1/workforce/holidays", companyHolidayRoutes);
  app.use("/api/v1/workforce/time-holidays", timeHolidayRoutes);
  app.use("/api/v1/workforce/face-profiles", faceProfilesRoutes);
  app.use("/api/v1/workforce/kiosks", kiosksRoutes);
  app.use("/api/v1/workforce/policies", companyPolicyRoutes);
  app.use("/api/v1/workforce/weekly-off-policies", weeklyOffPolicyRoutes);
  app.use("/api/v1/workforce/assignments", shiftAssignmentRoutes);
  app.use("/api/v1/workforce/rotations", rotationRoutes);
  app.use("/api/v1/workforce/rosters", rosterRoutes);
  app.use("/api/v1/workforce/sites", siteRoutes);
  app.use("/api/v1/notifications", notificationRoutes);
  app.use("/api/v1/manager", managerRoutes);
  app.use("/api/v1/location", locationRoutes);

  // Direct and backward compatibility fallback routes
  app.use("/api/v1/assignments", shiftAssignmentRoutes);
  app.use("/api/v1/rotations", rotationRoutes);
  app.use("/api/v1/rosters", rosterRoutes);

  // Backward compatibility fallback routes
  app.use("/api/auth", accountsRoutes);
  app.use("/api/attendance/kiosk", kioskAttendanceRoutes);
  app.use("/api/attendance", attendanceRoutes);
  app.use("/api/leave", leaveRoutes);
  app.use("/api/leave/policy", financialLeaveRoutes);
  app.use("/api/shifts", shiftRoutes);
  app.use("/api/workforce/shifts", shiftRoutes);
  app.use("/api/workforce/holidays", companyHolidayRoutes);
  app.use("/api/workforce/time-holidays", timeHolidayRoutes);
  app.use("/api/workforce/face-profiles", faceProfilesRoutes);
  app.use("/api/workforce/kiosks", kiosksRoutes);
  app.use("/api/workforce/policies", companyPolicyRoutes);
  app.use("/api/workforce/weekly-off-policies", weeklyOffPolicyRoutes);
  app.use("/api/workforce/assignments", shiftAssignmentRoutes);
  app.use("/api/workforce/rotations", rotationRoutes);
  app.use("/api/workforce/rosters", rosterRoutes);
  app.use("/api/workforce/sites", siteRoutes);
  app.use("/api/sites", siteRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/manager", managerRoutes);
  app.use("/api/location", locationRoutes);

  app.use("/kiosk-assets", express.static(fileURLToPath(new URL("../public/kiosk-assets", import.meta.url)), {
    immutable: true, maxAge: "1y", index: false,
  }));

  // System Liveness check
  app.get("/health", (_req, res) => res.json({ status: "alive", uptime: process.uptime() }));

  // Deep Enterprise Readiness Probe (inspects MySQL & Redis status and memory)
  app.get("/health/ready", async (_req, res) => {
    const checks = {
      status: "healthy",
      revision: process.env.RELEASE_REVISION || "unknown",
      timestamp: new Date().toISOString(),
      uptime_seconds: Number(process.uptime().toFixed(1)),
      memory: {
        rss_mb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
        heap_used_mb: Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1)),
      },
      dependencies: {
        database: "unknown",
        redis: "unknown",
      },
    };

    let isHealthy = true;

    try {
      const start = Date.now();
      await healthCheck();
      checks.dependencies.database = { status: "connected", latency_ms: Date.now() - start };
    } catch (err) {
      checks.dependencies.database = { status: "unreachable", error: err.message };
      isHealthy = false;
    }

    try {
      if (redisService.isReady()) {
        const start = Date.now();
        await redisService.client.ping();
        checks.dependencies.redis = { status: "connected", latency_ms: Date.now() - start };
      } else {
        checks.dependencies.redis = { status: "offline", mode: "in-memory fallback" };
        if (isProduction) {
          isHealthy = false;
        }
      }
    } catch (err) {
      checks.dependencies.redis = { status: "error", error: err.message };
      if (isProduction) {
        isHealthy = false;
      }
    }

    checks.status = isHealthy ? "ready" : "degraded";
    return res.status(isHealthy ? 200 : 503).json(checks);
  });

  // Prometheus Metrics Scrape Endpoint (restricted to bearer token or internal network in production)
  app.get("/metrics", async (req, res) => {
    const metricsToken = process.env.METRICS_TOKEN || "";
    if (metricsToken) {
      const auth = req.headers.authorization || "";
      const provided = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      const expectedBuf = Buffer.from(metricsToken);
      const providedBuf = Buffer.from(provided);
      if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        return res.status(401).json({ error: "Unauthorized" });
      }
    } else if (isProduction) {
      const ip = (req.ip || "").replace(/^::ffff:/, "");
      const isPrivate =
        ip === "127.0.0.1" ||
        ip === "::1" ||
        ip.startsWith("10.") ||
        ip.startsWith("192.168.") ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
      if (!isPrivate) {
        return res.status(403).json({ error: "Forbidden" });
      }
    }

    try {
      const metrics = await metricsService.getMetrics();
      res.setHeader("Content-Type", metricsService.getContentType());
      return res.status(200).send(metrics);
    } catch (err) {
      return res.status(500).send(`Error collecting metrics: ${err.message}`);
    }
  });

  // 404 Route Not Found
  app.use((_req, res) => res.status(404).json({ error: "Not found" }));

  // 6. Centralized Global Error Handler Middleware
  app.use(errorHandler);

  return app;
}
