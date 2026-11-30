# 13. Test Coverage & Test Quality Audit

## 1. Automated Test Inventory (`node_backend/tests/` — 113 files)
- **E2E & Phase 1–3 Suites**: 49 E2E files (`e2e/`), 5 security files (`security/`), 3 Phase 2 files, 9 Phase 3 files.
- **Bug Regression Suites (`bugs/`)**: 26 files — 5 are pure `fs.readFileSync` substring checks, 18 are hybrid `readFileSync` + DB/service, 4 are DB/service-only.
- **Domain & Stage Suites**: 13 files (`attendance/`, `auth/`, `holidays/`, `leave/`, `notifications/`, `realtime/`, `test_stage2–4.mjs`).

## 2. Executed Checks During This Audit
- `node_backend`: `npm run check` (**PASS**), `tests/attendance/face_kiosk.test.js` (**7/7 PASS**, mocked DB), `tests/holidays/time_based_holiday.test.js` (**15/15 PASS**, mocked DB).
- `hrms_saas`: `npm run build` (**PASS**), `npm run lint` (**PASS**, 0 errors).
- `hrms_mobile`: `npx tsc --noEmit` (**PASS**, 0 errors), `npm run lint` (**0 errors, 71 warnings**).

## 3. Coverage & Quality Gaps (`HRMS-019`)
- **CI Execution Gap**: `production-cicd.yml` skips `test:e2e`, `bugs/*`, `attendance/*`, `holidays/*`, `notifications/*`, `realtime/*`, and `test_stage*.mjs`. `security.yml` omits 24 of 26 `bugs/*.test.js` files and all domain suites.
- **Mocked / False-Confidence Tests**: `attendance/my_monthly_register.test.js:30-100` tests a local mock Express route returning hardcoded JSON instead of `attendanceService.myMonthlyRegister`.
- **Forced `process.exit(0)`**: 11 `bugs/*.test.js` files call `process.exit(0)` in `after()`, masking leaked DB/Redis handles.
- **CWD-Fragile Paths**: `bugs/attendance_approval_bugs.test.js:37, 57, 65, 77` fails when run from `node_backend/`.
- **Web & Mobile**: Zero automated unit/component/E2E tests exist in `hrms_saas` or `hrms_mobile`.
