import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { rotateFaceKeys } from "../../scripts/rotate-face-key.js";
import { encryptDescriptor, decryptDescriptor } from "../../src/services/face-recognition.service.js";
import { copyOffsiteBackup } from "../../src/utils/backup.js";
import { validateProductionEnv } from "../../src/config/env.js";
import { closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";

after(async () => { redisService.client?.disconnect(); await closePool(); });

test("face rotation supports dry run, retry and reverse migration", async () => {
  const oldSecret = "old_secret_".repeat(4);
  const newSecret = "new_secret_".repeat(4);
  const key = secret => crypto.createHash("sha256").update(secret).digest();
  const descriptor = Array(128).fill(0.1);
  const encrypted = encryptDescriptor(descriptor, key(oldSecret));
  let row = { id: 1, descriptor_encrypted: encrypted.encrypted, descriptor_iv: encrypted.iv, descriptor_auth_tag: encrypted.authTag };
  const database = { transaction: async fn => {
    const previous = { ...row };
    try {
      return await fn({
        all: async (_, [lastId]) => lastId ? [] : [row],
        run: async (_, [cipher, iv, tag]) => { row = { ...row, descriptor_encrypted: cipher, descriptor_iv: iv, descriptor_auth_tag: tag }; },
      });
    } catch (error) { row = previous; throw error; }
  } };
  const original = { ...row };
  await assert.rejects(rotateFaceKeys({ oldSecret: "incorrect_key", newSecret, database, apply: true }));
  assert.deepEqual(row, original);
  await rotateFaceKeys({ oldSecret, newSecret, database });
  assert.deepEqual(row, original);
  await rotateFaceKeys({ oldSecret, newSecret, database, apply: true });
  assert.deepEqual(decryptDescriptor(row.descriptor_encrypted, row.descriptor_iv, row.descriptor_auth_tag, key(newSecret)), descriptor);
  assert.equal((await rotateFaceKeys({ oldSecret, newSecret, database, apply: true })).alreadyMigrated, 1);
  await rotateFaceKeys({ oldSecret: newSecret, newSecret: oldSecret, database, apply: true });
  assert.deepEqual(decryptDescriptor(row.descriptor_encrypted, row.descriptor_iv, row.descriptor_auth_tag, key(oldSecret)), descriptor);
});

test("offsite copies encrypted artifact and checksum and reports transfer failures", async () => {
  const calls = [];
  const spawn = (command, args) => {
    calls.push([command, args]);
    const child = new EventEmitter();
    child.stderr = new PassThrough();
    queueMicrotask(() => child.emit("close", 0));
    return child;
  };
  await copyOffsiteBackup("backup.sql.gz.enc", "offsite:bucket/hrms", spawn);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1][2], "offsite:bucket/hrms/backup.sql.gz.enc");
  assert.equal(calls[1][1][1], "backup.sql.gz.enc.sha256");
  await assert.rejects(copyOffsiteBackup("plain.sql.gz", "offsite:bucket/hrms", spawn));
  await assert.rejects(copyOffsiteBackup("backup.enc", "offsite:bucket", () => {
    const child = new EventEmitter();
    child.stderr = new PassThrough();
    queueMicrotask(() => child.emit("close", 1));
    return child;
  }));
});

test("production rejects missing or reused biometric keys and incomplete worker backups", () => {
  const env = {
    JWT_SECRET: "j".repeat(40), OTP_SECRET: "o".repeat(40),
    MYSQL_HOST: "mysql", MYSQL_USER: "user", MYSQL_PASSWORD: "password", MYSQL_DATABASE: "db",
    CORS_ORIGIN: "https://example.com", FACE_DESCRIPTOR_ENCRYPTION_KEY: "f".repeat(40),
  };
  assert.equal(validateProductionEnv(env).valid, true);
  assert.equal(validateProductionEnv({ ...env, FACE_DESCRIPTOR_ENCRYPTION_KEY: env.JWT_SECRET }).valid, false);
  assert.equal(validateProductionEnv({ ...env, IS_WORKER: "true" }).valid, false);
  assert.equal(validateProductionEnv({
    ...env, IS_WORKER: "true", BACKUP_ENCRYPTION_KEY: "b".repeat(40),
    BACKUP_REMOTE: "offsite:bucket/hrms", BACKUP_ALERT_WEBHOOK_URL: "https://example.com/alert",
  }).valid, true);
});
