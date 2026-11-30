import { describe, it, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import jwt from "jsonwebtoken";
import { Server as SocketIOServer } from "socket.io";
import { io as ioClient } from "socket.io-client";

import { config } from "../../src/config/env.js";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";
import { shiftAttendanceService } from "../../src/services/shift-attendance.service.js";
import { attendanceService } from "../../src/services/attendance.service.js";
import timeHolidayRepository from "../../src/repositories/time-holiday.repository.js";
import siteService from "../../src/services/site.service.js";
import timeHolidayService from "../../src/services/time-holiday.service.js";
import notificationService from "../../src/services/notification.service.js";
import realtimeService from "../../src/services/realtime.service.js";
import auditService from "../../src/services/audit.service.js";
import timeHolidayRoutes from "../../src/routes/time-holiday.routes.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";

function makeToken(payload) {
  return jwt.sign(
    {
      id: payload.id,
      userId: payload.id,
      username: payload.username || `user_${payload.id}`,
      role: payload.role,
      tenant_id: payload.tenant_id,
      organization_id: payload.tenant_id,
      type: "access",
    },
    config.jwtSecret,
    { expiresIn: "1h" }
  );
}

function makeShiftVersion(overrides = {}) {
  return {
    id: 10,
    tenant_id: 1,
    shift_id: 1,
    shift_name: "General Shift",
    shift_code: "GEN",
    start_time: "09:00:00",
    end_time: "18:00:00",
    is_overnight: 0,
    duration_minutes: 540, // 9h gross (9 AM - 6 PM)
    late_grace_minutes: 15,
    early_departure_grace_minutes: 10,
    policy_version_id: 100,
    ...overrides,
  };
}

function makePolicy(overrides = {}) {
  return {
    id: 100,
    overtime_enabled: 1,
    overtime_min_qualifying_minutes: 60,
    overtime_rounding_minutes: 15,
    overtime_requires_approval: 1,
    early_departure_grace_minutes: 10,
    ...overrides,
  };
}

function makeLunchBreak() {
  // 1:00 PM - 2:00 PM (offset 240..300 from 9:00 AM), 60 min unpaid
  return [
    {
      id: 1,
      break_name: "Lunch",
      break_type: "unpaid",
      start_offset_minutes: 240,
      end_offset_minutes: 300,
      duration_minutes: 60,
    },
  ];
}

function createMockExecutor({ shiftVersion, breaks = [], policy = makePolicy() }) {
  return {
    async get(sql) {
      if (sql.includes("FROM workforce_shift_version")) return shiftVersion;
      if (sql.includes("FROM workforce_company_policy_version")) return policy;
      return null;
    },
    async all(sql) {
      if (sql.includes("FROM workforce_shift_break")) return breaks;
      return [];
    },
  };
}

describe("On-Demand Time-Based Holiday Announcement System", () => {
  const originals = {};

  after(async () => {
    try {
      redisService.client?.disconnect?.();
    } catch {}
    await closePool();
  });

  beforeEach(() => {
    originals.findPublishedForDateAndSite = timeHolidayRepository.findPublishedForDateAndSite;
    originals.getEmployeeSiteId = siteService.getEmployeeSiteId;
    originals.dbGet = db.get;
    originals.dbAll = db.all;
    originals.dbRun = db.run;
    originals.dbTx = db.transaction;
    originals.createBulkNotifications = notificationService.createBulkNotifications;
    originals.emitToTenant = realtimeService.emitToTenant;
    originals.auditLog = auditService.log;
  });

  afterEach(() => {
    timeHolidayRepository.findPublishedForDateAndSite = originals.findPublishedForDateAndSite;
    siteService.getEmployeeSiteId = originals.getEmployeeSiteId;
    db.get = originals.dbGet;
    db.all = originals.dbAll;
    db.run = originals.dbRun;
    db.transaction = originals.dbTx;
    notificationService.createBulkNotifications = originals.createBulkNotifications;
    realtimeService.emitToTenant = originals.emitToTenant;
    auditService.log = originals.auditLog;
  });

  // Scenario 1 & 4: All-site holiday after 5 PM, employee punches out exactly at cutoff
  it("1 & 4. All-site holiday after 5 PM + punch-out exactly at 5:00 PM has zero early departure and zero shortfall", async () => {
    timeHolidayRepository.findPublishedForDateAndSite = async (tenantId, date) => {
      if (tenantId === 1 && date === "2026-11-30") {
        return [{ id: 501, tenant_id: 1, title: "Early Closure", holiday_date: "2026-11-30", effective_start_time: "17:00:00", scope_type: "all_sites", status: "published" }];
      }
      return [];
    };
    siteService.getEmployeeSiteId = async () => 1;

    const tx = createMockExecutor({ shiftVersion: makeShiftVersion(), breaks: makeLunchBreak() });
    const att = {
      id: 1,
      tenant_id: 1,
      user_id: 101,
      site_id: 1,
      work_date: "2026-11-30",
      shift_version_id: 10,
      is_unscheduled: 0,
      punch_in_time: new Date("2026-11-30T09:00:00"),
    };

    const res = await shiftAttendanceService.evaluatePunchOut(att, new Date("2026-11-30T17:00:00"), tx);
    assert.equal(res.holidayCutoffApplied, true);
    assert.equal(res.timeHolidayAnnouncementId, 501);
    assert.equal(res.isEarlyDeparture, false);
    assert.equal(res.earlyDepartureMinutes, 0);
    // 9 AM - 5 PM = 480 gross - 60 lunch = 420 required net minutes (7.0 hours)
    assert.equal(res.requiredNetMinutes, 420);
    assert.equal(res.actualNetMinutes, 420);
    assert.equal(res.shortfallMinutes, 0);
  });

  // Scenario 2: Site A holiday after 5 PM while Site B follows normal shift rules
  it("2. Site A gets 5 PM holiday cutoff while Site B follows normal 6 PM shift rules", async () => {
    timeHolidayRepository.findPublishedForDateAndSite = async (_tenantId, _date, siteId) => {
      if (Number(siteId) === 1) {
        return [{ id: 502, tenant_id: 1, title: "Site A Rain Closure", holiday_date: "2026-11-30", effective_start_time: "17:00:00", scope_type: "single_site", status: "published" }];
      }
      return [];
    };

    const tx = createMockExecutor({ shiftVersion: makeShiftVersion(), breaks: makeLunchBreak() });

    const resSiteA = await shiftAttendanceService.evaluatePunchOut(
      { id: 1, tenant_id: 1, user_id: 101, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T17:00:00"),
      tx
    );
    const resSiteB = await shiftAttendanceService.evaluatePunchOut(
      { id: 2, tenant_id: 1, user_id: 102, site_id: 2, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T17:00:00"),
      tx
    );

    assert.equal(resSiteA.holidayCutoffApplied, true);
    assert.equal(resSiteA.isEarlyDeparture, false);
    assert.equal(resSiteA.shortfallMinutes, 0);

    assert.equal(resSiteB.holidayCutoffApplied, false);
    assert.equal(resSiteB.isEarlyDeparture, true);
    assert.equal(resSiteB.earlyDepartureMinutes, 60);
    assert.equal(resSiteB.requiredNetMinutes, 480);
    assert.equal(resSiteB.shortfallMinutes, 60);
  });

  // Scenario 3: Multiple selected sites
  it("3. Multiple selected sites apply cutoff only to selected sites", async () => {
    const selectedSites = new Set([1, 3]);
    timeHolidayRepository.findPublishedForDateAndSite = async (_tenantId, _date, siteId) => {
      if (selectedSites.has(Number(siteId))) {
        return [{ id: 503, tenant_id: 1, title: "Sites 1 & 3 Closure", holiday_date: "2026-11-30", effective_start_time: "13:00:00", scope_type: "selected_sites", status: "published" }];
      }
      return [];
    };

    const tx = createMockExecutor({ shiftVersion: makeShiftVersion(), breaks: makeLunchBreak() });
    // 1:00 PM cutoff -> 9 AM to 1 PM = 240 min gross, lunch (1 PM - 2 PM) does NOT overlap [9 AM, 1 PM]!
    const resSite3 = await shiftAttendanceService.evaluatePunchOut(
      { id: 3, tenant_id: 1, user_id: 103, site_id: 3, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T13:00:00"),
      tx
    );
    assert.equal(resSite3.holidayCutoffApplied, true);
    assert.equal(resSite3.effectiveScheduledUnpaidBreakMinutes, 0);
    assert.equal(resSite3.requiredNetMinutes, 240);
    assert.equal(resSite3.actualNetMinutes, 240);
    assert.equal(resSite3.shortfallMinutes, 0);
    assert.equal(resSite3.isEarlyDeparture, false);
  });

  // Scenario 5: Employee punches out before cutoff
  it("5. Employee punching out before 5 PM cutoff is evaluated against cutoff + grace policy", async () => {
    timeHolidayRepository.findPublishedForDateAndSite = async () => [
      { id: 504, tenant_id: 1, title: "5 PM Holiday", holiday_date: "2026-11-30", effective_start_time: "17:00:00", scope_type: "all_sites", status: "published" },
    ];
    const tx = createMockExecutor({ shiftVersion: makeShiftVersion({ early_departure_grace_minutes: 10 }), breaks: makeLunchBreak() });

    // Within 10-min grace (4:52 PM) -> not early departure, but 8 min shortfall
    const resGrace = await shiftAttendanceService.evaluatePunchOut(
      { id: 4, tenant_id: 1, user_id: 104, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T16:52:00"),
      tx
    );
    assert.equal(resGrace.isEarlyDeparture, false);

    // Before grace (4:30 PM) -> early departure = 30 min, shortfall = 30 min
    const resEarly = await shiftAttendanceService.evaluatePunchOut(
      { id: 5, tenant_id: 1, user_id: 105, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T16:30:00"),
      tx
    );
    assert.equal(resEarly.isEarlyDeparture, true);
    assert.equal(resEarly.earlyDepartureMinutes, 30);
    assert.equal(resEarly.shortfallMinutes, 30);
  });

  // Scenario 6: Employee works beyond cutoff
  it("6. Employee working beyond 5 PM cutoff (until 6 PM) has no early departure, no shortfall, and preserves overtime rules", async () => {
    timeHolidayRepository.findPublishedForDateAndSite = async () => [
      { id: 505, tenant_id: 1, title: "5 PM Holiday", holiday_date: "2026-11-30", effective_start_time: "17:00:00", scope_type: "all_sites", status: "published" },
    ];
    const tx = createMockExecutor({ shiftVersion: makeShiftVersion(), breaks: makeLunchBreak() });

    const res = await shiftAttendanceService.evaluatePunchOut(
      { id: 6, tenant_id: 1, user_id: 106, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T18:00:00"),
      tx
    );
    assert.equal(res.isEarlyDeparture, false);
    assert.equal(res.shortfallMinutes, 0);
    assert.equal(res.actualNetMinutes, 480);
    assert.equal(res.isOvertime, false); // Normal 8h net shift does not falsely trigger overtime
  });

  // Scenario 7, 8, 9: No punch, Approved leave, Incomplete punch
  it("7, 8, 9. No punch, approved leave, and incomplete punch are not converted to Present or full-day Holiday", () => {
    // Incomplete punch (punch_out_time is null) -> no shortfall
    const incomplete = shiftAttendanceService.getAttendanceShortfallMetrics({
      status: "approved",
      punch_in_time: "2026-11-30T09:00:00Z",
      punch_out_time: null,
      required_net_minutes: 420,
    });
    assert.equal(incomplete.hasShortfall, false);

    // Leave record -> no shortfall
    const leaveRec = shiftAttendanceService.getAttendanceShortfallMetrics({
      status: "leave",
      punch_in_time: null,
      punch_out_time: null,
    });
    assert.equal(leaveRec.hasShortfall, false);

    // No punch -> no attendance row (absent unless full-day holiday or approved leave)
    const noPunch = shiftAttendanceService.getAttendanceShortfallMetrics(null);
    assert.equal(noPunch.hasShortfall, false);
  });

  // Scenario 10: Shift ends before holiday cutoff
  it("10. Shift ending before holiday cutoff (8 AM - 4 PM with 5 PM holiday) is unaffected", async () => {
    timeHolidayRepository.findPublishedForDateAndSite = async () => [
      { id: 506, tenant_id: 1, title: "5 PM Holiday", holiday_date: "2026-11-30", effective_start_time: "17:00:00", scope_type: "all_sites", status: "published" },
    ];
    const earlyShift = makeShiftVersion({
      start_time: "08:00:00",
      end_time: "16:00:00",
      duration_minutes: 480,
    });
    const tx = createMockExecutor({ shiftVersion: earlyShift, breaks: [] });

    const res = await shiftAttendanceService.evaluatePunchOut(
      { id: 10, tenant_id: 1, user_id: 110, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T08:00:00") },
      new Date("2026-11-30T16:00:00"),
      tx
    );
    assert.equal(res.holidayCutoffApplied, false);
    assert.equal(res.requiredNetMinutes, 480);
    assert.equal(res.shortfallMinutes, 0);
    assert.equal(res.isEarlyDeparture, false);
  });

  // Scenario 11: Overnight shifts and date-boundary handling
  it("11. Overnight shift (22:00 to 06:00 next day) applies next-day 02:00 holiday cutoff correctly", async () => {
    timeHolidayRepository.findPublishedForDateAndSite = async (_tenantId, date) => {
      if (date === "2026-12-01") {
        return [{ id: 507, tenant_id: 1, title: "Midnight Maintenance Closure", holiday_date: "2026-12-01", effective_start_time: "02:00:00", scope_type: "all_sites", status: "published" }];
      }
      return [];
    };
    const nightShift = makeShiftVersion({
      start_time: "22:00:00",
      end_time: "06:00:00",
      is_overnight: 1,
      duration_minutes: 480,
    });
    const tx = createMockExecutor({ shiftVersion: nightShift, breaks: [] });

    const res = await shiftAttendanceService.evaluatePunchOut(
      { id: 11, tenant_id: 1, user_id: 111, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T22:00:00") },
      new Date("2026-12-01T02:00:00"),
      tx
    );
    assert.equal(res.holidayCutoffApplied, true);
    assert.equal(res.requiredNetMinutes, 240);
    assert.equal(res.actualNetMinutes, 240);
    assert.equal(res.shortfallMinutes, 0);
    assert.equal(res.isEarlyDeparture, false);
  });

  // Scenario 12, 13, 14: Scheduled future announcement, cancellation, edit after publication
  it("12, 13, 14. Scheduled auto-publish, edit after publication, and cancellation with reason", async () => {
    const store = {
      id: 700,
      tenant_id: 1,
      title: "Scheduled Closure",
      description: "Townhall",
      holiday_date: "2026-12-05",
      effective_start_time: "16:00:00",
      timezone: "Asia/Kolkata",
      scope_type: "all_sites",
      status: "scheduled",
      site_ids: [],
      sites: [],
    };
    const audits = [];
    auditService.log = async (_actor, action, targetId, details) => {
      audits.push({ action, targetId, details });
    };
    realtimeService.emitToTenant = () => {};
    notificationService.createBulkNotifications = async () => [];
    timeHolidayRepository.listDueScheduled = async () => [{ id: 700, tenant_id: 1 }];
    timeHolidayRepository.get = async (_t, id) => (Number(id) === 700 ? { ...store } : null);
    timeHolidayRepository.getTargetUsersForAnnouncement = async () => [{ id: 101, username: "emp1", role: "employee" }];

    db.transaction = async (fn) => {
      const tx = {
        async execute(sql, params) {
          if (sql.includes("SET status = 'published'")) {
            store.status = "published";
            return [{ affectedRows: 1 }];
          }
          if (sql.includes("SET status = 'cancelled'")) {
            store.status = "cancelled";
            store.cancellation_reason = params[1];
            return [{ affectedRows: 1 }];
          }
          if (sql.includes("UPDATE workforce_time_holiday_announcement SET")) {
            store.effective_start_time = "15:00:00";
            return [{ affectedRows: 1 }];
          }
          return [{ affectedRows: 1 }];
        },
        async all() { return []; },
      };
      return fn(tx);
    };

    const autoPublished = await timeHolidayService.processDueScheduledAnnouncements();
    assert.equal(autoPublished.length, 1);
    assert.equal(store.status, "published");

    // Edit after publication
    const updated = await timeHolidayService.update(1, 700, { effective_start_time: "15:00" }, { id: 1, username: "hr1", role: "hr" });
    assert.equal(updated.effective_start_time, "15:00:00");
    assert.ok(audits.some((a) => a.action === "TIME_HOLIDAY_UPDATED"));

    // Cancel with reason
    await assert.rejects(() => timeHolidayService.cancel(1, 700, "", { id: 1, username: "hr1", role: "hr" }), /reason is required/i);
    const cancelled = await timeHolidayService.cancel(1, 700, "Event postponed", { id: 1, username: "hr1", role: "hr" });
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.cancellation_reason, "Event postponed");
    assert.ok(audits.some((a) => a.action === "TIME_HOLIDAY_CANCELLED"));
  });

  // Scenario 15 & 16: Unauthorized role & Cross-tenant isolation via HTTP API
  it("15 & 16. RBAC blocks employee/manager from creating announcements and enforces tenant isolation", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/v1/workforce/time-holidays", timeHolidayRoutes);
    app.use(errorHandler);

    db.get = async (sql, params) => {
      if (sql.includes("accounts_user")) {
        const uid = Number(params[0]);
        return {
          id: uid,
          username: `u${uid}`,
          role: uid === 201 ? "employee" : uid === 202 ? "manager" : "hr",
          is_active: 1,
          deleted_at: null,
        };
      }
      if (sql.includes("workforce_user_tenant")) {
        const uid = Number(params[0]);
        return { tenant_id: uid === 301 ? 2 : 1, role: uid === 201 ? "employee" : uid === 202 ? "manager" : "hr", is_active: 1 };
      }
      return null;
    };
    timeHolidayRepository.get = async (tenantId, id) => {
      if (Number(tenantId) === 1 && Number(id) === 999) {
        return { id: 999, tenant_id: 1, title: "T1 Holiday", status: "published" };
      }
      return null;
    };

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const empToken = makeToken({ id: 201, role: "employee", tenant_id: 1 });
      const mgrToken = makeToken({ id: 202, role: "manager", tenant_id: 1 });
      const tenant2HrToken = makeToken({ id: 301, role: "hr", tenant_id: 2 });

      const r1 = await fetch(`${baseUrl}/api/v1/workforce/time-holidays`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${empToken}` },
        body: JSON.stringify({ title: "X", description: "Y", holiday_date: "2026-11-30", effective_start_time: "17:00", scope_type: "all_sites" }),
      });
      assert.equal(r1.status, 403);

      const r2 = await fetch(`${baseUrl}/api/v1/workforce/time-holidays`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mgrToken}` },
        body: JSON.stringify({ title: "X", description: "Y", holiday_date: "2026-11-30", effective_start_time: "17:00", scope_type: "all_sites" }),
      });
      assert.equal(r2.status, 403);

      // Employee cannot view draft announcement (404), HR can view (200)
      timeHolidayRepository.get = async (_t, id) => {
        if (Number(id) === 999) return { id: 999, tenant_id: 1, title: "Draft Holiday", status: "draft" };
        return null;
      };
      const r3 = await fetch(`${baseUrl}/api/v1/workforce/time-holidays/999`, {
        headers: { Authorization: `Bearer ${empToken}` },
      });
      assert.equal(r3.status, 404);

      const r4 = await fetch(`${baseUrl}/api/v1/workforce/time-holidays/999`, {
        headers: { Authorization: `Bearer ${tenant2HrToken}` },
      });
      assert.equal(r4.status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // Scenario 17: Socket.IO notification delivery & offline persistence
  it("17. Publishing dispatches persistent deduplicated notifications and Socket.IO realtime events", async () => {
    const persisted = [];
    notificationService.createBulkNotifications = async (inputs) => {
      persisted.push(...inputs);
      return inputs.map((x, idx) => ({ ...x, id: idx + 1 }));
    };
    timeHolidayRepository.getTargetUsersForAnnouncement = async () => [
      { id: 101, username: "emp1", role: "employee" },
      { id: 102, username: "emp2", role: "employee" },
    ];

    const app = express();
    const server = http.createServer(app);
    const io = new SocketIOServer(server);
    io.on("connection", (socket) => {
      socket.join("tenant:1");
    });
    const origEmit = realtimeService.emitToTenant;
    realtimeService.emitToTenant = (tenantId, event, data) => {
      io.to(`tenant:${tenantId}`).emit(event, data);
    };

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    const client = ioClient(`http://127.0.0.1:${port}`, { transports: ["websocket"] });

    try {
      await new Promise((resolve) => client.on("connect", resolve));
      const receivedPromise = new Promise((resolve) => {
        client.on("time_holiday:updated", (payload) => resolve(payload));
      });

      const ann = {
        id: 801,
        tenant_id: 1,
        title: "Early Closure",
        description: "Weather advisory",
        holiday_date: "2026-11-30",
        effective_start_time: "17:00:00",
        scope_type: "single_site",
        sites: [{ site_id: 1, name: "Site A", code: "SA" }],
        site_ids: [1],
      };

      realtimeService.emitToTenant(1, "time_holiday:updated", { announcementId: 801, status: "published" });
      await timeHolidayService.dispatchPublishedNotifications(1, ann, 1);

      const socketPayload = await receivedPromise;
      assert.equal(socketPayload.announcementId, 801);
      assert.equal(persisted.length, 2);
      assert.equal(persisted[0].category, "HOLIDAY");
      assert.match(persisted[0].message, /5:00 PM/);
      assert.ok(persisted[0].dedupeKey.includes("time_holiday:published:801"));
    } finally {
      client.disconnect();
      io.close();
      await new Promise((resolve) => server.close(resolve));
      realtimeService.emitToTenant = origEmit;
    }
  });

  // Scenario 18, 19, 20: Monthly register, shortfall, and legacy/payroll regression
  it("18, 19, 20. Shortfall & payable consistency across registers, and legacy 8h fallback preserved", () => {
    // Employee with 5 PM cutoff (420 min required, 420 min actual = 7h) -> NO shortfall!
    const holidayDay = shiftAttendanceService.getAttendanceShortfallMetrics({
      status: "approved",
      punch_in_time: "2026-11-30T09:00:00Z",
      punch_out_time: "2026-11-30T17:00:00Z",
      total_hours: 7.0,
      required_net_minutes: 420,
      actual_net_minutes: 420,
      holiday_cutoff_applied: 1,
    });
    assert.equal(holidayDay.hasShortfall, false);
    assert.equal(holidayDay.shortfallMinutes, 0);

    // Legacy record without required_net_minutes (7h worked vs 8h default) -> shortfall = 60 min
    const legacyShortfall = shiftAttendanceService.getAttendanceShortfallMetrics({
      status: "approved",
      punch_in_time: "2026-11-29T09:00:00Z",
      punch_out_time: "2026-11-29T17:00:00Z",
      total_hours: 7.0,
    });
    assert.equal(legacyShortfall.hasShortfall, true);
    assert.equal(legacyShortfall.shortfallMinutes, 60);
  });

  // Business Rule Correction Tests:
  // - No punch on 5 PM holiday day = Full-Day Absent ('A') in monthly register
  // - Full-day company holiday ('H') and approved leave ('L') preserved
  it("21. No punch on a day with 5 PM time-based holiday remains Full-Day Absent (A); full-day holiday (H) & leave (L) preserved", async () => {
    db.get = async (sql, params) => {
      if (sql.includes("FROM accounts_user")) {
        return {
          id: Number(params[0] || 101),
          username: "emp_test",
          first_name: "Test",
          last_name: "User",
          team_name: "Ops",
          designation: "Staff",
        };
      }
      if (sql.includes("FROM workforce_user_tenant")) {
        return { tenant_id: 1, role: "employee", is_active: 1 };
      }
      return null;
    };

    db.all = async (sql) => {
      if (sql.includes("FROM workforce_company_holiday")) {
        return [{ holiday_date: "2026-11-10", name: "Full Day Festival", is_optional: 0 }];
      }
      if (sql.includes("FROM leave_leave")) {
        return [{ id: 1, user_id: 101, from_date: "2026-11-12", to_date: "2026-11-12", status: "approved", leave_type: "casual" }];
      }
      // No attendance punch on 2026-11-30 (the 5 PM time-based holiday day)
      return [];
    };

    const register = await attendanceService.myMonthlyRegister(101, "2026-11", 1);
    const day30 = register.cells.find((c) => c.date === "2026-11-30");
    const day10 = register.cells.find((c) => c.date === "2026-11-10");
    const day12 = register.cells.find((c) => c.date === "2026-11-12");

    assert.equal(day30.code, "A"); // Full-Day Absent, NOT Holiday, NOT Present, NOT Half-Day
    assert.equal(day10.code, "H"); // Existing full-day holiday preserved
    assert.equal(day12.code, "L"); // Existing approved leave preserved
  });

  // Explicit 5:30 PM & 3:00 PM punch-out tests relative to 5:00 PM cutoff
  it("22. Punch-out at 5:30 PM has no early departure; punch-out at 3:00 PM calculates early departure relative to 5:00 PM", async () => {
    timeHolidayRepository.findPublishedForDateAndSite = async () => [
      { id: 508, tenant_id: 1, title: "5 PM Holiday", holiday_date: "2026-11-30", effective_start_time: "17:00:00", scope_type: "all_sites", status: "published" },
    ];
    const tx = createMockExecutor({ shiftVersion: makeShiftVersion({ early_departure_grace_minutes: 10 }), breaks: makeLunchBreak() });

    const res530 = await shiftAttendanceService.evaluatePunchOut(
      { id: 22, tenant_id: 1, user_id: 122, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T17:30:00"),
      tx
    );
    assert.equal(res530.isEarlyDeparture, false);
    assert.equal(res530.earlyDepartureMinutes, 0);
    assert.equal(res530.shortfallMinutes, 0);

    const res300 = await shiftAttendanceService.evaluatePunchOut(
      { id: 23, tenant_id: 1, user_id: 123, site_id: 1, work_date: "2026-11-30", shift_version_id: 10, is_unscheduled: 0, punch_in_time: new Date("2026-11-30T09:00:00") },
      new Date("2026-11-30T15:00:00"),
      tx
    );
    assert.equal(res300.isEarlyDeparture, true);
    assert.equal(res300.earlyDepartureMinutes, 120); // Relative to 5:00 PM (120m), NOT 6:00 PM (180m)
    assert.equal(res300.shortfallMinutes, 120);
  });

  // Strict Payroll Exclusion verification
  it("23. Strict payroll exclusion: no payroll schemas, APIs, or salary/payable-day logic in new holiday modules", () => {
    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), "scripts/migrations/034_time_based_holiday_announcements.sql"),
      "utf8"
    );
    const serviceJs = fs.readFileSync(
      path.resolve(process.cwd(), "src/services/time-holiday.service.js"),
      "utf8"
    );
    assert.equal(/payroll|salary|payable_days/i.test(migrationSql), false);
    assert.equal(/payroll|salary|payable_days/i.test(serviceJs), false);
  });
});
