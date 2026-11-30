# 17. Unverified Areas & Runtime Limitations

The following areas were **not** dynamically executed during this read-only audit and require runtime verification in a disposable staging environment:

1. **Live MySQL 8.0 / MariaDB Execution**: Local MySQL/MariaDB was not listening on `127.0.0.1:3306` or `3307`, and `node_backend/.env` targets `srv999.hstgr.io` (`u356351105_attendance`). Therefore:
   - Migrations `001`–`035` (including `034` and `035`) were statically audited, not executed against a live DB.
   - `tests/e2e/*`, `tests/security/*` (DB-backed), `tests/phase2`, `tests/phase3`, `tests/bugs/*`, `tests/notifications/*`, `tests/realtime/*`, and `tests/test_stage2–4.mjs` were not executed against a live DB.
2. **Physical Android APK Behavior**:
   - `hrms_mobile` was verified via `npx tsc --noEmit` and `npm run lint`, plus code inspection. Physical Android camera hardware, `WebView` `face-api` performance, `SecureStore` persistence across app restarts, and FCM/Expo push delivery in release APKs remain to be verified on-device.
3. **Production Traefik / Coolify / Redis Cluster**:
   - Production reverse proxy routing, TLS termination, and multi-instance Redis Pub/Sub failover were audited via config files (`docker-compose.prod.yml`, `nginx.conf`, `.github/workflows/*`), not live infrastructure probing.
