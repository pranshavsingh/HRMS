# Complete Feature & Functionality Matrix — HRMS SaaS

**Status Legend:**
* **Fully Functional** — Implemented end-to-end and verified via tests or code contract.
* **Partially Functional** — Core flow works, but has confirmed defects in edge cases, UI controls, or secondary paths.
* **Non-Functional** — Primary flow crashes or is unusable.
* **Not Implemented** — Module/feature does not exist in this codebase.
* **Not Verified** — Implemented, but requires physical device, external credentials (Cloudinary/Expo Push/SMTP), or live container runtime to verify end-to-end.

---

## 1. Employee Management
| Feature | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Backend (`node_backend`) | Status | Linked Bugs |
|---|---|---|---|---|---|
| Employee creation & onboarding | `Employees.jsx` | `employees.tsx` | `POST /v1/auth/employees/` | **Partially Functional** | BUG-008 |
| Employee editing & profile | `Employees.jsx` | `employees.tsx`, `profile.tsx` | `PUT/PATCH /v1/auth/employees/:id` | **Fully Functional** | — |
| Employee activation/deactivation | `Employees.jsx` | `employees.tsx` | `PATCH /v1/auth/employees/:id/status` | **Fully Functional** | — |
| Employee documents (upload/signed URL) | `Documents.jsx`, `EmployeeDocuments.jsx` | `documents.tsx`, `my-documents.tsx` | `/v1/auth/documents/*`, `/api/documents/:id` | **Partially Functional** | BUG-003, BUG-008, BUG-016, BUG-028 |
| Employee search & filters | `Employees.jsx` | `employees.tsx` | `GET /v1/auth/employees/` | **Partially Functional** | BUG-008 |

## 2. Attendance Management
| Feature | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Backend (`node_backend`) | Status | Linked Bugs |
|---|---|---|---|---|---|
| Mobile Punch-In / Punch-Out | `Attendance.jsx` | `(tabs)/punch.tsx` | `POST /v1/attendance/punch-in/`, `punch-out/` | **Partially Functional** | BUG-005 |
| Face Enrollment & Verification | `FaceEnrollmentModal.jsx`, `Attendance.jsx` | `punch.tsx`, `kiosk.tsx` | `/v1/workforce/face-profiles/*` | **Partially Functional** | BUG-017, INFO-003 |
| Plant Kiosk (QR Pair, Face Scan, PIN) | `KioskManagementPanel.jsx` | `kiosk.tsx` | `/v1/attendance/kiosk/*`, `/v1/workforce/kiosks/*` | **Partially Functional** | BUG-004 |
| GPS & Geofencing | `Attendance.jsx`, `SiteManagement.jsx` | `punch.tsx`, `locationService.ts` | `validateAndClassifyGpsTelemetry`, `isOutsideAllottedArea` | **Partially Functional** | BUG-025 |
| Attendance History & Monthly Register | `AttendanceHistory.jsx`, `MonthlyRegister.jsx` | `history.tsx` | `/v1/attendance/history/`, `my-monthly-register/` | **Partially Functional** | BUG-007, BUG-032 |
| Attendance Approvals & Regularization | `AttendanceApprovals.jsx`, `AttendanceHistory.jsx` | `approvals.tsx` | `/v1/attendance/approvals/*`, `regularize/` | **Partially Functional** | BUG-011, BUG-014, BUG-027, BUG-030 |
| Shift-based attendance (late/early/OT) | `Attendance.jsx` | `punch.tsx`, `history.tsx` | `shift-attendance.service.js` | **Fully Functional** | — |

## 3. Leave Management
| Feature | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Backend (`node_backend`) | Status | Linked Bugs |
|---|---|---|---|---|---|
| Leave application | `Leave.jsx` | `(tabs)/leave.tsx` | `POST /v1/leave/apply/` | **Partially Functional** | BUG-015, BUG-018 |
| Leave approval & rejection | `LeaveApprovals.jsx` | `(tabs)/approvals.tsx` | `POST /v1/leave/action/:id/` | **Fully Functional** | BUG-027, BUG-030 |
| Leave balances & financial year policies | `CompanyLeavePolicy.jsx` | `leave.tsx` | `/v1/leave/policy/*` | **Fully Functional** | — |
| Leave cancellation & history | `Leave.jsx` | `leave.tsx` | `/v1/leave/cancel/:id/`, `my-leaves/` | **Fully Functional** | — |

## 4. Shift, Roster & Holiday Management
| Feature | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Backend (`node_backend`) | Status | Linked Bugs |
|---|---|---|---|---|---|
| Shift CRUD & versioning | `Shifts.jsx` | `(tabs)/shifts.tsx` | `/v1/workforce/shifts/*` | **Fully Functional** | — |
| Shift assignment & rotations | `Shifts.jsx`, `Roster.jsx` | `shifts.tsx` | `/v1/workforce/assignments/*`, `rotations/*` | **Fully Functional** | — |
| Roster scheduling & weekly-off policies | `Roster.jsx`, `Shifts.jsx` | `shifts.tsx` | `/v1/workforce/rosters/*`, `weekly-off-policies/*` | **Fully Functional** | — |
| Company & time-based holidays (overnight) | `CompanyHolidayCalendar.jsx`, `TimeHolidayAnnouncementsPanel.jsx` | `holidays.tsx` | `/v1/workforce/holidays/*`, `time-holidays/*` | **Fully Functional** | — |

## 5. Reports & Analytics
| Feature | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Backend (`node_backend`) | Status | Linked Bugs |
|---|---|---|---|---|---|
| Employee / HR / Admin Dashboards | `EmployeeDashboard.jsx`, `HRDashboard.jsx`, `AdminDashboard.jsx` | `dashboard.tsx` | `/v1/attendance/dashboard/`, `hr-dashboard/`, `admin/summary/` | **Partially Functional** | BUG-009, BUG-010, BUG-020 |
| Manager Dashboard | `ManagerDashboard.jsx` | `dashboard.tsx` | `/v1/manager/*`, `/v1/attendance/dashboard/` | **Non-Functional** (crashes when manager has attendance rows) | BUG-001 |
| Team Attendance & Analytics | `TeamAttendance.jsx`, `TeamAnalytics.jsx`, `TeamDashboard.jsx` | `team-attendance.tsx`, `team-analytics.tsx` | `/v1/attendance/team-attendance/`, `team-analytics/` | **Partially Functional** | BUG-019, BUG-021, BUG-029, BUG-031 |
| Reports & CSV Exports | `Reports.jsx`, `AuditLogs.jsx` | `reports.tsx` (`href: null`) | `/v1/attendance/reports/`, `/v1/auth/audit-logs/` | **Fully Functional** | — |

## 6. Notifications & Realtime
| Feature | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Backend (`node_backend`) | Status | Linked Bugs |
|---|---|---|---|---|---|
| In-app notifications & pagination | `Notifications.jsx`, `NotificationBell.jsx` | `notifications.tsx` | `/v1/notifications/*` | **Partially Functional** | BUG-006 |
| Notification preferences & devices | `Notifications.jsx` | `notifications.tsx` | `/v1/notifications/preferences/`, `push-token` | **Partially Functional** | BUG-024 |
| Web Push (VAPID) & Mobile Expo Push | `webPushService.js` | `NotificationContext.tsx` | `push.service.js`, `cron.js` | **Not Verified** (requires live VAPID/Expo credentials) | — |
| Realtime Socket.IO + Redis Pub/Sub | `RealtimeContext.jsx` | `RealtimeContext.tsx` | `realtime.service.js` | **Partially Functional** | BUG-002 |

## 7. Authentication, Organization & Administration
| Feature | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Backend (`node_backend`) | Status | Linked Bugs |
|---|---|---|---|---|---|
| Login, Logout & Dual-mode JWT/RTR | `Login.jsx`, `AuthContext.jsx` | `index.tsx`, `AuthContext.tsx`, `api.ts` | `/v1/auth/login/`, `refresh/`, `logout/` | **Partially Functional** | BUG-002, BUG-013, BUG-022, BUG-023 |
| Forgot Password OTP Flow | `Login.jsx` | `index.tsx` | `/v1/auth/forgot-password/*` | **Partially Functional** | BUG-012, BUG-013 |
| Site Management & Company Policies | `SiteManagement.jsx`, `Shifts.jsx` | — | `/v1/workforce/sites/*`, `policies/*` | **Fully Functional** | — |
| Audit Logs & Dead-Letter Replay | `AuditLogs.jsx` | `audit-logs.tsx` | `/v1/auth/audit-logs/` | **Fully Functional** | — |
| Multi-tenancy | Single-company (`SINGLE_COMPANY_ID=1`) | Single-company | `tenant.js` | **Not Implemented** (intentionally single-company) | BUG-033 |

## 8. Absent HRMS Modules (Not Implemented)
* **Payroll Management** (Salary structures, earnings, deductions, tax, payroll runs, payslips, approvals, history, revisions): **Not Implemented** (0/9 features).
* **Recruitment** (Job postings, candidates, applications, interviews, status): **Not Implemented** (0/5 features).
* **Performance Management** (Reviews, KPIs, appraisals, goals, feedback): **Not Implemented** (0/5 features).
* **Expense Management** (Submissions, receipts, approvals, reimbursements): **Not Implemented** (0/4 features).

## 9. Not Verified (External / Physical Hardware Dependencies)
1. Live Cloudinary direct uploads from physical Android/iOS camera (`punch.tsx`).
2. Live Expo Push & Web Push VAPID delivery on physical devices.
3. Live SMTP OTP email delivery in production.
4. Multi-instance Docker Compose `migrate` + 2x `backend` replica startup on VPS (Redis Pub/Sub tests skipped locally because local Redis is offline).
5. iOS native build & App Store permission prompts (`app.json` missing `Info.plist` usage descriptions).
