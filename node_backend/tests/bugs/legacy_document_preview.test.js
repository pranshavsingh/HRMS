import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../../src/app.js";
import { config } from "../../src/config/env.js";
import { closePool } from "../../src/db/index.js";
import accountsRepository from "../../src/repositories/accounts.repository.js";
import redisService from "../../src/services/redis.service.js";
import siteService from "../../src/services/site.service.js";
import auditService from "../../src/services/audit.service.js";

test("legacy documents can be previewed by their owner and downloaded on web", async (t) => {
  const mediaRoot = await fs.mkdtemp(path.join(os.tmpdir(), "hrms-documents-"));
  const originalMediaRoot = config.mediaRoot;
  config.mediaRoot = mediaRoot;
  t.after(async () => {
    config.mediaRoot = originalMediaRoot;
    await fs.rm(mediaRoot, { recursive: true });
    redisService.client?.disconnect();
    await closePool();
  });
  await fs.mkdir(path.join(mediaRoot, "documents"));
  const content = "%PDF-1.7\nlegacy document fixture\n";
  await fs.writeFile(path.join(mediaRoot, "documents", "legacy.pdf"), content);

  const document = { id: 9, user_id: 42, title: "Legacy PDF", file: "documents/legacy.pdf" };
  t.mock.method(accountsRepository, "findDocumentById", async () => document);
  t.mock.method(siteService, "ensureEmployeeVisible", async () => {});
  t.mock.method(auditService, "log", async () => {});
  t.mock.method(redisService, "get", async (key) => {
    const match = /^user:session:(\d+)$/.exec(key);
    return match ? { id: Number(match[1]), is_active: true, role: "employee" } : null;
  });

  const server = createApp().listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => server.once("listening", resolve).once("error", reject));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = (userId, platform = "mobile") => ({
    Authorization: `Bearer ${jwt.sign({ userId, type: "access" }, config.jwtSecret)}`,
    "X-Platform": platform,
  });
  const preview = (userId) => fetch(`${base}/api/auth/documents/preview/9/`, {
    method: "POST", headers: headers(userId),
  });

  assert.equal((await preview(43)).status, 403);
  const issued = await preview(42);
  assert.equal(issued.status, 200);
  const { url } = await issued.json();
  const viewed = await fetch(new URL(url, base));
  assert.equal(viewed.status, 200);
  assert.equal(viewed.headers.get("content-type"), "application/pdf");
  assert.equal(viewed.headers.get("cache-control"), "private, no-store");
  assert.equal(await viewed.text(), content);

  const downloadUrl = `${base}/api/auth/documents/download/9/`;
  assert.equal((await fetch(downloadUrl, { headers: headers(42) })).status, 403);
  const download = await fetch(downloadUrl, { headers: headers(42, "web") });
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition"), /^attachment/);
  assert.equal(await download.text(), content);
  assert.equal((await fetch(`${base}/media/documents/legacy.pdf`)).status, 403);

  document.file = "documents/missing.pdf";
  assert.equal((await preview(42)).status, 404);
});

