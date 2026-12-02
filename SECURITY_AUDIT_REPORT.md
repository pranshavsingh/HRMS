# Security Audit Report — HRMS SaaS

**Scope:** Authentication, RBAC, IDOR, File Uploads, Rate Limiting, Cryptography, CORS, Secrets, Infrastructure, and Dependencies.

---

## 1. Security Posture Summary
* **Strong Foundations Already Present:**
  * Dual-mode token transport: Web uses `HttpOnly` refresh cookies + in-memory access tokens (`src/api/axios.js`); Mobile uses `SecureStore`.
  * Refresh Token Rotation (RTR) with CAS + grace window + replay family revocation (19/19 `test:auth` tests passing).
  * RBAC & single-company isolation (`SINGLE_COMPANY_ID = 1`, 41/41 `test:security` tests passing).
  * `trust proxy` configured for Traefik, `/metrics` guarded by `METRICS_TOKEN` / private IP allowlist (`proxy_metrics_upload.test.js` 4/4 passing).
  * CSV formula injection sanitization in all 5 web CSV exports (`=`, `+`, `-`, `@`, `\t`, `\r`).
  * `node_backend` has **0 `npm audit` vulnerabilities** (full and `--omit=dev`).

---

## 2. Confirmed Security Vulnerabilities

### Critical
* **BUG-002 (`hrms_mobile/src/context/RealtimeContext.tsx:118-142`):** Socket `connect_error` refreshes access token without saving the rotated `refresh` token, causing RTR replay detection to revoke active user sessions.

### High
* **BUG-003 (`node_backend/src/controllers/accounts.controller.js:312-333`):** `getCloudinarySignature` only checks folder ownership when `req.query.folder` is present; omitting `folder` and supplying `public_id=employee-documents/<other_id>/...` lets any authenticated user sign an upload targeting another user's document path.
* **BUG-004 (`node_backend/src/routes/kiosk-attendance.routes.js:19`):** `POST /v1/attendance/kiosk/confirm` uses `upload.single("photo")` with no `validatePhotoBuffer` / magic-byte MIME check, allowing arbitrary files up to 5MB to be uploaded to Cloudinary.
* **BUG-005 (`node_backend/src/controllers/attendance.controller.js:11,24`):** `punchIn` and `punchOut` persist client-supplied `photo_url` / `photo_public_id` without scheme validation (`https://`) or `cloudinaryService.verifyMetadata()`.

### Medium
* **BUG-013 (`node_backend/src/app.js:56-58`, `accounts.routes.js:26-31`):** `/forgot-password/request-otp/`, `/forgot-password/verify-otp/`, `/forgot-password/reset/`, and `/refresh/` lack strict rate limiting (subject only to the 1200/min global API limiter).
* **BUG-017 (`node_backend/src/services/face-recognition.service.js:14`, `env.js:75-117`):** Biometric face descriptor encryption silently falls back to `JWT_SECRET` if `FACE_DESCRIPTOR_ENCRYPTION_KEY` is unset; `validateProductionEnv()` does not enforce key separation.
* **BUG-026 (`hrms_saas` & `hrms_mobile`):** Newly disclosed high-severity `ws` DoS vulnerability (`GHSA-37g9-w4hg-h9qr`) under `socket.io-client` (`3 high` in `hrms_saas`; `3 high, 4 moderate` `--omit=dev` in `hrms_mobile`).

### Low
* **BUG-033 (`node_backend/src/app.js:83-94`, `utils/realtime.js:118`):** Production CORS `isDomainMatch` ignores URL protocol (`http:` vs `https:`) and port; SSE `addClient` reads `user.tenant_id` instead of `user.tenantId` (harmless in single-company mode, unsafe if multi-tenancy were enabled).

---

## 3. Dependency Audit Results (Executed 2026-12-02)

| Package | `npm audit --omit=dev` | Full `npm audit` | Key Advisories |
|---|---:|---:|---|
| `node_backend` | **0** | **0** | Clean (`tar` & `ws` patched via overrides) |
| `hrms_saas` | **3 high** | **3 high** | `ws` (`GHSA-37g9-w4hg-h9qr` via `socket.io-client`) |
| `hrms_mobile` | **7** (3 high, 4 mod) | **9** (3 high, 6 mod) | `ws` (high), `minimatch` (mod, `expo`), `terser` (mod), `uuid` (dev mod, `@expo/ngrok`) |

---

## 4. Infrastructure & Secrets Check
* `docker-compose.prod.yml` isolates MySQL (`127.0.0.1:3306`) and Redis on `hrms_internal`, runs `migrate` before `backend` replicas, and passes `CLOUDINARY_*` and `METRICS_TOKEN`.
* **Action Required:** Configure `FACE_DESCRIPTOR_ENCRYPTION_KEY` as a dedicated 32+ char secret in Coolify and enforce it in `validateProductionEnv()`.
