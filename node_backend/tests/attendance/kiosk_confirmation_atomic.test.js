import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";
import faceRecognitionService from "../../src/services/face-recognition.service.js";
import { attendanceService } from "../../src/services/attendance.service.js";
import attendanceRepository from "../../src/repositories/attendance.repository.js";
import siteService from "../../src/services/site.service.js";
import auditService from "../../src/services/audit.service.js";

after(async () => { redisService.client?.disconnect(); await closePool(); });

test("confirmation waits for commit, replays saved IDs and rolls back failures", async () => {
  const original = {
    get: db.get, transaction: db.transaction, punchIn: attendanceService.punchIn,
    findOpen: attendanceRepository.findOpenAttendance, getSite: siteService.getEmployeeSiteId, log: auditService.log,
  };
  let row = { id: 1, transaction_id: "tx", user_id: 8, tenant_id: 1, status: "pending",
    detected_action: "punch_in", attendance_id: null, expires_at: new Date(Date.now() + 60000) };
  let tail = Promise.resolve();
  let releasePunch;
  let announcePunch;
  let writes = 0;
  const punchStarted = new Promise(resolve => announcePunch = resolve);
  try {
    db.get = async sql => sql.includes("accounts_user") ? { id: 8 } : { ...row };
    db.transaction = async work => {
      const previous = tail;
      let release;
      tail = new Promise(resolve => release = resolve);
      await previous;
      const snapshot = { ...row };
      const tx = { execute: async (sql, params) => {
        if (sql.includes("workforce_kiosk_confirmation")) {
          row = { ...row, attendance_id: params[0], status: "confirmed", confirmed_at: new Date() };
        }
        return [{ affectedRows: 1 }];
      } };
      try { return await work(tx); } catch (error) { row = snapshot; throw error; } finally { release(); }
    };
    attendanceRepository.findOpenAttendance = async () => null;
    siteService.getEmployeeSiteId = async () => 2;
    auditService.log = async (...args) => assert.ok(args[6], "Audit uses the attendance transaction");
    attendanceService.punchIn = async (...args) => args[7].kioskContext.runTransaction(async () => {
      writes++;
      announcePunch();
      await new Promise(resolve => releasePunch = resolve);
      return { id: 77, tenant_id: 1 };
    });
    const device = { id: 3, site_id: 2, tenant_id: 1 };
    const first = faceRecognitionService.confirmKioskPunch(device, "tx", "retry");
    await punchStarted;
    let secondFinished = false;
    const second = faceRecognitionService.confirmKioskPunch(device, "tx", "retry").then(value => {
      secondFinished = true;
      return value;
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(secondFinished, false);
    assert.equal(row.status, "pending");
    releasePunch();
    assert.equal((await first).id, 77);
    assert.equal((await second).id, 77);
    assert.equal(writes, 1);

    row = { ...row, status: "pending", attendance_id: null };
    attendanceService.punchIn = async (...args) => args[7].kioskContext.runTransaction(async () => { throw new Error("database failure"); });
    await assert.rejects(faceRecognitionService.confirmKioskPunch(device, "tx"), /database failure/);
    assert.equal(row.status, "pending");
    assert.equal(row.attendance_id, null);

    row.status = "confirmed";
    await assert.rejects(faceRecognitionService.confirmKioskPunch(device, "tx"), error => error.details?.code === "KIOSK_OUTCOME_UNKNOWN");
  } finally {
    db.get = original.get; db.transaction = original.transaction;
    attendanceService.punchIn = original.punchIn;
    attendanceRepository.findOpenAttendance = original.findOpen;
    siteService.getEmployeeSiteId = original.getSite; auditService.log = original.log;
  }
});
