# PHASE 10 — DISASTER RECOVERY RUNBOOK

## 1. Backup Architecture
- **Generator:** `node_backend/src/utils/backup.js` (`runDatabaseBackup()`), scheduled daily at `02:00` (`CRON_TIMEZONE`, default `Asia/Kolkata`) inside the `worker` container with Redis Lua advisory lock `hrms:cron:lock:db_backup`.
- **Tooling:** `mysqldump` (`mariadb-client` in `node_backend/Dockerfile`) with `--single-transaction --routines --triggers --events --hex-blob` and password passed via `MYSQL_PWD` environment variable.
- **Artifact Format:** `hrms_backup_<timestamp>.sql.gz.enc` (gzipped + AES-256-GCM with `HRMSENC1` header) + `.sha256` checksum manifest, stored in persistent Docker volume `hrms_backups_data` (`/app/backups`).
- **Retention & Alerting:** `BACKUP_RETENTION_DAYS` (default `30` days). Failures trigger `BACKUP_ALERT_WEBHOOK_URL` if configured.

## 2. Encryption Key Recovery & Escrow Procedure
- `BACKUP_ENCRYPTION_KEY` is required to decrypt `.sql.gz.enc` backups.
- **Mandatory Rule:** Store a copy of `BACKUP_ENCRYPTION_KEY` in the organization's password manager / secret vault **outside** the production host. Loss of `BACKUP_ENCRYPTION_KEY` makes encrypted backups unrecoverable.
- **Key Rotation:** Before rotating `BACKUP_ENCRYPTION_KEY`, retain the previous key in the vault until all backups created with that key exceed `BACKUP_RETENTION_DAYS` (30 days).

## 3. Offsite Replication
- On the Docker host, configure a scheduled sync (e.g., `rclone sync` or `aws s3 sync`) of the `hrms_backups_data` mountpoint to an encrypted offsite bucket (S3 / Cloudflare R2 / Backblaze B2) with object versioning enabled.

## 4. Restoration Procedure (Step-by-Step)
1. **Verify Checksum:**
   ```bash
   sha256sum -c hrms_backup_<timestamp>.sql.gz.enc.sha256
   ```
2. **Decrypt & Decompress (into a clean staging/recovery host):**
   - Use `decryptFileAesGcm()` from `node_backend/src/utils/backup.js` with `BACKUP_ENCRYPTION_KEY` to produce `.sql.gz`, then `gunzip` to `.sql`.
3. **Restore into Target Database:**
   ```bash
   MYSQL_PWD="<db-password>" mysql --host=<host> --port=3306 --user=<user> <target_db> < restored.sql
   ```
4. **Verify Integrity:**
   - Compare table counts and foreign keys (`information_schema.TABLE_CONSTRAINTS`), and verify `accounts_user`, `attendance_attendance`, `leave_leave`, `workforce_site`, `workforce_company_holiday`, `workforce_kiosk_device`, and `notifications`.
   - Run `npm run db:migrate` to ensure `schema_migrations` is current.
5. **Uploads Recovery:** Restore `hrms_uploads_data` (`/app/src/uploads`) from the corresponding host volume snapshot.
6. **Redis:** Ephemeral cache/rate-limit/queue state; restart `redis` healthy and let `outbox-dispatcher` / `reconciliation.service.js` recover any pending outbox events.
