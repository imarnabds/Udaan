# Security Architecture

## 1. Authentication & Session Management
- **Password Hashing**: Argon2id (`argon2`) with memory cost 19 MiB, time cost 2, parallelism 1. Plaintext passwords are never persisted or logged.
- **Timing Attack Mitigation**: Unknown-username login requests execute a dummy Argon2id verification before returning a generic `"Invalid username or password"` error (`401`).
- **Server-Tracked Sessions + HttpOnly Cookies**:
  - Upon login, a signed JWT (`HS256`, `SESSION_SECRET`) is issued inside an `HttpOnly`, `SameSite=Lax`, path `/` cookie (`ipo_session`).
  - The SHA-256 hash of the token is stored in the MongoDB `sessions` collection with an `expiresAt` TTL index.
  - Every HTTP request and Socket.IO handshake verifies both the JWT signature and the active DB session record + `user.isActive === true`.
  - Logout, account deactivation, password change, and admin password reset immediately delete the corresponding session documents in MongoDB and disconnect active user sockets.
- **Forced Initial Password Change**: Newly seeded admin (`arnab`) and admin-provisioned users with `mustChangePassword: true` are blocked from accessing `/api/admin/*`, `/api/user/*`, and Socket.IO (`403 PASSWORD_CHANGE_REQUIRED`) until they complete `POST /api/auth/change-password`.

## 2. Role-Based Access Control (RBAC) & User Isolation
- Roles: `ADMIN` and `USER`.
- Public self-registration does not exist.
- All `/api/admin/*` routes enforce `authenticate` -> `requirePasswordChanged` -> `requireRole('ADMIN')`.
- All `/api/user/*` routes derive identity strictly from `req.auth.user._id`. Any `userId` supplied in query strings, parameters, or bodies is ignored or rejected.
- All `/api/user/*` queries include `{ userId: authenticatedUser._id, isDeleted: false }` at the MongoDB query layer.

## 3. Sensitive Data Encryption at Rest
- PAN numbers and UPI IDs are encrypted via the centralized `backend/src/services/encryptionService.ts` using **AES-256-GCM**.
- Each encryption operation uses a fresh cryptographically random 12-byte IV (`crypto.randomBytes(12)`) and records a 16-byte authentication tag in versioned format `v1:<iv_hex>:<tag_hex>:<cipher_hex>`.
- `DATA_ENCRYPTION_KEY` (32 bytes) is loaded exclusively from backend environment configuration and never committed to Git or exposed to the frontend.
- API DTO serializers separate administrator (`toAdminApplicationDto`) and investor (`toUserApplicationDto`) views:
  - Administrator views display masked PAN/UPI (`ABCDE****F`, `rah***@okaxis`) with audited read-only full decryption on `GET /api/admin/applications/:id/sensitive`.
  - Regular user queries project `-panEncrypted`, strictly omit `pan`, `panMasked`, and `panEncrypted` from all user DTOs and Socket.IO payloads, and return `{ id, upiId }` only on authorized `GET /api/user/applications/:id/sensitive` reveal.
  - Encrypted ciphertext and unmasked sensitive fields are never exposed in list payloads, logs, notifications, or audit entries.

## 4. Transport, Header, CSRF & Rate-Limit Controls
- **Helmet**: Sets standard security headers across all API responses.
- **CORS**: Restricted to configured `FRONTEND_URL` (`http://localhost:5173`) with `credentials: true`.
- **CSRF Protection**: Double-submit token pattern (`XSRF-TOKEN` cookie verified against `X-CSRF-Token` header with `crypto.timingSafeEqual`) plus `Origin` validation on all state-changing routes.
- **Rate Limiting**: Brute-force login rate limiter (`express-rate-limit`, skipping successful requests) plus global API rate limiting.
- **Input Validation**: Every route validates `params`, `query`, and `body` via strict Zod schemas before reaching controller logic.

## 5. Socket.IO Security
- Handshake middleware parses cookies and verifies both the session token in MongoDB and `user.isActive` / `!user.mustChangePassword`.
- Clients are automatically placed solely into their server-derived room (`user:<userId>` or `admin:<adminId>`).
- Client-emitted room manipulation events (`join`, `join:room`, `subscribe`, `leave`) are explicitly rejected with `FORBIDDEN_ROOM_ACTION`.
- Payloads emitted over Socket.IO pass through `omitPanFromSocketPayload` (`UserApplicationDto`, with masked UPI only and zero PAN fields) and are dispatched strictly to `user:<targetUserId>`.

## 6. Backup & Restoration Recommendations
- Never store `.env` / `DATA_ENCRYPTION_KEY` alongside MongoDB dumps (`mongodump`).
- Store `DATA_ENCRYPTION_KEY` in an offline/separate secrets vault. Without the matching 32-byte key, `panEncrypted` and `upiEncrypted` fields cannot be decrypted after restore.
- Perform regular authenticated `mongodump` snapshots of the `ipo_management` database while retaining `audit_logs` and soft-deleted `applications` (`isDeleted: true`) for accountability.
