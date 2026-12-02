import fs from "fs";
import path from "path";
import crypto from "crypto";
import zlib from "zlib";
import { spawn } from "child_process";
import { pipeline } from "stream/promises";
import { config } from "../config/env.js";
import logger from "./logger.js";

function deriveEncryptionKey(rawKey) {
  if (!rawKey) return null;
  const trimmed = String(rawKey).trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  return crypto.createHash("sha256").update(trimmed, "utf8").digest();
}

export function buildMysqldumpArgs({ host, port, user, database }) {
  return [
    `--host=${host}`,
    `--port=${String(port || 3306)}`,
    `--user=${user}`,
    "--single-transaction",
    "--routines",
    "--triggers",
    "--events",
    "--hex-blob",
    database,
  ];
}

function sanitizeErrorMessage(message, secret) {
  let msg = String(message || "Unknown backup error");
  if (secret) {
    msg = msg.split(String(secret)).join("***REDACTED***");
  }
  return msg;
}

async function computeSha256(filePath) {
  const hash = crypto.createHash("sha256");
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

async function encryptFileAesGcm(inputPath, outputPath, keyBuffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, iv);
  const input = fs.createReadStream(inputPath);
  const output = fs.createWriteStream(outputPath);

  // Header: magic "HRMSENC1" (8 bytes) + iv (12 bytes) + ciphertext + authTag (16 bytes)
  output.write(Buffer.from("HRMSENC1", "ascii"));
  output.write(iv);

  await pipeline(input, cipher, output);
  const authTag = cipher.getAuthTag();
  await fs.promises.appendFile(outputPath, authTag);
}

export async function decryptFileAesGcm(inputPath, outputPath, keyBuffer) {
  const stat = await fs.promises.stat(inputPath);
  if (stat.size < 8 + 12 + 16) {
    throw new Error("Encrypted backup file is truncated or corrupt.");
  }

  const fd = await fs.promises.open(inputPath, "r");
  try {
    const header = Buffer.alloc(20);
    await fd.read(header, 0, 20, 0);
    if (header.subarray(0, 8).toString("ascii") !== "HRMSENC1") {
      throw new Error("Invalid encrypted backup header.");
    }
    const iv = header.subarray(8, 20);
    const authTag = Buffer.alloc(16);
    await fd.read(authTag, 0, 16, stat.size - 16);

    const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuffer, iv);
    decipher.setAuthTag(authTag);

    const cipherStream = fs.createReadStream(inputPath, {
      start: 20,
      end: stat.size - 17,
    });
    const outStream = fs.createWriteStream(outputPath);
    await pipeline(cipherStream, decipher, outStream);
  } finally {
    await fd.close();
  }
}

export async function verifyBackupFile(filePath, { encryptionKey = process.env.BACKUP_ENCRYPTION_KEY } = {}) {
  const stat = await fs.promises.stat(filePath);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`Backup file '${filePath}' is missing or empty.`);
  }

  const shaPath = `${filePath}.sha256`;
  if (fs.existsSync(shaPath)) {
    const expected = (await fs.promises.readFile(shaPath, "utf8")).trim().split(/\s+/)[0];
    const actual = await computeSha256(filePath);
    if (expected !== actual) {
      throw new Error(`Backup checksum mismatch for '${path.basename(filePath)}'.`);
    }
  }

  if (filePath.endsWith(".enc")) {
    const keyBuf = deriveEncryptionKey(encryptionKey);
    if (!keyBuf) {
      throw new Error("Cannot verify encrypted backup without BACKUP_ENCRYPTION_KEY.");
    }
    const tmpGz = `${filePath}.verify.gz`;
    try {
      await decryptFileAesGcm(filePath, tmpGz, keyBuf);
      await pipeline(fs.createReadStream(tmpGz), zlib.createGunzip(), async function* (source) {
        for await (const chunk of source) {
          yield chunk;
        }
      });
    } finally {
      await fs.promises.rm(tmpGz, { force: true });
    }
  } else if (filePath.endsWith(".gz")) {
    await pipeline(fs.createReadStream(filePath), zlib.createGunzip(), async function* (source) {
      for await (const chunk of source) {
        yield chunk;
      }
    });
  }

  return { verified: true, size: stat.size };
}

async function sendBackupAlert(payload) {
  const alertUrl = process.env.BACKUP_ALERT_WEBHOOK_URL;
  if (!alertUrl) return;
  try {
    const response = await fetch(alertUrl, {
      signal: AbortSignal.timeout(10000),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error("Alert webhook returned HTTP " + response.status);
  } catch (err) {
    logger.warn("[Backup] Alert webhook delivery failed: %s", err.message);
  }
}

export async function runDatabaseBackup({
  backupDir = process.env.BACKUP_DIR || path.resolve(process.cwd(), "backups"),
  retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || 30),
  encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || "",
  spawnFn = spawn,
  remote = process.env.BACKUP_REMOTE || "",
  dbConfig = {
    host: config.mysqlHost,
    port: config.mysqlPort,
    user: config.mysqlUser,
    password: config.mysqlPassword,
    database: config.mysqlDatabase,
  },
} = {}) {
  if (!dbConfig.host || !dbConfig.user || !dbConfig.database) {
    throw new Error("Incomplete MySQL configuration for full database backup.");
  }

  await fs.promises.mkdir(backupDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const baseName = `hrms_backup_${timestamp}.sql.gz`;
  const gzPath = path.join(backupDir, baseName);
  const keyBuf = deriveEncryptionKey(encryptionKey);
  const finalPath = keyBuf ? `${gzPath}.enc` : gzPath;

  if (process.env.NODE_ENV === "production" && !keyBuf) {
    throw new Error("Production backups require BACKUP_ENCRYPTION_KEY.");
  }

  if (process.env.NODE_ENV === "production" && !remote) throw new Error("Production backups require BACKUP_REMOTE.");
  let verified = false;

  logger.info("[Backup] Starting full mysqldump backup to %s...", path.basename(finalPath));

  try {
    const args = buildMysqldumpArgs(dbConfig);
    await new Promise((resolve, reject) => {
      const child = spawnFn("mysqldump", args, {
        env: { ...process.env, MYSQL_PWD: dbConfig.password || "" },
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stderr = "";
      child.stderr?.on("data", (d) => {
        stderr += d.toString();
      });

      const gzip = zlib.createGzip({ level: 6 });
      const out = fs.createWriteStream(gzPath);
      const streamPromise = pipeline(child.stdout, gzip, out);

      child.on("error", (err) => {
        reject(new Error(`mysqldump failed to start: ${sanitizeErrorMessage(err.message, dbConfig.password)}`));
      });

      child.on("close", async (code) => {
        try {
          await streamPromise;
          if (code !== 0) {
            return reject(
              new Error(`mysqldump exited with code ${code}: ${sanitizeErrorMessage(stderr, dbConfig.password)}`)
            );
          }
          resolve();
        } catch (streamErr) {
          reject(new Error(`Backup stream failed: ${sanitizeErrorMessage(streamErr.message, dbConfig.password)}`));
        }
      });
    });

    if (keyBuf) {
      await encryptFileAesGcm(gzPath, finalPath, keyBuf);
      await fs.promises.rm(gzPath, { force: true });
    }

    const sha256 = await computeSha256(finalPath);
    await fs.promises.writeFile(`${finalPath}.sha256`, `${sha256}  ${path.basename(finalPath)}\n`, "utf8");

    const verification = await verifyBackupFile(finalPath, { encryptionKey });
    logger.info(
      "[Backup] Full backup verified: %s (%d bytes, sha256=%s)",
      path.basename(finalPath),
      verification.size,
      sha256.slice(0, 12)
    );

    verified = true;
    if (remote) {
      if (!keyBuf) throw new Error("Offsite backups require encryption.");
      await copyOffsiteBackup(finalPath, remote);
    }
    await pruneOldBackups(backupDir, retentionDays);
    return {
      filePath: finalPath,
      checksumPath: `${finalPath}.sha256`,
      sha256,
      size: verification.size,
      encrypted: Boolean(keyBuf),
    };
  } catch (err) {
    await fs.promises.rm(gzPath, { force: true }).catch(() => {});
    if (!verified && finalPath !== gzPath) {
      await fs.promises.rm(finalPath, { force: true }).catch(() => {});
    }
    const safeMsg = sanitizeErrorMessage(err.message, dbConfig.password);
    logger.error("[Backup] Full database backup failed: %s", safeMsg);
    await sendBackupAlert({ event: "backup_failed", error: safeMsg, timestamp: new Date().toISOString() });
    throw new Error(safeMsg);
  }
}

/**
 * Remove backup artifacts older than retentionDays.
 */
export async function pruneOldBackups(backupDir, retentionDays = 30) {
  const files = await fs.promises.readdir(backupDir);
  const now = Date.now();
  const maxAgeMs = retentionDays * 24 * 60 * 60 * 1000;
  let prunedCount = 0;

  for (const file of files) {
    if (
      file.startsWith("hrms_backup_") &&
      (file.endsWith(".sql") ||
        file.endsWith(".sql.gz") ||
        file.endsWith(".sql.gz.enc") ||
        file.endsWith(".sha256"))
    ) {
      const fullPath = path.join(backupDir, file);
      try {
        const stats = await fs.promises.stat(fullPath);
        if (now - stats.mtimeMs > maxAgeMs) {
          await fs.promises.unlink(fullPath);
          prunedCount++;
          logger.info("[Backup] Pruned expired backup artifact: %s", file);
        }
      } catch (err) {
        logger.warn("[Backup] Failed to inspect file %s: %s", file, err.message);
      }
    }
  }

  if (prunedCount > 0) {
    logger.info("[Backup] Retention cleanup complete: removed %d expired backup artifact(s).", prunedCount);
  }
  return prunedCount;
}

// Copy each verified artifact without deleting older remote recovery points.
export async function copyOffsiteBackup(filePath, remote, spawnFn = spawn) {
  if (!remote.includes(":") || !filePath.endsWith(".enc")) {
    throw new Error("An encrypted backup and offsite destination are required.");
  }
  for (const source of [filePath, filePath + ".sha256"]) {
    await new Promise((resolve, reject) => {
      const child = spawnFn("rclone", [
        "copyto", source, remote.replace(/\/$/, "") + "/" + path.basename(source),
        "--retries", "3", "--timeout", "60s",
      ], { stdio: ["ignore", "ignore", "pipe"] });
      child.stderr.resume();
      child.on("error", () => reject(new Error("Unable to start offsite backup transfer.")));
      child.on("close", code => code === 0 ? resolve() : reject(new Error("Offsite backup transfer failed.")));
    });
  }
}
