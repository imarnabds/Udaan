# API Documentation

Base URL: `http://localhost:5000`

All responses use a consistent JSON envelope:
- **Success**: `{ "success": true, "data": ... }`
- **Error**: `{ "success": false, "error": { "code": "...", "message": "...", "details"?: ... } }`

All state-changing requests (`POST`, `PATCH`, `DELETE`, except `POST /api/auth/login`) require the `X-CSRF-Token` header matching the `XSRF-TOKEN` cookie alongside the `HttpOnly` `ipo_session` cookie.

---

## Health

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns non-sensitive service & DB readiness (`200` connected, `503` degraded; `Cache-Control: no-store`, no auth/CSRF required) |

---

## Authentication (`/api/auth`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/auth/csrf-token` | Public | Issues/refreshes `XSRF-TOKEN` cookie and returns `{ csrfToken }` |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticates credentials, creates DB session, sets `ipo_session` HttpOnly cookie |
| `POST` | `/api/auth/logout` | Cookie + CSRF | Revokes server session in MongoDB and clears cookies |
| `GET` | `/api/auth/me` | Authenticated | Returns current user DTO and refreshes CSRF token |
| `POST` | `/api/auth/change-password` | Authenticated | Verifies current password, updates Argon2id hash, clears `mustChangePassword`, revokes other sessions |

---

## Administrator Endpoints (`/api/admin`)

Requires: Authenticated session + `mustChangePassword === false` + `role === 'ADMIN'`.

### Dashboard & Audit
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/dashboard` | Dynamic stats (`totalUsers`, `publishedIposCount`, `pendingRequestsCount`, `approvedRequestsCount`, `totalApplicants`, `appliedCount`, `allottedCount`, `notAllottedCount`), per-user breakdown, and recent audit logs |
| `GET` | `/api/admin/audit-logs` | Paginated, filterable (`entityType`: `USER\|IPO\|IPO_REQUEST\|APPLICATION\|AUTH`, `action`, `search`) historical audit trail |

### User Management
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/users` | Paginated user list with `search`, `status` (`all\|active\|inactive`), `sortBy`, `sortOrder`, and dynamic `totalApplications` |
| `GET` | `/api/admin/users/:id/summary` | Individual user profile and dynamic application status breakdown |
| `GET` | `/api/admin/users/:id/approved-ipos` | Active IPOs with an `APPROVED` request for user `:id` |
| `POST` | `/api/admin/users` | Create regular `USER` account |
| `PATCH` | `/api/admin/users/:id` | Update user `name`, `username`, or `email` |
| `PATCH` | `/api/admin/users/:id/status` | Activate or deactivate user account (`isActive`); revokes sessions & sockets when deactivated |
| `PATCH` | `/api/admin/users/:id/reset-password` | Reset user password, optionally enforce `mustChangePassword`, revoke sessions & sockets |

### IPO Management
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/ipos` | Paginated IPOs with `ipoPrice` (INR numeric or `null` for legacy records), `search`, `status`, `publicationStatus` (`ALL\|DRAFT\|PUBLISHED`), `active`, sorting, `requestCount`, and `applicantCount` |
| `POST` | `/api/admin/ipos` | Create IPO (`companyName`, `ipoName`, required positive numeric `ipoPrice`, `openDate`, `closeDate`, optional `listingDate`, `status`, `publicationStatus`, `description`, `isActive`); emits `ipo:published` if published+active |
| `PATCH` | `/api/admin/ipos/:id` | Edit IPO details (including positive `ipoPrice`), active state, or publication status; emits `ipo:published` / `ipo:unpublished` on visibility transitions |
| `PATCH` | `/api/admin/ipos/:id/publish` | Publish (`PUBLISHED`) or unpublish (`DRAFT`) an IPO |

### IPO Requests Management
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/requests` | Paginated user IPO requests filterable by `status` (`ALL\|PENDING\|APPROVED\|REJECTED`), `userId`, `ipoId`, `search` |
| `GET` | `/api/admin/requests/:id` | Detailed single request view with requesting user, IPO details, and applicant count |
| `PATCH` | `/api/admin/requests/:id/approve` | Atomically approves a `PENDING` request, logs `APPROVE_IPO_REQUEST`, creates notification, and emits `ipo:request:updated` + `notification:new` to requesting user |
| `PATCH` | `/api/admin/requests/:id/reject` | Atomically rejects a `PENDING` request with optional `rejectionReason`, logs `REJECT_IPO_REQUEST`, creates notification, and emits `ipo:request:updated` + `notification:new` |

### Applicant Management
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/applications` | Paginated active (`isDeleted: false`) applications filterable by `userId`, `ipoId`, `status` (`ALL\|APPLIED\|ALLOTTED\|NOT_ALLOTTED`), `search` (`AdminApplicationDto` with masked PAN/UPI + `ipo.ipoPrice`) |
| `GET` | `/api/admin/applications/:id/sensitive` | Audited read-only decryption of single applicant full PAN & UPI (`{ id, pan, upiId }`, `Cache-Control: no-store`) |
| `POST` | `/api/admin/applications` | Add encrypted applicant record (`userId`, `ipoId`, `applicantName`, `pan`, `upiId`, `status`); requires active user, active IPO, approved `IpoRequest` (`400 IPO_REQUEST_NOT_APPROVED`), and detects duplicate active PAN in same `(userId, ipoId)` (`409 DUPLICATE_APPLICANT`); emits sanitized `UserApplicationDto` (`application:created`, omitting PAN) + `notification:new` |
| `PATCH` | `/api/admin/applications/:id` | Update applicant details or status (`APPLIED`, `ALLOTTED`, `NOT_ALLOTTED`), write audit log & notification, emit sanitized `UserApplicationDto` (`application:updated`, omitting PAN) |
| `DELETE` | `/api/admin/applications/:id` | Soft-delete applicant (`isDeleted: true`, `deletedAt`, `deletedBy`), write audit log & notification, emit `application:deleted` |

---

## Regular User Endpoints (`/api/user`)

Requires: Authenticated session + `mustChangePassword === false`.

**Security invariant**: Every query unconditionally enforces `userId: req.auth.user._id` derived from the verified session. Client-supplied user IDs are ignored.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/user/dashboard` | Dynamic user stats (`totalApplicants`, `appliedCount`, `allottedCount`, `notAllottedCount`, `pendingRequestsCount`, `approvedRequestsCount`, `publishedIposCount`, `unreadNotificationsCount`) |
| `GET` | `/api/user/available-ipos` | Lists active `PUBLISHED` IPOs with read-only `ipoPrice` annotated with the user's request status and controlled re-request eligibility |
| `GET` | `/api/user/requests` | Paginated IPO requests belonging strictly to the authenticated user (`status`, `search` filters) with populated `ipo.ipoPrice` |
| `POST` | `/api/user/requests` | Submits a `PENDING` request (`{ ipoId }`) for a published active non-closed IPO, prevents duplicate active/approved requests (`409`), limits post-rejection re-requests, notifies admins (`ipo:request:created` + `notification:new`) |
| `GET` | `/api/user/ipos` | Returns IPOs (with read-only `ipoPrice`) where the authenticated user has an `APPROVED` request or active applicant records |
| `GET` | `/api/user/applications` | Paginated active applications belonging strictly to authenticated user, filterable by `ipoId`, `status`, `search` (`UserApplicationDto` with masked UPI & `ipo.ipoPrice`; PAN properties strictly omitted) |
| `GET` | `/api/user/applications/:id` | Single application lookup scoped strictly to `{ _id: id, userId: authUser._id, isDeleted: false }` (`404` otherwise; PAN omitted) |
| `GET` | `/api/user/applications/:id/sensitive` | Authorized read-only UPI decryption (`{ id, upiId }`) of the authenticated user's own applicant record (`404` for other users' IDs, `Cache-Control: no-store`; PAN never returned to regular users) |
| `GET` | `/api/user/notifications` | Paginated notifications for the authenticated user or admin (`unreadOnly` filter supported) and `unreadCount` |
| `PATCH` | `/api/user/notifications/read-all` | Marks all unread notifications for the authenticated user as read |
| `PATCH` | `/api/user/notifications/:id/read` | Marks a single owned notification as read |
| `GET` | `/api/user/allotment-consents` | Paginated Gate 1 consent status for the authenticated user's applications (zero PAN fields) |
| `PATCH` | `/api/user/allotment-consents/application/:id` | Grants or revokes Gate 1 user authorization for automated allotment checking on one owned application |
| `PATCH` | `/api/user/allotment-consents/ipo/:ipoId` | Bulk grants or revokes Gate 1 consent for all owned active applications under an IPO (emits one consolidated admin notification when updating multiple rows) |

### Allotment Verification (`/api/admin/allotment`, Admin Only)
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/allotment/providers` | Lists registered registrar descriptors and active environment guardrails (`mockProviderEnabled`, `externalProvidersEnabled`, `schedulerEnabled`) |
| `GET` | `/api/admin/allotment/ipos/:id/feasibility` | Evaluates IPO provider feasibility, active blockers, and dual-gate consent readiness |
| `PATCH` | `/api/admin/allotment/ipos/:id/registrar` | Updates IPO `registrarCode`, `registrarReferenceId`, and `autoAllotmentCheckEnabled` |
| `GET` | `/api/admin/allotment/consents` | Paginated dual-gate consent records with masked PAN and Gate 1 / Gate 2 filters |
| `PATCH` | `/api/admin/allotment/consents/:id/verify` | Verifies or revokes Gate 2 PAN-holder consent (requires `consentSource` + `proofReference`, raw PAN rejected) |
| `PATCH` | `/api/admin/allotment/consents/bulk-verify` | Bulk verifies or revokes Gate 2 consent across selected applications |
| `POST` | `/api/admin/allotment/mock-fixtures` | Dev/test-only synthetic fixture loader for `MOCK_REGISTRAR` (`403` in production) |
| `POST` | `/api/admin/allotment/import` | Multipart CSV/XLSX official registrar report upload (max `2 MB`, max `5,000` rows, `PREVIEW` or `APPLY_EXACT_MATCHES`) |
| `POST` | `/api/admin/allotment/batches/:id/apply-exact` | Applies pending exact-PAN matches in a staged batch (deduplicated, skips deleted/already-decided apps, refreshes batch summary, writes batch audit log) |
| `GET` | `/api/admin/allotment/batches` | Paginated official report import batch summaries |
| `GET` | `/api/admin/allotment/records` | Paginated verification outcomes and review queue items |
| `PATCH` | `/api/admin/allotment/records/:id/resolve` | Resolves a queued item (`APPROVE_AND_APPLY` or `DISMISS`) and refreshes parent batch summary counts |
| `POST` | `/api/admin/allotment/runs` | Triggers a guarded manual allotment verification sweep |
| `GET` | `/api/admin/allotment/runs` | Paginated sweep execution history and scheduler timer status |
| `POST` | `/api/admin/allotment/applications/:id/check` | Single-application guarded provider check (records an `AllotmentVerificationRecord` when provider executes) |

### Additional Auth Endpoint
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/auth/socket-token` | Authenticated + password changed | Issues short-lived (120s) JWT scoped exclusively for Socket.IO handshake (rejected on REST routes) |
