import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";
import attendanceRepository, { isStaleOpenAttendance } from "../../src/repositories/attendance.repository.js";
import { attendanceService } from "../../src/services/attendance.service.js";
import { shiftAttendanceService } from "../../src/services/shift-attendance.service.js";
import { siteService } from "../../src/services/site.service.js";
import auditService from "../../src/services/audit.service.js";

after(async () => {
  redisService.client?.disconnect();
  await closePool();
});

test("isStaleOpenAttendance and findOpenAttendance treat >=16h sessions as stale while keeping <16h overnight shifts active", async () => {
  const originalGet = db.get;
  try {
    const nineHoursAgo = new Date(Date.now() - 9 * 60 * 60 * 1000);
    const seventeenHoursAgo = new Date(Date.now() - 17 * 60 * 60 * 1000);

    assert.equal(isStaleOpenAttendance({ punch_in_time: nineHoursAgo }), false);
    assert.equal(isStaleOpenAttendance({ punch_in_time: seventeenHoursAgo }), true);

    db.get = async () => ({ id: 101, user_id: 7, punch_in_time: nineHoursAgo, punch_out_time: null });
    assert.equal((await attendanceRepository.findOpenAttendance(7))?.id, 101);

    db.get = async () => ({ id: 102, user_id: 7, punch_in_time: seventeenHoursAgo, punch_out_time: null });
    assert.equal(await attendanceRepository.findOpenAttendance(7), null);
    assert.equal((await attendanceRepository.findOpenAttendance(7, null, false, { includeStale: true }))?.id, 102);
  } finally {
    db.get = originalGet;
  }
});

test("punchOut rejects stale (>=16h) session and flags it for regularization", async () => {
  const original = {
    get: db.get,
    transaction: db.transaction,
    findOpen: attendanceRepository.findOpenAttendance,
    update: attendanceRepository.updateAttendance,
  };
  const updates = [];
  const seventeenHoursAgo = new Date(Date.now() - 17 * 60 * 60 * 1000);

  try {
    db.transaction = async (work) => work({});
    db.get = async (sql) => (sql.includes("accounts_user") ? { id: 7 } : null);
    attendanceRepository.findOpenAttendance = async (_u, _tx, _fu, opts) =>
      opts?.includeStale
        ? { id: 201, user_id: 7, work_date: "2026-12-02", punch_in_time: seventeenHoursAgo, punch_out_time: null, punch_out_status: "approved" }
        : null;
    attendanceRepository.updateAttendance = async (id, data) => {
      updates.push({ id, data });
      return { changes: 1 };
    };

    await assert.rejects(
      attendanceService.punchOut(7, 0, 0, null, { id: 7, tenantId: 1 }, "kiosk_verified", null, {
        kioskContext: { skipGeofence: true, kioskDeviceId: 1 },
      }),
      /over 16 hours old.*regularize/i
    );

    assert.equal(updates.length, 1);
    assert.equal(updates[0].id, 201);
    assert.equal(updates[0].data.punch_out_status, "pending");
    assert.equal(updates[0].data.status, "pending");
  } finally {
    db.get = original.get;
    db.transaction = original.transaction;
    attendanceRepository.findOpenAttendance = original.findOpen;
    attendanceRepository.updateAttendance = original.update;
  }
});

test("punchIn auto-flags stale prior-day session and allows today's punch-in", async () => {
  const original = {
    get: db.get,
    transaction: db.transaction,
    findOpen: attendanceRepository.findOpenAttendance,
    update: attendanceRepository.updateAttendance,
    insert: attendanceRepository.insertAttendance,
    resolveShift: shiftAttendanceService.resolveShiftForPunchIn,
    evalIn: shiftAttendanceService.evaluatePunchInPunctuality,
    getSite: siteService.getEmployeeSiteId,
    auditLog: auditService.log,
  };
  const updates = [];
  const inserts = [];
  const seventeenHoursAgo = new Date(Date.now() - 17 * 60 * 60 * 1000);
  const staleRow = {
    id: 301,
    user_id: 7,
    work_date: "2026-12-02",
    punch_in_time: seventeenHoursAgo,
    punch_out_time: null,
    punch_out_status: "pending",
  };

  try {
    db.transaction = async (work) => work({});
    db.get = async (sql) => {
      if (sql.includes("accounts_user")) return { id: 7, is_active: 1 };
      if (sql.includes("leave_leave")) return null;
      if (sql.includes("FROM attendance_attendance")) return staleRow;
      return null;
    };
    attendanceRepository.findOpenAttendance = async (_u, _tx, _fu, opts) => (opts?.includeStale ? staleRow : null);
    attendanceRepository.updateAttendance = async (id, data) => {
      updates.push({ id, data });
      return { changes: 1 };
    };
    attendanceRepository.insertAttendance = async (data) => {
      inserts.push(data);
      return 302;
    };
    shiftAttendanceService.resolveShiftForPunchIn = async () => ({
      workDate: "2026-12-03",
      shiftVersionId: null,
      rosterEntryId: null,
      isUnscheduled: true,
      source: "unscheduled",
    });
    shiftAttendanceService.evaluatePunchInPunctuality = () => ({ punctualityStatus: "on_time", lateMinutes: 0 });
    siteService.getEmployeeSiteId = async () => 1;
    auditService.log = async () => {};

    const res = await attendanceService.punchIn(7, 0, 0, null, { id: 7, tenantId: 1 }, "kiosk_verified", null, {
      kioskContext: { skipGeofence: true, kioskDeviceId: 1, siteId: 1 },
    });

    assert.equal(res.id, 302);
    assert.equal(inserts.length, 1);
    assert.equal(inserts[0].work_date, "2026-12-03");
  } finally {
    db.get = original.get;
    db.transaction = original.transaction;
    attendanceRepository.findOpenAttendance = original.findOpen;
    attendanceRepository.updateAttendance = original.update;
    attendanceRepository.insertAttendance = original.insert;
    shiftAttendanceService.resolveShiftForPunchIn = original.resolveShift;
    shiftAttendanceService.evaluatePunchInPunctuality = original.evalIn;
    siteService.getEmployeeSiteId = original.getSite;
    auditService.log = original.auditLog;
  }
});

test("punchStatus does not set is_punch_out_pending for stale unclosed prior-day sessions", async () => {
  const original = {
    get: db.get,
    findLatest: attendanceRepository.findLatestAttendance,
    findOpen: attendanceRepository.findOpenAttendance,
  };
  const seventeenHoursAgo = new Date(Date.now() - 17 * 60 * 60 * 1000);

  try {
    db.get = async () => null;
    attendanceRepository.findLatestAttendance = async () => ({
      id: 401,
      punch_in_time: seventeenHoursAgo,
      punch_out_time: null,
      punch_out_status: "pending",
      work_date: "2026-12-02",
    });
    attendanceRepository.findOpenAttendance = async () => null;

    const status = await attendanceService.punchStatus(7);
    assert.equal(status.is_punched_in, false);
    assert.equal(status.is_punch_out_pending, undefined);
  } finally {
    db.get = original.get;
    attendanceRepository.findLatestAttendance = original.findLatest;
    attendanceRepository.findOpenAttendance = original.findOpen;
  }
});
