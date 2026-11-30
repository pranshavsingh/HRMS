# HRMS Complete Codebase Audit — Executive Summary

**Audit Mode:** Read-Only Technical Audit (Stage 1)  
**Repository:** `F:\hrms` (`node_backend`, `hrms_saas`, `hrms_mobile`)  
**Audit Date:** 2026-11-30

---

## 1. Findings Summary

| Metric | Count |
| --- | ---: |
| **Total Unique Findings** | **27** |
| **Confirmed Bugs (Code / Logic / Schema / Config)** | **23** |
| **Security Vulnerabilities** | **7** (`HRMS-001`, `HRMS-002`, `HRMS-007`, `HRMS-009`, `HRMS-010`, `HRMS-011`, `HRMS-018`) |
| **P0 — Critical** | **2** (`HRMS-001`, `HRMS-002`) |
| **P1 — High** | **8** (`HRMS-003` – `HRMS-010`) |
| **P2 — Medium** | **9** (`HRMS-011` – `HRMS-019`) |
| **P3 — Low** | **4** (`HRMS-020` – `HRMS-023`) |
| **P4 — Info / Technical Debt** | **4** (`HRMS-024` – `HRMS-027`) |

### Findings by Application / Layer
- **Backend (`node_backend`):** 11 (`HRMS-001`, `HRMS-003`, `HRMS-004`, `HRMS-005`, `HRMS-008`, `HRMS-009`, `HRMS-011`, `HRMS-019`, `HRMS-025`, `HRMS-027`)
- **Database (`migrations/` & schema):** 3 (`HRMS-002`, `HRMS-006`, `HRMS-017`, `HRMS-024`)
- **Web (`hrms_saas`):** 5 (`HRMS-011`, `HRMS-012`, `HRMS-015`, `HRMS-016`, `HRMS-020`, `HRMS-021`)
- **Mobile (`hrms_mobile`):** 6 (`HRMS-010`, `HRMS-012`, `HRMS-013`, `HRMS-014`, `HRMS-015`, `HRMS-022`, `HRMS-023`, `HRMS-026`)
- **DevOps / Deployment:** 3 (`HRMS-007`, `HRMS-018`, `HRMS-027`)

---

## 2. Production Blockers & Critical Risks
1. **Multi-Tenant Fail-Open Defaults (`HRMS-001`, `HRMS-002`)**: `resolveTenantId()` falls back to `tenantId = 1` when `workforce_user_tenant` membership is absent; `getAuditLogs()` has no tenant filter; `leave_leave.site_id` FK is not tenant-scoped; `notifications` / `notification_push_tokens` lack `workforce_tenant` FKs.
2. **Attendance Gross vs. Net Hours Discrepancy (`HRMS-003`)**: `toHours()` ignores `attendance_attendance.total_hours` (net of unpaid breaks), causing registers/analytics to report gross hours while `punchOut()` reports net hours.
3. **Leave Approval Overwrites Attendance Punches (`HRMS-004`)**: `insertOrUpdateLeaveAttendance()` wipes existing punch timestamps/photos/GPS when leave is approved on the same date.
4. **Deployment & Security Hygiene (`HRMS-006`, `HRMS-007`, `HRMS-009`, `HRMS-018`)**: Public `phpmyadmin` on `0.0.0.0:8085`, `init-mysql.js` default admin password, non-idempotent `033` migration `DROP INDEX`, Redis rate-limiter startup race, and Nginx `add_header` dropping security headers on static/model routes.

---

## 3. Overall Production Readiness Assessment
**Status: CONDITIONAL / NOT READY FOR MULTI-TENANT PRODUCTION WITHOUT P0/P1 REMEDIATION.**  
Core workflows (shift resolution, time-based holidays, kiosk pairing, notifications, and builds) are well-structured, but multi-tenant fail-open defaults (`HRMS-001`, `HRMS-002`), attendance gross/net hour drift (`HRMS-003`), deployment exposure (`HRMS-007`), and live-DB CI verification gaps must be resolved before production scale-out.
