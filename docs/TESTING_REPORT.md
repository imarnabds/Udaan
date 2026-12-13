# Testing & Verification Report

All automated tests were executed locally against real MongoDB 8.3 databases (`ipo_management_test` for backend integration suites and `ipo_management_e2e` for full-stack Playwright E2E) with zero mocked database or socket layers.

---

## 1. Backend Automated Tests (Vitest + Supertest + Socket.IO Client)

Command: `npm run test:backend`
Result: **4 passed (4 test files), 10 passed (10 tests)** in `12.71s`.

| Test File | Tests | Outcome | Scope Verified |
|---|---:|---|---|
| [auth.test.ts](../backend/tests/auth.test.ts) | 4 | Passed (`881ms`) | Admin seeding with Argon2id hash (non-plaintext), forced first-login password change blocking `/api/admin/*` until rotated, generic login error messages, deactivated user rejection (`403`), expired session rejection (`401`), explicit logout session revocation, CSRF missing-token rejection (`403`), and login rate limiting (`429`) |
| [rbacAndIsolation.test.ts](../backend/tests/rbacAndIsolation.test.ts) | 2 | Passed (`735ms`) | Strict isolation of applications, IPO requests, and UPI-only sensitive reveal (`GET /api/user/applications/:id/sensitive`) across Abhay, Ashutosh, and Raushan; ignored client `userId` query overrides; direct URL ID cross-user access blocked (`404`); dynamic `/api/user/ipos` filtering; regular users blocked (`403`) from all admin routes and IPO price edits; complete omission of `pan`/`panMasked`/`panEncrypted` from all user API DTOs while Admin retains PAN visibility; `DRAFT` IPO price hidden from regular users |
| [adminAndIntegrity.test.ts](../backend/tests/adminAndIntegrity.test.ts) | 2 | Passed (`1429ms`) | Draft vs Published IPO visibility (`DRAFT` hidden from users, historical records retained on unpublish), IPO `ipoPrice` positive validation (rejecting `0`, negative, non-numeric, empty/null), Admin price updates, legacy null-price backward compatibility, IPO request approval/rejection workflow, applicant entry gated by `IPO_REQUEST_NOT_APPROVED`, independent storage of `X`/`Y`/`Z` applicants under `(Ashutosh, Atomberg IPO)`, AES-256-GCM encryption at rest verified directly in MongoDB, `409 DUPLICATE_APPLICANT` conflict within same `(userId, ipoId)` while permitting same PAN across different IPOs or after soft-delete, re-request rejection limits, soft deletion, and sanitized audit history |
| [realtime.test.ts](../backend/tests/realtime.test.ts) | 2 | Passed (`1198ms`) | Rejection of unauthenticated Socket.IO connections, rejection of forged client room join attempts (`FORBIDDEN_ROOM_ACTION`), exclusive delivery of `ipo:published`, `ipo:unpublished`, `ipo:request:created`, `ipo:request:updated`, `application:created`, `application:updated`, `application:deleted`, and `notification:new` across Arnab, Ashutosh, Abhay, and Raushan with zero cross-user leakage, zero PAN leakage in socket payloads, concurrent updates consistency, and offline recovery via MongoDB |

---

## 2. Full-Stack End-to-End Tests (Playwright + Chrome)

Command: `npm run test:e2e` (orchestrated via [run-e2e.mjs](../scripts/run-e2e.mjs))
Result: **2 passed (2 multi-context E2E suites)** in `47.2s` (`0` console/page/404 errors).

Scenarios verified in [portal.spec.ts](../frontend/tests/e2e/portal.spec.ts):

### Test 1 (`23.6s`): Two-Stage Business Workflow, PAN Restriction, IPO Pricing & Real-Time Isolation
1. Invalid login rejected + seeded admin `arnab` first login forced password rotation.
2. Admin creates `Ashutosh`, `Abhay`, and `Raushan` accounts via User Management UI.
3. Admin creates `Atomberg IPO` as `DRAFT` with `IPO Price` (`₹1,450`) -> hidden from Ashutosh -> Admin clicks `Publish` -> Ashutosh's `Available IPOs` updates live with formatted `₹1,450` pricing, and Ashutosh inspects read-only `IPO Details` modal.
4. Ashutosh requests `Atomberg IPO` -> duplicate pending request blocked -> Admin approves -> Ashutosh's `My IPO Requests` updates live to `APPROVED` with `₹1,450`.
5. Admin selects `Ashutosh` -> selects approved `Atomberg IPO` -> enters applicants `X` (`x@okaxis`, `ABCDE1234F`, `APPLIED`), `Y` (`y@okhdfcbank`, `FGHIJ5678K`, `ALLOTTED`), `Z` (`z@oksbi`, `LMNOP1234Q`, `NOT_ALLOTTED`), and verifies Admin `Reveal` & Edit modal display full PAN `ABCDE1234F`.
6. Ashutosh receives `X`, `Y`, `Z` live with masked UPI, **no PAN column or PAN strings anywhere in UI or `/api/user/*` JSON payloads**, zero `Add Applicant`/`Edit`/`Delete` controls, verified read-only `Reveal` returning UPI only, while `Abhay` sees zero records.
7. Admin clicks inline `Allotted` status button beside `X` (`Ashutosh` updates live), soft-deletes `Z` (disappears live), and Activity Logs retain masked audit history.

### Test 2 (`21.6s`): Udaan Branding, Completely Hidden Sidebar, Bird-Checkmark Toggle, Settings Cleanup & Themes
1. Verifies `Udaan | Investor Workspace` browser title, Udaan brand signature across login/header/sidebar, custom multi-path bird-checkmark SVG emblem, and removal of all legacy `IPO Portal` / `IPO Management Portal` branding.
2. Verifies Desktop (`1280x720`) sidebar starts completely hidden (`0px` width, `0px` border, `data-expanded="false"`, aria-hidden & inert, with only the fixed top-left Udaan bird-checkmark button visible), automatically expands (`>= 258px`, `data-expanded="true"`) when hovering either the bird toggle button or the left-edge activation strip (`x = 6px`), dynamically resizes `<main>` cleanly without horizontal overflow, stays expanded flicker-free when moving across nav items, and collapses back to `0px` cleanly when pointer leaves.
3. Verifies Desktop click toggle on the bird button opens & pins the sidebar open even after pointer moves onto `<main>`, and clicking it again closes the sidebar on demand.
4. Verifies Tablet (`900x768`) expand/collapse toggle via the same Udaan bird-checkmark button.
5. Verifies Mobile (`390x844`) Udaan bird-checkmark button toggles slide-out drawer open on 1st tap (locking background scroll) and closes smoothly on 2nd tap (unlocking scroll), plus `Escape` key, outside backdrop tap, and nav link click closing under reduced motion with zero horizontal overflow.
6. Verifies the **Appearance & Display Mode** section, theme cards (`Light Mode`, `Dark Mode`, `System Default`), and `Persisted locally` badge are completely removed from `/admin/settings` and `/profile` with tight natural layout spacing (`< 120px` below header), while the header theme toggle switches Light (`#F5F1E8` / `#14251F`) and Dark (`#111A17` / `#0D1512`) modes across all 7 Admin routes & all 6 User routes, and persists across reloads and logout/login.

---

## 3. Static Analysis & Production Build Checks

| Check | Command | Outcome |
|---|---|---|
| Linting | `npm run lint` | Passed (`0` errors, `0` warnings across backend and frontend) |
| TypeScript & Bundle Build | `npm run build` | Passed (`tsc -p tsconfig.json`, `tsc -b`, and `vite build`, `✓ 2281 modules transformed`, `✓ built in 8.56s`) |
