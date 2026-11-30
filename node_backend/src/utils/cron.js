import crypto from "crypto";
import cron from "node-cron";
import logger from "./logger.js";
import { db } from "../db/index.js";
import storageService from "../services/storage.service.js";
import { runDatabaseBackup } from "./backup.js";
import redisService from "../services/redis.service.js";

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

/**
 * Execute a scheduled task protected by a distributed Redis advisory lock.
 * Uses a unique lock token and atomic Lua compare-and-delete so an expired lock
 * held by a slow worker cannot accidentally delete another worker's lock.
 */
export async function runWithLock(jobName, ttlSeconds, fn, redisOverride = null) {
  const redis = redisOverride || redisService;
  const lockKey = `hrms:cron:lock:${jobName}`;
  const lockToken = `${process.pid}:${crypto.randomUUID()}`;
  let lockAcquired = false;

  if (redis.isReady()) {
    try {
      const res = await redis.client.set(lockKey, lockToken, "NX", "EX", ttlSeconds);
      if (res !== "OK") {
        logger.info(`[CRON] Job '${jobName}' is already executing in another worker process. Skipping.`);
        return { skipped: true };
      }
      lockAcquired = true;
    } catch (err) {
      logger.warn(`[CRON] Redis lock failed for '${jobName}': ${err.message}. Proceeding with cautious execution.`);
    }
  }

  try {
    await fn();
    return { skipped: false };
  } catch (err) {
    logger.error(`[CRON ERROR] '${jobName}' execution failed: %s`, err.message);
    return { skipped: false, error: err };
  } finally {
    if (lockAcquired && redis.isReady()) {
      try {
        await redis.client.eval(RELEASE_LOCK_LUA, 1, lockKey, lockToken);
      } catch (err) {
        logger.warn(`[CRON] Failed to release lock for '${jobName}': %s`, err.message);
      }
    }
  }
}

/**
 * Bounded cleanup of attendance photos older than 3 months.
 * Uses keyset pagination (id > lastId) and a strict maxBatches cap so DB update
 * errors on individual rows cannot cause an infinite retry loop.
 */
export async function cleanupOldAttendancePhotos({
  maxBatches = 500,
  batchSize = 100,
  dbClient = db,
  storage = storageService,
} = {}) {
  let processedCount = 0;
  let deletedPhotosCount = 0;
  let batches = 0;
  let lastId = 0;

  while (batches < maxBatches) {
    batches += 1;
    const batch = await dbClient.all(
      `SELECT id, punch_in_photo, punch_out_photo 
       FROM attendance_attendance 
       WHERE id > ?
         AND date < DATE_SUB(CURDATE(), INTERVAL 3 MONTH) 
         AND (punch_in_photo IS NOT NULL OR punch_out_photo IS NOT NULL) 
       ORDER BY id ASC
       LIMIT ?`,
      [lastId, batchSize]
    );

    if (!batch || batch.length === 0) {
      break;
    }

    lastId = Number(batch[batch.length - 1].id) || lastId + 1;
    logger.info(`CRON: Processing photo cleanup batch ${batches} (${batch.length} records)...`);

    for (const row of batch) {
      const photosToDelete = [];
      if (row.punch_in_photo) photosToDelete.push(row.punch_in_photo);
      if (row.punch_out_photo) photosToDelete.push(row.punch_out_photo);

      try {
        await dbClient.transaction(async (tx) => {
          await dbClient.run(
            `UPDATE attendance_attendance 
             SET punch_in_photo = NULL, punch_out_photo = NULL 
             WHERE id = ?`,
            [row.id],
            tx
          );
        });

        for (const photoPath of photosToDelete) {
          try {
            await storage.delete(photoPath);
            deletedPhotosCount++;
          } catch (err) {
            logger.error("CRON ERROR (deleting photo %s): %s", photoPath, err.message);
          }
        }
      } catch (err) {
        logger.error("CRON ERROR (updating record %d): %s", row.id, err.message);
      }
    }

    processedCount += batch.length;
  }

  if (batches >= maxBatches) {
    logger.warn("CRON: Photo cleanup reached max batch cap (%d); remaining rows will run in next cycle.", maxBatches);
  }

  return { processedCount, deletedPhotosCount, batches };
}

/**
 * Initialize all scheduled background tasks.
 */
export function initCron() {
  const cronTimezone = process.env.CRON_TIMEZONE || "Asia/Kolkata";
  const cronOptions = { timezone: cronTimezone };
  logger.info("Initializing scheduled background cron jobs with distributed locking (timezone=%s)...", cronTimezone);

  // Job 1: Auto-flag open attendance cards older than 16 hours for review daily at 11:59 PM
  cron.schedule("59 23 * * *", async () => {
    await runWithLock("attendance_cleanup", 600, async () => {
      logger.info("CRON: Executing unclosed attendance cleanup (16-hour threshold)...");
      // Flag abandoned sessions open for > 16 hours as pending review without auto-approving or fabricating NOW() timestamps
      const result = await db.run(
        `UPDATE attendance_attendance 
         SET punch_out_status = 'pending', status = 'pending', is_outside_location = 1 
         WHERE punch_out_time IS NULL 
           AND punch_in_time < DATE_SUB(NOW(), INTERVAL 16 HOUR)
           AND punch_out_status != 'pending'`
      );
      logger.info("CRON: Flagged %d abandoned attendance records for manager review", result.changes);
    });
  }, cronOptions);

  // Job 2: Expired OTP cleanup hourly
  cron.schedule("0 * * * *", async () => {
    await runWithLock("otp_cleanup", 300, async () => {
      logger.info("CRON: Cleaning up expired password reset OTPs and revoked tokens...");
      const result = await db.run("DELETE FROM password_reset_otp WHERE expires_at < NOW()");
      const revokedResult = await db.run("DELETE FROM accounts_revoked_token WHERE expires_at < NOW()");
      logger.info("CRON: Purged %d expired OTP tokens and %d revoked tokens", result.changes, revokedResult.changes);
    });
  }, cronOptions);

  // Job 3: Daily cleanup of attendance photos older than 3 months
  cron.schedule("0 0 * * *", async () => {
    await runWithLock("photo_cleanup", 1800, async () => {
      logger.info("CRON: Starting daily attendance photo cleanup...");
      const { processedCount, deletedPhotosCount } = await cleanupOldAttendancePhotos();
      logger.info(
        "CRON: Finished photo cleanup. Processed %d records, deleted %d photos.",
        processedCount,
        deletedPhotosCount
      );
    });
  }, cronOptions);

  // Job 4: Daily automated compressed database backup at 2:00 AM (30-day retention)
  cron.schedule("0 2 * * *", async () => {
    await runWithLock("db_backup", 3600, async () => {
      logger.info("CRON: Initiating scheduled daily database backup...");
      await runDatabaseBackup();
    });
  }, cronOptions);

  // Job 5: Daily automated cleanup of published outbox events and completed consumer jobs at 3:00 AM (7-day retention)
  cron.schedule("0 3 * * *", async () => {
    await runWithLock("outbox_retention_cleanup", 1800, async () => {
      logger.info("CRON: Initiating daily retention purge for published outbox & consumer events...");
      try {
        const { default: outboxRepository } = await import("../repositories/outbox.repository.js");
        const { default: consumerIdempotencyRepository } = await import("../repositories/consumer-idempotency.repository.js");
        const outboxPurged = await outboxRepository.purgeOldPublishedEvents(7);
        const consumerPurged = await consumerIdempotencyRepository.purgeOldCompletedJobs(7);
        logger.info("CRON: Retention cleanup complete. Purged %d outbox events, %d consumer receipts.", outboxPurged, consumerPurged);
      } catch (err) {
        logger.error("CRON: Retention cleanup failed: %s", err.message);
      }
    });
  }, cronOptions);

  // Job 6: Periodic reconciliation of published-but-unprocessed outbox events every 15 minutes
  cron.schedule("*/15 * * * *", async () => {
    await runWithLock("stalled_jobs_reconciliation", 600, async () => {
      try {
        const { default: reconciliationService } = await import("../services/reconciliation.service.js");
        const res = await reconciliationService.reconcileUnprocessedJobs(15);
        if (res.recovered > 0) {
          logger.warn("CRON: Reconciled and reset %d stalled published outbox events back to PENDING.", res.recovered);
        }
      } catch (err) {
        logger.error("CRON: Stalled job reconciliation failed: %s", err.message);
      }
    });
  }, cronOptions);

  // Annual leave entitlement initialization follows each tenant's configured FY timezone.
  cron.schedule("*/15 * * * *", async () => {
    await runWithLock("financial_year_leave_reset", 1800, async () => {
      const { default: financialLeaveService } = await import("../services/financial-leave.service.js");
      await financialLeaveService.processDueResets();
    });
  }, cronOptions);

  // Poll Expo push receipts every 10 minutes to reconcile SENT -> RECEIPT_OK / FAILED and clean dead tokens
  cron.schedule("*/10 * * * *", async () => {
    await runWithLock("expo_push_receipts", 300, async () => {
      const { pushService } = await import("../services/push.service.js");
      await pushService.pollExpoPushReceipts({ minAgeMinutes: 5, limit: 200 });
    });
  }, cronOptions);

  // Auto-publish scheduled time-based holiday announcements when due (every minute)
  cron.schedule("* * * * *", async () => {
    await runWithLock("time_holiday_scheduled_publish", 55, async () => {
      const { default: timeHolidayService } = await import("../services/time-holiday.service.js");
      await timeHolidayService.processDueScheduledAnnouncements();
    });
  }, cronOptions);

  logger.info("Background cron jobs scheduled successfully.");
}

export default initCron;
