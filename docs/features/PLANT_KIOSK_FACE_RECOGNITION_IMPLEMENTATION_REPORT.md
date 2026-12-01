# Plant Kiosk Face Recognition Attendance System — Implementation & Verification Report

## A. Repository Architecture Audit
- **Backend (`node_backend`)**: Express + MySQL2 (`src/db/index.js`), JWT RBAC (`src/middleware/auth.js`), tenant isolation (`attachTenantContext`), transactional `attendanceService.punchIn` / `punchOut` (`src/services/attendance.service.js`), shift/break/holiday cutoff engine (`src/services/shift-attendance.service.js`), and `auditService` (`src/services/audit.service.js`).
- **Web (`hrms_saas`)**: React 19 + Vite + TailwindCSS v4. `@vladmandic/face-api` was already installed with `tiny_face_detector` and `face_landmark_68` in `public/models/face-api/` for presence/quality checks (`src/utils/faceValidation.js`), with no prior 128-d recognition or kiosk management.
- **Mobile (`hrms_mobile`)**: Expo 58 + React Native + Expo Router (`src/app/_layout.tsx`, `src/app/index.tsx`), `expo-camera`, `expo-secure-store`, and `react-native-webview` (`src/app/(tabs)/punch.tsx`).

---

## B. Files Created and Modified

### Backend (`node_backend`)
- **Created:** `scripts/migrations/035_face_recognition_kiosk.sql`
- **Created:** `src/middleware/kioskAuth.js`
- **Created:** `src/services/face-recognition.service.js`
- **Created:** `src/services/kiosk-device.service.js`
- **Created:** `src/controllers/face-kiosk.controller.js`
- **Created:** `src/routes/face-profiles.routes.js`
- **Created:** `src/routes/kiosks.routes.js`
- **Created:** `src/routes/kiosk-attendance.routes.js`
- **Created:** `tests/attendance/face_kiosk.test.js`
- **Modified:** `src/config/env.js` (added biometric & kiosk configuration keys)
- **Modified:** `src/services/attendance.service.js` (added `telemetryMeta.kioskContext` support to `punchIn` and `punchOut`)
- **Modified:** `src/app.js` (mounted `/api/v1/workforce/face-profiles`, `/api/v1/workforce/kiosks`, `/api/v1/attendance/kiosk` and legacy aliases)

### Web Frontend (`hrms_saas`)
- **Created:** `src/api/face-kiosk.api.js`
- **Created:** `src/components/FaceEnrollmentModal.jsx`
- **Created:** `src/components/KioskManagementPanel.jsx`
- **Created:** `public/models/face-api/face_recognition_model-weights_manifest.json` & `face_recognition_model.bin`
- **Modified:** `src/pages/Employees.jsx` (added Kiosk Face Enrollment & PIN button + modal)
- **Modified:** `src/pages/SiteManagement.jsx` (integrated `KioskManagementPanel`)
- **Modified:** `package.json` / `package-lock.json` (added `qrcode` for 100% local in-browser QR rendering)

### Mobile (`hrms_mobile`)
- **Created:** `src/app/kiosk.tsx`
- **Modified:** `src/app/_layout.tsx` (kiosk navigation lock via `SecureStore` + `/kiosk` stack screen)
- **Modified:** `src/app/index.tsx` (added `"Plant Kiosk Attendance Mode"` entry)

---

## C. Database Migration Details (`035_face_recognition_kiosk.sql`)
- `workforce_biometric_consent`: Tracks employee consent (`granted`/`revoked`), `policy_version`, timestamps, actor, and IP.
- `workforce_employee_face_profile`: Stores AES-256-GCM encrypted 128-d descriptors (`descriptor_encrypted`, `descriptor_iv`, `descriptor_auth_tag`), `model_version`, `quality_score`, `consent_id`, `is_active`, and revocation metadata with `(tenant_id, user_id)` uniqueness.
- `workforce_kiosk_device`: Stores tenant/site-pinned kiosks, SHA-256 `device_token_hash` (never raw tokens), `token_version`, `is_active`, `paired_at`, `revoked_at`, `last_seen_at`, `last_punch_at`.
- `workforce_kiosk_pairing_code`: Single-use SHA-256 hashed pairing codes with 10-minute expiry.
- `workforce_employee_kiosk_pin`: Bcrypt-hashed 4-digit PINs with `failed_attempts` and `locked_until` lockout controls.
- `workforce_kiosk_confirmation`: DB-backed short-lived confirmation transactions (`transaction_id`, `detected_action`, `auth_method`, `expires_at`, `idempotency_key`, `status`).
- `attendance_attendance`: Added `punch_source` (`mobile` | `web` | `kiosk`), `kiosk_device_id`, `face_match_distance`.

---

## D. API Endpoint Documentation
- **HR/Admin Face & PIN (`/api/v1/workforce/face-profiles`)** (`hr`, `admin`, `superadmin`):
  - `GET /`, `GET /:userId`, `POST /:userId` (enroll/re-enroll), `DELETE /:userId` (revoke), `POST /:userId/pin`, `DELETE /:userId/pin`.
- **HR/Admin Kiosks (`/api/v1/workforce/kiosks`)** (`hr`, `admin`, `superadmin`):
  - `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `POST /:id/revoke`, `POST /:id/pairing-code`, `GET /:id/audit`.
- **Plant Kiosk Device (`/api/v1/attendance/kiosk`)**:
  - `POST /pair` (single-use pairing code -> `device_token`).
  - Protected by `authenticateKioskDevice` (`X-Kiosk-Token`): `GET /status`, `POST /recognize`, `POST /verify-pin`, `POST /confirm`, `POST /cancel`.

---

## E–H. Workflows & Attendance Integration
- **Face Enrollment & Matching**: Bundled `tinyFaceDetector`, `faceLandmark68Net`, and `faceRecognitionNet` extract 128-d descriptors. Backend encrypts at rest (AES-256-GCM) and matches only active employees assigned to the kiosk's `site_id` (`workforce_employee_site_assignment`) with `bestDistance <= 0.48` and `secondBest - best >= 0.06` (configurable via env).
- **Kiosk Pairing**: Admin generates a 10-minute single-use QR pairing code rendered locally in-browser (`qrcode`). Device exchanges it once and stores `device_token` in `expo-secure-store`.
- **PIN Fallback**: Employee Code + 4-digit PIN verified with `bcryptjs`, locked after 5 failed attempts for 15 minutes.
- **Confirmation & Attendance**: Both face and PIN create a 60-second `workforce_kiosk_confirmation` transaction. Confirming locks the row `FOR UPDATE`, revalidates site assignment and open attendance state, and delegates directly to `attendanceService.punchIn()` or `attendanceService.punchOut()` (preserving all shift, break, grace, and time-based holiday cutoff logic).

---

## I. Security & Privacy
- Explicit biometric consent required before enrollment.
- AES-256-GCM encrypted descriptors at rest; SHA-256 hashed kiosk tokens & pairing codes; bcrypt hashed PINs.
- Raw descriptors and tokens are never logged or returned in list/detail APIs.
- Kiosk navigation lock in `_layout.tsx` + `BackHandler` in `kiosk.tsx` prevents access to employee/HR screens without HR/Admin credential verification.
- **Liveness Limitation**: Client-side WebView performs multi-frame landmark motion + single-face + quality checks (`tinyFaceDetector` + `faceLandmark68Net`), which mitigates static photos held completely still, but 2D RGB webcams cannot provide hardware depth-sensor anti-spoofing. Configure `FACE_DESCRIPTOR_ENCRYPTION_KEY` in production.

---

## J–N. Verification Results

| Check | Status | Details |
| --- | --- | --- |
| Backend syntax (`npm run check`) | **PASS** | `src/server.js` and `src/worker.js` passed. |
| Kiosk & Face unit/API tests (`face_kiosk.test.js`) | **PASS** | **7/7 test blocks passed** (covering encryption, consent, matching, QR pairing, confirmation/idempotency, PIN lockout, RBAC, and payroll exclusion). |
| Time-based holiday regression (`time_based_holiday.test.js`) | **PASS** | **15/15 test blocks passed**. |
| Web build & lint (`hrms_saas`) | **PASS** | `npm run build` (1899 modules) and `npm run lint` exited with code 0. |
| Mobile TypeScript (`hrms_mobile`) | **PASS** | `npx tsc --noEmit` exited with code 0. |
| Live disposable DB migration & integration | **NOT VERIFIED** | Local MySQL/MariaDB was not running on `127.0.0.1:3306/3307`, and `.env` points to `srv999.hstgr.io` (`u356351105_attendance`), so live DB migration was not executed. |
| Real Android device manual verification | **NOT VERIFIED** | Physical Android camera/QR/kiosk testing must be performed on a target device. |
| Payroll exclusion | **PASS** | Automated test + inspection confirmed zero payroll schema, API, or calculation changes. |

---

## O–Q. Deployment & Rollback
- **Environment Variables**: Set `FACE_DESCRIPTOR_ENCRYPTION_KEY` (32+ char secret), optionally tune `FACE_MATCH_MAX_DISTANCE=0.48`, `FACE_MATCH_MIN_MARGIN=0.06`, `KIOSK_CONFIRMATION_TTL_SECONDS=60`.
- **Staging/Production Rollout**:
  1. Run `cd node_backend && npm run db:migrate` to apply `035_face_recognition_kiosk.sql`.
  2. Deploy `node_backend` and `hrms_saas` (ensuring `/models/face-api/*` are served).
  3. Build/release `hrms_mobile` with `kiosk.tsx`.
- **Rollback**: Deactivate/revoke kiosks via `POST /api/v1/workforce/kiosks/:id/revoke` and disable kiosk mode; `attendance_attendance` additions are nullable/defaulted and backward compatible.
