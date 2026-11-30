import { describe, it, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import jwt from "jsonwebtoken";
import { Server as SocketIOServer } from "socket.io";
import { io as ioClient } from "socket.io-client";

import { config } from "../../src/config/env.js";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";
import { resolveTenantId, SINGLE_COMPANY_ID } from "../../src/utils/tenant.js";
import siteService from "../../src/services/site.service.js";
import companyHolidayRoutes from "../../src/routes/company-holiday.routes.js";
import timeHolidayRoutes from "../../src/routes/time-holiday.routes.js";
import siteRoutes from "../../src/routes/site.routes.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";

function makeToken(user) {
  return jwt.sign(
    {
      id: user.id,
      userId: user.id,
      username: user.username,
      role: user.role,
      type: "access",
    },
    config.jwtSecret,
    { expiresIn: "1h" }
  );
}

describe("Phase A: Single-Company RBAC, Multi-Site Isolation & Socket.IO Verification", () => {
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
  });

  afterEach(() => {
    db.get = originals.dbGet;
    db.all = originals.dbAll;
  });

  it("1. resolveTenantId requires authentication (401) and ignores X-Tenant-ID / ?tenant_id", async () => {
    await assert.rejects(() => resolveTenantId({}), /Authentication required/i);

    const id1 = await resolveTenantId({
      user: { id: 10, role: "superadmin" },
      headers: { "x-tenant-id": "99" },
      query: { tenant_id: "88" },
    });
    assert.equal(id1, SINGLE_COMPANY_ID);
  });

  it("2. All 5 RBAC roles enforced on holiday & site routes and /holidays/tenants is removed", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/v1/workforce/holidays", companyHolidayRoutes);
    app.use("/api/v1/workforce/time-holidays", timeHolidayRoutes);
    app.use("/api/v1/workforce/sites", siteRoutes);
    app.use(errorHandler);

    const users = {
      1: { id: 1, username: "sa", role: "superadmin", is_active: 1, deleted_at: null },
      2: { id: 2, username: "adm", role: "admin", is_active: 1, deleted_at: null },
      3: { id: 3, username: "hr1", role: "hr", is_active: 1, deleted_at: null },
      4: { id: 4, username: "mgr1", role: "manager", is_active: 1, deleted_at: null },
      5: { id: 5, username: "emp1", role: "employee", is_active: 1, deleted_at: null },
    };
    db.get = async (sql, params) => {
      if (sql.includes("FROM accounts_user")) return users[Number(params[0])] || null;
      return null;
    };
    db.all = async () => [];

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      // /holidays/tenants removed (falls through to /:id -> 404 Holiday not found)
      const tRes = await fetch(`${baseUrl}/api/v1/workforce/holidays/tenants`, {
        headers: { Authorization: `Bearer ${makeToken(users[1])}` },
      });
      assert.equal(tRes.status, 404);

      // Employee & Manager blocked from creating time-holidays (403)
      for (const u of [users[4], users[5]]) {
        const res = await fetch(`${baseUrl}/api/v1/workforce/time-holidays`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${makeToken(u)}` },
          body: JSON.stringify({}),
        });
        assert.equal(res.status, 403);
      }

      // HR blocked from creating sites (only admin/superadmin), allowed to list sites (200)
      const hrCreateSite = await fetch(`${baseUrl}/api/v1/workforce/sites`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${makeToken(users[3])}` },
        body: JSON.stringify({ code: "S1", name: "Site 1" }),
      });
      assert.equal(hrCreateSite.status, 403);

      const hrListSites = await fetch(`${baseUrl}/api/v1/workforce/sites`, {
        headers: { Authorization: `Bearer ${makeToken(users[3])}` },
      });
      assert.equal(hrListSites.status, 200);

      // Employee blocked from listing sites (403)
      const empListSites = await fetch(`${baseUrl}/api/v1/workforce/sites`, {
        headers: { Authorization: `Bearer ${makeToken(users[5])}` },
      });
      assert.equal(empListSites.status, 403);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("3. Multi-site isolation: Manager with Site 1 access cannot view Site 2 employee or scope Site 2", async () => {
    db.get = async (sql, params) => {
      if (sql.includes("FROM accounts_user")) return { present: 1 };
      if (sql.includes("FROM accounts_employeeprofile")) return { allowed: 1 };
      if (sql.includes("FROM workforce_site")) return { id: Number(params[1]) };
      if (sql.includes("FROM workforce_employee_site_assignment")) return { site_id: 2 };
      return null;
    };
    db.all = async (sql) => {
      if (sql.includes("FROM workforce_site_access")) return [{ site_id: 1 }];
      return [];
    };

    const managerActor = { id: 4, role: "manager" };
    await assert.rejects(
      () => siteService.getSiteScope(1, managerActor, 2),
      /do not have access to this work site/i
    );
    await assert.rejects(
      () => siteService.ensureEmployeeVisible(1, managerActor, 5, { workDate: "2026-11-30" }),
      /do not have site access/i
    );
  });

  it("4. Socket.IO authenticates JWT and emits single-company room events", async () => {
    const server = http.createServer();
    const io = new SocketIOServer(server);
    io.use(async (socket, next) => {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Missing token"));
      const decoded = jwt.verify(token, config.jwtSecret);
      const tid = await resolveTenantId({ user: decoded });
      socket.user = { ...decoded, tenant_id: tid };
      next();
    });
    io.on("connection", (socket) => {
      socket.join(`tenant:${socket.user.tenant_id}`);
      socket.join(`tenant:${socket.user.tenant_id}:user:${socket.user.id}`);
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    const client = ioClient(`http://127.0.0.1:${port}`, {
      transports: ["websocket"],
      auth: { token: makeToken({ id: 5, username: "emp1", role: "employee" }) },
    });

    try {
      await new Promise((resolve) => client.on("connect", resolve));
      const evt = new Promise((resolve) => client.on("time_holiday:updated", resolve));
      io.to("tenant:1").emit("time_holiday:updated", { ok: true });
      const data = await evt;
      assert.equal(data.ok, true);
    } finally {
      client.disconnect();
      io.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("5. authenticate rejects inactive and soft-deleted users (401)", async () => {
    const app = express();
    app.use("/api/v1/workforce/sites", siteRoutes);
    app.use(errorHandler);

    db.get = async (_sql, params) => {
      const uid = Number(params[0]);
      if (uid === 91) return { id: 91, username: "inactive", role: "employee", is_active: 0, deleted_at: null };
      if (uid === 92) return { id: 92, username: "deleted", role: "hr", is_active: 1, deleted_at: "2026-11-30T00:00:00Z" };
      return null;
    };

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const rInactive = await fetch(`${baseUrl}/api/v1/workforce/sites`, {
        headers: { Authorization: `Bearer ${makeToken({ id: 91, username: "inactive", role: "employee" })}` },
      });
      assert.equal(rInactive.status, 401);

      const rDeleted = await fetch(`${baseUrl}/api/v1/workforce/sites`, {
        headers: { Authorization: `Bearer ${makeToken({ id: 92, username: "deleted", role: "hr" })}` },
      });
      assert.equal(rDeleted.status, 401);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
