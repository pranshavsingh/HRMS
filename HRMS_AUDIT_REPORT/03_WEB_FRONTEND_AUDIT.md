# 03. Web Frontend Audit (`hrms_saas`)

## 1. Functional & State Management Bugs
- **`AdminDashboard.jsx:80` (`HRMS-011`)**: Calls `/attendance/manager-dashboard/` which returns `403` for `"admin"` role (silently caught).
- **`Attendance.jsx:109-118` (`HRMS-014`)**: `fetchStatus()` catches errors with `console.error` only, leaving `activePunch = null` and misleadingly showing standby state on API failure.
- **`Attendance.jsx:515-539` (`HRMS-021`)**: `openCamera` `catch` calls `stopCamera()`, clearing `type` before `setCameraState("error")`.
- **`Leave.jsx:247-254` (`HRMS-015`)**: `resetForm()` hardcodes `leave_type: "casual"` instead of the first available policy leave code.
- **`EmployeeDocuments.jsx:205-224` (`HRMS-016`)**: `useEffect` includes `employees` in its dependency array, causing redundant document re-fetches whenever the employee directory updates.
- **`MonthlyRegister.jsx:402-403` (`HRMS-020`)**: Missing fallback on `CODE_CONFIG[selectedCell.code]` in the day detail modal.

## 2. React Hooks & Realtime
- **`RealtimeContext.jsx:175-186` (`HRMS-012`)**: `useRealtime(event, callback)` includes `callback` in `useEffect` dependencies, causing subscribe/unsubscribe churn on every render across `AttendanceApprovals.jsx`, `LeaveApprovals.jsx`, `Reports.jsx`, `MonthlyRegister.jsx`, `Shifts.jsx`, and dashboards.
- **`RealtimeContext.jsx:83-105` (`HRMS-012`)**: `session:revoked` is dispatched by both `socket.onAny` and `socket.on("session:revoked")`.

## 3. Build & Lint
- `npm run build`: **PASS** (`1899` modules; main chunk `2,309.62 kB` — bundle splitting opportunity).
- `npm run lint`: **PASS** (0 errors).
