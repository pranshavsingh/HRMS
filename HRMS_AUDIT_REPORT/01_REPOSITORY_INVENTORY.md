# 01. Repository Inventory & Architecture Map

## 1. Applications
1. **`node_backend`** (`package.json`: `hrms-node-backend@1.0.0`, ESM, Express 4.22, MySQL2 3.24, Socket.IO 4.8, BullMQ 6.7, ioredis 6.0, Zod 4.4)
   - Entrypoints: `src/server.js` (HTTP + Socket.IO), `src/worker.js` (BullMQ + Cron), `src/app.js` (Express app).
   - `src/routes/` (19 files), `src/controllers/` (16 files), `src/services/` (35 files), `src/repositories/` (10 files), `src/middleware/` (6 files), `src/utils/` (13 files), `src/constants/` (2 files), `src/jobs/` (2 files).
   - `scripts/migrations/`: 35 SQL migrations (`001`–`035`).
   - `tests/`: 113 files (109 test/runner files + 4 E2E harness files).
2. **`hrms_saas`** (`package.json`: React 19.2, Vite 8.0, TailwindCSS 4.2, React Router 7.14, `@vladmandic/face-api` 1.7.15, `socket.io-client` 4.8, `qrcode`)
   - `src/pages/` (25 pages + 4 dashboard subpages + 1 leave policy page), `src/components/` (14 components), `src/context/` (6 contexts), `src/api/` (5 API clients), `src/utils/` (2), `src/hooks/` (2), `src/services/` (2).
3. **`hrms_mobile`** (`package.json`: Expo 58, React Native 0.88, Expo Router 58, TypeScript 6.0, `expo-camera`, `expo-location`, `expo-notifications`, `expo-secure-store`, `react-native-webview`, `socket.io-client` 4.8)
   - `src/app/` (23 screens including `(tabs)/*`, `kiosk.tsx`, `holidays.tsx`, `notifications.tsx`), `src/components/` (9), `src/context/` (4), `src/services/` (4), `src/hooks/` (4), `src/utils/` (2).

## 2. Package & Dependency Observations
- `node_backend/package.json` includes `sqlite` (`^5.1.1`) and `sqlite3` (`^6.0.1`) used only by `scripts/run-migrations.js` legacy SQLite branch, while `src/db/index.js` is MySQL2-only.
- `hrms_saas` builds cleanly (`1899` modules, `vite build` produces a 2.3MB main JS bundle — code-splitting recommended).
- `hrms_mobile` has 71 ESLint warnings (unused imports and 2 `react-hooks/exhaustive-deps` warnings) and 0 TypeScript errors (`tsc --noEmit`).
