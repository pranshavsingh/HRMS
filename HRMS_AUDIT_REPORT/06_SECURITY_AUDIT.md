# 06. Security Audit

## 1. Confirmed Security Findings
1. **Multi-Tenant Fail-Open Default (`HRMS-001` — P0)**: `resolveTenantId()` (`node_backend/src/utils/tenant.js:61`) falls back to `tenantId = 1` if `workforce_user_tenant` has no active row and JWT lacks `tenant_id`/`organization_id`. Combined with `tenantId = 1` default parameters in 40+ service methods, any unmapped user or misconfigured call can touch Tenant 1 data.
2. **Cross-Tenant Audit Log & Leave Site FK (`HRMS-002` — P0)**: `accounts.service.js:1593` (`getAuditLogs`) queries `audit_logs` with `WHERE 1=1` (no `tenant_id` column or filter). `leave_leave.site_id` FK (`018_workforce_sites.sql:95`) references `workforce_site(id)` instead of `workforce_site(tenant_id, id)`.
3. **Public phpMyAdmin & Default Admin Seed (`HRMS-007` — P1)**: `docker-compose.prod.yml:236` exposes phpMyAdmin on `0.0.0.0:8085`; `init-mysql.js:58-68` creates `admin` with `AdminPassword123!` if absent; `docker-entrypoint.sh:29` ignores failures with `|| true`.
4. **In-Memory Rate Limiter Fallback (`HRMS-009` — P1)**: `rateLimiter.js:14, 48` checks `redisService.isReady()` synchronously before Redis finishes connecting, disabling distributed brute-force protection across cluster workers.
5. **Nginx Security Header Drop (`HRMS-018` — P2)**: `hrms_saas/nginx.conf:32, 38, 45` overrides server-level `X-Frame-Options`, `X-Content-Type-Options`, and `Referrer-Policy` whenever `location` blocks declare `add_header`. Also lacks `Content-Security-Policy` and `Permissions-Policy`.
6. **Biometric 2D Liveness Boundary (`HRMS-010` — P1)**: `hrms_mobile` `punch.tsx` and `kiosk.tsx` run 2D RGB WebView liveness (motion/landmark checks), which mitigates static photos held still but cannot provide hardware depth-sensor anti-spoofing.

## 2. Verified Positive Controls
- JWT HS256 enforcement + JTI revocation blacklist (`auth.js`, `accounts_revoked_token`).
- Refresh token rotation with CAS (`rtr_concurrency_cas.test.js`).
- AES-256-GCM encryption at rest for face descriptors, SHA-256 hashed kiosk tokens & pairing codes, bcrypt hashed PINs.
- Path traversal checks in `storage.service.js:59`, `sanitizeActionUrl()` allowlist in `notification-types.js:19-53`.
