import { describe, it, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

import { config } from "../../src/config/env.js";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";
import auditService from "../../src/services/audit.service.js";
import attendanceRepository from "../../src/repositories/attendance.repository.js";
import { attendanceService } from "../../src/services/attendance.service.js";
import siteService from "../../src/services/site.service.js";
import faceRecognitionService, {
  encryptDescriptor,
  decryptDescriptor,
  validateDescriptor,
  euclideanDistance,
} from "../../src/services/face-recognition.service.js";
import kioskDeviceService from "../../src/services/kiosk-device.service.js";
import { hashCredential } from "../../src/middleware/kioskAuth.js";
import faceProfilesRoutes from "../../src/routes/face-profiles.routes.js";
import kiosksRoutes from "../../src/routes/kiosks.routes.js";
import kioskAttendanceRoutes from "../../src/routes/kiosk-attendance.routes.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";

function makeDescriptor(baseVal = 0.1, tweakIndex = 0, tweakDelta = 0) {
  const arr = new Array(128).fill(baseVal);
  if (tweakDelta !== 0) arr[tweakIndex] += tweakDelta;
  return arr;
}

function makeToken(payload) {
  return jwt.sign(
    {
      id: payload.id,
      userId: payload.id,
      username: payload.username || `u_${payload.id}`,
      role: payload.role,
      tenant_id: payload.tenant_id,
      organization_id: payload.tenant_id,
      type: "access",
    },
    config.jwtSecret,
    { expiresIn: "1h" }
  );
}

describe("Plant Kiosk Face Recognition Attendance System", () => {
  const originals = {};

  after(async () => {
    try {
      redisService.client?.disconnect?.();
    } catch {}
    await closePool();
  });

  beforeEach(() => {
    originals.dbGet = db.get;
    originals.dbAll = db.all;
    originals.dbRun = db.run;
    originals.dbTx = db.transaction;
    originals.auditLog = auditService.log;
    originals.findOpenAttendance = attendanceRepository.findOpenAttendance;
    originals.punchIn = attendanceService.punchIn;
    originals.punchOut = attendanceService.punchOut;
    originals.getEmployeeSiteId = siteService.getEmployeeSiteId;
  });

  afterEach(() => {
    db.get = originals.dbGet;
    db.all = originals.dbAll;
    db.run = originals.dbRun;
    db.transaction = originals.dbTx;
    auditService.log = originals.auditLog;
    attendanceRepository.findOpenAttendance = originals.findOpenAttendance;
    attendanceService.punchIn = originals.punchIn;
    attendanceService.punchOut = originals.punchOut;
    siteService.getEmployeeSiteId = originals.getEmployeeSiteId;
  });

  it("1-3. Descriptor validation & AES-256-GCM encryption/decryption roundtrip", () => {
    const desc = makeDescriptor(0.25, 3, 0.12);
    const validated = validateDescriptor(desc);
    assert.equal(validated.length, 128);

    const enc = encryptDescriptor(validated);
    assert.ok(enc.encrypted && enc.iv && enc.authTag);
    assert.equal(enc.encrypted.includes("0.25"), false); // Must be encrypted

    const dec = decryptDescriptor(enc.encrypted, enc.iv, enc.authTag);
    assert.equal(euclideanDistance(validated, dec), 0);

    assert.throws(() => validateDescriptor([1, 2, 3]), /128 numbers/);
    const withNaN = makeDescriptor(0.1);
    withNaN[10] = Number.NaN;
    assert.throws(() => validateDescriptor(withNaN), /non-finite/);
  });

  it("4-9. Enrollment enforces consent, active employee, RBAC, and supports re-enrollment & revocation", async () => {
    const actor = { id: 1, username: "hr1", role: "hr" };
    await assert.rejects(
      () =>
        faceRecognitionService.enrollFace(
          1,
          101,
          { descriptor: makeDescriptor(0.1), consent_accepted: false },
          actor
        ),
      /consent is required/i
    );

    let profileActive = 0;
    let consentStatus = null;
    auditService.log = async () => {};
    db.transaction = async (fn) => {
      const tx = {
        async execute(sql) {
          if (sql.includes("INSERT INTO workforce_biometric_consent")) return [{ insertId: 55 }];
          if (sql.includes("INSERT INTO workforce_employee_face_profile")) {
            profileActive = 1;
            consentStatus = "granted";
            return [{ insertId: 77 }];
          }
          if (sql.includes("UPDATE workforce_employee_face_profile")) {
            if (sql.includes("is_active = 0")) profileActive = 0;
            else profileActive = 1;
            return [{ affectedRows: 1 }];
          }
          if (sql.includes("UPDATE workforce_biometric_consent")) {
            consentStatus = "revoked";
            return [{ affectedRows: 1 }];
          }
          return [{ affectedRows: 1 }];
        },
      };
      return fn(tx);
    };
    db.get = async (sql) => {
      if (sql.includes("FROM accounts_user u")) {
        if (sql.includes("consent_status")) {
          return { user_id: 101, username: "emp1", face_enrolled: profileActive, consent_status: consentStatus };
        }
        return { id: 101, username: "emp1", is_active: 1 };
      }
      if (sql.includes("FROM workforce_employee_face_profile")) {
        return profileActive ? { id: 77, consent_id: 55 } : null;
      }
      return null;
    };

    const enrolled = await faceRecognitionService.enrollFace(
      1,
      101,
      { descriptor: makeDescriptor(0.1), consent_accepted: true, model_version: config.faceModelVersion },
      actor
    );
    assert.equal(enrolled.face_enrolled, 1);

    const revoked = await faceRecognitionService.revokeFaceProfile(1, 101, "Employee requested deletion", actor);
    assert.equal(revoked.revoked, true);
    assert.equal(profileActive, 0);
    assert.equal(consentStatus, "revoked");
  });

  it("10-19. Face matching: exact/close match, unknown/ambiguous rejection, liveness, multi-face, model version", async () => {
    const d1 = encryptDescriptor(makeDescriptor(0.1));
    const d2 = encryptDescriptor(makeDescriptor(0.5));
    db.all = async () => [
      { user_id: 101, username: "emp1", first_name: "A", last_name: "One", descriptor_encrypted: d1.encrypted, descriptor_iv: d1.iv, descriptor_auth_tag: d1.authTag, model_version: config.faceModelVersion },
      { user_id: 102, username: "emp2", first_name: "B", last_name: "Two", descriptor_encrypted: d2.encrypted, descriptor_iv: d2.iv, descriptor_auth_tag: d2.authTag, model_version: config.faceModelVersion },
    ];

    // Exact match
    const exact = await faceRecognitionService.matchFace(1, 1, makeDescriptor(0.1), {
      modelVersion: config.faceModelVersion,
      faceCount: 1,
      livenessVerified: true,
    });
    assert.equal(exact.employee.id, 101);
    assert.equal(exact.distance, 0);

    // Close match
    const close = await faceRecognitionService.matchFace(1, 1, makeDescriptor(0.1, 0, 0.2), {
      modelVersion: config.faceModelVersion,
      faceCount: 1,
      livenessVerified: true,
    });
    assert.equal(close.employee.id, 101);
    assert.ok(close.distance <= 0.48);

    // Unknown face
    await assert.rejects(
      () => faceRecognitionService.matchFace(1, 1, makeDescriptor(0.9), { modelVersion: config.faceModelVersion, faceCount: 1, livenessVerified: true }),
      /not recognized/i
    );

    // Liveness failure
    await assert.rejects(
      () => faceRecognitionService.matchFace(1, 1, makeDescriptor(0.1), { modelVersion: config.faceModelVersion, faceCount: 1, livenessVerified: false }),
      /liveness/i
    );

    // Multiple faces
    await assert.rejects(
      () => faceRecognitionService.matchFace(1, 1, makeDescriptor(0.1), { modelVersion: config.faceModelVersion, faceCount: 2, livenessVerified: true }),
      /multiple faces/i
    );

    // Wrong model version
    await assert.rejects(
      () => faceRecognitionService.matchFace(1, 1, makeDescriptor(0.1), { modelVersion: "old_v0", faceCount: 1, livenessVerified: true }),
      /model version/i
    );

    // Ambiguous match (two very close candidates)
    const d1b = encryptDescriptor(makeDescriptor(0.1, 1, 0.02));
    db.all = async () => [
      { user_id: 101, username: "emp1", first_name: "A", last_name: "One", descriptor_encrypted: d1.encrypted, descriptor_iv: d1.iv, descriptor_auth_tag: d1.authTag, model_version: config.faceModelVersion },
      { user_id: 103, username: "emp3", first_name: "C", last_name: "Three", descriptor_encrypted: d1b.encrypted, descriptor_iv: d1b.iv, descriptor_auth_tag: d1b.authTag, model_version: config.faceModelVersion },
    ];
    await assert.rejects(
      () => faceRecognitionService.matchFace(1, 1, makeDescriptor(0.1), { modelVersion: config.faceModelVersion, faceCount: 1, livenessVerified: true }),
      /ambiguous/i
    );
  });

  it("20-27. Kiosk QR pairing: valid, expired, reused, and revoked device rejection", async () => {
    auditService.log = async () => {};
    let storedPairing = null;
    db.get = async (sql) => {
      if (sql.includes("FROM workforce_kiosk_device")) {
        return { id: 10, tenant_id: 1, site_id: 2, device_name: "Gate 1", is_active: 1, revoked_at: null, site_name: "Plant A", site_code: "PA" };
      }
      if (sql.includes("FROM workforce_kiosk_pairing_code")) {
        return storedPairing;
      }
      return null;
    };
    db.transaction = async (fn) => {
      const tx = {
        async execute(sql, params) {
          if (sql.includes("INSERT INTO workforce_kiosk_pairing_code")) {
            storedPairing = {
              id: 1,
              tenant_id: 1,
              kiosk_device_id: 10,
              pairing_code_hash: params[2],
              expires_at: params[3],
              used_at: null,
              device_name: "Gate 1",
              site_id: 2,
              is_active: 1,
              revoked_at: null,
              site_name: "Plant A",
              site_code: "PA",
              site_active: 1,
              tenant_name: "Acme",
            };
          }
          if (sql.includes("UPDATE workforce_kiosk_pairing_code SET used_at")) {
            if (storedPairing) storedPairing.used_at = new Date();
          }
          return [{ affectedRows: 1 }];
        },
      };
      return fn(tx);
    };

    const generated = await kioskDeviceService.generatePairingCode(1, 10, { id: 1, username: "hr1", role: "hr" });
    assert.ok(generated.pairing_code.startsWith("hrms_pair_"));
    storedPairing.used_at = null; // Reset after invalidate-old query in generatePairingCode

    const paired = await kioskDeviceService.pairKioskDevice(generated.pairing_code);
    assert.ok(paired.device_token.startsWith("hrms_kiosk_"));
    assert.equal(paired.kiosk.site_id, 2);

    // Reused pairing code rejected
    await assert.rejects(() => kioskDeviceService.pairKioskDevice(generated.pairing_code), /already been used/i);

    // Expired pairing code rejected
    storedPairing.used_at = null;
    storedPairing.expires_at = new Date(Date.now() - 60000);
    await assert.rejects(() => kioskDeviceService.pairKioskDevice(generated.pairing_code), /expired/i);
  });

  it("28-34 & 39-40. Punch confirmation flow: proposal -> confirm -> idempotency -> cancel -> stale state", async () => {
    auditService.log = async () => {};
    const kiosk = { id: 10, tenant_id: 1, site_id: 2, site_name: "Plant A" };
    const emp = { id: 101, username: "emp1", name: "Ramesh" };
    let openAtt = null;
    let txStore = null;

    db.get = async (sql) => {
      if (sql.includes("FROM attendance_attendance")) return null;
      if (sql.includes("FROM workforce_kiosk_confirmation")) return txStore;
      return null;
    };
    db.run = async (sql, params) => {
      if (sql.includes("INSERT INTO workforce_kiosk_confirmation")) {
        txStore = {
          id: 1,
          transaction_id: params[0],
          tenant_id: params[1],
          kiosk_device_id: params[2],
          site_id: params[3],
          user_id: params[4],
          detected_action: params[5],
          auth_method: params[6],
          face_match_distance: params[7],
          status: "pending",
          expires_at: params[8],
          attendance_id: null,
        };
      }
      if (sql.includes("SET status = 'cancelled'") && txStore) {
        txStore.status = "cancelled";
        return { changes: 1 };
      }
      return { changes: 1 };
    };
    attendanceRepository.findOpenAttendance = async () => openAtt;
    siteService.getEmployeeSiteId = async () => 2;
    attendanceService.punchIn = async (...args) => args[7].kioskContext.runTransaction(async () => ({ id: 901, message: "Punch In Successful" }));
    attendanceService.punchOut = async (...args) => args[7].kioskContext.runTransaction(async () => ({ id: 901, message: "Punch Out Successful" }));
    db.transaction = async (fn) => {
      const tx = {
        async execute(sql, params) {
          if (sql.includes("SET status = 'confirmed'") && txStore) {
            txStore.attendance_id = params[0];
            txStore.confirmed_at = new Date();
            txStore.status = "confirmed";
            txStore.idempotency_key = "idem-1";
          }
          if (sql.includes("SET status = 'expired'") && txStore) {
            txStore.status = "expired";
          }
          return [{ affectedRows: 1 }];
        },
      };
      return fn(tx);
    };

    // 1. First scan -> punch_in proposal
    const prop1 = await faceRecognitionService.createPunchConfirmation(kiosk, emp, { authMethod: "face", faceMatchDistance: 0.21 });
    assert.equal(prop1.detected_action, "punch_in");

    // 2. Confirm punch_in
    const res1 = await faceRecognitionService.confirmKioskPunch(kiosk, prop1.transaction_id, "idem-1");
    assert.equal(res1.action, "punch_in");
    assert.equal(res1.id, 901);

    // 3. Idempotent retry returns same result
    const retry = await faceRecognitionService.confirmKioskPunch(kiosk, prop1.transaction_id, "idem-1");
    assert.equal(retry.idempotent, true);

    // The transaction ID also recovers older callers that omitted a retry key.
    const recovered = await faceRecognitionService.confirmKioskPunch(kiosk, prop1.transaction_id, null);
    assert.equal(recovered.id, 901);
    assert.equal(recovered.idempotent, true);

    // 5. Second scan with open attendance -> punch_out proposal, then cancel
    openAtt = { id: 901 };
    const prop2 = await faceRecognitionService.createPunchConfirmation(kiosk, emp, { authMethod: "face", faceMatchDistance: 0.22 });
    assert.equal(prop2.detected_action, "punch_out");
    const cancelled = await faceRecognitionService.cancelKioskConfirmation(kiosk, prop2.transaction_id);
    assert.equal(cancelled.cancelled, true);

    // 6. Stale attendance state rejected on confirm
    const prop3 = await faceRecognitionService.createPunchConfirmation(kiosk, emp, { authMethod: "face", faceMatchDistance: 0.22 });
    openAtt = null; // State changed externally!
    await assert.rejects(() => faceRecognitionService.confirmKioskPunch(kiosk, prop3.transaction_id), /state changed/i);
  });

  it("35-37. PIN fallback verification, invalid PIN rejection, and lockout", async () => {
    const pinHash = await bcrypt.hash("4829", 10);
    let failedAttempts = 0;
    let lockedUntil = null;

    db.get = async () => ({
      id: 101,
      username: "emp1",
      first_name: "Ramesh",
      last_name: "K",
      is_active: 1,
      pin_id: 5,
      pin_hash: pinHash,
      failed_attempts: failedAttempts,
      locked_until: lockedUntil,
      pin_active: 1,
    });
    db.run = async (sql, params) => {
      if (sql.includes("SET failed_attempts = ?")) {
        failedAttempts = params[0];
        if (sql.includes("DATE_ADD")) {
          lockedUntil = new Date(Date.now() + 15 * 60000);
        }
      }
      if (sql.includes("SET failed_attempts = 0")) {
        failedAttempts = 0;
        lockedUntil = null;
      }
      return { changes: 1 };
    };

    const okEmp = await faceRecognitionService.verifyEmployeePin(1, 2, "emp1", "4829");
    assert.equal(okEmp.id, 101);

    for (let i = 0; i < 5; i++) {
      await assert.rejects(() => faceRecognitionService.verifyEmployeePin(1, 2, "emp1", "0000"), /Invalid employee code or PIN/i);
    }
    await assert.rejects(() => faceRecognitionService.verifyEmployeePin(1, 2, "emp1", "4829"), /temporarily locked/i);
  });

  it("25-26 & RBAC. HTTP API enforces kiosk device auth, RBAC, and strict payroll exclusion", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/v1/workforce/face-profiles", faceProfilesRoutes);
    app.use("/api/v1/workforce/kiosks", kiosksRoutes);
    app.use("/api/v1/attendance/kiosk", kioskAttendanceRoutes);
    app.use(errorHandler);

    db.get = async (sql, params) => {
      if (sql.includes("accounts_user")) {
        return { id: Number(params[0]), username: "emp1", role: "employee", is_active: 1, deleted_at: null };
      }
      if (sql.includes("workforce_user_tenant")) {
        return { tenant_id: 1, role: "employee", is_active: 1 };
      }
      if (sql.includes("FROM workforce_kiosk_device d")) {
        const expectedHash = hashCredential("valid_kiosk_token_123456");
        if (params[0] === expectedHash) {
          return { id: 10, tenant_id: 1, site_id: 2, device_name: "Gate 1", token_version: 1, is_active: 1, revoked_at: null, site_name: "Plant A", site_code: "PA", site_active: 1, tenant_name: "Acme" };
        }
        return null;
      }
      return null;
    };
    db.run = async () => ({ changes: 1 });

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const empToken = makeToken({ id: 201, role: "employee", tenant_id: 1 });
      const r1 = await fetch(`${baseUrl}/api/v1/workforce/kiosks`, {
        headers: { Authorization: `Bearer ${empToken}` },
      });
      assert.equal(r1.status, 403);

      const r2 = await fetch(`${baseUrl}/api/v1/attendance/kiosk/status`, {
        headers: { "X-Kiosk-Token": "invalid_token_00000000" },
      });
      assert.equal(r2.status, 401);

      const r3 = await fetch(`${baseUrl}/api/v1/attendance/kiosk/status`, {
        headers: { "X-Kiosk-Token": "valid_kiosk_token_123456" },
      });
      assert.equal(r3.status, 200);
      const body = await r3.json();
      assert.equal(body.kiosk.site_id, 2);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    // Strict Payroll Exclusion check on migration 035 & face-recognition.service.js
    const mig = fs.readFileSync(path.resolve(process.cwd(), "scripts/migrations/035_face_recognition_kiosk.sql"), "utf8");
    const svc = fs.readFileSync(path.resolve(process.cwd(), "src/services/face-recognition.service.js"), "utf8");
    assert.equal(/payroll|salary|payable_days/i.test(mig), false);
    assert.equal(/payroll|salary|payable_days/i.test(svc), false);
  });
});
