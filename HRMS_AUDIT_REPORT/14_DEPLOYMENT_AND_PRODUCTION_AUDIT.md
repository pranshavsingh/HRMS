# 14. Deployment & Production Readiness Audit

## 1. Findings (`HRMS-007`, `HRMS-008`, `HRMS-018`, `HRMS-027`)
1. **Public phpMyAdmin (`docker-compose.prod.yml:236`)**: Binds `"8085:80"` on `0.0.0.0`, exposing database administration publicly.
2. **Entrypoint Migration & Default Admin Seed (`docker-entrypoint.sh:27-29`, `init-mysql.js:58-68`)**: `||` runs migrations even when `RUN_MIGRATIONS=false`; `db:init:mysql || true` swallows errors and seeds `admin` / `AdminPassword123!`.
3. **Worker Health & Startup (`docker-compose.prod.yml:174`, `worker.js:74-80`)**: Worker healthcheck is a no-op `process.exit(0)`; `worker.js` uses `setTimeout(r, 800)` instead of awaiting Redis readiness and boots in production even if Redis is down.
4. **Cron Locking & Timezone (`cron.js:19-37, 84-129`)**: `runWithLock` uses non-atomic `DEL` and runs unlocked if Redis is offline; `photo_cleanup` `while(true)` can loop infinitely on DB failure; all 9 `cron.schedule` calls omit `timezone`.
5. **Dual Competing CI Deployments (`.github/workflows/production-cicd.yml` & `security.yml`)**: Both trigger on `main` push and both deploy to production; `security.yml:534` uses `StrictHostKeyChecking=no`.
6. **Nginx Header Override (`hrms_saas/nginx.conf:32, 38, 45`)**: `add_header` in `location` blocks drops server-level security headers.
7. **Dockerfiles (`node_backend/Dockerfile`, `hrms_saas/Dockerfile`)**: Use `npm install` instead of `npm ci`.
