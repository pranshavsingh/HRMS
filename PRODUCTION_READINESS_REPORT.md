# Production Readiness Report — HRMS SaaS

**Audit Date:** 2026-12-02  
**Final Verdict:** **NOT PRODUCTION READY**

---

## 1. Verdict Rationale

While `node_backend`'s core security, concurrency, backup/DR, and infrastructure foundations are strong (186 backend unit/security/auth/phase2/phase3 tests passing, `0` backend `npm audit` vulnerabilities, stateless Docker replicas, `/metrics` protection, and `trust proxy`), **two Critical bugs and seven High-severity bugs** directly impact production stability, security, and core user workflows:

### Mandatory Blockers Before Production Sign-Off

1. **BUG-001 (Critical — Web Crash):** `ManagerDashboard.jsx:209` crashes on `/dashboard` for any manager with attendance records (`timelinePagination.paginatedItems` is `undefined`).
2. **BUG-002 (Critical — Mobile Session Loss):** `RealtimeContext.tsx:118-142` discards rotated `refresh_token` on socket `connect_error`, triggering backend RTR replay revocation and forcing mobile logouts.
3. **BUG-003 (High — Cloudinary IDOR):** `accounts.controller.js:312-333` signs arbitrary client-supplied `public_id` values when `folder` is omitted.
4. **BUG-004 (High — Kiosk Transaction & Upload Validation):** `face-recognition.service.js:471-553` marks kiosk confirmation `confirmed` before `punchIn`/`punchOut` runs, and `/v1/attendance/kiosk/confirm` lacks photo MIME validation.
5. **BUG-005 (High — Unverified Punch Photo References):** `attendance.controller.js:11,24` persists client-supplied `photo_url`/`photo_public_id` without verification.
6. **BUG-006 & BUG-007 (High — Broken Web Pages):** `Notifications.jsx` pagination is broken (`NaN`), and `AttendanceHistory.jsx` defaults to 1 day instead of 30 days.
7. **BUG-008 & BUG-009 (High — Broken Mobile UI):** `employees.tsx` and `documents.tsx` unmount the search input while typing, and `dashboard.tsx` renders invisible white-on-white section titles.
8. **Medium Operational/Security Items to Bundle:**
   * `BUG-010`: Fix UTC `CURDATE()` vs IST `Asia/Kolkata` midnight drift in dashboard/summary queries.
   * `BUG-012` & `BUG-013`: Fix OTP email case-sensitivity and add strict rate limiting to `/forgot-password/*` & `/refresh/`.
   * `BUG-017`: Set and enforce a dedicated `FACE_DESCRIPTOR_ENCRYPTION_KEY` in Coolify & `validateProductionEnv()`.
   * `BUG-026`: Add `ws@^8.23.1` override in `hrms_saas` and `hrms_mobile`.
   * **Unpushed Local Fixes:** Commit and push recent local fixes (`kiosk.tsx`, `punch.tsx`, `attendance.service.js`, `AttendanceApprovals.jsx`, `LeaveApprovals.jsx`, `Employees.jsx`), switch `hrms_mobile/.env` back to `https://api.sseone.io/api` before `eas update`, and run `migrate-uploads-to-cloudinary.js --dry-run` on the VPS if legacy local files exist.

---

## 2. Recommended Remediation Sequence

1. **Patch Critical & High Bugs (`BUG-001`–`BUG-009`) + `BUG-010`, `BUG-012`, `BUG-013`, `BUG-017`, `BUG-026`.**
2. **Add Regression Tests:** Add backend tests for `BUG-003`, `BUG-004`, `BUG-005`, `BUG-010`, `BUG-012`, and add basic Vitest smoke tests for `hrms_saas` (`ManagerDashboard`, `Notifications`, `AttendanceHistory`).
3. **Deploy & Verify:** Push to `main`, confirm both GitHub Actions workflows + Coolify deploy succeed, publish mobile `eas update` (with production `.env`), and verify Kiosk/Punch/Dashboard flows on a physical device.
