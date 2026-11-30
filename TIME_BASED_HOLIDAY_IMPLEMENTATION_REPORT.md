# On-Demand / Same-Day Time-Based Holiday Announcement System — Implementation Report

## 1. Files Changed

### Backend (`node_backend`)
- **Created:** `node_backend/scripts/migrations/034_time_based_holiday_announcements.sql`
- **Created:** `node_backend/src/repositories/time-holiday.repository.js`
- **Created:** `node_backend/src/services/time-holiday.service.js`
- **Created:** `node_backend/src/controllers/time-holiday.controller.js`
- **Created:** `node_backend/src/routes/time-holiday.routes.js`
- **Created:** `node_backend/tests/holidays/time_based_holiday.test.js`
- **Modified:** `node_backend/src/app.js` (mounted `/api/v1/workforce/time-holidays` and `/api/workforce/time-holidays`)
- **Modified:** `node_backend/src/constants/realtime-events.js` (added `TIME_HOLIDAY_UPDATED`)
- **Modified:** `node_backend/src/services/shift-attendance.service.js` (added `resolveApplicableTimeHoliday`, `getAttendanceShortfallMetrics`, updated `evaluatePunchOut`)
- **Modified:** `node_backend/src/services/attendance.service.js` (persisted holiday calculation snapshot columns on punch-out & approval re-evaluation; replaced hardcoded `< 8` hour shortfall checks in `teamAnalytics`, `monthlyRegister`, `attendanceSummary`, and `myMonthlyRegister` with `shiftAttendanceService.getAttendanceShortfallMetrics`)
- **Modified:** `node_backend/src/utils/cron.js` (scheduled `timeHolidayService.processDueScheduledAnnouncements()` every minute under distributed Redis lock)

### Web Frontend (`hrms_saas`)
- **Created:** `hrms_saas/src/api/time-holidays.api.js`
- **Created:** `hrms_saas/src/components/TimeHolidayAnnouncementsPanel.jsx`
- **Modified:** `hrms_saas/src/pages/CompanyHolidayCalendar.jsx` (integrated `TimeHolidayAnnouncementsPanel`)

### Mobile App (`hrms_mobile`)
- **Modified:** `hrms_mobile/src/app/holidays.tsx` (added published time-based holiday announcements display and `time_holiday:updated` Socket.IO listener)

---

## 2. Database Changes
Migration `034_time_based_holiday_announcements.sql` adds:
1. `workforce_time_holiday_announcement`: Stores tenant-scoped announcements (`title`, `description`, `holiday_date`, `effective_start_time`, `timezone`, `scope_type` (`all_sites` | `single_site` | `selected_sites`), `status` (`draft` | `scheduled` | `published` | `cancelled`), `scheduled_publish_at`, `published_at`, `published_by`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`) with composite indexes `(tenant_id, holiday_date, status)` and `(tenant_id, status, scheduled_publish_at, holiday_date)`.
2. `workforce_time_holiday_announcement_site`: Maps `single_site` and `selected_sites` announcements to `workforce_site(tenant_id, id)` with unique `(announcement_id, site_id)` and lookup index `(tenant_id, site_id, announcement_id)`.
3. `attendance_attendance` audit/calculation columns:
   - `time_holiday_announcement_id` (FK `ON DELETE SET NULL`)
   - `effective_shift_end_at`
   - `required_net_minutes`
   - `actual_net_minutes`
   - `holiday_cutoff_applied`
   - `holiday_calculation_snapshot` (JSON/TEXT snapshot for historical explainability)

---

## 3. API Changes
Mounted at `/api/v1/workforce/time-holidays` and `/api/workforce/time-holidays` (all protected by `authenticate` and `attachTenantContext`):
- `GET /` — List announcements (employees/managers see `published` announcements relevant to their site; `hr`/`admin`/`superadmin` see all statuses with filters).
- `GET /:id` — Get single announcement (tenant-isolated).
- `GET /:id/audit` — View audit trail (`hr`, `admin`, `superadmin` only).
- `POST /` — Create announcement as `draft`, `scheduled`, or `published` (`hr`, `admin`, `superadmin` only).
- `PATCH /:id` — Edit eligible announcement (`hr`, `admin`, `superadmin` only; cancelled announcements cannot be edited).
- `POST /:id/publish` — Publish draft/scheduled announcement and dispatch notifications (`hr`, `admin`, `superadmin` only).
- `POST /:id/schedule` — Schedule draft announcement (`hr`, `admin`, `superadmin` only).
- `POST /:id/cancel` — Cancel announcement with mandatory `cancellation_reason` (`hr`, `admin`, `superadmin` only).

---

## 4. UI Changes
- **Web (`CompanyHolidayCalendar.jsx` + `TimeHolidayAnnouncementsPanel.jsx`):**
  - Added On-Demand Time-Based Holiday Announcements management panel with status filter, scope badges, creator/publisher/canceller timestamps, create/edit modal (title, description, date, effective start time, scope selector, single/multi-site selector, publish/schedule/draft mode), cancellation reason modal, and audit history modal.
- **Mobile (`holidays.tsx`):**
  - Displays active/published time-based holiday announcements alongside company holidays with `"From <time>"` badge and live Socket.IO refresh.

---

## 5. Attendance Calculation Changes
- Centralized in `shiftAttendanceService.resolveApplicableTimeHoliday(...)`, `evaluatePunchOut(...)`, and `getAttendanceShortfallMetrics(...)`.
- Effective shift end = `min(normalShiftEnd, holidayCutoff)` when a published announcement applies to the employee's site on `work_date` (or next calendar day for overnight shifts).
- Required net minutes = `(effectiveShiftEnd - shiftStart) - scheduledUnpaidBreaksOverlapping(shiftStart, effectiveShiftEnd)`.
- Early departure is evaluated against `effectiveShiftEnd` with `early_departure_grace_minutes`.
- Removed hardcoded `< 8` hour shortfall assumptions in `teamAnalytics`, `monthlyRegister`, `attendanceSummary`, and `myMonthlyRegister` in `attendance.service.js`, routing all of them through `getAttendanceShortfallMetrics(...)` (preserving 480-minute fallback only for legacy records without `required_net_minutes`).
- No-punch, approved-leave, and incomplete-punch behaviors are preserved (time-based holidays never convert absent employees to Present or full-day Holiday).

---

## 6. Strict Payroll Exclusion
- **No payroll files, schemas, APIs, salary calculations, payable-day computations, or payroll reports/exports were modified or introduced.**
- Attendance records store `required_net_minutes`, `actual_net_minutes`, `holiday_cutoff_applied`, and `holiday_calculation_snapshot` strictly for attendance calculation, early-departure evaluation, shortfall consistency, and monthly attendance register auditability.

---

## 7. Notification Implementation
- Integrated with `notificationService.createBulkNotifications(...)` (`category: "HOLIDAY"`, `priority: "HIGH"`, `actionUrl: "/holidays"`, per-user `dedupeKey`).
- Targets only active users in the tenant's affected scope (`all_sites` or `workforce_employee_site_assignment` matching selected `site_ids` on `holiday_date`).
- Persists notifications in `notifications_notification` for offline users and dispatches real-time Socket.IO `notification:new`, `notification:unread-count`, and `time_holiday:updated` events.

---

## 8. Test & Verification Results

| Check / Suite | Status | Notes |
| --- | --- | --- |
| Backend syntax check (`npm run check`) | **PASS** | `src/server.js` and `src/worker.js` passed `node --check`. |
| Time-based holiday suite (`node --test tests/holidays/time_based_holiday.test.js`) | **PASS** | 12/12 test blocks (covering all 20 required scenarios) passed using mocked DB/repository executors + real Express & Socket.IO server. |
| Web frontend build (`npm run build` in `hrms_saas`) | **PASS** | Vite production build succeeded (1868 modules). |
| Web frontend lint (`npm run lint` in `hrms_saas`) | **PASS** | ESLint exited with code 0. |
| Mobile TypeScript check (`npx tsc --noEmit` in `hrms_mobile`) | **PASS** | Exited with code 0. |
| Live DB migration execution (`034_time_based_holiday_announcements.sql`) | **NOT VERIFIED** | `.env` targets `srv999.hstgr.io` (`u356351105_attendance`); migration was not executed against the remote database to avoid unintended production/staging mutations. |
| Full live-DB E2E / Stage 4 regression suites | **NOT VERIFIED** | Not executed against a live disposable local MariaDB instance in this session. |

---

## 9. Remaining Limitations
- Run `npm run db:migrate` in `node_backend` against a disposable staging/local MySQL/MariaDB instance before deploying to production.
- Scheduled auto-publishing (`processDueScheduledAnnouncements`) runs every minute in the cron worker (`RUN_CRON_IN_API=true` or `worker.js`); ensure the worker process is running in deployment.
