-- ============================================================================
-- Migration: 034_time_based_holiday_announcements.sql
-- Description: On-Demand / Same-Day Time-Based Holiday Announcement System.
--              Adds announcement table, site scope mapping table, and
--              attendance calculation snapshot columns for historical auditability.
-- Target: MariaDB 10.6+ / MySQL 8.0+
-- ============================================================================

CREATE TABLE IF NOT EXISTS workforce_time_holiday_announcement (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  title VARCHAR(255) NOT NULL,
  description VARCHAR(1000) NOT NULL,
  holiday_date DATE NOT NULL,
  effective_start_time TIME NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  scope_type ENUM('all_sites', 'single_site', 'selected_sites') NOT NULL DEFAULT 'all_sites',
  status ENUM('draft', 'scheduled', 'published', 'cancelled') NOT NULL DEFAULT 'draft',
  scheduled_publish_at DATETIME NULL,
  published_at DATETIME NULL,
  published_by BIGINT NULL,
  cancelled_at DATETIME NULL,
  cancelled_by BIGINT NULL,
  cancellation_reason VARCHAR(1000) NULL,
  created_by BIGINT NOT NULL,
  updated_by BIGINT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_wtha_tenant_date_status (tenant_id, holiday_date, status),
  INDEX idx_wtha_tenant_status_sched (tenant_id, status, scheduled_publish_at, holiday_date),
  CONSTRAINT fk_wtha_tenant FOREIGN KEY (tenant_id)
    REFERENCES workforce_tenant(id) ON DELETE RESTRICT,
  CONSTRAINT fk_wtha_created_by FOREIGN KEY (created_by)
    REFERENCES accounts_user(id) ON DELETE RESTRICT,
  CONSTRAINT fk_wtha_updated_by FOREIGN KEY (updated_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL,
  CONSTRAINT fk_wtha_published_by FOREIGN KEY (published_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL,
  CONSTRAINT fk_wtha_cancelled_by FOREIGN KEY (cancelled_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workforce_time_holiday_announcement_site (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  announcement_id BIGINT NOT NULL,
  site_id BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wthas_ann_site (announcement_id, site_id),
  INDEX idx_wthas_tenant_site_ann (tenant_id, site_id, announcement_id),
  CONSTRAINT fk_wthas_announcement FOREIGN KEY (announcement_id)
    REFERENCES workforce_time_holiday_announcement(id) ON DELETE CASCADE,
  CONSTRAINT fk_wthas_site FOREIGN KEY (tenant_id, site_id)
    REFERENCES workforce_site(tenant_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE attendance_attendance
  ADD COLUMN IF NOT EXISTS time_holiday_announcement_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS effective_shift_end_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS required_net_minutes INT NULL,
  ADD COLUMN IF NOT EXISTS actual_net_minutes INT NULL,
  ADD COLUMN IF NOT EXISTS holiday_cutoff_applied TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS holiday_calculation_snapshot TEXT NULL,
  ADD INDEX IF NOT EXISTS idx_att_tenant_time_holiday (tenant_id, time_holiday_announcement_id);

SET @fk_att_time_holiday_exists = (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'attendance_attendance'
    AND CONSTRAINT_NAME = 'fk_att_time_holiday_announcement'
    AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @fk_att_time_holiday_sql = IF(
  @fk_att_time_holiday_exists = 0,
  'ALTER TABLE attendance_attendance ADD CONSTRAINT fk_att_time_holiday_announcement FOREIGN KEY (time_holiday_announcement_id) REFERENCES workforce_time_holiday_announcement(id) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE fk_att_time_holiday_stmt FROM @fk_att_time_holiday_sql;
EXECUTE fk_att_time_holiday_stmt;
DEALLOCATE PREPARE fk_att_time_holiday_stmt;
