# 04. Mobile App Audit (`hrms_mobile`)

## 1. Functional & Navigation Bugs
- **`NotificationContext.tsx:416-424` (`HRMS-013`)**: `getLastNotificationResponseAsync()` runs inside `useEffect(..., [isAuthenticated, user?.role, ...])` without tracking handled notification IDs, causing stale re-navigation when `user?.role` updates.
- **`punch.tsx` (`HRMS-014`)**: No Android `BackHandler` when `cameraOn` is `true`; `fetchStatus()` (`punch.tsx:484-493`) swallows errors silently; external CDN model failure (`punch.tsx:55, 267-268, 659-664`) leaves `isModelLoaded = false` with no WebView retry control (`HRMS-010`).
- **`leave.tsx:213-218` (`HRMS-015`)**: `setForm` hardcodes `leave_type: "casual"` after leave submission.
- **`RealtimeContext.tsx:94-116, 213-224` (`HRMS-012`)**: Duplicate `session:revoked` dispatch (firing `Alert.alert` twice in `_layout.tsx:30`) and `useRealtime` subscription churn.
- **`shifts.tsx:40` (`HRMS-022`)**: Subscribes to `"roster:published"` which backend never emits (`roster.service.js:665` emits `"schedule_update"`).
- **`eas.json:10` (`HRMS-023`)**: `development` profile hardcodes `http://10.0.2.2:8000/api` (fails on physical devices & iOS).

## 2. TypeScript & Lint
- `npx tsc --noEmit`: **PASS** (0 errors).
- `npm run lint` (`expo lint`): **0 errors, 71 warnings** (`HRMS-026`, including `react-hooks/exhaustive-deps` in `history.tsx:210` and `useReverseGeocode.ts:35`).
