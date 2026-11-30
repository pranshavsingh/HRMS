-- ============================================================================
-- Migration: 035_face_recognition_kiosk.sql
-- Description: Plant Kiosk Face Recognition Attendance System.
--              Adds biometric consent, encrypted face descriptors, kiosk
--              devices, one-time pairing codes, employee kiosk PINs,
--              short-lived punch confirmations, and attendance_attendance
--              kiosk source columns.
-- Target: MariaDB 10.6+ / MySQL 8.0+
-- ============================================================================

CREATE TABLE IF NOT EXISTS workforce_biometric_consent (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  policy_version VARCHAR(64) NOT NULL DEFAULT 'v1.0',
  consent_status ENUM('granted', 'revoked') NOT NULL DEFAULT 'granted',
  consent_timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revocation_timestamp DATETIME NULL,
  recorded_by BIGINT NULL,
  ip_address VARCHAR(45) NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_wbc_tenant_user (tenant_id, user_id, consent_status),
  CONSTRAINT fk_wbc_tenant_user FOREIGN KEY (tenant_id, user_id)
    REFERENCES workforce_user_tenant(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_wbc_recorded_by FOREIGN KEY (recorded_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workforce_employee_face_profile (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  consent_id BIGINT NULL,
  descriptor_encrypted TEXT NOT NULL,
  descriptor_iv VARCHAR(64) NOT NULL,
  descriptor_auth_tag VARCHAR(64) NOT NULL,
  model_version VARCHAR(64) NOT NULL DEFAULT 'vladmandic_face_recognition_v1',
  quality_score DECIMAL(5,2) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  enrolled_by BIGINT NULL,
  revoked_by BIGINT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wefp_tenant_user (tenant_id, user_id),
  INDEX idx_wefp_tenant_active (tenant_id, is_active),
  CONSTRAINT fk_wefp_tenant_user FOREIGN KEY (tenant_id, user_id)
    REFERENCES workforce_user_tenant(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_wefp_consent FOREIGN KEY (consent_id)
    REFERENCES workforce_biometric_consent(id) ON DELETE SET NULL,
  CONSTRAINT fk_wefp_enrolled_by FOREIGN KEY (enrolled_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL,
  CONSTRAINT fk_wefp_revoked_by FOREIGN KEY (revoked_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workforce_kiosk_device (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  site_id BIGINT NOT NULL,
  device_name VARCHAR(150) NOT NULL,
  device_token_hash VARCHAR(128) NULL,
  token_version INT NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  paired_at DATETIME NULL,
  revoked_at DATETIME NULL,
  revoked_by BIGINT NULL,
  last_seen_at DATETIME NULL,
  last_punch_at DATETIME NULL,
  created_by BIGINT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wkd_token_hash (device_token_hash),
  INDEX idx_wkd_tenant_site (tenant_id, site_id, is_active),
  CONSTRAINT fk_wkd_site FOREIGN KEY (tenant_id, site_id)
    REFERENCES workforce_site(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_wkd_created_by FOREIGN KEY (created_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL,
  CONSTRAINT fk_wkd_revoked_by FOREIGN KEY (revoked_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workforce_kiosk_pairing_code (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  kiosk_device_id BIGINT NOT NULL,
  pairing_code_hash VARCHAR(128) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_by BIGINT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wkpc_hash (pairing_code_hash),
  INDEX idx_wkpc_device (kiosk_device_id, expires_at, used_at),
  CONSTRAINT fk_wkpc_device FOREIGN KEY (kiosk_device_id)
    REFERENCES workforce_kiosk_device(id) ON DELETE CASCADE,
  CONSTRAINT fk_wkpc_created_by FOREIGN KEY (created_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workforce_employee_kiosk_pin (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  pin_hash VARCHAR(255) NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_by BIGINT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wekp_tenant_user (tenant_id, user_id),
  CONSTRAINT fk_wekp_tenant_user FOREIGN KEY (tenant_id, user_id)
    REFERENCES workforce_user_tenant(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_wekp_updated_by FOREIGN KEY (updated_by)
    REFERENCES accounts_user(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workforce_kiosk_confirmation (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  transaction_id VARCHAR(64) NOT NULL,
  tenant_id BIGINT NOT NULL,
  kiosk_device_id BIGINT NOT NULL,
  site_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  detected_action ENUM('punch_in', 'punch_out') NOT NULL,
  auth_method ENUM('face', 'pin') NOT NULL,
  face_match_distance DECIMAL(6,4) NULL,
  status ENUM('pending', 'confirmed', 'cancelled', 'expired') NOT NULL DEFAULT 'pending',
  expires_at DATETIME NOT NULL,
  confirmed_at DATETIME NULL,
  attendance_id BIGINT NULL,
  idempotency_key VARCHAR(128) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wkc_tx_id (transaction_id),
  UNIQUE KEY uq_wkc_idempotency (kiosk_device_id, idempotency_key),
  INDEX idx_wkc_lookup (tenant_id, kiosk_device_id, user_id, status, expires_at),
  CONSTRAINT fk_wkc_device FOREIGN KEY (kiosk_device_id)
    REFERENCES workforce_kiosk_device(id) ON DELETE CASCADE,
  CONSTRAINT fk_wkc_tenant_user FOREIGN KEY (tenant_id, user_id)
    REFERENCES workforce_user_tenant(tenant_id, user_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE attendance_attendance
  ADD COLUMN IF NOT EXISTS punch_source ENUM('mobile', 'web', 'kiosk') NOT NULL DEFAULT 'mobile',
  ADD COLUMN IF NOT EXISTS kiosk_device_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS face_match_distance DECIMAL(6,4) NULL,
  ADD INDEX IF NOT EXISTS idx_att_kiosk_device (kiosk_device_id);
