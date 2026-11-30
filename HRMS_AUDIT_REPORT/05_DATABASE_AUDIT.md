# 05. Database Audit (`migrations/001`–`035` & SQL Queries)

## 1. Migration & Engine Compatibility (`HRMS-006`, `HRMS-024`)
- **`033_push_production_blockers.sql:20-22`**: `DROP INDEX uq_push_token` is non-idempotent (`run-migrations.js:411-416` does not catch error `1091`).
- **MariaDB vs. MySQL 8.0**: 14 migrations (`014`–`035`) use `ADD COLUMN IF NOT EXISTS` / `ADD INDEX IF NOT EXISTS`, which are MariaDB extensions rejected by native MySQL 8.0 (`docker-compose.prod.yml:8` uses `mysql:8.0`). They only succeed via `run-migrations.js:354-406` regex rewriting.
- **Zero Rollback Scripts (`HRMS-024`)**: None of the 35 migrations contain `-- ROLLBACK` / `-- DOWN` SQL.
- **Schema Drift**: `scripts/schema.mysql.sql` embeds `001`–`005`, requiring special-case bypasses in `run-migrations.js:448-486`.

## 2. Foreign Keys & Tenant Constraints (`HRMS-002`, `HRMS-017`)
- `018_workforce_sites.sql:95`: `fk_leave_site` references `workforce_site(id)` instead of `workforce_site(tenant_id, id)`.
- `023_accounts_revoked_tokens.sql:12`: `user_id` is `INT` (mismatch with `accounts_user.id` `BIGINT`) with no FK and no `tenant_id`.
- `026` & `032`: `notifications.tenant_id`, `notification_push_tokens.tenant_id`, `notification_preferences.tenant_id` lack FKs to `workforce_tenant(id)`.
- Missing FKs on `attendance_attendance.shift_version_id` (`012:31`), `attendance_attendance.kiosk_device_id` (`035:147`), `workforce_shift_swap_request.reviewed_by` (`011:69`), and `workforce_kiosk_confirmation.site_id`/`attendance_id` (`035:125, 133`).
