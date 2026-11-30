# 16. Prioritized Remediation Roadmap

> **Note:** Per Stage 1 audit rules, this roadmap is a plan only and has **not** been executed.

| Phase | Focus Area | Bug IDs | Complexity | Risk | Verification |
| --- | --- | --- | --- | --- | --- |
| **Phase 1** | Critical Multi-Tenant & DB Security | `HRMS-001`, `HRMS-002` | Medium | High | Cross-tenant integration tests + schema constraint checks |
| **Phase 2** | Deployment & Infrastructure Security | `HRMS-007`, `HRMS-009`, `HRMS-018` | Low–Medium | Medium | `docker compose config`, `curl -I` header checks, Redis rate-limit test |
| **Phase 3** | Attendance & Leave Business Logic | `HRMS-003`, `HRMS-004`, `HRMS-005` | Medium | High | Net vs. gross hour tests, leave-over-punch tests, timezone regularization tests |
| **Phase 4** | Database Migrations & Worker Reliability | `HRMS-006`, `HRMS-008`, `HRMS-017`, `HRMS-024`, `HRMS-027` | Medium | Medium | Re-run full migrations twice on disposable MySQL 8.0 |
| **Phase 5** | Socket.IO & Notifications | `HRMS-012`, `HRMS-013`, `HRMS-022` | Low | Low | Multi-client Socket.IO test + cold-start push tap |
| **Phase 6** | Web Frontend Defects | `HRMS-011`, `HRMS-014`, `HRMS-015`, `HRMS-016`, `HRMS-020`, `HRMS-021` | Low | Low | `npm run build`, `npm run lint`, manual role checks |
| **Phase 7** | Mobile App Defects & Offline Biometrics | `HRMS-010`, `HRMS-014`, `HRMS-015`, `HRMS-023`, `HRMS-026` | Medium | Medium | `tsc --noEmit`, `expo lint`, physical Android APK tests |
| **Phase 8** | Automated Test & CI Consolidation | `HRMS-019` | Medium | Low | Full disposable-DB CI run covering all 100+ test files |
