import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../../src/app.js";
import { upload } from "../../src/middleware/upload.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";

function request(server, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const req = http.request(
      { hostname: "127.0.0.1", port: addr.port, path, method: "GET", headers },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      }
    );
    req.on("error", reject);
    req.end();
  });
}

describe("Proxy trust, /metrics guard, and disk upload storage", () => {
  it("sets trust proxy to 1 hop by default", () => {
    const app = createApp();
    assert.equal(app.get("trust proxy"), 1);
  });

  it("blocks public /metrics in production and enforces METRICS_TOKEN", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevToken = process.env.METRICS_TOKEN;
    process.env.NODE_ENV = "production";
    process.env.METRICS_TOKEN = "super-secret-metrics-token";

    const app = createApp();
    const server = app.listen(0);
    try {
      const unauth = await request(server, "/metrics");
      assert.equal(unauth.status, 401);

      const badToken = await request(server, "/metrics", { Authorization: "Bearer wrong" });
      assert.equal(badToken.status, 401);

      const goodToken = await request(server, "/metrics", { Authorization: "Bearer super-secret-metrics-token" });
      assert.equal(goodToken.status, 200);

      delete process.env.METRICS_TOKEN;
      const publicIp = await request(server, "/metrics", { "X-Forwarded-For": "203.0.113.10" });
      assert.equal(publicIp.status, 403);
    } finally {
      server.closeAllConnections?.();
      server.close();
      process.env.NODE_ENV = prevEnv;
      if (prevToken === undefined) delete process.env.METRICS_TOKEN;
      else process.env.METRICS_TOKEN = prevToken;
    }
  });

  it("uses diskStorage instead of memoryStorage for multer uploads", () => {
    assert.equal(typeof upload.storage.getDestination, "function");
    assert.equal(typeof upload.storage.getFilename, "function");
  });

  it("maps DB pool queue exhaustion to 503 with Retry-After", () => {
    const headers = {};
    let statusCode = 0;
    let payload = null;
    const res = {
      setHeader(k, v) {
        headers[k] = v;
      },
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    };
    errorHandler(new Error("Queue limit reached."), {}, res, () => {});
    assert.equal(statusCode, 503);
    assert.equal(headers["Retry-After"], "5");
    assert.match(payload.error, /temporarily busy/i);
  });
});
