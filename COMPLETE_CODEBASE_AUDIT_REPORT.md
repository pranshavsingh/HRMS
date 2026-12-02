# Complete Codebase Audit Report — HRMS SaaS

**Audit Date:** 2026-12-02  
**Repository:** `f:\hrms`  
**Audit Scope:** Full-stack read-only inspection + automated test/build/audit execution across `node_backend`, `hrms_saas` (React + Vite), `hrms_mobile` (Expo React Native), and Docker/Coolify infrastructure.

---

## Executive Summary & Metrics

| Metric | Count |
|---|---:|
| Total Modules Discovered (Implemented + Absent Categories) | 11 |
| Total Features Identified | 56 |
| Fully Functional Features | 29 |
| Partially Functional Features | 10 |
| Non-Functional Features | 1 |
| Features Not Implemented (Absent Modules: Payroll, Recruitment, Performance, Expense) | 16 |
| Features Not Verified (Runtime/Physical Device/External Services) | 5 |
| **Total Confirmed Bugs** | **33** |
| Total Potential Issues / Informational Findings | 5 |
| Critical Bugs | 2 |
| High-Severity Bugs | 7 |
| Medium-Severity Bugs | 17 |
| Low-Severity Bugs | 7 |
| Informational Findings | 5 |

**Final Audit Verdict:** **NOT PRODUCTION READY** (2 Critical bugs: `ManagerDashboard.jsx` runtime crash for managers with attendance records, and `RealtimeContext.tsx` RTR refresh-token clobbering that forces mobile logouts; plus 7 High-severity security, data-integrity, and UI defects).

---

## 1. Architecture & Codebase Inventory

### 1.1 Backend (`node_backend/`)
* **Runtime:** Node.js 22 (ESM), Express `^4.22.3`, MySQL 8.0 (`mysql2`), Redis 7 (`ioredis`), BullMQ `^6.7.6`, Socket.IO `^4.8.4` (`@socket.io/redis-adapter`), Cloudinary `^2.10.0`, Prometheus (`prom-client`).
* **Entrypoints:**
  * `src/server.js` — HTTP API + Socket.IO + graceful shutdown.
  * `src/worker.js` — Isolated BullMQ worker, transactional outbox dispatcher, 9 `node-cron` jobs (Redis `runWithLock`), and worker health/metrics server (`:8001`).
  * `src/app.js` — Express middleware (`helmet`, `trust proxy`, `createLoginLimiter`, `createApiLimiter`, strict production `cors`, `morgan`, `compression`, multer temp-file cleanup, `/health`, `/health/ready`, `/metrics`).
* **Routes (19 modules mounted under `/api/v1/*` and `/api/*`):** `accounts`, `attendance`, `kiosk-attendance`, `kiosks`, `face-profiles`, `leave`, `financial-leave`, `shift`, `shift-assignment`, `rotation`, `roster`, `company-holiday`, `time-holiday`, `company-policy`, `weekly-off-policy`, `site`, `notification`, `manager`, `location`.
* **Layers:** 17 controllers (`src/controllers/`), 35 services (`src/services/`), 10 repositories (`src/repositories/`), 6 middleware (`src/middleware/`).
* **Database & Migrations:** `scripts/schema.mysql.sql`, `scripts/init-mysql.js`, `scripts/run-migrations.js`, migrations `001`–`036`, `scripts/migrate-uploads-to-cloudinary.js`. Single-company mode (`SINGLE_COMPANY_ID = 1` in `src/utils/tenant.js`).

### 1.2 Web Frontend (`hrms_saas/`)
* **Stack:** React `^19.2.4`, React Router `^7.14.0`, Vite `^8.0.4`, Tailwind CSS `^4.2.2`, `@vladmandic/face-api`, Axios `^1.15.0`, `socket.io-client`.
* **Routing (`src/App.jsx`):** 24 routes (22 lazy-loaded via `React.lazy`, `Login` and `NotFound` eager), role-guarded via `ProtectedRoute.jsx`.
* **State & Contexts (`src/context/`):** `AuthContext`, `ApprovalCountsContext`, `NotificationContext`, `PopupContext`, `RealtimeContext`, `SiteContext`.
* **Build & Serving:** `Dockerfile` + `nginx.conf` (gzip, security headers, `/models/` 30d immutable cache, `/sw.js` no-cache, `/api/` & `/socket.io/` reverse proxy).

### 1.3 Mobile Client (`hrms_mobile/`)
* **Stack:** Expo SDK 58 (`expo-router`, `expo-secure-store`, `expo-camera`, `expo-location`, `expo-notifications`, `expo-updates`, `react-native-webview`), React Native `0.88.1`, Axios `^1.16.1`, `socket.io-client`.
* **Screens (`src/app/`):** `index.tsx` (login + OTP reset), `kiosk.tsx` (paired plant kiosk), `(tabs)/*` (`dashboard`, `punch`, `leave`, `history`, `shifts`, `approvals`, `team-attendance`, `team-analytics`, `employee-documents`, `employees`, `reports`, `audit-logs`), plus `profile`, `notifications`, `holidays`, `documents`, `my-documents`, `team-daily-attendance`, `team-employee-register`.
* **Build Profiles (`eas.json`):** `development`, `preview` (internal APK), `production` (store AAB).

### 1.4 Infrastructure (`docker-compose.prod.yml` & `.github/workflows/`)
* **Services:** `mysql:8.0`, `redis:7-alpine`, `migrate` (one-shot init + migration runner), `backend` (`deploy.replicas: 2`, stateless, Traefik labels), `worker`, `frontend` (Nginx), `phpmyadmin` (`debug` profile).
* **CI/CD:** `production-cicd.yml` (validate, MySQL backup/restore drill, GHCR push, Coolify webhook) and `security.yml` (audit, tests, mobile/web checks).

---

## 2. Top Blockers Summary

1. **BUG-001 (Critical):** `ManagerDashboard.jsx:209` reads `timelinePagination.paginatedItems` instead of `pageItems`, crashing `/dashboard` for managers with attendance records.
2. **BUG-002 (Critical):** `RealtimeContext.tsx:118-142` refreshes the JWT on socket `connect_error` without persisting the rotated `refresh_token`, triggering RTR replay revocation and forced logouts.
3. **BUG-003 (High):** `accounts.controller.js:312-333` signs arbitrary Cloudinary `public_id`s when `folder` is omitted.
4. **BUG-004 (High):** `face-recognition.service.js:471-553` commits `confirmed` before `punchIn`/`punchOut` runs, and `kiosk-attendance.routes.js:19` skips photo validation.
5. **BUG-005 (High):** `attendance.service.js` accepts unverified `photo_url` / `photo_public_id` on punch-in/out.
6. **BUG-006 / BUG-007 / BUG-008 / BUG-009 (High):** `Notifications.jsx` broken pagination props, `AttendanceHistory.jsx` 1-day default range, mobile `employees.tsx`/`documents.tsx` search unmount, and mobile `dashboard.tsx` invisible white-on-white headings.

See [MASTER_BUG_REGISTER.md](file:///f:/hrms/MASTER_BUG_REGISTER.md) for all 33 confirmed bugs and 5 informational findings with full reproduction steps and fixes.
