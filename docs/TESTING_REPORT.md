# Testing & Verification Report

All automated tests run against real MongoDB databases (`ipo_management_test` for backend integration suites and `ipo_management_e2e` for full-stack Playwright E2E) with zero mocked database or socket layers.

---

## 1. Backend Automated Tests (Vitest + Supertest + Socket.IO Client)

Command: `npm run test:backend`  
Result: **7 passed (7 test files), 26 passed (26 tests)**.

| Test File | Tests | Scope Verified |
|---|---:|---|
| [health.test.ts](../backend/tests/health.test.ts) | 3 | `/api/health` readiness (`200 ok` / `503 degraded`), `HEAD` probes, `private, no-store, max-age=0` + `Pragma: no-cache`, isolated health rate limiter, zero secret/DB-internal leakage |
| [auth.test.ts](../backend/tests/auth.test.ts) | 11 | Argon2id seeding, forced first-login password change, generic errors, deactivated user block, session expiry/revocation, CSRF enforcement, explicit Origin/Referer & pre-login signed CSRF login policy, `no-store` + `Vary` auth headers, safe `proxyTrust` CIDR/edge-secret handling, socketToken REST rejection, and `/api/health` rate-limit isolation |
| [rbacAndIsolation.test.ts](../backend/tests/rbacAndIsolation.test.ts) | 2 | Strict cross-user isolation across Abhay, Ashutosh, and Raushan; ignored client `userId` overrides; `403` admin guards; complete omission of `pan`/`panMasked`/`panEncrypted` from all `/api/user/*` responses; UPI-only reveal |
| [adminAndIntegrity.test.ts](../backend/tests/adminAndIntegrity.test.ts) | 2 | Draft vs Published IPO visibility, positive `ipoPrice` validation, approval-gated applicant entry, AES-256-GCM encryption at rest, duplicate PAN detection (`409 DUPLICATE_APPLICANT`), re-request limits, soft delete, sanitized audit history |
| [realtime.test.ts](../backend/tests/realtime.test.ts) | 4 | Unauthenticated rejection, forged room-join rejection (`FORBIDDEN_ROOM_ACTION`), isolated real-time events across Arnab/Ashutosh/Abhay/Raushan, zero PAN leakage in sockets, offline recovery, and immediate eviction of open cookie & `socketToken` connections on logout, password change, revocation, expiry, and DB deletion |
| [allotmentConsentAndFeasibility.test.ts](../backend/tests/allotmentConsentAndFeasibility.test.ts) | 2 | Dual-gate consent (User Gate 1 + Admin Gate 2), user isolation, strict PAN omission, PAN-update consent reset, provider feasibility blockers, retaining `APPLIED` on failed/unpublished/ambiguous checks |
| [allotmentImportAndScheduler.test.ts](../backend/tests/allotmentImportAndScheduler.test.ts) | 2 | CSV & ExcelJS XLSX import, preview/apply modes, formula-injection neutralization, conflict detection, fallback Name/UPI review queue, scheduled verification sweep with dual consent |

---

## 2. Full-Stack End-to-End Tests (Playwright + Chrome)

Command: `npm run test:e2e` (orchestrated via [run-e2e.mjs](../scripts/run-e2e.mjs))  
Result: **5 passed (5 multi-context E2E suites)** (`0` console/page/404 errors).

Scenarios verified in [portal.spec.ts](../frontend/tests/e2e/portal.spec.ts):

1. Two-stage IPO publish, user request, approval, `X`/`Y`/`Z` entry, inline 3-button status updates, read-only UPI reveal, soft-delete, audit logs, PAN exclusion & real-time sync.
2. Udaan branding, bird-checkmark SVG emblem, 0px hidden auto-expanding desktop sidebar, click-pin toggle, tablet/mobile drawer, settings cleanup, Light/Dark themes & persistence, browser back/forward navigation.
3. Automated allotment dual-gate consent, KFintech feasibility blockers, mock registrar switch, CSV auto-apply import, guarded provider sweep, Socket.IO sync & strict PAN exclusion.
4. New/reset user mandatory first-login password change surviving reloads, multiple tabs, CSRF rotation recovery (`?rotate=true`), CSRF-protected logout & re-login.
5. Second browser tab live WebSocket disconnects immediately on logout and admin password reset; auth GETs enforce `private, no-store, max-age=0`, `Pragma: no-cache`, and `Vary` headers.

---

## 3. Static Analysis, Formatting & Build Checks

- `npm run lint`: Passed (`0` errors, `0` warnings across backend & frontend)
- `npm run format:check`: Passed (Prettier clean across `backend/src/**/*.ts` and `frontend/src/**/*.{ts,tsx}`)
- `npm run build`: Passed (`tsc -p tsconfig.json`, `tsc -b`, and `vite build` with route-level code splitting)
