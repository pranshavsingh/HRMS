import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

import { ResilientRedisStore } from "../../src/middleware/rateLimiter.js";
import redisService from "../../src/services/redis.service.js";
import { closePool } from "../../src/db/index.js";

describe("Phase 2: ResilientRedisStore Rate Limiter", () => {
  after(async () => {
    try {
      redisService.client?.disconnect?.();
    } catch {}
    await closePool();
  });

  it("falls back to MemoryStore when Redis is offline and delegates to RedisStore once Redis becomes ready", async () => {
    const store = new ResilientRedisStore("rl:test:");
    store.init({ windowMs: 60000 });

    const origIsReady = redisService.isReady.bind(redisService);
    let redisReady = false;
    redisService.isReady = () => redisReady;

    // 1. Offline -> MemoryStore
    const r1 = await store.increment("user:1");
    assert.equal(r1.totalHits, 1);

    // 2. Redis becomes ready -> uses RedisStore (stubbed)
    redisReady = true;
    let redisCalls = 0;
    store.redisStore = {
      init() {},
      async increment() {
        redisCalls++;
        return { totalHits: 10, resetTime: new Date(Date.now() + 60000) };
      },
      async decrement() {},
      async resetKey() {},
    };

    const r2 = await store.increment("user:1");
    assert.equal(r2.totalHits, 10);
    assert.equal(redisCalls, 1);

    // 3. Redis throws transient error -> gracefully falls back to MemoryStore
    store.redisStore.increment = async () => {
      throw new Error("READONLY");
    };
    const r3 = await store.increment("user:1");
    assert.equal(r3.totalHits, 2);

    redisService.isReady = origIsReady;
  });
});
