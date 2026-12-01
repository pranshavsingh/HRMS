import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { attendanceService } from "../../src/services/attendance.service.js";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const servicePath = path.resolve(__dirname, "../../src/services/attendance.service.js");

describe("IST Timezone Formatting Regression (TZ=UTC vs TZ=Asia/Kolkata)", () => {
  const origGet = db.get;
  const origAll = db.all;

  after(async () => {
    db.get = origGet;
    db.all = origAll;
    redisService.client?.disconnect?.();
    await closePool();
  });

  it("all toLocaleTimeString and toLocaleDateString calls in attendance.service.js specify timeZone", () => {
    const src = fs.readFileSync(servicePath, "utf8");
    const lines = src.split(/\r?\n/);
    const missing = [];
    lines.forEach((line, idx) => {
      if (/toLocale(Time|Date)String\s*\(/.test(line) && !line.includes("timeZone")) {
        missing.push(`${idx + 1}: ${line.trim()}`);
      }
    });
    assert.deepEqual(missing, [], `Found locale calls without timeZone: ${missing.join("; ")}`);
  });

  it("formats 2026-12-01T03:30:00.000Z as 09:00 IST in myMonthlyRegister & teamAttendance", async () => {
    const punchInUtc = "2026-12-01T03:30:00.000Z";  // 09:00:00 AM IST
    const punchOutUtc = "2026-12-01T12:30:00.000Z"; // 06:00:00 PM IST

    db.get = async (sql) => {
      const s = String(sql);
      if (s.includes("FROM accounts_user")) {
        return {
          id: 101,
          username: "ist_emp",
          first_name: "Aarav",
          last_name: "Sharma",
          department: "Operations",
          designation: "Engineer",
          role: "employee",
          tenant_id: 1,
          site_id: 1,
          site_name: "Mumbai Plant",
        };
      }
      if (s.includes("FROM workforce_tenant")) {
        return { id: 1, timezone: "Asia/Kolkata" };
      }
      if (s.includes("FROM workforce_shift")) {
        return { id: 1, name: "General", start_time: "09:00:00", end_time: "18:00:00", grace_minutes: 15, is_overnight: 0 };
      }
      return null;
    };

    db.all = async (sql) => {
      const s = String(sql);
      if (s.includes("FROM accounts_user")) {
        return [
          {
            id: 101,
            username: "ist_emp",
            first_name: "Aarav",
            last_name: "Sharma",
            email: "aarav@demo.local",
            role: "employee",
            department: "Operations",
            site_id: 1,
            site_name: "Mumbai Plant",
          },
        ];
      }
      if (s.includes("FROM attendance_attendance")) {
        return [
          {
            id: 5001,
            user_id: 101,
            date: "2026-12-01",
            work_date: "2026-12-01",
            status: "approved",
            punch_in_status: "approved",
            punch_out_status: "approved",
            punch_in_time: punchInUtc,
            punch_out_time: punchOutUtc,
            total_hours: 9.0,
            punch_in_photo: null,
            punch_out_photo: null,
          },
        ];
      }
      return [];
    };

    // 1. Personal Monthly Register (Dec 2026 & Jan 2027 boundary)
    const regDec = await attendanceService.myMonthlyRegister(101, "2026-12", 1);
    assert.equal(regDec.summary.month_label, "December 2026");
    assert.equal(regDec.cells[0].weekday, "Tue");
    assert.equal(regDec.cells[0].punch_in, "09:00");
    assert.equal(regDec.cells[0].punch_out, "18:00");

    const regJan = await attendanceService.myMonthlyRegister(101, "2027-01", 1);
    assert.equal(regJan.summary.month_label, "January 2027");
    assert.equal(regJan.cells[0].weekday, "Fri");

    // 2. Team Attendance (Grid + Selected Employee Detail)
    const team = await attendanceService.teamAttendance(
      1,
      "2026-12",
      101,
      "2026-12-01",
      "2026-12-31",
      "superadmin",
      1,
      50,
      null,
      1
    );
    assert.equal(team.summary.month_label, "December 2026");
    assert.equal(team.register_dates[0].weekday, "Tue");
    assert.equal(team.register_rows[0].cells[0].punch_in, "09:00");
    assert.equal(team.register_rows[0].cells[0].punch_out, "18:00");

    const detail = team.selected_employee_detail;
    assert.ok(detail, "selected_employee_detail should be returned");
    assert.match(detail.history[0].punch_in, /09:00:00\s*am/i);
    assert.match(detail.history[0].punch_out, /06:00:00\s*pm/i);
    assert.equal(detail.monthly_breakdown[0].month, "December 2026");
  });
});
