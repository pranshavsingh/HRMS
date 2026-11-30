# 08. Attendance & HRMS Business Logic Audit

## 1. Confirmed Business Logic Bugs
1. **Gross vs. Net Working Hours Discrepancy (`HRMS-003` — P1)**:
   - `shiftAttendanceService.evaluatePunchOut()` (`shift-attendance.service.js:595-610`) computes `total_hours` net of unpaid breaks and stores it in `attendance_attendance.total_hours`.
   - However, `toHours(punchIn, punchOut, status)` (`attendance.service.js:94-100`) calculates `(outDate - inDate) / 3600000` (gross hours) and ignores `a.total_hours`. Consequently, `monthlyRegister`, `myMonthlyRegister`, `teamAnalytics`, and `attendanceSummary` report 9.0h instead of 8.0h for a 9–6 shift with a 1h unpaid lunch.
2. **Leave Approval Overwrites Attendance Evidence (`HRMS-004` — P1)**:
   - `attendanceRepository.insertOrUpdateLeaveAttendance()` (`attendance.repository.js:340-355`) unconditionally clears `punch_in_time`, `punch_out_time`, photos, and GPS when a leave is approved on a date that already has an attendance row.
3. **Regularization Timezone & Geofence Bugs (`HRMS-005` — P1)**:
   - `attendanceService.regularizeAttendance()` (`attendance.service.js:2734`) hardcodes `+05:30` (IST) and (`line 2764`) forces `is_outside_location: 1`.
   - `approvalAction()` (`attendance.service.js:1278`) recomputes `total_hours` and `early_departure_minutes` on approval, but does not update `punctuality_status`.

## 2. Time-Based Holiday & Kiosk Integration Review
- `shiftAttendanceService.resolveApplicableTimeHoliday()` and `getAttendanceShortfallMetrics()` correctly compute `min(normalShiftEnd, holidayCutoff)`, overlapping unpaid breaks, overnight next-day cutoffs, and leave no-punch days as `A` (Full-Day Absent).
- `faceRecognitionService` delegates confirmed kiosk punches to `attendanceService.punchIn` / `punchOut` without duplicating shift/break/holiday logic.
- **Limitation**: Migrations `034` and `035` have not been executed against a live local DB in this environment (verified via mocked/HTTP tests only).
