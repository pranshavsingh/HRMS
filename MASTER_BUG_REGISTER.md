# Master Bug Register — HRMS SaaS

**Total Confirmed Bugs:** 33 (2 Critical, 7 High, 17 Medium, 7 Low)  
**Informational Findings:** 5

---

## Critical Severity (2)

### BUG-001
| Field | Details |
|---|---|
| **Bug ID** | BUG-001 |
| **Module** | Reports & Analytics (Web) |
| **Feature** | Manager Dashboard — Attendance Timeline |
| **Severity** | Critical |
| **Problem** | `/dashboard` crashes with `TypeError: Cannot read properties of undefined (reading 'map')` for any manager who has personal attendance records. |
| **Root Cause** | `timelinePagination` comes from `usePagination()`, which returns `{ page, setPage, pageSize, changePageSize, pageItems, total, pageCount }`. `ManagerDashboard.jsx` reads `timelinePagination.paginatedItems` (`undefined`). |
| **File** | `f:\hrms\hrms_saas\src\pages\dashboard\ManagerDashboard.jsx` (vs `src/hooks/usePagination.js`) |
| **Line** | `209` (vs `usePagination.js:22`) |
| **Reproduction** | Log in as a `manager` with `own.daily_work.length > 0` and navigate to `/dashboard`. |
| **Expected Result** | Renders paginated personal attendance timeline rows. |
| **Actual Result** | Uncaught `TypeError` trips `ErrorBoundary` and renders the crash fallback screen. |
| **Impact** | Manager dashboard is completely unusable for active managers. |
| **Recommended Fix** | Replace `timelinePagination.paginatedItems` with `timelinePagination.pageItems`. |
| **Verification** | Load `/dashboard` as a manager with attendance records and verify timeline renders and paginates without console errors. |
| **Evidence** | Static inspection: `ManagerDashboard.jsx:209` (`timelinePagination.paginatedItems.map(...)`) vs `usePagination.js:22` (`return { page, setPage, pageSize, changePageSize, pageItems, total, pageCount }`). |

### BUG-002
| Field | Details |
|---|---|
| **Bug ID** | BUG-002 |
| **Module** | Authentication & Realtime (Mobile) |
| **Feature** | Socket.IO Token Refresh on `connect_error` |
| **Severity** | Critical |
| **Problem** | `RealtimeContext` refreshes the access token via `/auth/refresh/` without saving the newly rotated `refresh` token, causing RTR replay detection to revoke the user's entire session. |
| **Root Cause** | `node_backend` enforces Refresh Token Rotation (`refreshSession` revokes the old refresh token and returns a new `refresh`). `RealtimeContext.tsx` only persists `res.data?.access` to `SecureStore` and discards `res.data?.refresh`. |
| **File** | `f:\hrms\hrms_mobile\src\context\RealtimeContext.tsx` |
| **Line** | `118-142` |
| **Reproduction** | Let mobile access token expire (>15m), trigger a socket reconnect (`connect_error`) so `RealtimeContext` calls `/auth/refresh/`, then wait >30s and trigger an API 401 refresh in `api.ts`. |
| **Expected Result** | Rotated `refresh` token is saved to `SecureStore` and `AuthContext` state is updated. |
| **Actual Result** | `api.ts` re-sends the already-revoked `refresh_token`, triggering replay detection (`401`) and destroying the entire token family. |
| **Impact** | Unexpected forced logouts across mobile users after background/network reconnects. |
| **Recommended Fix** | Persist `res.data?.refresh` to `SecureStore` (and share `api.ts`'s refresh mutex instead of calling `axios.post` independently). |
| **Verification** | Trigger socket `connect_error` after access token expiry, inspect `SecureStore` `refresh_token`, and confirm subsequent API refreshes succeed. |
| **Evidence** | `RealtimeContext.tsx:125-134` saves only `newAccess`; `accounts.service.js:148-228` revokes old refresh token on every rotation. |

---

## High Severity (7)

### BUG-003
| Field | Details |
|---|---|
| **Bug ID** | BUG-003 |
| **Module** | Security / Employee Documents (Backend) |
| **Feature** | Direct Cloudinary Upload Signature |
| **Severity** | High |
| **Problem** | Any authenticated user can obtain a valid Cloudinary upload signature targeting another employee's document `public_id`. |
| **Root Cause** | `getCloudinarySignature` only validates authorization when `req.query.folder` is provided; omitting `folder` and passing `public_id=employee-documents/<other_id>/...` bypasses the folder check. |
| **File** | `f:\hrms\node_backend\src\controllers\accounts.controller.js` |
| **Line** | `312-333` |
| **Reproduction** | Call `GET /api/v1/auth/cloudinary/signature/?public_id=employee-documents/999/test` as a regular employee. |
| **Expected Result** | `403 Forbidden` or server-generated `folder`/`public_id` ignoring client `public_id`. |
| **Actual Result** | Returns a valid signature for the target `public_id`. |
| **Impact** | Potential overwrite/pollution of another employee's Cloudinary document path. |
| **Recommended Fix** | Never trust client-supplied `public_id` or `upload_preset`; always generate `folder` and `public_id` (`crypto.randomUUID()`) server-side based on authenticated `req.user.id` (or authorized target `user_id`). |
| **Verification** | Add a security test asserting `public_id` targeting another user returns `403` or is ignored. |
| **Evidence** | `accounts.controller.js:315-329`: `if (req.query.folder) { ... }` wraps the auth check, while `if (req.query.public_id) params.public_id = ...` runs unconditionally. |

### BUG-004
| Field | Details |
|---|---|
| **Bug ID** | BUG-004 |
| **Module** | Kiosk Attendance (Backend) |
| **Feature** | Kiosk Punch Confirmation & Photo Upload |
| **Severity** | High |
| **Problem** | (1) `confirmKioskPunch` commits the confirmation row as `confirmed` before `punchIn`/`punchOut` runs, stranding failed punches in an unretriable `confirmed` state; (2) `POST /v1/attendance/kiosk/confirm` accepts unvalidated file uploads. |
| **Root Cause** | `workforce_kiosk_confirmation` update is committed in its own `db.transaction` before `attendanceService.punchIn`/`punchOut` executes; route uses `upload.single("photo")` without `validatePhotoBuffer`. |
| **File** | `f:\hrms\node_backend\src\services\face-recognition.service.js`, `f:\hrms\node_backend\src\routes\kiosk-attendance.routes.js` |
| **Line** | `face-recognition.service.js:471-553`, `kiosk-attendance.routes.js:19` |
| **Reproduction** | Scan an employee on approved leave at Kiosk and confirm; `punchIn` throws 400, leaving `status = 'confirmed'` with `attendance_id = NULL`. Or upload a `.exe`/`.html` file as `photo` to `/confirm`. |
| **Expected Result** | Confirmation status and attendance insert succeed/rollback atomically; non-image uploads are rejected with `400`. |
| **Actual Result** | Confirmation is stuck `confirmed` with no attendance record; arbitrary files up to 5MB pass to Cloudinary. |
| **Impact** | Broken kiosk retry on transient failure and unrestricted file upload type on `/confirm`. |
| **Recommended Fix** | Execute `punchIn`/`punchOut` before marking `confirmed` (or inside a single transaction/saga with rollback), and add photo MIME validation on `/confirm`. |
| **Verification** | Test `/confirm` failure rollback and non-JPEG upload rejection (`400`). |
| **Evidence** | `face-recognition.service.js:518-552`; `kiosk-attendance.routes.js:19`. |

### BUG-005
| Field | Details |
|---|---|
| **Bug ID** | BUG-005 |
| **Module** | Attendance Management (Backend) |
| **Feature** | Direct Photo URL / Public ID on Punch-In & Punch-Out |
| **Severity** | High |
| **Problem** | `punchIn` and `punchOut` store arbitrary client-supplied `photo_url` or `photo_public_id` without validating URL scheme or verifying asset existence in Cloudinary. |
| **Root Cause** | `attendance.controller.js` constructs `directPath` directly from `req.body.photo_public_id` or `req.body.photo_url`, unlike `registerDirectDocument` which calls `cloudinaryService.verifyMetadata()`. |
| **File** | `f:\hrms\node_backend\src\controllers\attendance.controller.js`, `f:\hrms\node_backend\src\services\attendance.service.js` |
| **Line** | `attendance.controller.js:11,24`, `attendance.service.js:514` |
| **Reproduction** | `POST /api/v1/attendance/punch-in/` with `photo_public_id: "fake/id"` or `photo_url: "javascript:alert(1)"`. |
| **Expected Result** | Rejects unverified/invalid photo references (`400`). |
| **Actual Result** | Persists the arbitrary string as `punch_in_photo`. |
| **Impact** | Attendance photo proof spoofing and unsafe URL storage. |
| **Recommended Fix** | Validate `photo_public_id` prefix (`attendance/`) via `cloudinaryService.verifyMetadata()` (or require `https://res.cloudinary.com/...` if URL) before storing. |
| **Verification** | Unit test rejecting `photo_url: "javascript:..."` and unverified `photo_public_id`. |
| **Evidence** | `attendance.controller.js:11,24`. |

### BUG-006
| Field | Details |
|---|---|
| **Bug ID** | BUG-006 |
| **Module** | Notifications (Web) |
| **Feature** | Notification List Pagination |
| **Severity** | High |
| **Problem** | Notifications page renders `Showing NaN–NaN of  items` and throws `TypeError` when changing pages or page size. |
| **Root Cause** | `Notifications.jsx` passes `currentPage`, `totalPages`, `totalItems`, `onPageChange` to `<Pagination />`, which expects `page`, `setPage`, `pageSize`, `changePageSize`, `total`, `pageCount`. |
| **File** | `f:\hrms\hrms_saas\src\pages\Notifications.jsx` (vs `src/components/common/Pagination.jsx`) |
| **Line** | `424-429` (vs `Pagination.jsx:3-13,39,56`) |
| **Reproduction** | Open `/notifications` in web app and click Next/Previous or change rows per page. |
| **Expected Result** | Accurate item range and working pagination controls. |
| **Actual Result** | `NaN–NaN` text and `TypeError: setPage is not a function`. |
| **Impact** | Users cannot paginate past page 1 of notifications on web. |
| **Recommended Fix** | Pass `page`, `setPage`, `pageSize`, `changePageSize`, `total`, `pageCount` matching `Pagination.jsx`. |
| **Verification** | Open `/notifications` with >10 notifications and navigate pages. |
| **Evidence** | `Notifications.jsx:424-429` vs `Pagination.jsx:3-13`. |

### BUG-007
| Field | Details |
|---|---|
| **Bug ID** | BUG-007 |
| **Module** | Attendance History (Web) |
| **Feature** | Default 30-Day Date Range Filter |
| **Severity** | High |
| **Problem** | Attendance History defaults to a 1-day range (`today` to `today`) instead of the last 30 days. |
| **Root Cause** | `AttendanceHistory.jsx` calls `getCompanyLocalDate(new Date(), 29)`, but `getCompanyLocalDate(dateInput)` only accepts 1 argument and ignores the second. |
| **File** | `f:\hrms\hrms_saas\src\pages\AttendanceHistory.jsx` (vs `src/utils/date.js`) |
| **Line** | `132-133` (vs `date.js:75`) |
| **Reproduction** | Open `/history` in web app and inspect the `From` and `To` date inputs. |
| **Expected Result** | `From` date is 29 days prior to `today`. |
| **Actual Result** | Both `From` and `To` equal `today`, hiding prior days until manually changed. |
| **Impact** | Employees see only today's record on initial load. |
| **Recommended Fix** | Subtract 29 days (`new Date(Date.now() - 29 * 86400000)`) before passing to `getCompanyLocalDate()`. |
| **Verification** | Load `/history` and verify `startDate` is 29 days before `endDate`. |
| **Evidence** | `AttendanceHistory.jsx:132-133`; `date.js:75`. |

### BUG-008
| Field | Details |
|---|---|
| **Bug ID** | BUG-008 |
| **Module** | Employee & Document Management (Mobile) |
| **Feature** | Employee Directory & Documents Search |
| **Severity** | High |
| **Problem** | Typing in the search bar unmounts the entire screen (dismissing keyboard and hiding input) on every search fetch. |
| **Root Cause** | `employees.tsx` and `documents.tsx` have an early `if (loading) return <ActivityIndicator />` that runs whenever `useCursorPagination` sets `loading = true` on `params` change. |
| **File** | `f:\hrms\hrms_mobile\src\app\(tabs)\employees.tsx`, `f:\hrms\hrms_mobile\src\app\documents.tsx` |
| **Line** | `employees.tsx:128-134`, `documents.tsx:146-152` |
| **Reproduction** | Open Employees or Documents on mobile and type a character in the search bar. |
| **Expected Result** | Search input stays focused while the list shows a loading state. |
| **Actual Result** | Screen unmounts into a full-screen spinner, closing the keyboard. |
| **Impact** | Search is practically unusable on mobile. |
| **Recommended Fix** | Remove the early `if (loading)` return (or gate it on initial load only) since `PaginatedFlatList` already renders loading skeletons. |
| **Verification** | Type multi-character queries in both screens without keyboard dismissal. |
| **Evidence** | `employees.tsx:128-134`; `documents.tsx:146-152`. |

### BUG-009
| Field | Details |
|---|---|
| **Bug ID** | BUG-009 |
| **Module** | Dashboard (Mobile) |
| **Feature** | Work Timeline & Recent Attendance Activity Headings |
| **Severity** | High |
| **Problem** | Section headings `"Work Timeline"` and `"Recent Attendance Activity"` are invisible (white text on white background). |
| **Root Cause** | `styles.listTitle` sets `color: "#FFFFFF"` inside `styles.listContainer` (`backgroundColor: "#FFFFFF"`). |
| **File** | `f:\hrms\hrms_mobile\src\app\(tabs)\dashboard.tsx` |
| **Line** | `178, 294, 520-536` |
| **Reproduction** | Open mobile Dashboard and scroll to the activity cards. |
| **Expected Result** | Dark slate heading text (`#152238`). |
| **Actual Result** | Blank white space where the headings should appear. |
| **Impact** | Broken visual hierarchy on the mobile home screen. |
| **Recommended Fix** | Change `listTitle.color` from `#FFFFFF` to `#152238`. |
| **Verification** | Inspect mobile Dashboard headings visually. |
| **Evidence** | `dashboard.tsx:520-536`. |

---

## Medium Severity (17)

| ID | Module | File & Line | Problem & Root Cause | Recommended Fix |
|---|---|---|---|---|
| **BUG-010** | Attendance / Dashboards (Backend) | `db/index.js:44`, `attendance.service.js:1406,1998,2435`, `accounts.service.js:906,934`, `attendance.repository.js:257,267`, `face-recognition.service.js:72-75` | MySQL session is `+00:00` so `CURDATE()` returns UTC date, while `date` is stored in `Asia/Kolkata` (wrong counts 00:00–05:30 IST). `todayYMD()` uses OS local time. | Pass IST `getCompanyLocalDateString()` as a bound parameter instead of `CURDATE()`, and use `Asia/Kolkata` in `todayYMD()`. |
| **BUG-011** | Attendance Approvals (Backend) | `attendance.service.js:942-976,1036-1057` | Cursor pagination sorts/extracts `r.created_at` and `r.id`, which don't exist on serialized approval objects (`approval_id`, no `created_at`). | Include `created_at` and use `r.approval_id ?? r.id` in cursor helpers. |
| **BUG-012** | Auth / OTP (Backend) | `accounts.service.js:432,479` | `requestPasswordResetOtp` hashes `user.email.toLowerCase()`, while `verifyPasswordResetOtp` hashes raw `email` (case-sensitive failure). | Normalize `String(email).trim().toLowerCase()` in `verifyPasswordResetOtp`. |
| **BUG-013** | Auth Security (Backend) | `app.js:56-58`, `accounts.routes.js:26-31` | `/forgot-password/*` and `/refresh/` only hit global 1200/min limiter instead of strict auth rate limiting. | Apply strict `express-rate-limit` on `/forgot-password/*` and `/refresh/`. |
| **BUG-014** | Attendance Regularization (Backend) | `attendance.service.js:2706-2763` | `regularizeAttendance` lacks `FOR UPDATE` row lock (allows duplicate pending requests on concurrency) and allows future punch-out times. | Acquire `FOR UPDATE` lock on `accounts_user` and reject `proposedPunchOut > Date.now()`. |
| **BUG-015** | Leave Management (Backend) | `leave.service.js:183-186`, `leave.repository.js:195-201` | `applyLeave` only checks overlap against `approved` leaves, allowing duplicate overlapping `pending` requests to pass balance checks. | Check overlap against `status IN ('approved', 'pending')`. |
| **BUG-016** | Documents (Backend) | `validation.js:434`, `accounts.service.js:1335-1361` | `registerDocumentSchema` allows optional `user`; omitting it as Admin/HR passes `undefined` to SQL insert (`500`). | Default `targetUserId = data.user || req.user.id` in `registerDirectDocument`. |
| **BUG-017** | Biometric Security (Backend) | `face-recognition.service.js:14`, `env.js:75-117` | Falls back to `JWT_SECRET` for AES-256-GCM biometric template encryption when `FACE_DESCRIPTOR_ENCRYPTION_KEY` is unset. | Require `FACE_DESCRIPTOR_ENCRYPTION_KEY` (32+ chars, distinct from `JWT_SECRET`) in `validateProductionEnv()`. |
| **BUG-018** | Leave (Web) | `hrms_saas/src/pages/Leave.jsx:249` | `resetForm()` reads `availableLeaveTypes[0]?.leave_code` instead of `.value`, resetting to `"casual"` even if disabled. | Change `.leave_code` to `.value`. |
| **BUG-019** | Team Analytics (Web) | `hrms_saas/src/pages/TeamAnalytics.jsx:198-205,419` | Filter changes when `page > 1` trigger duplicate `/team-analytics/` requests; `search` is not debounced. | Debounce `search` (300ms) and avoid double-triggering `fetchAnalytics` when resetting `page` to 1. |
| **BUG-020** | Dashboards (Web) | `EmployeeDashboard.jsx:178`, `AdminDashboard.jsx:578` | Calls `.toFixed(2)` directly on `total_working_hours` without `Number(... || 0)` guard. | Use `Number(total_working_hours || 0).toFixed(2)`. |
| **BUG-021** | Team Analytics (Mobile) | `team-analytics.tsx:334` | Detail modal reads `selectedMember.average_work_hours` (undefined) instead of `average_hours`, always showing `0.0h`. | Use `selectedMember.average_hours ?? selectedMember.average_work_hours ?? 0`. |
| **BUG-022** | Auth Lifecycle (Mobile) | `AuthContext.tsx:112-122,171-183` | `restoreSession` deletes tokens on offline/network errors; `handleAppStateChange` refreshes without sharing `api.ts`'s `isRefreshing` mutex. | Only clear tokens on 401/403, and route foreground refresh through a shared `api.ts` refresh helper. |
| **BUG-023** | API Client (Mobile) | `api.ts:161` | Missing `?.` on `originalRequest.url` and `includes("/auth/login/")` triggers `logoutCallback()` on Kiosk admin exit 401. | Use `originalRequest?.url?.includes(...)` and exclude Kiosk admin login check from `logoutCallback()`. |
| **BUG-024** | Notifications (Mobile) | `notifications.tsx:98-126,436` | Persists `mobile_push_enabled: true` when OS permission is denied; missing `try/catch` on preference/device mutations. | Abort enabling if `!granted` and wrap handlers in `try/catch`. |
| **BUG-025** | Mobile Build Config | `hrms_mobile/app.json:10-14,37-51` | `plugins` omits `expo-camera` and `expo-location`, and `ios.infoPlist` lacks `NSCameraUsageDescription` / `NSLocationWhenInUseUsageDescription`. | Add `expo-camera` and `expo-location` plugins with iOS usage descriptions. |
| **BUG-026** | Dependencies (Web & Mobile) | `hrms_saas/package-lock.json`, `hrms_mobile/package-lock.json` | Newly published `ws` high-severity DoS advisory (`GHSA-37g9-w4hg-h9qr`) under `socket.io-client` (`3 high` in `hrms_saas`; `3 high, 4 moderate` `--omit=dev` in `hrms_mobile`). | Add `"overrides": { "ws": "^8.23.1" }` (and run `npm audit fix` for `terser` in `hrms_mobile`). |

---

## Low Severity (7)

| ID | Module | File & Line | Problem & Recommended Fix |
|---|---|---|---|
| **BUG-027** | Approvals (Web) | `AttendanceApprovals.jsx:567`, `LeaveApprovals.jsx:608` | `changePageSize` stores string from `<select>` (`Number(size)` fixes it). |
| **BUG-028** | Documents (Web) | `Documents.jsx:153` | Hero card shows `documents.length` (page count) instead of `totalDocs`. |
| **BUG-029** | Team Analytics (Mobile) | `team-analytics.tsx:63-70,229` | Un-debounced `searchQuery` and `All Staff ({members.length})` shows page count instead of `total`. |
| **BUG-030** | Approvals (Mobile) | `approvals.tsx:283-289` | Early `if (loading)` hides the queue toggle bar when switching tabs. |
| **BUG-031** | Team Attendance (Mobile) | `team-attendance.tsx:186` | Appends paginated rows without deduplicating by `employee_id`. |
| **BUG-032** | History (Mobile) | `history.tsx:678` | Register modal checks `=== "--"` instead of `"Pending"` for pending punch-out. |
| **BUG-033** | CORS & SSE (Backend) | `app.js:83-94`, `utils/realtime.js:118` | `isDomainMatch` ignores protocol/port; `addClient` reads `tenant_id` instead of `tenantId`. |

---

## Informational Findings (5)

* **INFO-001:** N+1 DB queries in `leaveService.approvals`, `attendanceService.approvals`, and `teamAttendance` (`node_backend`).
* **INFO-002:** Blocking Redis `KEYS` in `redis.service.js:94-97` and uncapped in-memory `fallbackStore`.
* **INFO-003:** `punch.tsx` / `kiosk.tsx` load Face-API JS & weights from public CDNs at runtime; `kiosk.tsx` 3s reset `setTimeout` is not cleared on unmount.
* **INFO-004:** Unrouted `hrms_saas/src/pages/UploadDocuments.jsx` and legacy local files in `hrms_uploads_data` pending `migrate-uploads-to-cloudinary.js`.
* **INFO-005:** Absent HRMS modules (Payroll, Recruitment, Performance, Expense) are not implemented in this codebase.
