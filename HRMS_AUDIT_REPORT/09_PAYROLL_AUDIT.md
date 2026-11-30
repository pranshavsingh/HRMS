# 09. Payroll Audit

## 1. Findings (`HRMS-025` — P4)
- **No Dedicated Payroll Engine Exists**: Repository-wide search across `node_backend/src` and `node_backend/scripts/migrations` confirms there are **no payroll tables, no salary structure schemas, no tax/deduction engines, no payslip generators, and no `/payroll` API routes**.
- **Existing Payroll References**:
  - `node_backend/src/middleware/auth.js:123`: `restrictMobileDataExport` blocks mobile exports of employee data, payroll, and documents.
  - `hrms_saas/src/pages/Reports.jsx:189`: Labels the monthly attendance register export UI as *"monthly attendance registries and payroll reports"*.
- **Strict Payroll Boundary Verification**:
  - Neither the Time-Based Holiday feature (`034`) nor the Plant Kiosk Face Recognition feature (`035`) introduces or modifies any payroll tables, APIs, or salary calculations.
  - Note: Because `Reports.jsx` exports data from `monthlyRegister` / `attendanceSummary`, `HRMS-003` (`toHours()` reporting gross hours instead of net `total_hours`) would affect downstream external payroll imports if `work_hours` is consumed.
