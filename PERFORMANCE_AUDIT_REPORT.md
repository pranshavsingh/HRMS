# Performance Audit Report — HRMS SaaS

**Scope:** Backend API latency, database queries, Redis/BullMQ worker, Web bundle & React rendering, and Mobile Punch/Analytics flows.

---

## 1. Observed Performance Characteristics

### Load Simulation Benchmark (`node_backend` `npm run test:phase2`, SQLite/local test run 2026-12-02)
* **Employee Directory (100 concurrent):** Total `11654.7ms`, p50 `11167.88ms`, p95 `11522.67ms`, p99 `11666.59ms` (0 errors).
* **Attendance History (100 concurrent):** Total `1122.1ms`, p50 `736.10ms`, p95 `978.65ms` (0 errors).
* **Leave History (50 concurrent):** p50 `3263.57ms`, p95 `3576.35ms` (0 errors).
* **Parallel Punch-In (5 employees):** `2452.59ms` (0 errors).

### Web Production Build (`hrms_saas` `vite build` 2026-12-02)
* Initial entry bundle: **`97.01 kB`** (`29.46 kB` gzipped).
* Vendor chunks: `react-vendor` (`188.93 kB`), `ui-vendor` (`143.84 kB`).
* Deferred heavy chunk: `face-api` (`1,302.56 kB` / `326.51 kB` gzipped), loaded only on face-recognition routes.

---

## 2. Performance Bottlenecks & Confirmed Issues

### Medium
* **BUG-019 (`hrms_saas/src/pages/TeamAnalytics.jsx:198-205,419`):** Changing filters when `page > 1` triggers two back-to-back `/attendance/team-analytics/` API calls (once with stale `page`, once after `setPage(1)`), and `search` fires on every keystroke without debouncing.
* **BUG-011 (`node_backend/src/services/attendance.service.js:942-976,1036-1057`):** Cursor pagination sorts/extracts missing `created_at`/`id` fields, causing fallback/broken cursor scans.

### Low
* **BUG-029 (`hrms_mobile/src/app/(tabs)/team-analytics.tsx:63-70`):** Un-debounced `searchQuery` fires an API request on every keystroke.

### Informational
* **INFO-001 (N+1 Queries):**
  * `leaveService.approvals` (`node_backend/src/services/leave.service.js:368-376,446,490`) executes per-row `workforce_user_tenant`, `getEmployeeSiteId()`, and `balanceFor()` queries inside loops.
  * `attendanceService.approvals` & `teamAttendance` (`attendance.service.js:924-929,1973-1976,2129-2145`) execute per-row `getEmployeeSiteId()` queries when `site_id` is null.
* **INFO-002 (Blocking Redis `KEYS`):** `redisService.delByPattern()` (`node_backend/src/services/redis.service.js:94-97`) uses O(N) blocking `KEYS` instead of `SCAN`; `fallbackStore` `Map` (line 161) has no size cap when Redis is offline.
* **INFO-003 (Mobile Runtime CDN):** `punch.tsx` and `kiosk.tsx` fetch Face-API JS & model weights from public CDNs (`cdn.jsdelivr.net` / `unpkg.com`) on WebView load.

---

## 3. Recent Performance Improvements Verified
* `upload.js` streams uploads to `os.tmpdir()` instead of `multer.memoryStorage()` and cleans up on response `finish`/`close`.
* `docker-compose.prod.yml` scales `backend` to `2` replicas with `MYSQL_CONNECTION_LIMIT=25` and `MYSQL_QUEUE_LIMIT=500` (`503` + `Retry-After` on overflow).
* `hrms_mobile/src/app/(tabs)/punch.tsx` reuses fresh/in-flight GPS, downscales selfies to `640px` (`0.72` JPEG), uploads directly to Cloudinary, and stops the camera/WebView loop during upload.
