# 15. Complete Bug Register (`HRMS-001` – `HRMS-027`)

---

### **Bug ID:** HRMS-001
**Title:** Fail-open default fallback to `tenantId = 1` in `resolveTenantId` and service signatures  
**Severity:** P0 | **Category:** Security / Multi-Tenant | **Confidence:** Confirmed  
**Affected Module:** Tenant Context & Services  
**Affected Files:** `node_backend/src/utils/tenant.js`, `accounts.service.js`, `attendance.service.js`, `leave.service.js`, `manager-team.service.js`, `notification.service.js`, `realtime.service.js`  
**Code Location:** `tenant.js:61` (`assignedTenantId` fallback `: 1`), `realtime.service.js:235`  
**Description:** If a non-superadmin user lacks a `workforce_user_tenant` row and JWT `tenant_id`/`organization_id`, `resolveTenantId()` silently assigns `tenantId = 1`. Over 40 service methods also default `tenantId = 1`.  
**Expected Behavior:** Fail closed with `403 Active tenant membership required` when tenant membership cannot be resolved.  
**Actual Behavior:** Defaults to Tenant 1.  
**Root Cause:** Legacy single-tenant default retained during multi-tenant migration.  
**Reproduction Steps:** Authenticate a user with no `workforce_user_tenant` row and no `tenant_id` claim; call `/api/v1/notifications`.  
**Evidence:** `tenant.js:61`: `(req.user.organization_id ? Number(req.user.organization_id) : 1)`.  
**Business Impact:** Potential cross-tenant exposure to Tenant 1 data for misprovisioned users.  
**Technical Impact:** Multi-tenant isolation boundary bypass.  
**Recommended Fix:** Remove `: 1` fallback in `resolveTenantId()` and throw `AppError("Active tenant membership required", 403)`; require explicit `tenantId` in services.  
**Dependencies:** All tenant-scoped controllers & services.  
**Verification Method:** Integration test with a user lacking `workforce_user_tenant` expecting `403`.

---

### **Bug ID:** HRMS-002
**Title:** Missing tenant constraints on `audit_logs`, `leave_leave.site_id` FK, and notification tables  
**Severity:** P0 | **Category:** Security / Database | **Confidence:** Confirmed  
**Affected Module:** Audit Logs, Leave, Notifications  
**Affected Files:** `node_backend/src/services/accounts.service.js`, `018_workforce_sites.sql`, `023_accounts_revoked_tokens.sql`, `026_notifications_and_push_tokens.sql`, `032_unified_web_mobile_push.sql`  
**Code Location:** `accounts.service.js:1593` (`getAuditLogs`), `018:95`, `023:9-18`, `026:12,39`, `032:17`  
**Description:** `audit_logs` has no `tenant_id` column and `getAuditLogs()` queries `WHERE 1=1`. `018:95` `fk_leave_site` references `workforce_site(id)` instead of `(tenant_id, id)`. Notification tables (`026`, `032`) lack FKs to `workforce_tenant(id)`.  
**Expected Behavior:** All tenant-scoped tables enforce composite tenant FKs and `getAuditLogs` filters by tenant.  
**Actual Behavior:** Cross-tenant `site_id` references are possible on `leave_leave`, and `getAuditLogs` returns global logs.  
**Root Cause:** Incremental schema additions without tenant FK enforcement.  
**Reproduction Steps:** Inspect `018:95` and `accounts.service.js:1593`.  
**Evidence:** `018_workforce_sites.sql:95`: `FOREIGN KEY (site_id) REFERENCES workforce_site(id)`.  
**Business Impact:** Cross-tenant audit log visibility and referential integrity gaps.  
**Technical Impact:** Weakened DB-level tenant isolation.  
**Recommended Fix:** Add `tenant_id` to `audit_logs` and filter in `getAuditLogs`; migrate `fk_leave_site` to `(tenant_id, site_id)`; add FKs on notification tables.  
**Dependencies:** `accounts.service.js`, `leave.service.js`, `notification.service.js`.  
**Verification Method:** Schema inspection + cross-tenant FK insert failure test.

---

### **Bug ID:** HRMS-003
**Title:** `toHours()` calculates gross hours instead of net `total_hours`, causing register/summary discrepancy  
**Severity:** P1 | **Category:** Business Logic / Attendance | **Confidence:** Confirmed  
**Affected Module:** Attendance Registers & Analytics  
**Affected Files:** `node_backend/src/services/attendance.service.js`  
**Code Location:** `attendance.service.js:94-100, 1614, 2009, 2109, 2172, 2198, 2419`  
**Description:** `evaluatePunchOut()` stores net working hours (gross minus unpaid breaks) in `attendance_attendance.total_hours`, but `toHours(punchIn, punchOut, status)` ignores `total_hours` and computes raw `(outDate - inDate) / 3600000`.  
**Expected Behavior:** Registers, summaries, and analytics should use `a.total_hours` when present so unpaid breaks are deducted consistently.  
**Actual Behavior:** `punchOut` returns 8.0h net, while registers/analytics display 9.0h gross.  
**Root Cause:** `toHours()` was written before break-deducted `total_hours` was added.  
**Reproduction Steps:** Punch in 09:00, punch out 18:00 on a shift with a 60m unpaid lunch; compare `punchOut` `work_hours` (8.0) vs `/my-register/` `work_hours` (9.0).  
**Evidence:** `attendance.service.js:94`: `const diff = (outDate - inDate) / (1000 * 60 * 60);`.  
**Business Impact:** Inflated working hours in registers and exported reports.  
**Technical Impact:** Inconsistency between `punchOut` and reporting endpoints.  
**Recommended Fix:** Pass the attendance row (or `a.total_hours`) to `toHours` and prefer `Number(a.total_hours)` when non-null.  
**Dependencies:** `Reports.jsx`, `MonthlyRegister.jsx`, `TeamAnalytics.jsx`.  
**Verification Method:** Unit/integration test comparing `punchOut.total_hours` and `myMonthlyRegister` `work_hours`.

---

### **Bug ID:** HRMS-004
**Title:** Leave approval overwrites existing attendance punch timestamps, photos, and GPS  
**Severity:** P1 | **Category:** Data Integrity / Leave & Attendance | **Confidence:** Confirmed  
**Affected Module:** Leave Approval  
**Affected Files:** `node_backend/src/repositories/attendance.repository.js`  
**Code Location:** `attendance.repository.js:340-355` (`insertOrUpdateLeaveAttendance`)  
**Description:** When a leave is approved, `insertOrUpdateLeaveAttendance` updates any existing `attendance_attendance` row for `(tenant_id, user_id, date)` and sets `punch_in_time=NULL, punch_out_time=NULL, punch_in_photo=NULL, punch_out_photo=NULL, punch_in_lat=NULL, punch_in_lng=NULL`.  
**Expected Behavior:** Reject leave approval or preserve/reconcile existing valid punches rather than silently destroying punch evidence.  
**Actual Behavior:** Existing punch data is wiped out.  
**Root Cause:** Unconditional `UPDATE` on `(tenant_id, user_id, date)` match.  
**Reproduction Steps:** Employee punches in on date D; manager approves leave covering date D.  
**Evidence:** `attendance.repository.js:344-348`.  
**Business Impact:** Loss of verified attendance records and audit evidence.  
**Technical Impact:** Destructive overwrite of `attendance_attendance` rows.  
**Recommended Fix:** Check if `existing.punch_in_time` is present before overwriting; either block approval or require cancellation/reconciliation.  
**Dependencies:** `leave.service.js:609`.  
**Verification Method:** Test approving leave on a date with an existing punch.

---

### **Bug ID:** HRMS-005
**Title:** `regularizeAttendance` hardcodes `+05:30` timezone, forces `is_outside_location=1`, and skips `punctuality_status` on approval  
**Severity:** P1 | **Category:** Business Logic / Attendance | **Confidence:** Confirmed  
**Affected Module:** Attendance Regularization  
**Affected Files:** `node_backend/src/services/attendance.service.js`  
**Code Location:** `attendance.service.js:2734, 2764, 1278-1290`  
**Description:** `regularizeAttendance` constructs `new Date(\`${attDateYmd}T${cleanTime}+05:30\`)`, sets `is_outside_location: 1`, and `approvalAction` does not update `punctuality_status` when re-evaluating regularized punch-outs.  
**Expected Behavior:** Use shift/tenant timezone, preserve `is_outside_location`, and update `punctuality_status`.  
**Actual Behavior:** Wrong UTC timestamps for non-IST shifts and false outside-location flags.  
**Root Cause:** Hardcoded IST offset and copied out-of-geofence flag.  
**Reproduction Steps:** Regularize an in-geofence attendance record.  
**Evidence:** `attendance.service.js:2734, 2764`.  
**Business Impact:** Incorrect punch-out times and location flags in history/reports.  
**Technical Impact:** Timezone coupling and stale `punctuality_status`.  
**Recommended Fix:** Resolve timezone from shift/tenant, preserve `att.is_outside_location`, and update `punctuality_status` in `approvalAction`.  
**Dependencies:** `attendance.service.js`.  
**Verification Method:** Regularization test with non-IST shift and early departure.

---

### **Bug ID:** HRMS-006
**Title:** Non-idempotent `DROP INDEX` in migration `033` and MariaDB-only syntax across 14 migrations  
**Severity:** P1 | **Category:** Database / Migrations | **Confidence:** Confirmed  
**Affected Module:** Database Migrations  
**Affected Files:** `node_backend/scripts/migrations/033_push_production_blockers.sql`, `014`–`035`, `scripts/run-migrations.js`  
**Code Location:** `033:20-22`, `run-migrations.js:354-416`  
**Description:** `033` executes `DROP INDEX uq_push_token` without checking `information_schema` (`run-migrations.js` does not catch MySQL error `1091`). 14 migrations use MariaDB `ADD COLUMN/INDEX IF NOT EXISTS` which fails in native MySQL 8.0 CLI.  
**Expected Behavior:** Migrations should be idempotent and MySQL 8.0 compatible.  
**Actual Behavior:** Re-running `033` fails with error `1091`; direct MySQL CLI execution fails on `IF NOT EXISTS`.  
**Root Cause:** Missing `information_schema` guard on `DROP INDEX` and MariaDB syntax in MySQL-targeted files.  
**Reproduction Steps:** Run `033` twice against MySQL 8.0.  
**Evidence:** `033_push_production_blockers.sql:20-22`.  
**Business Impact:** Failed deployments or stuck migrations.  
**Technical Impact:** Broken migration idempotency.  
**Recommended Fix:** Guard `DROP INDEX` via `information_schema.STATISTICS` prepared statement and handle `1091` in `run-migrations.js`.  
**Dependencies:** `run-migrations.js`.  
**Verification Method:** Run full migration suite twice on disposable MySQL 8.0.

---

### **Bug ID:** HRMS-007
**Title:** Public `phpmyadmin` on `0.0.0.0:8085` and entrypoint default admin seed with swallowed errors  
**Severity:** P1 | **Category:** Security / Deployment | **Confidence:** Confirmed  
**Affected Module:** Docker Production Compose & Entrypoint  
**Affected Files:** `docker-compose.prod.yml`, `node_backend/docker-entrypoint.sh`, `node_backend/scripts/init-mysql.js`  
**Code Location:** `docker-compose.prod.yml:236`, `docker-entrypoint.sh:27-29`, `init-mysql.js:58-68`  
**Description:** `phpmyadmin` binds `8085:80` publicly; `docker-entrypoint.sh` runs migrations even if `RUN_MIGRATIONS=false` (due to `|| [ "$IS_WORKER" != "true" ]`) and swallows `db:init:mysql` errors (`|| true`), while `init-mysql.js` seeds `admin` / `AdminPassword123!`.  
**Expected Behavior:** Never expose phpMyAdmin publicly; never seed default credentials in production; fail fast on init errors.  
**Actual Behavior:** Public DB UI port and insecure default seed script in production entrypoint.  
**Root Cause:** Dev-oriented defaults carried into production compose/entrypoint.  
**Reproduction Steps:** Inspect `docker-compose.prod.yml:236` and `docker-entrypoint.sh:27-29`.  
**Evidence:** `docker-compose.prod.yml:236`: `- "8085:80"`.  
**Business Impact:** High risk of unauthorized DB/admin access in production.  
**Technical Impact:** Exposed attack surface.  
**Recommended Fix:** Remove `phpmyadmin` from `docker-compose.prod.yml` (or bind `127.0.0.1`), fix entrypoint boolean logic, and disable default password seeding in production.  
**Dependencies:** Production deployment.  
**Verification Method:** `docker compose -f docker-compose.prod.yml config` audit.

---

### **Bug ID:** HRMS-008
**Title:** Non-atomic Redis cron lock release and infinite loop risk in `photo_cleanup`  
**Severity:** P1 | **Category:** Backend / Worker Reliability | **Confidence:** Confirmed  
**Affected Module:** Cron Worker  
**Affected Files:** `node_backend/src/utils/cron.js`  
**Code Location:** `cron.js:17-37, 84-129`  
**Description:** `runWithLock` deletes `lockKey` unconditionally via `DEL` (can release another worker's lock if execution exceeds `ttlSeconds`), runs unlocked if Redis is offline, and `photo_cleanup` loops `while(true)` over failing rows if DB updates fail.  
**Expected Behavior:** Atomic Lua compare-and-delete lock release and bounded retry loop in `photo_cleanup`.  
**Actual Behavior:** Potential concurrent cron execution and infinite loop on DB error.  
**Root Cause:** Simple `SET NX EX` + `DEL` without owner-check Lua script; unbounded `while(true)`.  
**Reproduction Steps:** Inspect `cron.js:17-37, 84-129`.  
**Evidence:** `cron.js:37`: `await redisService.client.del(lockKey);`.  
**Business Impact:** Duplicate cron actions or hung worker process.  
**Technical Impact:** Worker CPU/DB spin.  
**Recommended Fix:** Use unique lock token + Lua compare-and-delete, add max iteration bound in `photo_cleanup`, and specify `timezone` on schedules.  
**Dependencies:** `worker.js`, `redis.service.js`.  
**Verification Method:** Unit test `runWithLock` with expired TTL and mock DB failure in `photo_cleanup`.

---

### **Bug ID:** HRMS-009
**Title:** Rate limiter evaluates `redisService.isReady()` before Redis connects, falling back to memory store  
**Severity:** P1 | **Category:** Security / Performance | **Confidence:** Confirmed  
**Affected Module:** Rate Limiting  
**Affected Files:** `node_backend/src/middleware/rateLimiter.js`  
**Code Location:** `rateLimiter.js:14-20, 48-54`  
**Description:** `createApiLimiter()` and `createLoginLimiter()` are called synchronously in `createApp()` before Redis finishes connecting, so `redisService.isReady()` is `false` and `store` becomes `undefined` (in-memory per PM2 worker).  
**Expected Behavior:** Share rate-limit counters across all cluster instances via Redis.  
**Actual Behavior:** Each PM2 worker tracks limits independently in memory (4x effective limit).  
**Root Cause:** Synchronous `isReady()` check at middleware factory creation time.  
**Reproduction Steps:** Start `server.js` under PM2 cluster; inspect `rateLimiter.js` store initialization.  
**Evidence:** `rateLimiter.js:15`: `const store = redisService.isReady() ? new RedisStore(...) : undefined;`.  
**Business Impact:** Weakened brute-force login protection in clustered production.  
**Technical Impact:** Non-distributed rate limiting.  
**Recommended Fix:** Initialize Redis connection before `createApp()` or pass a lazy RedisStore wrapper.  
**Dependencies:** `app.js`, `redis.service.js`.  
**Verification Method:** Assert `RedisStore` is active after startup when Redis is available.

---

### **Bug ID:** HRMS-010
**Title:** Mobile `punch.tsx` loads face models from external CDNs (fails offline) and 2D WebView liveness has depth-spoofing limits  
**Severity:** P1 | **Category:** Security / Mobile | **Confidence:** Confirmed  
**Affected Module:** Mobile Attendance & Kiosk Biometrics  
**Affected Files:** `hrms_mobile/src/app/(tabs)/punch.tsx`, `hrms_mobile/src/app/kiosk.tsx`  
**Code Location:** `punch.tsx:55, 267-268, 659-664`, `kiosk.tsx:48-75`  
**Description:** Mobile WebViews load `@vladmandic/face-api` and weights from `cdn.jsdelivr.net` / `unpkg.com` at runtime; on CDN failure in `punch.tsx`, `isModelLoaded` stays `false` with no retry button. 2D WebView motion liveness cannot defeat high-res video replay attacks.  
**Expected Behavior:** Bundle model assets locally or cache offline, provide retry UI on load failure, and document 2D liveness constraints.  
**Actual Behavior:** External CDN dependency and stuck UI on error.  
**Root Cause:** Model files not bundled into mobile assets.  
**Reproduction Steps:** Disable internet and open `punch.tsx` camera.  
**Evidence:** `punch.tsx:267-268`.  
**Business Impact:** Employees cannot punch in/out when CDN is unreachable.  
**Technical Impact:** External runtime dependency & liveness boundary.  
**Recommended Fix:** Bundle `face-api.js` and weights in mobile assets (or local backend static endpoint) and add a retry button on `ERROR`.  
**Dependencies:** `punch.tsx`, `kiosk.tsx`.  
**Verification Method:** Test `punch.tsx` and `kiosk.tsx` in airplane mode / local LAN only.

---

### **Bug ID:** HRMS-011
**Title:** `AdminDashboard.jsx` calls `/attendance/manager-dashboard/` which rejects `"admin"` with `403`  
**Severity:** P2 | **Category:** Backend / Web RBAC | **Confidence:** Confirmed  
**Affected Module:** Admin Dashboard  
**Affected Files:** `hrms_saas/src/pages/dashboard/AdminDashboard.jsx`, `node_backend/src/routes/attendance.routes.js`  
**Code Location:** `AdminDashboard.jsx:80`, `attendance.routes.js:18`  
**Description:** `AdminDashboard.jsx` requests `GET /attendance/manager-dashboard/`, but `attendance.routes.js:18` authorizes only `["manager", "superadmin"]`.  
**Expected Behavior:** Either allow `"admin"` on `/manager-dashboard/` or remove the call from `AdminDashboard.jsx`.  
**Actual Behavior:** Returns HTTP `403` on every Admin dashboard load (silently caught).  
**Root Cause:** Role list mismatch between frontend and backend route.  
**Reproduction Steps:** Log in as `admin` and open Dashboard; observe `403` in Network tab.  
**Evidence:** `attendance.routes.js:18`: `authorize(["manager", "superadmin"])`.  
**Business Impact:** Missing team/manager metrics on Admin dashboard and noisy 403s.  
**Technical Impact:** Wasted failed API call.  
**Recommended Fix:** Add `"admin"` to `authorize(["manager", "admin", "superadmin"])` on `attendance.routes.js:18` (if intended) or gate the frontend call.  
**Dependencies:** `attendance.service.js:managerDashboard`.  
**Verification Method:** Load Admin dashboard as `admin` with zero 403 responses.

---

### **Bug ID:** HRMS-012
**Title:** Duplicate `session:revoked` dispatch and `useRealtime` subscription churn in Web & Mobile  
**Severity:** P2 | **Category:** Realtime | **Confidence:** Confirmed  
**Affected Module:** `RealtimeContext` (Web & Mobile)  
**Affected Files:** `hrms_saas/src/context/RealtimeContext.jsx`, `hrms_mobile/src/context/RealtimeContext.tsx`  
**Code Location:** `RealtimeContext.jsx:83-105, 175-186`, `RealtimeContext.tsx:94-116, 213-224`  
**Description:** Both `socket.onAny` and `socket.on("session:revoked")` dispatch `"session:revoked"` (triggering duplicate alerts), and `useRealtime` puts `callback` in `useEffect` deps, causing unsubscribe/resubscribe on every render when inline callbacks are passed.  
**Expected Behavior:** Single dispatch per event and stable subscription using a `callbackRef`.  
**Actual Behavior:** Duplicate `session:revoked` alerts and constant listener churn.  
**Root Cause:** Redundant listener registration and un-ref'd callback dependency.  
**Reproduction Steps:** Emit `session:revoked` to mobile client; observe two `Alert.alert` dialogs.  
**Evidence:** `RealtimeContext.tsx:94-116, 213-224`.  
**Business Impact:** Poor UX on session termination and unnecessary render overhead.  
**Technical Impact:** Listener churn across all subscribed pages.  
**Recommended Fix:** Store `callback` in a `useRef` inside `useRealtime` and remove duplicate `socket.on("session:revoked")` dispatch.  
**Dependencies:** All pages using `useRealtime`.  
**Verification Method:** Unit test `useRealtime` render stability and single `session:revoked` invocation.

---

### **Bug ID:** HRMS-013
**Title:** Mobile cold-start notification tap re-navigates on `user?.role` updates  
**Severity:** P2 | **Category:** Mobile / Notifications | **Confidence:** Confirmed  
**Affected Module:** Mobile Notifications  
**Affected Files:** `hrms_mobile/src/context/NotificationContext.tsx`  
**Code Location:** `NotificationContext.tsx:416-424`  
**Description:** `getLastNotificationResponseAsync()` runs inside `useEffect(..., [isAuthenticated, user?.role, markAsRead, router])` without tracking handled notification IDs.  
**Expected Behavior:** Handle cold-start notification response once per notification identifier.  
**Actual Behavior:** Re-triggers navigation whenever `user?.role` or dependencies update.  
**Root Cause:** Missing `handledResponseIdRef` guard.  
**Reproduction Steps:** Cold-start app from push notification; trigger `user` state refresh.  
**Evidence:** `NotificationContext.tsx:416-424`.  
**Business Impact:** Unexpected screen jumps for mobile users.  
**Technical Impact:** Stale navigation side-effect.  
**Recommended Fix:** Track handled `response.notification.request.identifier` in a `useRef`.  
**Dependencies:** `NotificationContext.tsx`.  
**Verification Method:** Manual cold-start push tap test.

---

### **Bug ID:** HRMS-014
**Title:** Missing Android `BackHandler` in `punch.tsx` camera and silent `fetchStatus()` errors in Web & Mobile  
**Severity:** P2 | **Category:** Mobile & Web / Attendance | **Confidence:** Confirmed  
**Affected Module:** Attendance Punch  
**Affected Files:** `hrms_mobile/src/app/(tabs)/punch.tsx`, `hrms_saas/src/pages/Attendance.jsx`  
**Code Location:** `punch.tsx:484-493`, `Attendance.jsx:109-118`  
**Description:** `punch.tsx` has no `BackHandler` to run `cancelPunch()` when Android Back is pressed during camera capture; both `punch.tsx` and `Attendance.jsx` swallow `/attendance/status/` errors silently, showing standby state on network error.  
**Expected Behavior:** Hardware back closes camera cleanly; status fetch errors show a retryable alert.  
**Actual Behavior:** Camera/GPS can remain active on back press; network failures look like "not punched in".  
**Root Cause:** Missing `BackHandler` and missing error state in `fetchStatus`.  
**Reproduction Steps:** Open `punch.tsx` camera on Android and press Back; or block `/attendance/status/`.  
**Evidence:** `Attendance.jsx:109-118`, `punch.tsx:484-493`.  
**Business Impact:** Confused employees attempting duplicate punch-ins during outages.  
**Technical Impact:** Leaked camera/GPS resources on Android.  
**Recommended Fix:** Add `BackHandler` in `punch.tsx` and error banner/retry in `fetchStatus()`.  
**Dependencies:** `punch.tsx`, `Attendance.jsx`.  
**Verification Method:** Test offline status fetch and Android back button during camera scan.

---

### **Bug ID:** HRMS-015
**Title:** Hardcoded `"casual"` leave type on form reset in Web `Leave.jsx` and Mobile `leave.tsx`  
**Severity:** P2 | **Category:** Web & Mobile / Leave | **Confidence:** Confirmed  
**Affected Module:** Leave Application  
**Affected Files:** `hrms_saas/src/pages/Leave.jsx`, `hrms_mobile/src/app/(tabs)/leave.tsx`  
**Code Location:** `Leave.jsx:247-254`, `leave.tsx:213-218`  
**Description:** After submitting or resetting the leave form, `leave_type` resets to `"casual"` instead of `availableLeaveTypes[0]?.leave_code`.  
**Expected Behavior:** Reset to the first active leave code from `/leave/policy/available-types/`.  
**Actual Behavior:** Mismatches select options when tenant uses custom leave codes (e.g. `"CL"`).  
**Root Cause:** Hardcoded legacy string `"casual"`.  
**Reproduction Steps:** Submit leave in a tenant without `"casual"` leave code.  
**Evidence:** `Leave.jsx:249`, `leave.tsx:214`.  
**Business Impact:** Broken second leave submission without re-selecting dropdown.  
**Technical Impact:** Invalid `leave_type` state.  
**Recommended Fix:** Use `availableLeaveTypes[0]?.leave_code || "casual"`.  
**Dependencies:** `Leave.jsx`, `leave.tsx`.  
**Verification Method:** Submit leave twice with custom financial-year leave codes.

---

### **Bug ID:** HRMS-016
**Title:** `EmployeeDocuments.jsx` re-fetches documents whenever `employees` list changes  
**Severity:** P2 | **Category:** Web / Performance | **Confidence:** Confirmed  
**Affected Module:** Employee Documents  
**Affected Files:** `hrms_saas/src/pages/EmployeeDocuments.jsx`  
**Code Location:** `EmployeeDocuments.jsx:205-224`  
**Description:** `useEffect` depends on `[selectedUser, loadDocuments, employees]`, triggering `loadDocuments(selectedUser)` on every directory pagination/search/realtime update.  
**Expected Behavior:** Only re-fetch documents when `selectedUser` changes.  
**Actual Behavior:** Redundant API calls on every `employees` state update.  
**Root Cause:** `employees` included in `useEffect` dependency array.  
**Reproduction Steps:** Select an employee in `EmployeeDocuments.jsx` and paginate/search.  
**Evidence:** `EmployeeDocuments.jsx:224`.  
**Business Impact:** Unnecessary network traffic and UI flicker.  
**Technical Impact:** Extra backend load.  
**Recommended Fix:** Remove `employees` from the effect dependency array (use a ref or derive `selectedEmployee` separately).  
**Dependencies:** `EmployeeDocuments.jsx`.  
**Verification Method:** Verify network tab shows zero document re-fetches on directory search.

---

### **Bug ID:** HRMS-017
**Title:** Missing foreign keys and `INT`/`BIGINT` type mismatch in schema migrations  
**Severity:** P2 | **Category:** Database | **Confidence:** Confirmed  
**Affected Module:** Schema Integrity  
**Affected Files:** `011`, `012`, `013`, `015`, `023`, `035`  
**Code Location:** `023:12` (`user_id INT`), `012:31` (`shift_version_id`), `011:69`, `035:125,133,147`  
**Description:** `accounts_revoked_token.user_id` is `INT` (vs `accounts_user.id` `BIGINT`) with no FK; `attendance_attendance.shift_version_id`, `kiosk_device_id`, `workforce_shift_swap_request.reviewed_by`, and `workforce_kiosk_confirmation.site_id`/`attendance_id` lack FKs.  
**Expected Behavior:** Consistent `BIGINT` types and referential FKs.  
**Actual Behavior:** Orphaned IDs are possible without DB-level enforcement.  
**Root Cause:** Omitted `CONSTRAINT FOREIGN KEY` clauses in incremental migrations.  
**Reproduction Steps:** Inspect `023:12` and `012:31`.  
**Evidence:** `023_accounts_revoked_tokens.sql:12`: `user_id INT NULL`.  
**Business Impact:** Potential orphaned references over time.  
**Technical Impact:** Weakened referential integrity.  
**Recommended Fix:** Add a cleanup/hardening migration aligning `BIGINT` and adding missing FKs.  
**Dependencies:** Database schema.  
**Verification Method:** Run migration on disposable MySQL 8.0 and inspect `information_schema.TABLE_CONSTRAINTS`.

---

### **Bug ID:** HRMS-018
**Title:** Nginx drops security headers on `/models/`, `/sw.js`, and static assets; competing CI deploy workflows  
**Severity:** P2 | **Category:** Deployment / Security | **Confidence:** Confirmed  
**Affected Module:** Web Nginx & GitHub Actions  
**Affected Files:** `hrms_saas/nginx.conf`, `.github/workflows/production-cicd.yml`, `.github/workflows/security.yml`  
**Code Location:** `nginx.conf:25-47`, `production-cicd.yml:4-6,205-250`, `security.yml:4-6,511-557`  
**Description:** Nginx `add_header` in `location` blocks overrides server-level `X-Frame-Options`, `X-Content-Type-Options`, and `Referrer-Policy`. Both CI workflows deploy to production on `main` push and `security.yml` uses `StrictHostKeyChecking=no`.  
**Expected Behavior:** Preserve security headers in all `location` blocks; single canonical deploy workflow.  
**Actual Behavior:** Static/model routes lack security headers; two workflows race on `main` push.  
**Root Cause:** Nginx `add_header` inheritance behavior and duplicated CI workflow files.  
**Reproduction Steps:** Inspect `nginx.conf:32, 38, 45`.  
**Evidence:** `nginx.conf:32`: `location /models/ { add_header Cache-Control ... }` without parent headers.  
**Business Impact:** Missing security headers and potential concurrent deployment races.  
**Technical Impact:** Security header gap & CI race condition.  
**Recommended Fix:** Include security headers via an included snippet in all `location` blocks and consolidate CI deployment into one workflow.  
**Dependencies:** `hrms_saas` deployment & `.github/workflows/`.  
**Verification Method:** `curl -I` against `/models/face-api/tiny_face_detector_model-weights_manifest.json`.

---

### **Bug ID:** HRMS-019
**Title:** Test suite gaps: mocked `my_monthly_register`, 5 static-only bug tests, `process.exit(0)` masking leaks, and CI omissions  
**Severity:** P2 | **Category:** QA / Testing | **Confidence:** Confirmed  
**Affected Module:** `node_backend/tests/` & CI  
**Affected Files:** `tests/attendance/my_monthly_register.test.js`, `tests/bugs/*.test.js`, `.github/workflows/production-cicd.yml`, `.github/workflows/security.yml`  
**Code Location:** `my_monthly_register.test.js:30-100`, `attendance_approval_bugs.test.js:14,37`  
**Description:** `my_monthly_register.test.js` tests a local mock Express route instead of `attendanceService.myMonthlyRegister`; 5 `bugs/*.test.js` files only run `fs.readFileSync` substring checks; 11 `bugs/*.test.js` files force `process.exit(0)`; CI skips 24+ test suites.  
**Expected Behavior:** Tests invoke real services/DB, clean up handles without `process.exit(0)`, and run in CI.  
**Actual Behavior:** False-confidence passes and unexecuted suites in CI.  
**Root Cause:** Rapid regression test additions without unified CI runner.  
**Reproduction Steps:** Read `my_monthly_register.test.js:30-100`.  
**Evidence:** `my_monthly_register.test.js` never calls `attendanceService.myMonthlyRegister`.  
**Business Impact:** Regressions in untested/mocked paths can reach production.  
**Technical Impact:** Low effective test signal.  
**Recommended Fix:** Replace mocked routes with real service calls, remove `process.exit(0)`, fix relative paths, and wire all suites into CI.  
**Dependencies:** `node_backend/tests/`, CI workflows.  
**Verification Method:** Run full `node --test` suite against disposable MySQL 8.0 in CI.

---

### **Bug ID:** HRMS-020
**Title:** Missing fallback in `MonthlyRegister.jsx` day detail modal for unknown status codes  
**Severity:** P3 | **Category:** Web UI | **Confidence:** Confirmed  
**Affected Module:** Monthly Register  
**Affected Files:** `hrms_saas/src/pages/MonthlyRegister.jsx`  
**Code Location:** `MonthlyRegister.jsx:402-403`  
**Description:** `CODE_CONFIG[selectedCell.code]?.bg` and `?.label` have no `|| CODE_CONFIG["--"]` fallback (unlike line 309).  
**Expected Behavior:** Fall back to `CODE_CONFIG["--"]`.  
**Actual Behavior:** Renders `undefined` className/label if an unexpected code is present.  
**Root Cause:** Omitted fallback expression.  
**Reproduction Steps:** Open day modal for an unrecognized code.  
**Evidence:** `MonthlyRegister.jsx:402-403`.  
**Business Impact:** Minor visual glitch.  
**Technical Impact:** Undefined CSS class string.  
**Recommended Fix:** Use `(CODE_CONFIG[selectedCell.code] || CODE_CONFIG["--"]).bg` and `.label`.  
**Dependencies:** `MonthlyRegister.jsx`.  
**Verification Method:** Unit/visual check.

---

### **Bug ID:** HRMS-021
**Title:** `Attendance.jsx` clears `type` before `setCameraState("error")`  
**Severity:** P3 | **Category:** Web UI | **Confidence:** Confirmed  
**Affected Module:** Web Attendance  
**Affected Files:** `hrms_saas/src/pages/Attendance.jsx`  
**Code Location:** `Attendance.jsx:515-539`  
**Description:** `openCamera` `catch` calls `stopCamera()`, which resets `type` to `null` before `setCameraState("error")`.  
**Expected Behavior:** Preserve `type` (`"in"`/`"out"`) or display clear retry context.  
**Actual Behavior:** Loses which punch action failed.  
**Root Cause:** `stopCamera()` resets both stream and `type`.  
**Reproduction Steps:** Deny webcam permission when clicking Punch In.  
**Evidence:** `Attendance.jsx:515-539`.  
**Business Impact:** Minor UX ambiguity on camera error.  
**Technical Impact:** State reset ordering.  
**Recommended Fix:** Set `type` after `stopCamera()` or split stream cleanup from `setType(null)`.  
**Dependencies:** `Attendance.jsx`.  
**Verification Method:** Manual webcam permission-denial test.

---

### **Bug ID:** HRMS-022
**Title:** Mobile `shifts.tsx` subscribes to unemitted `"roster:published"` Socket.IO event  
**Severity:** P3 | **Category:** Realtime | **Confidence:** Confirmed  
**Affected Module:** Mobile Shifts  
**Affected Files:** `hrms_mobile/src/app/(tabs)/shifts.tsx`  
**Code Location:** `shifts.tsx:40`  
**Description:** Subscribes to `"roster:published"`, while `roster.service.js:665` only emits `"schedule_update"`.  
**Expected Behavior:** Subscribe only to emitted events (or emit `roster:published` from backend).  
**Actual Behavior:** Dead listener (line 39 `"schedule_update"` still triggers refresh).  
**Root Cause:** Event constant `REALTIME_EVENTS.ROSTER_PUBLISHED` defined but never emitted.  
**Reproduction Steps:** Publish a roster and trace emitted events in `roster.service.js:665`.  
**Evidence:** `shifts.tsx:40` vs `roster.service.js:665`.  
**Business Impact:** None currently (masked by `schedule_update`), minor dead code.  
**Technical Impact:** Event catalog drift.  
**Recommended Fix:** Emit `REALTIME_EVENTS.ROSTER_PUBLISHED` in `roster.service.js` or remove dead listener.  
**Dependencies:** `roster.service.js`, `shifts.tsx`.  
**Verification Method:** Grep/socket test.

---

### **Bug ID:** HRMS-023
**Title:** `eas.json` `development` profile hardcodes `http://10.0.2.2:8000/api`  
**Severity:** P3 | **Category:** Mobile / Deployment | **Confidence:** Confirmed  
**Affected Module:** Mobile EAS Config  
**Affected Files:** `hrms_mobile/eas.json`  
**Code Location:** `eas.json:10`  
**Description:** Hardcodes Android-emulator-only `10.0.2.2`, which fails on physical Android/iOS dev-client builds.  
**Expected Behavior:** Omit hardcoded URL or document LAN override per device.  
**Actual Behavior:** Physical dev builds fail network calls unless overridden.  
**Root Cause:** Emulator convenience setting in shared `eas.json`.  
**Reproduction Steps:** Build EAS `development` APK and run on physical phone.  
**Evidence:** `eas.json:10`.  
**Business Impact:** Developer friction on physical devices.  
**Technical Impact:** Broken dev-client networking on real devices.  
**Recommended Fix:** Remove hardcoded `10.0.2.2` or use `getDevApiUrl()` fallback when unset.  
**Dependencies:** `api.ts`.  
**Verification Method:** EAS dev build on physical Android device.

---

### **Bug ID:** HRMS-024
**Title:** Missing rollback SQL across all 35 migrations and schema drift with `schema.mysql.sql`  
**Severity:** P4 | **Category:** Database / Maintainability | **Confidence:** Confirmed  
**Affected Module:** Migrations  
**Affected Files:** `node_backend/scripts/migrations/001`–`035`, `scripts/schema.mysql.sql`  
**Code Location:** All migration files  
**Description:** 0 of 35 migrations have `-- ROLLBACK` / `-- DOWN` scripts; `schema.mysql.sql` embeds `001`–`005` only.  
**Expected Behavior:** Documented rollback SQL and unified schema baseline.  
**Actual Behavior:** Manual rollback required for any failed release.  
**Root Cause:** Forward-only migration authoring.  
**Reproduction Steps:** Search `scripts/migrations/*.sql` for `ROLLBACK`.  
**Evidence:** 0 matches.  
**Business Impact:** Slower incident recovery.  
**Technical Impact:** Operational debt.  
**Recommended Fix:** Add rollback sections for new migrations and regenerate `schema.mysql.sql` periodically.  
**Dependencies:** `run-migrations.js`.  
**Verification Method:** Migration review checklist.

---

### **Bug ID:** HRMS-025
**Title:** No backend payroll module exists; `Reports.jsx` labels attendance register exports as payroll reports  
**Severity:** P4 | **Category:** Business Logic / Documentation | **Confidence:** Confirmed  
**Affected Module:** Reports / Payroll Boundary  
**Affected Files:** `hrms_saas/src/pages/Reports.jsx`  
**Code Location:** `Reports.jsx:189`  
**Description:** No payroll tables, APIs, or salary engines exist in `node_backend`; `Reports.jsx` provides CSV/register exports labeled "payroll reports".  
**Expected Behavior:** Clear separation of attendance register export vs. future payroll module.  
**Actual Behavior:** Informational naming only.  
**Root Cause:** Payroll module not yet built in this codebase.  
**Reproduction Steps:** Search `node_backend/src` for `payroll`.  
**Evidence:** 0 payroll services/routes.  
**Business Impact:** None (informational).  
**Technical Impact:** Clarification for future payroll integration.  
**Recommended Fix:** Fix `HRMS-003` (`toHours()`) so exported `work_hours` match net hours.  
**Dependencies:** `attendance.service.js`, `Reports.jsx`.  
**Verification Method:** Export CSV and verify net hours.

---

### **Bug ID:** HRMS-026
**Title:** 71 ESLint warnings in `hrms_mobile` (including 2 `react-hooks/exhaustive-deps` warnings)  
**Severity:** P4 | **Category:** Mobile / Code Quality | **Confidence:** Confirmed  
**Affected Module:** Mobile Screens & Hooks  
**Affected Files:** `hrms_mobile/src/app/(tabs)/history.tsx`, `hrms_mobile/src/hooks/useReverseGeocode.ts`, and 11 other files  
**Code Location:** `history.tsx:210`, `useReverseGeocode.ts:35`  
**Description:** `expo lint` reports 0 errors and 71 warnings (unused imports + 2 hook dependency warnings).  
**Expected Behavior:** Zero lint warnings, especially `exhaustive-deps`.  
**Actual Behavior:** 71 warnings.  
**Root Cause:** Unused imports left after refactors.  
**Reproduction Steps:** Run `cd hrms_mobile && npm run lint`.  
**Evidence:** `expo lint` output: `71 problems (0 errors, 71 warnings)`.  
**Business Impact:** Minor maintenance noise.  
**Technical Impact:** Potential stale hook closures in `history.tsx` / `useReverseGeocode.ts`.  
**Recommended Fix:** Clean unused imports and stabilize hook dependencies.  
**Dependencies:** Mobile UI files.  
**Verification Method:** `npm run lint` returning 0 warnings.

---

### **Bug ID:** HRMS-027
**Title:** Dockerfiles use `npm install` instead of `npm ci`; worker healthcheck is a no-op; `cron.schedule` omits `timezone`  
**Severity:** P4 | **Category:** Deployment | **Confidence:** Confirmed  
**Affected Module:** Docker & Cron  
**Affected Files:** `node_backend/Dockerfile`, `hrms_saas/Dockerfile`, `docker-compose.prod.yml`, `node_backend/src/utils/cron.js`  
**Code Location:** `node_backend/Dockerfile:11,33`, `hrms_saas/Dockerfile:10`, `docker-compose.prod.yml:174`, `cron.js:52-195`  
**Description:** Dockerfiles use `npm install` instead of deterministic `npm ci`; worker container healthcheck exits `0` unconditionally; cron schedules rely on OS/container timezone.  
**Expected Behavior:** Deterministic `npm ci`, real worker healthcheck, explicit `timezone` on crons.  
**Actual Behavior:** Non-deterministic builds and blind worker health status.  
**Root Cause:** Initial container setup shortcuts.  
**Reproduction Steps:** Inspect `Dockerfile` and `docker-compose.prod.yml:174`.  
**Evidence:** `docker-compose.prod.yml:175`: `node -e 'process.exit(0)'`.  
**Business Impact:** Silent worker failures go undetected by Docker/Traefik.  
**Technical Impact:** Reduced observability.  
**Recommended Fix:** Switch to `npm ci`, enable `WORKER_HEALTH_PORT=8001` probe, and set `timezone` in `cron.schedule`.  
**Dependencies:** `worker.js`, `worker-health.service.js`.  
**Verification Method:** `docker inspect` healthy status on worker failure.
