# PHASE 10 — STAGING VERIFICATION CHECKLIST

Execute every check below on a **disposable staging environment** (Docker + MySQL 8.0 + Redis 7 + Nginx) before production cutover. Never run against production.

## 1. Database & Migrations (`node_backend`)
- [ ] Start disposable `mysql:8.0` and `redis:7-alpine`.
- [ ] Run `npm run db:init:mysql` (verify exit code 0).
- [ ] Run `npm run db:migrate` (verify `001` through `036` apply cleanly).
- [ ] Run `npm run db:migrate` a second time (verify 100% idempotency, zero `1091`/`1060`/`1061` errors).
- [ ] Inspect `information_schema.TABLE_CONSTRAINTS` to confirm `036_schema_integrity_hardening.sql` FKs (`fk_revoked_token_user`, `fk_att_shift_version`, `fk_att_kiosk_device`, `fk_wssr_reviewed_by`, `fk_wkc_site`, `fk_wkc_attendance`).

## 2. Backup & Restore Drill
- [ ] Run `BACKUP_ENCRYPTION_KEY=<staging-key> node scripts/backup-restore-drill.js`.
- [ ] Confirm JSON output `RESTORE_DRILL_PASSED` with `restoredTables >= sourceTables`, `encrypted: true`, and recorded `durationMs`.
- [ ] Copy the encrypted `.sql.gz.enc` + `.sha256` artifact to offsite storage and execute a second restore directly from the downloaded offsite copy.

## 3. Infrastructure, Docker & Nginx
- [ ] Run `docker compose -f docker-compose.prod.yml config -q` (verify exit code 0).
- [ ] Confirm `phpmyadmin` is absent unless `--profile debug` is explicitly passed and binds `127.0.0.1:8085`.
- [ ] Confirm `docker inspect` shows `healthy` for `mysql`, `redis`, `backend`, `worker` (`:8001/health`), and `frontend`.
- [ ] Verify Nginx headers with `curl -sI https://<staging-domain>/` and `curl -sI https://<staging-domain>/assets/...` (`X-Frame-Options`, `X-Content-Type-Options`, `Content-Security-Policy`, `Referrer-Policy`).

## 4. Application & Workflow Smoke Tests
- [ ] Run `npm run test:all` in `node_backend` against staging MySQL + Redis.
- [ ] Verify login, attendance punch-in/out, leave apply/approve (including 409 guard on existing punch), regularization, holiday cutoff, roster publish (`schedule_update` + `roster:published`), kiosk pairing/punch, and employee document access.

## 5. Physical Android Device QA (`hrms_mobile`)
- [ ] Install EAS `preview`/`production` APK on physical Android device.
- [ ] Verify login + silent token refresh.
- [ ] Verify camera permission, face verification, GPS/geofence, punch-in, and punch-out.
- [ ] Press Android hardware **Back** while camera is open (`cancelPunch()` closes camera & aborts GPS cleanly).
- [ ] Tap push notification from cold-start (navigates once; does not re-navigate on refresh).
- [ ] Toggle Airplane mode / network drop during status fetch and verify retry UI recovers cleanly.
