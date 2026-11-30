# 10. Notification System Audit

## 1. Lifecycle Review
- Persistence (`notifications`, `notification_push_tokens`, `notification_preferences`, `notification_deliveries`), cursor/offset pagination, per-user `dedupeKey` uniqueness, category/priority normalization, `sanitizeActionUrl()` allowlist, and Socket.IO + Expo/WebPush dispatch are implemented in `notification.service.js` and `push.service.js`.

## 2. Confirmed Issues
1. **Cold-Start Tap Re-Navigation (`HRMS-013` — P2)**: `hrms_mobile/src/context/NotificationContext.tsx:416-424` calls `Notifications.getLastNotificationResponseAsync()` in a `useEffect` depending on `[isAuthenticated, user?.role, markAsRead, router]` without tracking handled response IDs, causing repeated navigation if `user?.role` changes.
2. **Missing `workforce_tenant` FKs (`HRMS-002` — P0/Schema)**: `026_notifications_and_push_tokens.sql:12, 39` and `032_unified_web_mobile_push.sql:17` define `tenant_id BIGINT NOT NULL DEFAULT 1` without FKs to `workforce_tenant(id)`.
3. **Non-Idempotent Index Drop (`HRMS-006` — P1)**: `033_push_production_blockers.sql:20-22` `DROP INDEX uq_push_token` will fail with error `1091` if re-run.
4. **Delivery Status Naming Drift**: `026:59` defaults to `'PENDING'`, `033:9` documents `'QUEUED/SENT/DELIVERED/FAILED'`, and `cron.js:186` comments `'SENT -> RECEIPT_OK / FAILED'`.
