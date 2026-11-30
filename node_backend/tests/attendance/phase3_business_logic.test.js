import { describe, it, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";

import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";
import attendanceRepository from "../../src/repositories/attendance.repository.js";
import { attendanceService, toHours } from "../../src/services/attendance.service.js";
import notificationService from "../../src/services/notification.service.js";

describe("Phase 3: Attendance & Leave Business Logic (HRMS-003, HRMS-004, HRMS-005)", () => {
  const originals = {};

  after(async () => {
    try {
      redisService.client?.disconnect?.();
    } catch {}
    await closePool();
  });

  beforeEach(() => {
    originals.dbGet = db.get;
    originals.dbRun = db.run;
    originals.dbTx = db.transaction;
    originals.findAttendanceById = attendanceRepository.findAttendanceById;
    originals.updateAttendance = attendanceRepository.updateAttendance;
    originals.insertApproval = attendanceRepository.insertApproval;
    originals.safeNotify = notificationService.safeNotify;
  });

  afterEach(() => {
    db.get = originals.dbGet;
    db.run = originals.dbRun;
    db.transaction = originals.dbTx;
    attendanceRepository.findAttendanceById = originals.findAttendanceById;
    attendanceRepository.updateAttendance = originals.updateAttendance;
    attendanceRepository.insertApproval = originals.insertApproval;
    notificationService.safeNotify = originals.safeNotify;
  });

  it("HRMS-003: toHours uses net total_hours when available, falls back for legacy rows, and handles missing punch-out", () => {
    // 9 AM - 6 PM (9h gross) with 1h unpaid lunch -> stored total_hours = 8.0
    assert.equal(
      toHours("2026-11-30T09:00:00Z", "2026-11-30T18:00:00Z", "approved", 8.0),
      8.0
    );

    // Legacy row without stored total_hours -> falls back to timestamp diff
    assert.equal(
      toHours("2026-11-30T09:00:00Z", "2026-11-30T17:30:00Z", "approved", null),
      8.5
    );

    // Overnight shift without stored total_hours
    assert.equal(
      toHours("2026-11-30T22:00:00Z", "2026-12-01T06:00:00Z", "approved", null),
      8.0
    );

    // Missing punch-out or non-approved -> 0
    assert.equal(toHours("2026-11-30T09:00:00Z", null, "approved", 8.0), 0);
    assert.equal(toHours("2026-11-30T09:00:00Z", "2026-11-30T18:00:00Z", "pending", 8.0), 0);
  });

  it("HRMS-004: insertOrUpdateLeaveAttendance refuses to overwrite existing valid attendance punch evidence", async () => {
    let wiped = false;
    db.get = async () => ({
      id: 50,
      status: "approved",
      punch_in_time: "2026-11-30T09:00:00Z",
      punch_out_time: "2026-11-30T18:00:00Z",
    });
    db.run = async () => {
      wiped = true;
      return { changes: 1 };
    };

    await assert.rejects(
      () => attendanceRepository.insertOrUpdateLeaveAttendance(101, "2026-11-30", null, 1, 1),
      /already has an attendance punch/i
    );
    assert.equal(wiped, false);
  });

  it("HRMS-005: regularizeAttendance uses shift timezone and preserves in-geofence is_outside_location=0", async () => {
    let updatedPayload = null;
    attendanceRepository.findAttendanceById = async () => ({
      id: 77,
      tenant_id: 1,
      user_id: 101,
      date: "2026-11-30",
      work_date: "2026-11-30",
      punch_in_time: "2026-11-30T09:00:00.000Z",
      punch_out_time: null,
      punch_in_outside: 0,
      status: "approved",
      shift_version_id: 10,
    });
    db.get = async (sql) => {
      if (sql.includes("FROM attendance_attendanceapproval")) return null;
      if (sql.includes("FROM workforce_shift_version")) return { timezone: "UTC" };
      if (sql.includes("FROM accounts_employeeprofile")) return { manager_id: 2 };
      if (sql.includes("FROM accounts_user")) return { id: 2, role: "manager" };
      return null;
    };
    db.all = async () => [{ id: 2, role: "manager" }];
    db.transaction = async (fn) => fn({});
    attendanceRepository.updateAttendance = async (_id, data) => {
      updatedPayload = data;
      return { changes: 1 };
    };
    attendanceRepository.insertApproval = async () => {};
    notificationService.safeNotify = async () => {};

    await attendanceService.regularizeAttendance(101, 77, "18:00", "Forgot to punch out", 1);

    assert.ok(updatedPayload);
    // Shift timezone is UTC, so 18:00 must be 18:00:00.000Z (not 12:30Z from hardcoded +05:30!)
    assert.equal(updatedPayload.punch_out_time.toISOString(), "2026-11-30T18:00:00.000Z");
    assert.equal(updatedPayload.is_outside_location, 0);
  });
});
