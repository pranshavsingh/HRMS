# HRMS Presentation & Visual User Guide (`HRMS_PRESENTATION/`)

## Deliverables
1. `HRMS_COMPLETE_SOFTWARE_PRESENTATION.pptx` — **57-slide** 16:9 enterprise presentation with annotated genuine screenshots, workflow diagrams, and detailed presenter speaker notes on every slide.
2. `HRMS_FEATURE_COVERAGE_MATRIX.xlsx` — Complete feature-to-slide traceability matrix.
3. `HRMS_SOFTWARE_USER_GUIDE.pdf` — Printable illustrated user manual for HR, Managers, Admins, and Employees.
4. `HRMS_SCREENSHOT_LIBRARY/` — 27 genuine high-resolution (`2160x1350`) Web/Kiosk screenshots captured from the running `hrms_saas` application using synthetic demo data (zero production PII), plus `_annotated/` callout overlays.

## Verified Codebase Inventory (Checked Against Repository)
- **Backend Route Modules:** 19 (`node_backend/src/routes/*.js`)
- **API Route Handlers:** 172
- **Database Tables:** 58 (across `schema.mysql.sql`, `init-mysql.js`, and migrations `001`–`036`)
- **Web Pages (`hrms_saas`):** 33
- **Mobile Screens (`hrms_mobile`):** 22
- **RBAC Roles:** 5 (`superadmin`, `admin`, `hr`, `manager`, `employee`)
- **Architecture:** Single-Company (`SINGLE_COMPANY_ID = 1`), Multi-Site (`workforce_site`, `workforce_employee_site_assignment`, `workforce_site_access`)

## Screenshot Capture Coverage & Pending Items
- **Captured (Genuine `hrms_saas` UI, Synthetic Demo Data):** 27 screenshots across Auth, Dashboards (all 5 roles + Team), Employees (+ Add Employee modal + Documents), Attendance (Punch, History, Monthly Register, Team Attendance, Team Analytics), Approvals (Attendance + Leave), Leave, Shifts & Roster, Holidays, Site Management, Kiosk Management, Reports, Notifications, and Audit Logs.
- **Pending Native Device Capture:** Native `hrms_mobile` (`(tabs)/*`, `profile.tsx`, `notifications.tsx`) and native `kiosk.tsx` screenshots require a physical Android/iOS device or native emulator because `expo-secure-store` and `expo-camera` do not run natively in headless web browsers. Never fabricated.
