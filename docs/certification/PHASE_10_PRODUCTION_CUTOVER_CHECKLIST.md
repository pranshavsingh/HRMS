# PHASE 10 — PRODUCTION CUTOVER CHECKLIST

Do **not** proceed with production cutover until every gate below is checked off.

## 1. Pre-Cutover Mandatory Gates
- [ ] `PHASE_10_STAGING_VERIFICATION_CHECKLIST.md` 100% passed on staging.
- [ ] GitHub Actions `production-cicd.yml` `validate` job green (including double `db:migrate`, `backup-restore-drill.js`, `test:unit`, `test:auth`, `test:security`, `test:phase2`, `test:phase3`, web lint/build, mobile `tsc`/lint, `docker compose config`, and Nginx `curl -I`).
- [ ] Physical Android device QA signed off.
- [ ] Offsite backup replication configured and tested with an offsite restore drill.

## 2. Production Host Preparation
- [ ] Verify external Docker volumes exist: `hrms_mysql_data`, `hrms_redis_data`, `hrms_uploads_data`, and **`hrms_backups_data`** (`docker volume create hrms_backups_data`).
- [ ] Verify `.env` / Coolify secrets are set (no placeholders): `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`, `JWT_SECRET`, `OTP_SECRET`, `OUTBOX_ENCRYPTION_KEY`, `BACKUP_ENCRYPTION_KEY`, `BACKUP_ALERT_WEBHOOK_URL`, `CRON_TIMEZONE=Asia/Kolkata`.
- [ ] Escrow `BACKUP_ENCRYPTION_KEY` in external secret vault.
- [ ] Confirm `phpmyadmin` is not started (`--profile debug` omitted).

## 3. Cutover Execution
1. Take a pre-deployment full encrypted backup on the current production DB and verify its `.sha256` checksum.
2. Pull new GHCR images (`backend`, `worker`, `frontend`).
3. Start `backend` (which runs `npm run db:migrate` cleanly via `docker-entrypoint.sh`) and verify `/health` is `healthy`.
4. Start `worker` and verify `:8001/health` is `healthy`.
5. Start `frontend` and verify HTTPS + Nginx security headers (`curl -I`).
6. Run read-only smoke checks: Admin/HR/Manager/Employee login, attendance status, leave balances, Socket.IO connection.

## 4. Rollback Plan
- If any post-cutover healthcheck or smoke test fails:
  1. Revert image tag `HRMS_IMAGE_TAG` to previous known-good release and restart `backend`, `worker`, `frontend`.
  2. If migration `036_schema_integrity_hardening.sql` must be reverted, execute its documented `-- ROLLBACK` statements in reverse FK order.
  3. If data restoration is required, follow `PHASE_10_DISASTER_RECOVERY_RUNBOOK.md`.
