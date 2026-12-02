# API & Database Audit Report — HRMS SaaS

**Scope:** 19 Express route modules, 17 controllers, 35 services, 10 repositories, MySQL 8.0 schema (`schema.mysql.sql` + migrations `001`–`036`), and frontend/mobile API contract alignment.

---

## 1. Database Architecture & Integrity

### Positive Controls
* `mysql2` pool uses parameterized queries (`execute(sql, params)`) across repositories, `multipleStatements: false`, `waitForConnections: true`, bounded `queueLimit` (`500` in prod, `0` in test), and deadlock retry in `db.transaction()`.
* `init-mysql.js` and `run-migrations.js` both acquire MySQL advisory lock `GET_LOCK('hrms_db_migration_lock', ...)`; `docker-compose.prod.yml` runs migrations once in a dedicated `migrate` container before `backend` replicas start.
* Attendance `punchIn`/`punchOut` serialize per-user via `SELECT ... FOR UPDATE` on `accounts_user` and atomic conditional `UPDATE ... WHERE punch_out_time IS NULL`.

### Confirmed API & Database Defects

1. **BUG-004 (`face-recognition.service.js:471-553`, `kiosk-attendance.routes.js:19` — High):**
   * `confirmKioskPunch` commits `workforce_kiosk_confirmation.status = 'confirmed'` in a separate transaction *before* calling `attendanceService.punchIn`/`punchOut`. If `punchIn`/`punchOut` throws, the confirmation is permanently stuck `confirmed` with `attendance_id = NULL`.
   * `/v1/attendance/kiosk/confirm` lacks photo MIME/magic-byte validation.
2. **BUG-005 (`attendance.controller.js:11,24` — High):**
   * `punchIn` / `punchOut` store unverified `photo_url` / `photo_public_id` strings without URL scheme checks or `cloudinaryService.verifyMetadata()`.
3. **BUG-010 (`db/index.js:44`, `attendance.service.js:1406,1998,2435`, `accounts.service.js:906,934`, `attendance.repository.js:257,267`, `face-recognition.service.js:72-75` — Medium):**
   * Pool connections force `SET time_zone = '+00:00'` (UTC), so SQL `CURDATE()` returns UTC date while `attendance_attendance.date` is stored in `Asia/Kolkata` (IST). Between `00:00` and `05:30 IST`, `CURDATE()` queries return yesterday's date.
4. **BUG-011 (`attendance.service.js:942-976,1036-1057` — Medium):**
   * Cursor pagination in `approvals` sorts/extracts `created_at` and `id`, which are absent on the serialized objects (`approval_id` is used instead).
5. **BUG-014 (`attendance.service.js:2706-2763` — Medium):**
   * `regularizeAttendance` lacks `FOR UPDATE` row locking (allowing concurrent duplicate pending regularization rows) and does not reject future `proposedPunchOut` timestamps.
6. **BUG-015 (`leave.service.js:183-186`, `leave.repository.js:195-201` — Medium):**
   * `applyLeave` checks overlap only against `status='approved'`, allowing multiple overlapping `pending` requests to pass balance checks simultaneously.
7. **BUG-016 (`validation.js:434`, `accounts.service.js:1335-1361` — Medium):**
   * `registerDirectDocument` passes `undefined` to SQL when privileged roles omit the optional `user` body field, causing a `500` bind error.

---

## 2. Frontend ↔ Backend Contract Mismatches

| Client | Location | Contract Mismatch | Linked Bug |
|---|---|---|---|
| Web (`hrms_saas`) | `ManagerDashboard.jsx:209` | Reads `timelinePagination.paginatedItems` instead of `usePagination().pageItems` | **BUG-001** |
| Web (`hrms_saas`) | `Notifications.jsx:424-429` | Passes `currentPage`/`totalPages`/`totalItems`/`onPageChange` instead of `Pagination` props | **BUG-006** |
| Web (`hrms_saas`) | `AttendanceHistory.jsx:132-133` | Passes ignored 2nd arg `29` to `getCompanyLocalDate()` | **BUG-007** |
| Web (`hrms_saas`) | `Leave.jsx:249` | Reads `.leave_code` instead of `.value` on `availableLeaveTypes` | **BUG-018** |
| Mobile (`hrms_mobile`) | `RealtimeContext.tsx:118-142` | Ignores rotated `res.data.refresh` from `/auth/refresh/` | **BUG-002** |
| Mobile (`hrms_mobile`) | `team-analytics.tsx:334` | Reads `average_work_hours` instead of backend's `average_hours` | **BUG-021** |
| Mobile (`hrms_mobile`) | `history.tsx:678` | Checks `punch_out === "--"` instead of `"Pending"` | **BUG-032** |
