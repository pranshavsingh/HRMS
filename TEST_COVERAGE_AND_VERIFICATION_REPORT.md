# Test Coverage & Verification Report — HRMS SaaS

**Verification Date:** 2026-12-02  
**Note:** Every test result below was directly executed and observed in this session. Where external services or devices were unavailable, items are marked **NOT VERIFIED**.

---

## 1. Executed Automated Checks

| Component | Command | Result | Passed | Failed | Skipped | Notes |
|---|---|---|---:|---:|---:|---|
| `node_backend` | `npm run check` | **PASS** | 2 | 0 | 0 | `src/server.js`, `src/worker.js` |
| `node_backend` | `npm run test:unit` | **PASS** | 44 | 0 | 0 | 9 suites (Kiosk, Monthly Register, Phase 3, IST TZ, RBAC, Holidays, Redis Limiter, Cron/Migrations, Backup/DR) |
| `node_backend` | `npm run test:security` | **PASS** | 41 | 0 | 0 | 5 suites (`auth`, `jwt`, `otp`, `rbac`, `api_security`) |
| `node_backend` | `npm run test:auth` | **PASS** | 19 | 0 | 0 | 3 suites (`dual_mode_transport`, `rtr_concurrency_cas`, `single_company_rbac_site`) |
| `node_backend` | `npm run test:phase2` | **PASS** | 17 | 0 | 0 | 3 suites (`attendance_concurrency`, `pagination`, `load_simulation`) |
| `node_backend` | `npm run test:phase3` | **PASS** | 61 | 0 | 5 | 9 suites; 5 Redis-dependent tests skipped locally (`queue.test.js`: 3, `realtime_pubsub.test.js`: 2) |
| `node_backend` | `node --test --test-force-exit tests/security/proxy_metrics_upload.test.js` | **PASS** | 4 | 0 | 0 | `trust proxy`, `/metrics` guard, `diskStorage`, `503` pool backpressure |
| `hrms_saas` | `npm run build` | **PASS** | — | — | — | Vite build succeeded (`97.01 kB` entry JS; `1,302.56 kB` deferred `face-api` chunk) |
| `hrms_saas` | `npm run lint` | **PASS** | — | — | — | `eslint .` exited 0 |
| `hrms_mobile` | `npx tsc --noEmit` | **PASS** | — | — | — | Exited 0 |
| `hrms_mobile` | `npm run lint` | **PASS** | — | — | — | `expo lint` exited 0 |
| `node_backend` | `npm audit --omit=dev` & `npm audit` | **PASS** | — | — | — | **0** vulnerabilities |
| `hrms_saas` | `npm audit --omit=dev` & `npm audit` | **FAIL** | — | — | — | **3 high** (`ws` `GHSA-37g9-w4hg-h9qr` under `socket.io-client`) |
| `hrms_mobile` | `npm audit --omit=dev` / `npm audit` | **FAIL** | — | — | — | **7** `--omit=dev` (3 high `ws`, 4 mod) / **9** total (3 high, 6 mod) |

---

## 2. Coverage Gaps & Not Verified Items

* **Web Frontend (`hrms_saas`):** Zero automated unit/component/E2E tests (e.g., Vitest/Playwright) exist—which is why `ManagerDashboard.jsx` (`BUG-001`), `Notifications.jsx` (`BUG-006`), and `AttendanceHistory.jsx` (`BUG-007`) compiled cleanly in `vite build` despite crashing or misbehaving at runtime.
* **Mobile (`hrms_mobile`):** Zero automated Jest/Detox tests exist—`RealtimeContext.tsx` RTR bug (`BUG-002`) and `dashboard.tsx` white-on-white headings (`BUG-009`) pass `tsc` and `eslint`.
* **Not Verified Locally:**
  * `node_backend` `npm run test:e2e` and `scripts/backup-restore-drill.js` (no local MySQL/Redis daemon).
  * `docker compose -f docker-compose.prod.yml config` (`docker` CLI not installed on this Windows host).
  * Physical device GPS, camera WebView face detection, Cloudinary live upload, and Expo Push / Web Push VAPID delivery.
  * Live execution of `scripts/migrate-uploads-to-cloudinary.js` against production `hrms_uploads_data`.
