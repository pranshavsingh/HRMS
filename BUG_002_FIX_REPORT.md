# BUG-002 Fix Report: Mobile Refresh Token Rotation & Session Revocation

## 1. Confirmed Root Cause
* `node_backend` (`accounts.service.js:refreshSession`, lines `148–228`) enforces Refresh Token Rotation (RTR): every `/auth/refresh/` call revokes the presented refresh token and issues a new `{ access, refresh }` pair. Presenting an already-revoked refresh token outside the 30s grace window triggers replay detection and revokes the entire token family.
* In `hrms_mobile`, three separate callers invoked `axios.post(.../auth/refresh/)` independently:
  1. [RealtimeContext.tsx](file:///f:/hrms/hrms_mobile/src/context/RealtimeContext.tsx#L118-L142) (`connect_error` handler) persisted `res.data?.access` to `SecureStore` (`"token"`) **without** persisting `res.data?.refresh` (`"refresh_token"`) and **without** notifying `AuthContext` (`tokenChangeCallback`).
  2. [AuthContext.tsx](file:///f:/hrms/hrms_mobile/src/context/AuthContext.tsx#L96,L171) (`restoreSession` and `handleAppStateChange`) bypassed `api.ts`'s refresh mutex and wiped stored credentials on any network/offline error during boot.
  3. [api.ts](file:///f:/hrms/hrms_mobile/src/services/api.ts#L161) lacked optional chaining on `originalRequest.url` and called `logoutCallback()` on `/auth/login/` 401s (e.g., Kiosk admin exit wrong password).

## 2. Authentication Flow Before & After
* **Before:** Socket `connect_error` → raw `POST /auth/refresh/` → saves `access`, drops `refresh` → next API 401 sends stale `refresh_token` → backend detects replay → revokes token family → forced logout.
* **After:** API 401, Socket `connect_error`, `AuthContext.restoreSession`, and `AuthContext.handleAppStateChange` all await a single shared `refreshAccessToken()` in `src/services/api.ts` → persists `refresh_token` then `token` in `SecureStore` → updates `setAuthToken(access)` and `tokenChangeCallback(access)` → subsequent refreshes always use the latest rotated `refresh_token`.

## 3. Files Changed
1. [hrms_mobile/src/services/api.ts](file:///f:/hrms/hrms_mobile/src/services/api.ts)
2. [hrms_mobile/src/context/RealtimeContext.tsx](file:///f:/hrms/hrms_mobile/src/context/RealtimeContext.tsx)
3. [hrms_mobile/src/context/AuthContext.tsx](file:///f:/hrms/hrms_mobile/src/context/AuthContext.tsx)
4. [hrms_mobile/tests/refreshRotation.test.mjs](file:///f:/hrms/hrms_mobile/tests/refreshRotation.test.mjs) (new)
5. [BUG_002_FIX_REPORT.md](file:///f:/hrms/BUG_002_FIX_REPORT.md) (this report)

## 4. Shared Refresh Mechanism Design
* Exported `refreshAccessToken()` and `isAuthFailureError(err)` from `src/services/api.ts`.
* Replaced `isRefreshing` / `failedQueue` with a single module-level `refreshPromise: Promise<string> | null` mutex cleared in `.finally()`.
* Any concurrent caller (Axios 401 interceptor, Socket.IO `connect_error`, or `AuthContext`) awaits the exact same in-flight `refreshPromise`.

## 5. Token Persistence Implementation
* Validates `typeof access === "string" && access.length > 0` before touching `SecureStore`.
* Writes `SecureStore.setItemAsync("refresh_token", refresh)` **before** `SecureStore.setItemAsync("token", access)`, and updates `setAuthToken` / `tokenChangeCallback` only after both writes succeed.
* If `SecureStore` write fails, rejects before updating in-memory headers or React state.

## 6. Concurrency & Failure Safeguards
* `RealtimeContext.tsx` guards `connect_error` with `socketRefreshingRef` so burst `connect_error` events do not queue duplicate reconnects.
* `isAuthFailureError()` returns `true` only on HTTP `400`/`401`/`403` or missing refresh token (`isAuthFailure: true`); transient network errors (`ERR_NETWORK`, `503`) do **not** wipe `SecureStore` or force logout.
* `/v1/auth/login/` and `/v1/attendance/kiosk/` `401`s are excluded from triggering `logoutCallback()`.

## 7. Automated Tests & Actual Results
Executed in `f:\hrms\hrms_mobile`:
* `node --test tests/refreshRotation.test.mjs`: **5/5 passed** (`0` failed, `0` skipped):
  1. Persists both rotated `access` and `refresh` tokens and never reuses the old refresh token.
  2. Deduplicates 3 concurrent `refreshAccessToken()` calls into 1 HTTP `POST /auth/refresh/` request.
  3. Rejects safely without updating auth headers/callbacks when `SecureStore.setItemAsync("refresh_token", ...)` fails.
  4. Distinguishes `401`/`403`/missing token (`isAuthFailureError === true`) from network/`503` errors (`false`).
  5. Excludes `/v1/auth/login/` and `/v1/attendance/kiosk/` `401`s from `logoutCallback()`.
* `npx tsc --noEmit`: **Passed** (`0` errors).
* `npm run lint` (`expo lint`): **Passed** (`0` errors, `0` warnings).

## 8. Backend Compatibility Verification
* Verified against `node_backend/src/services/accounts.service.js` (`refreshSession`, lines `148–228`):
  * Response shape `{ access, refresh, user }` (and `{ access, refresh: null, concurrent_refresh: true }` inside the 30s grace window).
  * `refreshAccessToken()` handles both `refresh: "<new_jwt>"` and `refresh: null` cleanly without weakening backend RTR or replay detection.

## 9. Remaining Risks / Limitations
* Automated tests mock `react-native`, `expo-secure-store`, `expo-constants`, and `axios.post` in Node 24; full React Native `RealtimeProvider`/`AuthProvider` runtime behavior on a physical Android/iOS device with live Socket.IO reconnects was not executed.
