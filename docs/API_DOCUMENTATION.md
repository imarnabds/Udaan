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
