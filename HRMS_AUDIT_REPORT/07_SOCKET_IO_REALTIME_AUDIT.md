# 07. Socket.IO Real-Time Audit

## 1. Architecture Summary
- `node_backend/src/services/realtime.service.js` authenticates Socket.IO connections with JWT HS256 + JTI/session revocation checks + `resolveTenantId`, and auto-joins `user:<id>`, `tenant:<tid>:user:<id>`, `tenant:<tid>`, `tenant:<tid>:role:<role>`, and `manager:<id>`.
- Redis Pub/Sub adapter (`@socket.io/redis-adapter`) is configured when Redis is reachable, with graceful fallback to memory adapter.

## 2. Event Matrix (Backend vs. Web vs. Mobile vs. Persistence)

| Business Action | Backend Event | Web (`hrms_saas`) | Mobile (`hrms_mobile`) | Persistence |
| --- | --- | --- | --- | --- |
| Attendance punch / approval | `attendance_update`, `attendance:punch_in/out` | Subscribed (`Attendance.jsx`, dashboards) | Subscribed (`dashboard.tsx`, `history.tsx`) | `attendance_attendance` |
| Leave apply / action | `leave_update`, `leave_notice` | Subscribed (`Leave.jsx`, `LeaveApprovals.jsx`) | Subscribed (`leave.tsx`, `approvals.tsx`) | `leave_leave` |
| Approval badge counts | `approval:attendance:count-updated`, `approval:leave:count-updated` | Subscribed (`ApprovalCountsContext.jsx`) | Subscribed (`ApprovalCountsContext.tsx`) | DB counts |
| Notifications | `notification:new`, `notification:unread-count`, `notification:read`, `notification:read-all` | Subscribed (`NotificationContext.jsx`) | Subscribed (`NotificationContext.tsx`) | `notifications` |
| Company holidays | `holiday:created/updated/deleted` | Subscribed (`CompanyHolidayCalendar.jsx`) | Subscribed (`holidays.tsx`) | `workforce_company_holiday` |
| Time-based holidays | `time_holiday:updated` | Subscribed (`TimeHolidayAnnouncementsPanel.jsx`) | Subscribed (`holidays.tsx`) | `workforce_time_holiday_announcement` |
| Roster / Schedule | `schedule_update` | Subscribed (`Roster.jsx`) | Subscribed (`shifts.tsx:39`) + dead `roster:published` (`shifts.tsx:40`, `HRMS-022`) | `workforce_roster_*` |
| Session revocation | `session:revoked` | **Duplicate dispatch** (`RealtimeContext.jsx:83-105`, `HRMS-012`) | **Duplicate dispatch** (`RealtimeContext.tsx:94-116`, `HRMS-012`) | `accounts_revoked_token` |

## 3. Confirmed Realtime Bugs
- **`HRMS-012` (P2)**: `session:revoked` fires twice per event on both Web and Mobile (`onAny` + explicit `on("session:revoked")`), and `useRealtime` re-subscribes on every render when inline callbacks are passed.
- **`HRMS-022` (P3)**: Mobile `shifts.tsx:40` subscribes to `"roster:published"`, which backend never emits.
