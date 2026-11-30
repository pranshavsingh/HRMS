import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { EventEmitter } from "events";
import { Readable } from "stream";
import {
  buildMysqldumpArgs,
  runDatabaseBackup,
  verifyBackupFile,
  pruneOldBackups,
} from "../../src/utils/backup.js";

describe("Phase 9: Full MySQL Backup, Encryption, Integrity & Retention", () => {
  const tmpDirs = [];

  after(async () => {
    for (const dir of tmpDirs) {
      await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("buildMysqldumpArgs never exposes password on CLI args and includes full-schema flags", () => {
    const args = buildMysqldumpArgs({
      host: "mysql",
      port: 3306,
      user: "hrms_user",
      database: "hrms_prod",
    });
    const joined = args.join(" ");
    assert.ok(args.includes("--single-transaction"));
    assert.ok(args.includes("--routines"));
    assert.ok(args.includes("--triggers"));
    assert.ok(args.includes("--events"));
    assert.ok(args.includes("--hex-blob"));
    assert.ok(!args.some((a) => a.startsWith("-p") || a.startsWith("--password")));
    assert.ok(!joined.includes("password"));
  });

  it("runDatabaseBackup fails explicitly on mysqldump error without silent 7-table fallback or password leak", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "hrms-bak-fail-"));
    tmpDirs.push(dir);
    const secret = "SuperSecretDbPass99!";

    const failingSpawn = () => {
      const child = new EventEmitter();
      child.stdout = Readable.from([]);
      child.stderr = Readable.from([`mysqldump: Got error with ${secret}`]);
      process.nextTick(() => child.emit("close", 2));
      return child;
    };

    await assert.rejects(
      async () => {
        await runDatabaseBackup({
          backupDir: dir,
          spawnFn: failingSpawn,
          dbConfig: { host: "mysql", port: 3306, user: "root", password: secret, database: "hrms_test" },
        });
      },
      (err) => {
        assert.ok(err.message.includes("exited with code 2"));
        assert.ok(!err.message.includes(secret), "Password must be redacted from error messages");
        assert.ok(err.message.includes("***REDACTED***"));
        return true;
      }
    );
  });

  it("runDatabaseBackup creates gzip + AES-256-GCM encrypted backup + sha256 and detects tampering", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "hrms-bak-ok-"));
    tmpDirs.push(dir);
    const encKey = "7e3c3fd7e9992ed3e0827cd4619e8edd4c531353efdf2e751a797378c7741852";

    const fakeSpawn = (_cmd, _args, opts) => {
      assert.equal(opts.env.MYSQL_PWD, "dbpass");
      const child = new EventEmitter();
      child.stdout = Readable.from(["CREATE TABLE accounts_user (id BIGINT);\nINSERT INTO accounts_user VALUES (1);\n"]);
      child.stderr = Readable.from([]);
      process.nextTick(() => child.emit("close", 0));
      return child;
    };

    const res = await runDatabaseBackup({
      backupDir: dir,
      encryptionKey: encKey,
      spawnFn: fakeSpawn,
      dbConfig: { host: "mysql", port: 3306, user: "root", password: "dbpass", database: "hrms_test" },
    });

    assert.equal(res.encrypted, true);
    assert.ok(res.filePath.endsWith(".sql.gz.enc"));
    assert.ok(fs.existsSync(res.checksumPath));

    const check = await verifyBackupFile(res.filePath, { encryptionKey: encKey });
    assert.equal(check.verified, true);

    // Tamper 1 byte and verify failure
    const buf = await fs.promises.readFile(res.filePath);
    buf[buf.length - 20] ^= 0xff;
    await fs.promises.writeFile(res.filePath, buf);

    await assert.rejects(
      async () => verifyBackupFile(res.filePath, { encryptionKey: encKey }),
      /checksum mismatch/i
    );
  });

  it("pruneOldBackups deletes expired backup artifacts while keeping recent ones", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "hrms-bak-prune-"));
    tmpDirs.push(dir);

    const oldFile = path.join(dir, "hrms_backup_2020-01-01.sql.gz.enc");
    const newFile = path.join(dir, "hrms_backup_2026-11-30.sql.gz.enc");
    await fs.promises.writeFile(oldFile, "old");
    await fs.promises.writeFile(newFile, "new");

    const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await fs.promises.utimes(oldFile, fortyDaysAgo, fortyDaysAgo);

    const pruned = await pruneOldBackups(dir, 30);
    assert.equal(pruned, 1);
    assert.equal(fs.existsSync(oldFile), false);
    assert.equal(fs.existsSync(newFile), true);
  });
});
