# 18. Single-Company HRMS Architecture Correction & Safe Migration Plan

## 1. Audit Reassessment (`HRMS-001` & `HRMS-002`)

Because this HRMS serves **exclusively one company** (not a multi-tenant SaaS platform):
- **`HRMS-001` (Reassessed: P0 Security → P2 Architectural Complexity / False-403 Risk):**
  - Cross-tenant data leakage between separate companies is **not** applicable.
  - However, `resolveTenantId()` (`node_backend/src/utils/tenant.js`) and `workforce_user_tenant` checks still cause unnecessary complexity and **false 403 errors** if any user or seeded account lacks a `workforce_user_tenant` row.
- **`HRMS-002` (Reassessed: P0 Security → Not Applicable for Multi-Tenancy; Site Isolation Remains P1):**
  - `audit_logs` without `tenant_id` and `leave_leave.site_id` referencing `workforce_site(id)` are **valid** in a single-company system.
  - **What remains critical:** **Site-based isolation** (`workforce_site`, `workforce_employee_site_assignment`, `workforce_site_access`) and **RBAC** (`superadmin`, `admin`, `hr`, `manager`, `employee`).
- **Remaining Valid Findings from Audit (`HRMS-003` – `HRMS-027`):**
  - All attendance, leave, database migration, security hygiene, Socket.IO, web, mobile, test, and deployment findings (`HRMS-003` through `HRMS-027`) **remain valid**.

---

## 2. Complete Tenant Dependency Map

### A. Database (`23` of `35` migrations)
- **Tables to retire eventually:** `workforce_tenant` (`006`), `workforce_user_tenant` (`006`).
- **Tables with `tenant_id` columns & composite `(tenant_id, ...)` FKs/Unique Keys:**
  `007` (`workforce_company_policy*`), `008` (`workforce_company_holiday`), `009` (`workforce_shift*`), `010` (`workforce_employee_fixed_assignment`, `workforce_rotation*`), `011` (`workforce_roster*`, `workforce_shift_swap_request`), `012` (`attendance_attendance`), `013` (`workforce_punch_attribution_history`), `014`, `015`, `016`, `018` (`workforce_site`, `workforce_employee_site_assignment`, `workforce_site_access`, `leave_leave`), `019`, `020`, `021`, `022`, `025`, `026`, `027`, `028`, `032`, `034` (`workforce_time_holiday_announcement*`), `035` (`workforce_biometric_consent`, `workforce_employee_face_profile`, `workforce_kiosk_device`, `workforce_kiosk_pairing_code`, `workforce_employee_kiosk_pin`, `workforce_kiosk_confirmation`).

### B. Backend (`node_backend/src`)
- **Middleware & Auth:** `utils/tenant.js` (`resolveTenantId`, `attachTenantContext`), `middleware/kioskAuth.js`, `middleware/auth.js`.
- **Routes (13 files):** `accounts`, `company-holiday` (`GET /tenants`), `company-policy`, `face-profiles`, `financial-leave`, `kiosks`, `roster`, `rotation`, `shift-assignment`, `shift`, `site`, `time-holiday`, `weekly-off-policy`.
- **Controllers (6), Services (14), Repositories (4):** Pass `tenantId` and filter `WHERE tenant_id = ?`.
- **Realtime:** `realtime.service.js` joins `tenant:${tenantId}` rooms and accepts `socket.handshake.auth.tenantId`.

### C. Web (`hrms_saas/src`) & Mobile (`hrms_mobile/src`)
- **Web:** `CompanyHolidayCalendar.jsx` (Superadmin Tenant selector + `holidayCalendarTenant` localStorage + `realtime-tenant-change` event), `company-holidays.api.js` (`tenants()`), `TimeHolidayAnnouncementsPanel.jsx` (`tenantId` prop), `RealtimeContext.jsx` (`requestedTenantId`).
- **Mobile:** `kiosk.tsx` (`kioskInfo?.tenant_name`), `NotificationContext.tsx` (`tenantId` field).

---

## 3. Database Migration & Data-Loss Risks
1. **Composite Foreign Keys:** MySQL/MariaDB will reject `DROP COLUMN tenant_id` on any table referenced by composite FKs such as `FOREIGN KEY (tenant_id, user_id) REFERENCES workforce_user_tenant(tenant_id, user_id)` or `FOREIGN KEY (tenant_id, site_id) REFERENCES workforce_site(tenant_id, id)`.
2. **Unique Constraint Collisions:** Dropping `tenant_id` from composite unique keys (e.g. `uq_wch_tenant_date (tenant_id, holiday_date)`) would fail if historical data had duplicate dates across >1 tenant ID. Pre-flight validation (`SELECT COUNT(DISTINCT tenant_id)`) is mandatory before dropping `tenant_id`.
3. **Zero-Downtime Risk:** Dropping `tenant_id` columns while an older API process is running will break `INSERT`/`SELECT` queries immediately.

---

## 4. Target Single-Company Design & Safe 2-Phase Migration Plan

### Target Authorization Model (Single Company, Multi-Site)
- **Company-wide:** Single company configuration; all active users in `accounts_user` belong to the company.
- **Site-based isolation:** Preserved via `workforce_site`, `workforce_employee_site_assignment`, `workforce_site_access`, `siteService.getSiteScope()`, `siteService.ensureEmployeeVisible()`, time-based holiday site scopes, and plant kiosk `site_id` pinning.
- **RBAC:** `superadmin`, `admin`, `hr`, `manager`, `employee` preserved identically.

### Safe Implementation Sequence
- **Phase A — Safe Application-Layer Simplification (Zero Schema Risk):**
  1. Remove `X-Tenant-ID` / `?tenant_id` switching, `GET /v1/workforce/holidays/tenants`, and Web Tenant dropdown (`CompanyHolidayCalendar.jsx`, `RealtimeContext.jsx`).
  2. Remove `workforce_user_tenant` as an authorization gate in `resolveTenantId()` / `accounts` / `leave` / `attendance` / `face-recognition` (using `accounts_user` + `workforce_site` directly, while keeping `tenant_id = 1` defaulted on existing DB writes until Phase B).
  3. Fix `HRMS-003` (`toHours()` net hours), `HRMS-004` (leave vs. existing punches), `HRMS-005` (`regularizeAttendance`), and `HRMS-009` (rate limiter) in parallel if approved.
- **Phase B — Schema Cleanup Migration (Only After Full Backup & Staging Verification):**
  1. Pre-flight check confirming single-company data (`tenant_id = 1` or deduplicated).
  2. Drop composite tenant FKs and replace with direct FKs to `accounts_user(id)` and `workforce_site(id)`.
  3. Replace composite unique keys with single-company unique keys.
  4. Drop `tenant_id` columns and retire `workforce_user_tenant` / `workforce_tenant`.
