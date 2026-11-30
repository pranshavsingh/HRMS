import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runWithLock, cleanupOldAttendancePhotos } from "../../src/utils/cron.js";
import redisService from "../../src/services/redis.service.js";
import { closePool } from "../../src/db/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "../..");

describe("Phase 4: Cron Reliability & Migration Hardening (HRMS-006, HRMS-008, HRMS-017, HRMS-024)", () => {
  after(async () => {
    redisService.client?.disconnect?.();
    await closePool();
  });

  it("HRMS-008: runWithLock uses Lua compare-and-delete and never deletes another worker's lock after TTL expiry", async () => {
    const store = new Map();
    const fakeRedis = {
      isReady: () => true,
      client: {
        async set(key, val, mode, exFlag, ttl) {
          assert.equal(mode, "NX");
          assert.equal(exFlag, "EX");
          assert.ok(ttl > 0);
          if (store.has(key)) return null;
          store.set(key, val);
          return "OK";
        },
        async eval(script, numKeys, key, token) {
          assert.equal(numKeys, 1);
          assert.ok(script.includes("redis.call(\"get\", KEYS[1]) == ARGV[1]"));
          if (store.get(key) === token) {
            store.delete(key);
            return 1;
          }
          return 0;
        },
      },
    };

    // Simulate slow job whose lock expired and was re-acquired by worker-B
    const res = await runWithLock(
      "test_job",
      1,
      async () => {
        store.set("hrms:cron:lock:test_job", "worker-B:new-token");
      },
      fakeRedis
    );

    assert.equal(res.skipped, false);
    assert.equal(store.get("hrms:cron:lock:test_job"), "worker-B:new-token", "Worker B's lock must remain intact");
  });

  it("HRMS-008: cleanupOldAttendancePhotos advances keyset cursor and respects maxBatches on failing DB updates", async () => {
    let queryCount = 0;
    const fakeDb = {
      async all(_sql, params) {
        queryCount += 1;
        const lastId = params[0];
        if (lastId === 0) {
          return [
            { id: 10, punch_in_photo: "a.jpg", punch_out_photo: null },
            { id: 20, punch_in_photo: null, punch_out_photo: "b.jpg" },
          ];
        }
        return [{ id: 30, punch_in_photo: "c.jpg", punch_out_photo: null }];
      },
      async transaction() {
        throw new Error("Simulated transient DB failure");
      },
      async run() {},
    };

    const res = await cleanupOldAttendancePhotos({
      maxBatches: 3,
      batchSize: 100,
      dbClient: fakeDb,
      storage: { async delete() {} },
    });

    assert.equal(queryCount, 3);
    assert.equal(res.batches, 3);
    assert.equal(res.processedCount, 4);
    assert.equal(res.deletedPhotosCount, 0);
  });

  it("HRMS-006, HRMS-017, HRMS-024: run-migrations handles 1091 DROP INDEX and 036 hardens FKs with rollback SQL", () => {
    const runnerSrc = fs.readFileSync(path.join(backendRoot, "scripts/run-migrations.js"), "utf8");
    assert.ok(runnerSrc.includes("1091") && runnerSrc.includes("ER_CANT_DROP_FIELD_OR_KEY"));
    assert.ok(runnerSrc.includes("dropIndexMatch"));

    const m036 = fs.readFileSync(
      path.join(backendRoot, "scripts/migrations/036_schema_integrity_hardening.sql"),
      "utf8"
    );
    assert.ok(m036.includes("MODIFY COLUMN user_id BIGINT NULL"));
    assert.ok(m036.includes("fk_revoked_token_user"));
    assert.ok(m036.includes("fk_att_shift_version"));
    assert.ok(m036.includes("fk_att_kiosk_device"));
    assert.ok(m036.includes("fk_wssr_reviewed_by"));
    assert.ok(m036.includes("fk_wkc_site"));
    assert.ok(m036.includes("fk_wkc_attendance"));
    assert.ok(m036.includes("-- ROLLBACK"));
  });
});
