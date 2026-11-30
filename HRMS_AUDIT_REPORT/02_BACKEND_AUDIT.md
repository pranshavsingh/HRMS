# 02. Backend Audit (`node_backend`)

## 1. Route & Middleware Tracing
- All 19 route modules in `src/routes/` are mounted in `src/app.js` under `/api/v1/*` and backward-compatible `/api/*`.
- **RBAC Mismatch (`HRMS-011`)**: `attendance.routes.js:18` restricts `GET /manager-dashboard/` to `["manager", "superadmin"]`, while `AdminDashboard.jsx:80` calls it as `"admin"`.
- **Missing `attachTenantContext` Middleware**: `attendance.routes.js`, `leave.routes.js`, `manager.routes.js`, `notification.routes.js`, and several `accounts.routes.js` routes omit `attachTenantContext` and instead call `resolveTenantId()` manually in controllers. `accounts.routes.js:90` (`GET /audit-logs/`) does not call `resolveTenantId()` at all (`HRMS-002`).

## 2. Authentication & Session Lifecycle
- JWT HS256 enforcement, JTI blacklist (`accounts_revoked_token` + Redis), refresh token rotation (`rtr_concurrency_cas.test.js`), and `X-Kiosk-Token` SHA-256 device auth (`kioskAuth.js`) are implemented.
- `createLoginLimiter()` and `createApiLimiter()` (`src/middleware/rateLimiter.js:14, 48`) check `redisService.isReady()` synchronously during `createApp()`, before async Redis connection completes, causing fallback to per-process memory stores (`HRMS-009`).

## 3. Business Logic Defects
- `toHours()` (`src/services/attendance.service.js:94`) ignores `total_hours` (net of unpaid breaks) (`HRMS-003`).
- `regularizeAttendance()` (`src/services/attendance.service.js:2734, 2764`) hardcodes `+05:30` IST offset and forces `is_outside_location: 1` (`HRMS-005`).
- `insertOrUpdateLeaveAttendance()` (`src/repositories/attendance.repository.js:340`) overwrites existing punch timestamps/photos/GPS (`HRMS-004`).
