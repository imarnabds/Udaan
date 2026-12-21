# Udaan — IPO & Investment Management Platform

**Udaan** (`Investor Workspace`) is a security-hardened, full-stack IPO & Investment Management Platform built for a central administrator (**Arnab**) to manage IPO offerings, issue pricing, investor application requests, and multi-applicant records across isolated individual investor accounts (**Abhay**, **Ashutosh**, **Raushan**, and additional users) with real-time Socket.IO synchronization and an Institutional Luxury UI.

---

## 1. Project Overview

- **Central Administrator (`arnab`, role `ADMIN`)**: Full administrative authority to provision/activate users, create and publish IPO offerings with INR `ipoPrice`, review (`APPROVE`/`REJECT`) investor IPO requests, enter/edit/soft-delete multiple applicant records (`X`, `Y`, `Z`, etc.) under approved user + IPO pairs, update 3-state allotment outcomes (`Applied`, `Allotted`, `Not Allotted`), inspect complete masked/deciphered PAN & UPI details, and review audited historical logs.
- **Individual Investors (role `USER`)**: Strictly read-only access to published IPO offerings and their own session-scoped requests and applicant records. Users can browse published IPOs with pricing, submit IPO application requests, view their own request status, inspect assigned applicant records with UPI IDs (masked by default with authorized read-only reveal), and receive live notifications.
- **Admin-Only PAN Visibility**: Applicant PAN numbers are visible **exclusively to the administrator** — never returned in `/api/user/*` JSON responses, Socket.IO events, notifications, or UI views.
- **Real-Time Synchronisation**: Mutations persist to MongoDB (`ipo_management`), record sanitized audit logs and persistent notifications, and broadcast live exclusively via authenticated Socket.IO private rooms (`user:<userId>`, `admins`).

---

## 2. Technology Stack

- **Frontend**: React 18, TypeScript, Vite 7, Tailwind CSS, shadcn/ui (Radix UI primitives), Motion (`motion/react`), React Router v7, TanStack Query v5, React Hook Form, Zod, Lucide Icons, Sonner, Socket.IO Client, `@fontsource/inter`.
- **Backend**: Node.js (`>= 20`, verified on `v24.18.0`), Express 5, TypeScript, Mongoose 8 (MongoDB), Socket.IO 4, Zod.
- **Security**: Argon2id (`argon2`), AES-256-GCM authenticated encryption (`node:crypto`), `HttpOnly` JWT session cookies backed by a MongoDB `sessions` collection, Helmet, strict CORS, double-submit CSRF token + `Origin` verification, and `express-rate-limit`.
- **Tooling & QA**: ESLint, Prettier, Vitest, Supertest, Playwright.

---

## 3. Repository Structure

```text
udaan-ipo-portal/
├── backend/
│   ├── src/
│   │   ├── config/          # Zod env config & Mongoose connection manager
│   │   ├── controllers/     # Auth, Admin (Users/IPOs/Requests/Applications/Audit), User handlers
│   │   ├── jobs/            # Idempotent initial admin seeder (seedAdmin.ts)
│   │   ├── middleware/      # Auth, RBAC, CSRF, rate limiters, Zod validator, error handler
│   │   ├── models/          # User, Session, Ipo, IpoRequest, Application, AuditLog, Notification
│   │   ├── routes/          # Express 5 modular routers (/api/auth, /api/admin, /api/user)
│   │   ├── services/        # AES-256-GCM encryption, Argon2id hashing, sessions, audit, notifications
│   │   ├── sockets/         # Authenticated Socket.IO server with strict private rooms
│   │   ├── utils/           # Admin vs User DTO serializers, error classes, response formatters, tx helper
│   │   ├── validators/      # Zod schemas (strict positive ipoPrice, PAN, provider-agnostic UPI)
│   │   ├── app.ts           # Express app factory
│   │   └── server.ts        # HTTP + Socket.IO server bootstrap
│   ├── tests/               # Vitest + Supertest + Socket.IO integration suites
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/      # AppLayout (hidden auto-expanding sidebar + Bird toggle), UdaanLogo,
│   │   │                    # ThemeToggle, ChangePasswordForm, Combobox, StatCard, StatusBadge, ui/*
│   │   ├── context/         # AuthContext, SocketContext, ThemeContext (Light/Dark + OS preference)
│   │   ├── lib/             # Motion transitions & class utilities
│   │   ├── pages/           # auth/, admin/, user/, SettingsPage.tsx
│   │   ├── services/        # Typed API clients (VITE_API_BASE_URL) with CSRF handling
│   │   ├── types/           # Separated AdminApplicationDto & UserApplicationDto contracts
│   │   └── utils/           # Indian currency (₹) & date/time formatters
│   ├── tests/e2e/           # Full-stack multi-context Playwright E2E suite
│   └── .env.example
├── docs/
│   ├── API_DOCUMENTATION.md
│   ├── DATABASE_SCHEMA.md
│   ├── SECURITY.md
│   └── TESTING_REPORT.md
├── scripts/
│   ├── generate-env.mjs     # Generates local .env files with random cryptographic secrets
│   └── run-e2e.mjs          # Orchestrates isolated ipo_management_e2e database + Playwright suite
├── .gitignore
└── package.json
```

---

## 4. Prerequisites

- **Node.js** `>= 20` (verified on `v24.18.0`)
- **npm** `>= 10`
- **MongoDB** `>= 7` (verified locally on MongoDB `8.3` at `127.0.0.1:27017` or MongoDB Atlas TLS cluster)
- **Google Chrome** (used by Playwright E2E suite via `channel: 'chrome'`)

---

## 5. Installation

```bash
npm install
npm --prefix backend install
npm --prefix frontend install
```

> **Windows PowerShell Note**: If `npm` fails with a PowerShell execution policy error (`npm.ps1 cannot be loaded`), run commands via `npm.cmd` (e.g., `npm.cmd run dev`). Both `backend/package.json` and `frontend/package.json` include an override for `@rollup/wasm-node` for compatibility on restricted Windows hosts.

---

## 6. Environment Configuration

Copy the `.env.example` templates or generate local `.env` files automatically with cryptographically random secrets (`.env` files are gitignored and never committed):

```bash
node scripts/generate-env.mjs
```

### Backend ([backend/.env.example](./backend/.env.example))
- `PORT=5000`
- `NODE_ENV=development`
- `FRONTEND_URL=http://localhost:5173`
- `MONGODB_URI=mongodb://127.0.0.1:27017/ipo_management`
- `SESSION_SECRET`: >= 32-character secret (64 hex chars recommended)
- `DATA_ENCRYPTION_KEY`: 32-byte encryption key (64 hex chars or 44-char base64)
- `ADMIN_USERNAME=arnab`
- `ADMIN_NAME=Arnab`
- `ADMIN_INITIAL_PASSWORD`: Temporary initial admin password (min 8 chars; rotated on first login)
- `SESSION_TTL_HOURS=12`

- `ALLOTMENT_MOCK_PROVIDER_ENABLED`: Local dev/test synthetic mock registrar (forced `false` in `production`; optional, defaults to `true` in dev/test).
- `ALLOTMENT_EXTERNAL_PROVIDERS_ENABLED`: External registrar API flag (defaults to `false`; external adapters are currently stubbed pending official API credentials).
- `ALLOTMENT_SCHEDULER_ENABLED`: Enables periodic background allotment sweeps (defaults to `false`).
- `ALLOTMENT_SCHEDULER_INTERVAL_MS`: Sweep interval in ms (defaults to `300000`).
- `COOKIE_SAME_SITE`: Optional cookie policy (`lax` default behind Vercel `/api/*` rewrite, or `none` for split-origin HTTPS).
- `TRUST_PROXY_MODE` / `TRUSTED_PROXY_IPS` / `EDGE_PROXY_SECRET`: Safe proxy trust configuration for accurate rate limiting.

### Frontend ([frontend/.env.example](./frontend/.env.example))
- `VITE_API_BASE_URL`: Leave blank in local Vite dev to use the same-origin proxy (`/api`), or set to the backend API URL in separated deployments.
- `VITE_SOCKET_URL`: Leave blank in local Vite dev to use `/socket.io`, or set to the backend URL in separated deployments.

---

## 7. Database Setup (`ipo_management`)

The backend connects to a single MongoDB database named **`ipo_management`** with automatic Mongoose index creation across 11 collections:

- Core: `users`, `sessions`, `ipos`, `ipo_requests`, `applications`, `audit_logs`, `notifications`
- Allotment Verification: `allotment_consents`, `allotment_import_batches`, `allotment_verification_records`, `allotment_check_runs`

See [DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) for field constraints, indexes, and schema rules.

---

## 8. Admin Account Initialisation

Run the idempotent initial admin seeder (also triggered on backend startup when `ADMIN_INITIAL_PASSWORD` is configured):

```bash
npm run seed:admin
```

On first login, the seeded admin (`arnab`) is enforced through `/change-password` (`mustChangePassword: true`) before any `/api/admin/*` route or dashboard becomes accessible. Afterward, regular users (`Abhay`, `Ashutosh`, `Raushan`, etc.) are created through **User Management**. Public self-registration is disabled.

---

## 9. Local Development

Start both backend (`http://localhost:5000`) and frontend (`http://localhost:5173`) concurrently:

```bash
npm run dev
```

Health verification:

```bash
curl http://localhost:5000/api/health
```

---

## 10. Security Architecture & PAN Privacy

- **Password Hashing**: Argon2id (`argon2`) with dummy timing-mitigation checks on invalid usernames.
- **Role-Based Access Control**: Strictly enforced via `authenticate`, `requirePasswordChanged`, and `requireRole('ADMIN')` middleware; `/api/user/*` queries always bind identity from `req.auth.user._id` rather than client-supplied IDs.
- **AES-256-GCM Encryption**: Applicant PAN and UPI values are encrypted at rest via [encryptionService.ts](./backend/src/services/encryptionService.ts) using `DATA_ENCRYPTION_KEY`.
- **Admin-Only PAN Visibility**: Regular user queries exclude `panEncrypted` via `.select('-panEncrypted')`, serialize through `toUserApplicationDto` (omitting all PAN fields), and return `{ id, upiId }` only on authorized reveal.
- **Session, CSRF & Rate Limiting**: `HttpOnly` JWT session cookies backed by MongoDB `sessions` (with immediate revocation on logout, password reset/change, and user deactivation), Helmet headers, CORS origin restrictions, timing-safe double-submit CSRF tokens, and `express-rate-limit`.

See [SECURITY.md](./docs/SECURITY.md) and [API_DOCUMENTATION.md](./docs/API_DOCUMENTATION.md) for full details.

---

## 11. Socket.IO Real-Time Sync

- Served on the same HTTP server (`http://localhost:5000`), authenticated via the verified `ipo_session` cookie.
- Sockets join only server-derived private rooms (`user:<userId>` or `admins`); client room-join events are rejected (`FORBIDDEN_ROOM_ACTION`).
- Events emitted: `ipo:published`, `ipo:unpublished`, `ipo:request:created`, `ipo:request:updated`, `application:created`, `application:updated`, `application:deleted`, and `notification:new` (all stripped of PAN fields).

---

## 12. Testing & Quality Checks

```bash
# Backend integration tests (Vitest + Supertest + Socket.IO against ipo_management_test)
npm run test:backend

# Full-stack end-to-end tests (Playwright + Chrome against isolated ipo_management_e2e DB)
npm run test:e2e

# Combined test suites
npm test

# Static linting & TypeScript/Vite production builds
npm run lint
npm run build
```

See [TESTING_REPORT.md](./docs/TESTING_REPORT.md) for recorded test coverage and verification runs.

---

## 13. Troubleshooting

- **MongoDB connection failure**: Ensure MongoDB is running cleanly on `127.0.0.1:27017` (or Atlas URI is reachable) and `MONGODB_URI` is set in `backend/.env`.
- **Invalid environment configuration on startup**: Run `node scripts/generate-env.mjs` to generate valid 32-byte `SESSION_SECRET` and `DATA_ENCRYPTION_KEY` values.
- **PowerShell `npm.ps1` execution policy error**: Use `npm.cmd` instead of `npm` inside Windows PowerShell.
- **403 `PASSWORD_CHANGE_REQUIRED`**: Complete the initial forced password change before invoking `/api/admin/*` or `/api/user/*`.
