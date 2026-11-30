import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import express from "express";
import jwt from "jsonwebtoken";
import { config } from "../../src/config/env.js";
import { attendanceService } from "../../src/services/attendance.service.js";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";

describe("Personal Monthly Attendance Register Comprehensive Suite (Real Service)", () => {
  let server = null;
  let port = null;
  const testUser = { id: 101, username: "emp_raj", role: "employee", tenant_id: 1 };
  let testToken = null;
  let origDbGet = null;
  let origDbAll = null;

  before(async () => {
    origDbGet = db.get;
    origDbAll = db.all;

    db.get = async (sql) => {
      const s = String(sql);
      if (s.includes("FROM accounts_user")) {
        return {
          id: testUser.id,
          username: testUser.username,
          first_name: "Raj",
          last_name: "Kumar",
          department: "Engineering",
          designation: "Engineer",
          role: testUser.role,
          tenant_id: 1,
          site_id: 1,
          site_name: "HQ",
        };
      }
      if (s.includes("FROM workforce_tenant")) {
        return { id: 1, timezone: "Asia/Kolkata" };
      }
      if (s.includes("FROM workforce_shift_assignment") || s.includes("FROM workforce_shift")) {
        return {
          id: 1,
          name: "General Shift",
          start_time: "09:30:00",
          end_time: "18:00:00",
          grace_minutes: 15,
          is_overnight: 0,
        };
      }
      return null;
    };

    db.all = async (sql) => {
      const s = String(sql);
      if (s.includes("FROM attendance_attendance")) {
        return [
          {
            id: 1002,
            user_id: testUser.id,
            date: "2026-11-02",
            work_date: "2026-11-02",
            status: "approved",
            punch_in_time: "2026-11-02T04:00:00.000Z",
            punch_out_time: "2026-11-02T12:30:00.000Z",
            total_hours: 8.5,
            punch_in_photo: null,
            punch_out_photo: null,
          },
        ];
      }
      if (s.includes("FROM workforce_company_holiday") || s.includes("FROM attendance_holiday")) {
        return [{ id: 1, holiday_date: "2026-11-16", date: "2026-11-16", name: "Guru Nanak Jayanti", is_optional: 0, site_id: null }];
      }
      return [];
    };

    testToken = jwt.sign(
      {
        userId: testUser.id,
        id: testUser.id,
        username: testUser.username,
        role: testUser.role,
        tenant_id: testUser.tenant_id,
        organization_id: testUser.tenant_id,
        type: "access",
      },
      config.jwtSecret,
      { expiresIn: "1h" }
    );

    const app = express();
    app.use(express.json());

    const authMiddleware = (req, res, next) => {
      const auth = req.headers.authorization;
      if (!auth || !auth.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Authentication required" });
      }
      try {
        req.user = jwt.verify(auth.slice(7), config.jwtSecret);
        next();
      } catch {
        return res.status(401).json({ error: "Invalid token" });
      }
    };

    app.get("/api/v1/attendance/my-register/", authMiddleware, async (req, res, next) => {
      try {
        const result = await attendanceService.myMonthlyRegister(req.user.id, req.query.month || "2026-11");
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    port = server.address().port;
  });

  after(async () => {
    db.get = origDbGet;
    db.all = origDbAll;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    redisService.client?.disconnect?.();
    await closePool();
  });

  it("should have myMonthlyRegister method defined on attendanceService", () => {
    assert.equal(typeof attendanceService.myMonthlyRegister, "function");
  });

  it("should reject invalid month formats with AppError 400", async () => {
    await assert.rejects(
      async () => {
        await attendanceService.myMonthlyRegister(1, "invalid-month");
      },
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.ok(err.message.includes("Invalid month format"));
        return true;
      }
    );
  });

  it("should reject unauthenticated request with HTTP 401", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/attendance/my-register/`);
    assert.equal(res.status, 401);
  });

  it("should return real monthly attendance register for authenticated employee via attendanceService", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/attendance/my-register/?month=2026-11`, {
      headers: { Authorization: `Bearer ${testToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.month, "2026-11");
    assert.equal(body.summary.total_days, 30);
    assert.equal(body.summary.present_marks, 1);
    assert.equal(body.summary.holiday_marks, 1);
    assert.equal(body.cells.length, 30);
    assert.equal(body.cells[1].code, "P");
    assert.equal(body.cells[1].work_hours, 8.5);
    assert.equal(body.cells[15].code, "H");
    assert.equal(body.cells[15].holiday_name, "Guru Nanak Jayanti");
    assert.ok(Array.isArray(body.register_dates));
    assert.ok(Array.isArray(body.register_rows));
    assert.equal(body.register_rows[0].user_id, testUser.id);
  });
});
