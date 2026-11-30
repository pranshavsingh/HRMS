import crypto from "crypto";
import jwt from "jsonwebtoken";
import { rateLimit, MemoryStore } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import redisService from "../services/redis.service.js";
import { config } from "../config/env.js";

/**
 * Dynamic store that delegates to RedisStore whenever Redis is ready,
 * and falls back to an in-process MemoryStore while Redis is connecting/offline.
 * Automatically resumes distributed Redis rate limiting once Redis reconnects.
 */
export class ResilientRedisStore {
  constructor(prefix) {
    this.prefix = prefix;
    this.memoryStore = new MemoryStore();
    this.redisStore = null;
    this.options = null;
  }

  init(options) {
    this.options = options;
    this.memoryStore.init(options);
  }

  _getRedisStore() {
    if (!redisService.isReady()) return null;
    if (!this.redisStore) {
      this.redisStore = new RedisStore({
        sendCommand: (...args) => redisService.client.call(...args),
        prefix: this.prefix,
      });
      if (this.options && typeof this.redisStore.init === "function") {
        this.redisStore.init(this.options);
      }
    }
    return this.redisStore;
  }

  async increment(key) {
    const rs = this._getRedisStore();
    if (rs) {
      try {
        return await rs.increment(key);
      } catch {
        // Fall through to memory store on transient Redis error
      }
    }
    return this.memoryStore.increment(key);
  }

  async decrement(key) {
    const rs = this._getRedisStore();
    if (rs) {
      try {
        return await rs.decrement(key);
      } catch {}
    }
    return this.memoryStore.decrement(key);
  }

  async resetKey(key) {
    const rs = this._getRedisStore();
    if (rs) {
      try {
        return await rs.resetKey(key);
      } catch {}
    }
    return this.memoryStore.resetKey(key);
  }
}

export function createApiLimiter() {
  return rateLimit({
    windowMs: 60 * 1000,
    max: 1200,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    store: new ResilientRedisStore("rl:api:"),
    keyGenerator: (req) => {
      const auth = req.headers.authorization;
      if (auth && auth.startsWith("Bearer ")) {
        const token = auth.slice(7).trim();
        try {
          const decoded = jwt.verify(token, config.jwtSecret);
          const uid = decoded.userId || decoded.user_id || decoded.id || decoded.sub;
          if (uid) return `user:${uid}`;
        } catch {
          return `tok:${crypto.createHash("sha256").update(token).digest("hex").slice(0, 32)}`;
        }
      }
      return req.ip || "unknown";
    },
    message: { error: "Rate limit exceeded. Please wait a moment." },
  });
}

export function createLoginLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    store: new ResilientRedisStore("rl:login:"),
    message: { error: "Too many login attempts from this IP. Please try again after 15 minutes." },
  });
}

export function createKioskLimiter() {
  return rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    store: new ResilientRedisStore("rl:kiosk:"),
    keyGenerator: (req) => (req.kioskDevice ? `kiosk:${req.kioskDevice.id}` : req.ip || "unknown"),
    message: { error: "Too many kiosk verification attempts. Please wait a moment." },
  });
}
