import "dotenv/config";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { spawn } from "child_process";
import { pipeline } from "stream/promises";
import mysql from "mysql2/promise";
import { runDatabaseBackup, decryptFileAesGcm } from "../src/utils/backup.js";

/**
 * Disposable Staging Backup & Restore Drill.
 * Never run against production; requires DISPOSABLE_RESTORE_DB (defaults to hrms_restore_drill).
 */
async function runRestoreDrill() {
  const host = process.env.MYSQL_HOST || "127.0.0.1";
  const port = Number(process.env.MYSQL_PORT || 3306);
  const user = process.env.MYSQL_USER || "root";
  const password = process.env.MYSQL_PASSWORD || "";
  const sourceDb = process.env.MYSQL_DATABASE || "hrms_ci_test";
  const targetDb = process.env.DISPOSABLE_RESTORE_DB || "hrms_restore_drill";

  if (targetDb === sourceDb) {
    throw new Error("DISPOSABLE_RESTORE_DB must be distinct from MYSQL_DATABASE.");
  }

  const backupDir = process.env.BACKUP_DIR || path.resolve(process.cwd(), "backups_drill");
  const encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || "";

  const startMs = Date.now();
  const backupResult = await runDatabaseBackup({
    backupDir,
    encryptionKey,
    dbConfig: { host, port, user, password, database: sourceDb },
  });

  const conn = await mysql.createConnection({ host, port, user, password });
  const tmpSqlPath = path.join(backupDir, `restore_${Date.now()}.sql`);
  const tmpGzPath = `${tmpSqlPath}.gz`;

  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${targetDb}\``);
    await conn.query(`CREATE DATABASE \`${targetDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

    if (backupResult.filePath.endsWith(".enc")) {
      const crypto = await import("crypto");
      const keyBuf = /^[0-9a-fA-F]{64}$/.test(encryptionKey.trim())
        ? Buffer.from(encryptionKey.trim(), "hex")
        : crypto.createHash("sha256").update(encryptionKey.trim(), "utf8").digest();
      await decryptFileAesGcm(backupResult.filePath, tmpGzPath, keyBuf);
      await pipeline(fs.createReadStream(tmpGzPath), zlib.createGunzip(), fs.createWriteStream(tmpSqlPath));
    } else {
      await pipeline(fs.createReadStream(backupResult.filePath), zlib.createGunzip(), fs.createWriteStream(tmpSqlPath));
    }

    await new Promise((resolve, reject) => {
      const child = spawn("mysql", [`--host=${host}`, `--port=${port}`, `--user=${user}`, targetDb], {
        env: { ...process.env, MYSQL_PWD: password },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stderr = "";
      child.stderr.on("data", (d) => {
        stderr += d.toString();
      });
      fs.createReadStream(tmpSqlPath).pipe(child.stdin);
      child.on("error", reject);
      child.on("close", (code) => {
        if (code !== 0) return reject(new Error(`mysql restore exited with code ${code}: ${stderr}`));
        resolve();
      });
    });

    const [srcTables] = await conn.query(
      "SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?",
      [sourceDb]
    );
    const [dstTables] = await conn.query(
      "SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?",
      [targetDb]
    );
    const [dstFks] = await conn.query(
      "SELECT COUNT(*) AS c FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'",
      [targetDb]
    );

    const requiredTables = [
      "accounts_user",
      "attendance_attendance",
      "leave_leave",
      "workforce_site",
      "workforce_company_holiday",
      "workforce_kiosk_device",
      "notifications",
    ];
    for (const tbl of requiredTables) {
      const [rows] = await conn.query(
        "SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
        [targetDb, tbl]
      );
      if (Number(rows[0].c) !== 1) {
        throw new Error(`Restored database missing required table: ${tbl}`);
      }
    }

    const durationMs = Date.now() - startMs;
    console.log(
      JSON.stringify({
        status: "RESTORE_DRILL_PASSED",
        sourceTables: Number(srcTables[0].c),
        restoredTables: Number(dstTables[0].c),
        restoredForeignKeys: Number(dstFks[0].c),
        backupSizeBytes: backupResult.size,
        encrypted: backupResult.encrypted,
        durationMs,
      })
    );

    if (Number(dstTables[0].c) < Number(srcTables[0].c)) {
      throw new Error("Restored table count is less than source table count.");
    }
  } finally {
    await fs.promises.rm(tmpSqlPath, { force: true }).catch(() => {});
    await fs.promises.rm(tmpGzPath, { force: true }).catch(() => {});
    await conn.query(`DROP DATABASE IF EXISTS \`${targetDb}\``).catch(() => {});
    await conn.end();
  }
}

runRestoreDrill().catch((err) => {
  console.error("[Restore Drill Failed]", err.message);
  process.exit(1);
});
