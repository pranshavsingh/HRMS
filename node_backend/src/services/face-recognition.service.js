import crypto from "crypto";
import bcrypt from "bcryptjs";
import { db } from "../db/index.js";
import { config } from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import auditService from "./audit.service.js";
import attendanceRepository from "../repositories/attendance.repository.js";
import { attendanceService, getCompanyLocalDateString } from "./attendance.service.js";
import siteService from "./site.service.js";
import logger from "../utils/logger.js";

const DESCRIPTOR_LENGTH = 128;
let warnedFaceKeyFallback = false;

function deriveEncryptionKey() {
  if (!config.faceEncryptionKey && process.env.NODE_ENV === "production" && !warnedFaceKeyFallback) {
    warnedFaceKeyFallback = true;
    logger.warn("[Security] FACE_DESCRIPTOR_ENCRYPTION_KEY is not set; falling back to JWT_SECRET.");
  }
  const secret = config.faceEncryptionKey || config.jwtSecret;
  return crypto.createHash("sha256").update(String(secret)).digest();
}

export function encryptDescriptor(descriptor) {
  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = JSON.stringify(descriptor);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encrypted: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

export function decryptDescriptor(encryptedBase64, ivBase64, authTagBase64) {
  const key = deriveEncryptionKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivBase64, "base64")
  );
  decipher.setAuthTag(Buffer.from(authTagBase64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedBase64, "base64")),
    decipher.final(),
  ]);
  const parsed = JSON.parse(decrypted.toString("utf8"));
  return validateDescriptor(parsed);
}

export function validateDescriptor(descriptor) {
  if (!Array.isArray(descriptor) || descriptor.length !== DESCRIPTOR_LENGTH) {
    throw new AppError(`Face descriptor must be an array of ${DESCRIPTOR_LENGTH} numbers.`, 400);
  }
  const result = new Array(DESCRIPTOR_LENGTH);
  for (let i = 0; i < DESCRIPTOR_LENGTH; i++) {
    const val = Number(descriptor[i]);
    if (!Number.isFinite(val)) {
      throw new AppError("Face descriptor contains non-finite values.", 400);
    }
    result[i] = val;
  }
  return result;
}

export function euclideanDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < DESCRIPTOR_LENGTH; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

function todayYMD() {
  return getCompanyLocalDateString();
}

function fullName(user) {
  const name = `${user?.first_name || ""} ${user?.last_name || ""}`.trim();
  return name || user?.username || `Employee #${user?.id}`;
}

export const faceRecognitionService = {
  async listFaceProfiles(tenantId) {
    return db.all(
      `SELECT u.id AS user_id, u.username, u.first_name, u.last_name, u.role, u.is_active,
              fp.id AS profile_id, fp.model_version, fp.quality_score,
              fp.is_active AS face_enrolled, fp.created_at AS enrolled_at, fp.updated_at AS face_updated_at,
              bc.consent_status, bc.policy_version, bc.consent_timestamp,
              kp.is_active AS pin_configured, kp.locked_until AS pin_locked_until
       FROM accounts_user u
       LEFT JOIN workforce_employee_face_profile fp ON fp.tenant_id = ? AND fp.user_id = u.id AND fp.is_active = 1
       LEFT JOIN workforce_biometric_consent bc ON bc.id = fp.consent_id
       LEFT JOIN workforce_employee_kiosk_pin kp ON kp.tenant_id = ? AND kp.user_id = u.id AND kp.is_active = 1
       WHERE u.deleted_at IS NULL
       ORDER BY u.first_name ASC, u.username ASC`,
      [tenantId, tenantId]
    );
  },

  async getFaceProfileMetadata(tenantId, userId) {
    const row = await db.get(
      `SELECT u.id AS user_id, u.username, u.first_name, u.last_name, u.is_active,
              fp.id AS profile_id, fp.model_version, fp.quality_score,
              fp.is_active AS face_enrolled, fp.created_at AS enrolled_at, fp.updated_at AS face_updated_at,
              bc.consent_status, bc.policy_version, bc.consent_timestamp, bc.revocation_timestamp,
              kp.is_active AS pin_configured, kp.locked_until AS pin_locked_until
       FROM accounts_user u
       LEFT JOIN workforce_employee_face_profile fp ON fp.tenant_id = ? AND fp.user_id = u.id
       LEFT JOIN workforce_biometric_consent bc ON bc.id = fp.consent_id
       LEFT JOIN workforce_employee_kiosk_pin kp ON kp.tenant_id = ? AND kp.user_id = u.id
       WHERE u.id = ? AND u.deleted_at IS NULL
       LIMIT 1`,
      [tenantId, tenantId, userId]
    );
    if (!row) throw new AppError("Employee not found in this organization.", 404);
    return row;
  },

  async enrollFace(tenantId, userId, payload, actor, ipAddress = null) {
    const descriptor = validateDescriptor(payload?.descriptor);
    const modelVersion = String(payload?.model_version || config.faceModelVersion).trim();
    if (modelVersion !== config.faceModelVersion) {
      throw new AppError(`Unsupported face model version '${modelVersion}'. Expected '${config.faceModelVersion}'.`, 400);
    }
    if (payload?.consent_accepted !== true) {
      throw new AppError("Explicit employee biometric consent is required before enrollment.", 400);
    }

    const qualityScore = payload?.quality_score != null ? Number(payload.quality_score) : null;
    const policyVersion = String(payload?.policy_version || "v1.0").trim().slice(0, 64);

    const result = await db.transaction(async (tx) => {
      const emp = await db.get(
        `SELECT u.id, u.username, u.is_active
         FROM accounts_user u
         WHERE u.id = ? AND u.deleted_at IS NULL
         LIMIT 1`,
        [userId],
        tx
      );
      if (!emp || !emp.is_active) {
        throw new AppError("Active employee membership in this tenant is required.", 400);
      }

      const [consentRes] = await tx.execute(
        `INSERT INTO workforce_biometric_consent
          (tenant_id, user_id, policy_version, consent_status, consent_timestamp, recorded_by, ip_address, notes)
         VALUES (?, ?, ?, 'granted', NOW(), ?, ?, ?)`,
        [tenantId, userId, policyVersion, actor.id, ipAddress, payload?.consent_notes || null]
      );

      const { encrypted, iv, authTag } = encryptDescriptor(descriptor);

      const existing = await db.get(
        "SELECT id FROM workforce_employee_face_profile WHERE tenant_id = ? AND user_id = ? LIMIT 1",
        [tenantId, userId],
        tx
      );

      if (existing) {
        await tx.execute(
          `UPDATE workforce_employee_face_profile
           SET consent_id = ?, descriptor_encrypted = ?, descriptor_iv = ?, descriptor_auth_tag = ?,
               model_version = ?, quality_score = ?, is_active = 1, enrolled_by = ?,
               revoked_by = NULL, revoked_at = NULL
           WHERE id = ? AND tenant_id = ?`,
          [consentRes.insertId, encrypted, iv, authTag, modelVersion, qualityScore, actor.id, existing.id, tenantId]
        );
      } else {
        await tx.execute(
          `INSERT INTO workforce_employee_face_profile
            (tenant_id, user_id, consent_id, descriptor_encrypted, descriptor_iv, descriptor_auth_tag,
             model_version, quality_score, is_active, enrolled_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [tenantId, userId, consentRes.insertId, encrypted, iv, authTag, modelVersion, qualityScore, actor.id]
        );
      }

      await auditService.log(
        actor,
        existing ? "FACE_PROFILE_REENROLLED" : "FACE_PROFILE_ENROLLED",
        userId,
        { tenant_id: tenantId, model_version: modelVersion, policy_version: policyVersion, consent_id: consentRes.insertId },
        ipAddress,
        "INFO",
        tx
      );

      return this.getFaceProfileMetadata(tenantId, userId);
    });

    return result;
  },

  async revokeFaceProfile(tenantId, userId, reason, actor, ipAddress = null) {
    return db.transaction(async (tx) => {
      const existing = await db.get(
        "SELECT id, consent_id FROM workforce_employee_face_profile WHERE tenant_id = ? AND user_id = ? AND is_active = 1 LIMIT 1",
        [tenantId, userId],
        tx
      );
      if (!existing) {
        throw new AppError("Active face profile not found for this employee.", 404);
      }

      await tx.execute(
        `UPDATE workforce_employee_face_profile
         SET is_active = 0, revoked_by = ?, revoked_at = NOW()
         WHERE id = ? AND tenant_id = ?`,
        [actor.id, existing.id, tenantId]
      );

      if (existing.consent_id) {
        await tx.execute(
          `UPDATE workforce_biometric_consent
           SET consent_status = 'revoked', revocation_timestamp = NOW(), notes = COALESCE(?, notes)
           WHERE id = ? AND tenant_id = ?`,
          [reason || null, existing.consent_id, tenantId]
        );
      }

      await auditService.log(
        actor,
        "FACE_PROFILE_REVOKED",
        userId,
        { tenant_id: tenantId, reason: reason || "Revoked by administrator" },
        ipAddress,
        "WARNING",
        tx
      );

      return { user_id: Number(userId), revoked: true };
    });
  },

  async setEmployeeKioskPin(tenantId, userId, rawPin, actor, ipAddress = null) {
    const pin = String(rawPin || "").trim();
    if (!/^\d{4}$/.test(pin)) {
      throw new AppError("Kiosk PIN must be exactly 4 digits.", 400);
    }

    const emp = await db.get(
      `SELECT u.id, u.is_active
       FROM accounts_user u
       WHERE u.id = ? AND u.deleted_at IS NULL
       LIMIT 1`,
      [userId]
    );
    if (!emp || !emp.is_active) {
      throw new AppError("Active employee not found in this organization.", 404);
    }

    const pinHash = await bcrypt.hash(pin, 10);
    await db.run(
      `INSERT INTO workforce_employee_kiosk_pin (tenant_id, user_id, pin_hash, failed_attempts, locked_until, is_active, updated_by)
       VALUES (?, ?, ?, 0, NULL, 1, ?)
       ON DUPLICATE KEY UPDATE
         pin_hash = VALUES(pin_hash),
         failed_attempts = 0,
         locked_until = NULL,
         is_active = 1,
         updated_by = VALUES(updated_by)`,
      [tenantId, userId, pinHash, actor.id]
    );

    await auditService.log(actor, "EMPLOYEE_KIOSK_PIN_SET", userId, { tenant_id: tenantId }, ipAddress, "INFO");
    return { user_id: Number(userId), pin_configured: true };
  },

  async revokeEmployeeKioskPin(tenantId, userId, actor, ipAddress = null) {
    await db.run(
      "UPDATE workforce_employee_kiosk_pin SET is_active = 0, updated_by = ? WHERE tenant_id = ? AND user_id = ?",
      [actor.id, tenantId, userId]
    );
    await auditService.log(actor, "EMPLOYEE_KIOSK_PIN_REVOKED", userId, { tenant_id: tenantId }, ipAddress, "WARNING");
    return { user_id: Number(userId), pin_configured: false };
  },

  async matchFace(tenantId, siteId, probeDescriptor, options = {}) {
    const probe = validateDescriptor(probeDescriptor);
    const modelVersion = String(options.modelVersion || config.faceModelVersion).trim();
    if (modelVersion !== config.faceModelVersion) {
      throw new AppError("Incompatible biometric model version.", 400);
    }
    if (options.faceCount != null && Number(options.faceCount) !== 1) {
      throw new AppError("Multiple faces detected. Only one person may stand in front of the camera.", 400);
    }
    if (options.livenessVerified !== true) {
      throw new AppError("Liveness verification failed. Please blink or move slightly in front of the camera.", 400);
    }

    const workDate = options.workDate || todayYMD();
    const candidates = await db.all(
      `SELECT fp.user_id, fp.descriptor_encrypted, fp.descriptor_iv, fp.descriptor_auth_tag, fp.model_version,
              u.username, u.first_name, u.last_name
       FROM workforce_employee_face_profile fp
       JOIN accounts_user u ON u.id = fp.user_id AND u.is_active = 1 AND u.deleted_at IS NULL
       JOIN workforce_employee_site_assignment esa
         ON esa.tenant_id = fp.tenant_id
        AND esa.user_id = fp.user_id
        AND esa.site_id = ?
        AND esa.effective_from <= ?
        AND (esa.effective_to IS NULL OR esa.effective_to >= ?)
       WHERE fp.tenant_id = ?
         AND fp.is_active = 1
         AND fp.model_version = ?`,
      [siteId, workDate, workDate, tenantId, config.faceModelVersion]
    );

    if (!candidates || candidates.length === 0) {
      throw new AppError("Face not recognized. Please adjust your position or use Employee Code + PIN.", 401);
    }

    let best = null;
    let secondBestDistance = Infinity;

    for (const c of candidates) {
      let enrolled;
      try {
        enrolled = decryptDescriptor(c.descriptor_encrypted, c.descriptor_iv, c.descriptor_auth_tag);
      } catch {
        continue;
      }
      const dist = euclideanDistance(probe, enrolled);
      if (!best || dist < best.distance) {
        if (best) secondBestDistance = Math.min(secondBestDistance, best.distance);
        best = {
          user_id: Number(c.user_id),
          username: c.username,
          first_name: c.first_name,
          last_name: c.last_name,
          distance: dist,
        };
      } else if (dist < secondBestDistance) {
        secondBestDistance = dist;
      }
    }

    const maxDistance = Number(config.faceMatchMaxDistance || 0.48);
    const minMargin = Number(config.faceMatchMinMargin || 0.06);

    if (!best || best.distance > maxDistance) {
      throw new AppError("Face not recognized. Please adjust your position or use Employee Code + PIN.", 401);
    }
    if (candidates.length > 1 && secondBestDistance - best.distance < minMargin) {
      throw new AppError("Face match was ambiguous. Please adjust your position or use Employee Code + PIN.", 401);
    }

    return {
      matched: true,
      employee: {
        id: best.user_id,
        username: best.username,
        name: fullName(best),
      },
      distance: Number(best.distance.toFixed(4)),
    };
  },

  async verifyEmployeePin(tenantId, siteId, employeeCode, rawPin, workDate = todayYMD()) {
    const code = String(employeeCode || "").trim();
    const pin = String(rawPin || "").trim();
    if (!code || !/^\d{4}$/.test(pin)) {
      throw new AppError("Valid Employee Code and 4-digit PIN are required.", 400);
    }

    const emp = await db.get(
      `SELECT u.id, u.username, u.first_name, u.last_name, u.is_active,
              kp.id AS pin_id, kp.pin_hash, kp.failed_attempts, kp.locked_until, kp.is_active AS pin_active
       FROM accounts_user u
       JOIN workforce_employee_site_assignment esa
         ON esa.tenant_id = ?
        AND esa.user_id = u.id
        AND esa.site_id = ?
        AND esa.effective_from <= ?
        AND (esa.effective_to IS NULL OR esa.effective_to >= ?)
       LEFT JOIN workforce_employee_kiosk_pin kp ON kp.tenant_id = ? AND kp.user_id = u.id
       WHERE u.username = ? AND u.is_active = 1 AND u.deleted_at IS NULL
       LIMIT 1`,
      [tenantId, siteId, workDate, workDate, tenantId, code]
    );

    if (!emp || !emp.pin_id || !emp.pin_active) {
      throw new AppError("Invalid employee code or PIN.", 401);
    }

    if (emp.locked_until && new Date(emp.locked_until).getTime() > Date.now()) {
      throw new AppError("Kiosk PIN is temporarily locked due to too many failed attempts. Please try again later.", 429);
    }

    const ok = await bcrypt.compare(pin, emp.pin_hash);
    if (!ok) {
      const nextAttempts = Number(emp.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= Number(config.kioskPinMaxAttempts || 5);
      await db.run(
        `UPDATE workforce_employee_kiosk_pin
         SET failed_attempts = ?,
             locked_until = ${shouldLock ? `DATE_ADD(NOW(), INTERVAL ${Number(config.kioskPinLockoutMinutes || 15)} MINUTE)` : "NULL"}
         WHERE id = ?`,
        [nextAttempts, emp.pin_id]
      );
      throw new AppError("Invalid employee code or PIN.", 401);
    }

    await db.run(
      "UPDATE workforce_employee_kiosk_pin SET failed_attempts = 0, locked_until = NULL WHERE id = ?",
      [emp.pin_id]
    );

    return {
      id: Number(emp.id),
      username: emp.username,
      name: fullName(emp),
    };
  },

  async createPunchConfirmation(kioskDevice, employee, { authMethod, faceMatchDistance = null }) {
    const tenantId = Number(kioskDevice.tenant_id);
    const siteId = Number(kioskDevice.site_id);
    const userId = Number(employee.id);

    // Cooldown guard against immediate accidental double-scan
    const cooldownSecs = Number(config.kioskScanCooldownSeconds || 60);
    if (cooldownSecs > 0) {
      const recentAtt = await db.get(
        `SELECT punch_in_time, punch_out_time
         FROM attendance_attendance
         WHERE tenant_id = ? AND user_id = ?
         ORDER BY id DESC LIMIT 1`,
        [tenantId, userId]
      );
      const lastTs = recentAtt?.punch_out_time || recentAtt?.punch_in_time;
      if (lastTs && Date.now() - new Date(lastTs).getTime() < cooldownSecs * 1000) {
        throw new AppError("Attendance was just recorded. Please wait a moment before scanning again.", 429);
      }
    }

    const openAtt = await attendanceRepository.findOpenAttendance(userId);
    const detectedAction = openAtt ? "punch_out" : "punch_in";
    const transactionId = crypto.randomUUID();
    const ttlSeconds = Number(config.kioskConfirmationTtlSeconds || 60);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await db.run(
      `INSERT INTO workforce_kiosk_confirmation
        (transaction_id, tenant_id, kiosk_device_id, site_id, user_id, detected_action, auth_method, face_match_distance, status, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [transactionId, tenantId, kioskDevice.id, siteId, userId, detectedAction, authMethod, faceMatchDistance, expiresAt]
    );

    return {
      transaction_id: transactionId,
      detected_action: detectedAction,
      auth_method: authMethod,
      expires_at: expiresAt.toISOString(),
      server_time: new Date().toISOString(),
      employee: {
        id: userId,
        employee_code: employee.username,
        name: employee.name,
        site_id: siteId,
        site_name: kioskDevice.site_name,
      },
    };
  },

  async confirmKioskPunch(kioskDevice, transactionId, idempotencyKey = null, file = null) {
    const txId = String(transactionId || "").trim();
    if (!txId) throw new AppError("transaction_id is required.", 400);

    const claim = await db.transaction(async (tx) => {
      if (idempotencyKey) {
        const existingIdem = await db.get(
          `SELECT * FROM workforce_kiosk_confirmation
           WHERE kiosk_device_id = ? AND idempotency_key = ? LIMIT 1`,
          [kioskDevice.id, String(idempotencyKey).slice(0, 128)],
          tx
        );
        if (existingIdem && existingIdem.status === "confirmed") {
          return { alreadyConfirmed: true, row: existingIdem };
        }
      }

      const row = await db.get(
        `SELECT * FROM workforce_kiosk_confirmation
         WHERE transaction_id = ? AND kiosk_device_id = ? AND tenant_id = ?
         FOR UPDATE`,
        [txId, kioskDevice.id, kioskDevice.tenant_id],
        tx
      );
      if (!row) throw new AppError("Confirmation transaction not found.", 404);
      if (row.status === "confirmed") {
        throw new AppError("This punch confirmation has already been processed.", 409);
      }
      if (row.status !== "pending") {
        throw new AppError(`Confirmation is ${row.status}. Please scan again.`, 400);
      }
      if (new Date(row.expires_at).getTime() < Date.now()) {
        await tx.execute("UPDATE workforce_kiosk_confirmation SET status = 'expired' WHERE id = ?", [row.id]);
        throw new AppError("Confirmation expired. Please scan again.", 400);
      }

      // Revalidate active site assignment
      const assignedSite = await siteService.getEmployeeSiteId(kioskDevice.tenant_id, row.user_id, todayYMD(), tx);
      if (Number(assignedSite) !== Number(kioskDevice.site_id)) {
        await tx.execute("UPDATE workforce_kiosk_confirmation SET status = 'cancelled' WHERE id = ?", [row.id]);
        throw new AppError("Employee is no longer assigned to this plant site.", 403);
      }

      // Revalidate attendance state
      const openAtt = await attendanceRepository.findOpenAttendance(row.user_id, tx, false);
      const currentAction = openAtt ? "punch_out" : "punch_in";
      if (currentAction !== row.detected_action) {
        await tx.execute("UPDATE workforce_kiosk_confirmation SET status = 'expired' WHERE id = ?", [row.id]);
        throw new AppError("Attendance state changed before confirmation. Please scan again.", 409);
      }

      await tx.execute(
        `UPDATE workforce_kiosk_confirmation
         SET status = 'confirmed', confirmed_at = NOW(), idempotency_key = COALESCE(?, idempotency_key)
         WHERE id = ?`,
        [idempotencyKey ? String(idempotencyKey).slice(0, 128) : null, row.id]
      );

      return { alreadyConfirmed: false, row };
    });

    if (claim.alreadyConfirmed) {
      return {
        id: claim.row.attendance_id,
        action: claim.row.detected_action,
        idempotent: true,
        message: "Punch already confirmed.",
      };
    }

    const row = claim.row;
    const actor = { id: row.user_id, tenantId: kioskDevice.tenant_id, role: "employee", username: `kiosk:${kioskDevice.id}` };
    const telemetryMeta = {
      kioskContext: {
        punchSource: "kiosk",
        kioskDeviceId: kioskDevice.id,
        siteId: kioskDevice.site_id,
        faceMatchDistance: row.face_match_distance != null ? Number(row.face_match_distance) : null,
        skipGeofence: true,
      },
    };

    let attResult;
    try {
      attResult =
        row.detected_action === "punch_in"
          ? await attendanceService.punchIn(row.user_id, 0, 0, file, actor, file ? null : "kiosk_verified", null, telemetryMeta)
          : await attendanceService.punchOut(row.user_id, 0, 0, file, actor, file ? null : "kiosk_verified", null, telemetryMeta);
    } catch (err) {
      // Revert confirmation claim to pending so transient punch errors remain retryable
      await db.run(
        `UPDATE workforce_kiosk_confirmation
         SET status = 'pending', confirmed_at = NULL, idempotency_key = NULL
         WHERE id = ? AND attendance_id IS NULL`,
        [row.id]
      ).catch(() => {});
      throw err;
    }

    await db.run("UPDATE workforce_kiosk_confirmation SET attendance_id = ? WHERE id = ?", [attResult.id, row.id]);
    await db.run("UPDATE workforce_kiosk_device SET last_punch_at = NOW(), last_seen_at = NOW() WHERE id = ?", [kioskDevice.id]);
    await auditService.log(
      actor,
      `KIOSK_${row.detected_action.toUpperCase()}_CONFIRMED`,
      attResult.id,
      { kiosk_device_id: kioskDevice.id, site_id: kioskDevice.site_id, auth_method: row.auth_method, transaction_id: row.transaction_id },
      null,
      "INFO"
    );

    return {
      ...attResult,
      action: row.detected_action,
      server_time: new Date().toISOString(),
    };
  },

  async cancelKioskConfirmation(kioskDevice, transactionId) {
    const res = await db.run(
      `UPDATE workforce_kiosk_confirmation
       SET status = 'cancelled'
       WHERE transaction_id = ? AND kiosk_device_id = ? AND tenant_id = ? AND status = 'pending'`,
      [String(transactionId || ""), kioskDevice.id, kioskDevice.tenant_id]
    );
    return { cancelled: res.changes > 0 };
  },
};

export default faceRecognitionService;
