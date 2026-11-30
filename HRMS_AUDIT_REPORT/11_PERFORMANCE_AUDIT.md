# 11. Performance Audit

## 1. Confirmed Performance & Scalability Findings
1. **In-Memory Rate Limiter Under Cluster (`HRMS-009` — P1)**: `rateLimiter.js:14, 48` evaluates `redisService.isReady()` synchronously at app startup before Redis connects, causing each PM2 worker to track rate limits independently in memory.
2. **Infinite Retry Risk in `photo_cleanup` Cron (`HRMS-008` — P1)**: `cron.js:84-129` loops `while (true)` over `LIMIT 100` rows; if DB update fails for a batch, the same 100 rows are re-queried continuously.
3. **Redundant Web Re-Subscriptions & Re-Fetches (`HRMS-012`, `HRMS-016` — P2)**:
   - `useRealtime` (`RealtimeContext.jsx:175`, `RealtimeContext.tsx:213`) re-subscribes on every render when inline callbacks are passed.
   - `EmployeeDocuments.jsx:205-224` re-fetches employee documents whenever `employees` array updates.
4. **Large Web Main Bundle**: `hrms_saas` `vite build` produces a `2,309.62 kB` main JS bundle (`573.77 kB` gzipped) due to `@vladmandic/face-api` and all pages being eagerly imported without `React.lazy` code-splitting.
5. **Sequential `resolveHistoricalSite` Queries in `monthlyRegister`**: `attendance.service.js:1938-1941` calls `await siteService.getEmployeeSiteId(...)` inside a `for (const a of attendance)` loop when `a.site_id == null` (N+1 DB queries for legacy records without `site_id`).
