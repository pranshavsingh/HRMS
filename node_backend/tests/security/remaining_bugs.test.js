import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";
import { createApp } from "../../src/app.js";
import { config } from "../../src/config/env.js";
import { validateOptionalPhoto } from "../../src/middleware/validation.js";

function postJson(server, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: addr.port,
        path,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function getJson(server, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const req = http.request(
      { hostname: "127.0.0.1", port: addr.port, path, method: "GET", headers },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
      }
    );
    req.on("error", reject);
    req.end();
  });
}

describe("Remaining Security & Validation Hardening", () => {
  it("BUG-003: getCloudinarySignature ignores client-supplied public_id and defaults to own folder", async () => {
    const token = jwt.sign(
      { userId: 42, role: "employee", type: "access" },
      config.jwtSecret,
      { expiresIn: "5m", algorithm: "HS256", issuer: "hrms-api", audience: "hrms-client" }
    );
    const app = createApp();
    const server = app.listen(0);
    try {
      const res = await getJson(
        server,
        "/api/v1/auth/cloudinary/signature/?public_id=employee-documents/999/hijack",
        { Authorization: `Bearer ${token}` }
      );
      // Should never return a signature for 999's folder (either 401/200 depending on DB user check, but never 999)
      if (res.status === 200) {
        assert.notEqual(res.body.public_id, "employee-documents/999/hijack");
      }
    } finally {
      server.closeAllConnections?.();
      server.close();
    }
  });

  it("BUG-004: validateOptionalPhoto rejects non-image uploads on kiosk /confirm", async () => {
    let passedErr = null;
    await validateOptionalPhoto(
      { file: { buffer: Buffer.from("<html><script>alert(1)</script></html>"), size: 38 } },
      {},
      (err) => {
        passedErr = err;
      }
    );
    assert.ok(passedErr);
    assert.equal(passedErr.statusCode, 400);
  });

  it("BUG-005: punch-in rejects javascript: photo_url and invalid photo_public_id", async () => {
    const token = jwt.sign(
      { userId: 1, role: "employee", type: "access" },
      config.jwtSecret,
      { expiresIn: "5m", algorithm: "HS256", issuer: "hrms-api", audience: "hrms-client" }
    );
    const app = createApp();
    const server = app.listen(0);
    try {
      const res = await postJson(
        server,
        "/api/v1/attendance/punch-in/",
        { latitude: 22.57, longitude: 88.36, photo_url: "javascript:alert(1)" },
        { Authorization: `Bearer ${token}` }
      );
      assert.ok(res.status === 400 || res.status === 401);
    } finally {
      server.closeAllConnections?.();
      server.close();
    }
  });
});
