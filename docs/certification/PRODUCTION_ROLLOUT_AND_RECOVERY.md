# Production rollout and recovery

These repository changes require deployment configuration before activation.

## Configure and test in staging

1. Supply a dedicated FACE_DESCRIPTOR_ENCRYPTION_KEY of at least 32 characters. Keep it independent of JWT_SECRET and OTP_SECRET.
2. Supply BACKUP_ENCRYPTION_KEY, BACKUP_ALERT_WEBHOOK_URL and BACKUP_REMOTE. The remote uses the form offsite:bucket/prefix.
3. Supply BACKUP_S3_PROVIDER, BACKUP_S3_ENDPOINT, BACKUP_S3_REGION, BACKUP_S3_ACCESS_KEY_ID and BACKUP_S3_SECRET_ACCESS_KEY using the deployment secret store. The worker uses rclone's S3-compatible remote.
4. Enable bucket versioning and configure remote lifecycle retention to match the recovery policy. Local BACKUP_RETENTION_DAYS does not delete remote recovery points.
5. Preserve the backup key in a separate recovery secret store. Send a deliberate failed backup in staging and verify the alert arrives.
6. The existing daily 02:00 Asia/Kolkata backup now transfers each verified encrypted backup and its checksum offsite. An offsite failure fails the job and retains the verified local encrypted artifact.

## Migrate existing face records

Use a maintenance window with enrollment and kiosk traffic stopped. Take and verify a database backup first.

Identify the secret actually used by the previous deployment. It is its dedicated face key if configured, otherwise the JWT secret used when the records were encrypted. Preserve this secret for rollback.

Supply FACE_ROTATION_OLD_KEY with that existing secret and FACE_DESCRIPTOR_ENCRYPTION_KEY with the new dedicated secret through the secret store. Run from node_backend.

    node scripts/rotate-face-key.js
    node scripts/rotate-face-key.js --apply

The default run validates every record without changing it. Apply runs in one transaction, locks the records, and rolls everything back if any record cannot be decrypted. Already migrated records are recognized for retries. Mixed historical unknown keys require recovery of those keys before proceeding.

Deploy all API replicas with the new key before reopening traffic. Verify existing face enrollments, then rotate JWT_SECRET and verify face matching again. This JWT rotation invalidates existing login tokens.

For rollback, stop traffic, reverse the old and new face secret values, run the dry run and apply again, then restore the previous application key configuration. Retain the pre-migration database backup until validation is complete.

## Verify an offsite recovery copy

Download a matching encrypted artifact and checksum from the configured bucket using rclone copyto. Supply RESTORE_BACKUP_FILE with the local encrypted file path, BACKUP_ENCRYPTION_KEY with its recovery key, and an unused DISPOSABLE_RESTORE_DB name starting with hrms_restore_.

Run against an isolated staging MySQL instance.

    node scripts/backup-restore-drill.js

The drill refuses an existing target database and only deletes a database it created. For supplied backups it verifies the required checksum, encryption integrity, schema and readable core tables. Reconcile business totals against the backup's source snapshot separately. The CI fresh-backup drill also compares core row counts against its idle source database.

Record the artifact timestamp, time recovered, recovered attendance/leave/user totals, recovery duration and elapsed time since the last recoverable backup.

## Release checks

Production image publication depends on the reusable security workflow and the main validation job. The deployment check requires database/Redis readiness and the expected commit revision from the API, plus the matching web release marker.

Alternate sslip.io HTTP routes redirect to the existing HTTPS sseone.io domains while preserving the path. Verify the proxy labels in staging.

Before production approval, record the exact image revisions and verify role permissions, attendance and leave workflows, network recovery, mobile camera/GPS, accessibility, peak-load performance, monitoring alerts and deployment rollback. Native device testing and actual offsite restore evidence remain required.
