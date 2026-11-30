# 12. Cross-Application API Integration Audit

## 1. Contract Alignment Summary
- **Backend ↔ Web (`hrms_saas`)**:
  - `AdminDashboard.jsx:80` calls `GET /attendance/manager-dashboard/` which is restricted to `["manager", "superadmin"]` (`attendance.routes.js:18`) → `403` for `admin` (`HRMS-011`).
  - `Leave.jsx:247` resets `leave_type` to `"casual"` even when `/leave/policy/available-types/` returns tenant-specific codes (`HRMS-015`).
  - `Attendance.jsx:109` swallows `/attendance/status/` failures silently (`HRMS-014`).
- **Backend ↔ Mobile (`hrms_mobile`)**:
  - `leave.tsx:213` resets `leave_type` to `"casual"` (`HRMS-015`).
  - `punch.tsx:484` swallows `/attendance/status/` errors (`HRMS-014`).
  - `eas.json:10` hardcodes `10.0.2.2:8000` for `development` profile (`HRMS-023`).
  - `shifts.tsx:40` subscribes to unemitted `"roster:published"` (`HRMS-022`).
- **All Other Routes**: `company-holidays.api.js`, `time-holidays.api.js`, `face-kiosk.api.js`, `shifts.api.js`, `employees`, `sites`, `notifications`, and `approvals` match mounted backend routes and HTTP methods.
