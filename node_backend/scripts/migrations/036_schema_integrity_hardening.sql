-- ============================================================================
-- HRMS Schema Integrity Hardening (HRMS-017 & HRMS-024)
-- Target: MySQL 8.0+, MariaDB 10+
-- Migration: 036_schema_integrity_hardening.sql
-- Description:
--   1. Aligns accounts_revoked_token.user_id to BIGINT NULL (matching accounts_user.id)
--      and adds FK fk_revoked_token_user.
--   2. Cleans orphaned references and adds missing foreign keys on:
--      - attendance_attendance.shift_version_id -> workforce_shift_version(id)
--      - attendance_attendance.kiosk_device_id  -> workforce_kiosk_device(id)
--      - workforce_shift_swap_request.reviewed_by -> accounts_user(id)
--      - workforce_kiosk_confirmation.site_id   -> workforce_site(id)
--      - workforce_kiosk_confirmation.attendance_id -> attendance_attendance(id)
-- ============================================================================

-- 1. Clean orphaned user_id values in accounts_revoked_token before type alignment & FK
UPDATE accounts_revoked_token rt
LEFT JOIN accounts_user u ON u.id = rt.user_id
SET rt.user_id = NULL
WHERE rt.user_id IS NOT NULL AND u.id IS NULL;

ALTER TABLE accounts_revoked_token
  MODIFY COLUMN user_id BIGINT NULL;

ALTER TABLE accounts_revoked_token
  ADD CONSTRAINT fk_revoked_token_user
    FOREIGN KEY (user_id) REFERENCES accounts_user(id) ON DELETE CASCADE;

-- 2. Clean orphaned shift_version_id and kiosk_device_id in attendance_attendance
UPDATE attendance_attendance a
LEFT JOIN workforce_shift_version sv ON sv.id = a.shift_version_id
SET a.shift_version_id = NULL
WHERE a.shift_version_id IS NOT NULL AND sv.id IS NULL;

UPDATE attendance_attendance a
LEFT JOIN workforce_kiosk_device kd ON kd.id = a.kiosk_device_id
SET a.kiosk_device_id = NULL
WHERE a.kiosk_device_id IS NOT NULL AND kd.id IS NULL;

ALTER TABLE attendance_attendance
  ADD CONSTRAINT fk_att_shift_version
    FOREIGN KEY (shift_version_id) REFERENCES workforce_shift_version(id) ON DELETE SET NULL;

ALTER TABLE attendance_attendance
  ADD CONSTRAINT fk_att_kiosk_device
    FOREIGN KEY (kiosk_device_id) REFERENCES workforce_kiosk_device(id) ON DELETE SET NULL;

-- 3. Clean orphaned reviewed_by in workforce_shift_swap_request
UPDATE workforce_shift_swap_request ssr
LEFT JOIN accounts_user u ON u.id = ssr.reviewed_by
SET ssr.reviewed_by = NULL
WHERE ssr.reviewed_by IS NOT NULL AND u.id IS NULL;

ALTER TABLE workforce_shift_swap_request
  ADD CONSTRAINT fk_wssr_reviewed_by
    FOREIGN KEY (reviewed_by) REFERENCES accounts_user(id) ON DELETE SET NULL;

-- 4. Clean orphaned site_id / attendance_id in workforce_kiosk_confirmation
DELETE wkc FROM workforce_kiosk_confirmation wkc
LEFT JOIN workforce_site ws ON ws.id = wkc.site_id
WHERE ws.id IS NULL;

UPDATE workforce_kiosk_confirmation wkc
LEFT JOIN attendance_attendance a ON a.id = wkc.attendance_id
SET wkc.attendance_id = NULL
WHERE wkc.attendance_id IS NOT NULL AND a.id IS NULL;

ALTER TABLE workforce_kiosk_confirmation
  ADD CONSTRAINT fk_wkc_site
    FOREIGN KEY (site_id) REFERENCES workforce_site(id) ON DELETE RESTRICT;

ALTER TABLE workforce_kiosk_confirmation
  ADD CONSTRAINT fk_wkc_attendance
    FOREIGN KEY (attendance_id) REFERENCES attendance_attendance(id) ON DELETE SET NULL;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- ALTER TABLE workforce_kiosk_confirmation DROP FOREIGN KEY fk_wkc_attendance;
-- ALTER TABLE workforce_kiosk_confirmation DROP FOREIGN KEY fk_wkc_site;
-- ALTER TABLE workforce_shift_swap_request DROP FOREIGN KEY fk_wssr_reviewed_by;
-- ALTER TABLE attendance_attendance DROP FOREIGN KEY fk_att_kiosk_device;
-- ALTER TABLE attendance_attendance DROP FOREIGN KEY fk_att_shift_version;
-- ALTER TABLE accounts_revoked_token DROP FOREIGN KEY fk_revoked_token_user;
-- ALTER TABLE accounts_revoked_token MODIFY COLUMN user_id INT NULL;
