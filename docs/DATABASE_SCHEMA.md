# Database Schema Documentation

**Database Name**: `ipo_management` (MongoDB via Mongoose ODM)

All user records, IPO offerings, IPO application requests, encrypted applicant records, sessions, audit logs, and user/admin notifications reside in a single centralized MongoDB database with strict query-level ownership isolation.

---

## Collections

### 1. `users` (`User`)

| Field | Type | Constraints | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Primary identifier |
| `name` | `String` | Required, 2–100 chars, trimmed | Display name (e.g., Arnab, Abhay, Ashutosh, Raushan) |
| `username` | `String` | Required, unique, lowercase, 2–50 chars | Login identifier |
| `email` | `String` | Optional, partial unique (when string), lowercase | Optional contact email |
| `passwordHash` | `String` | Required, `select: false` | Argon2id password hash |
| `role` | `String` | Enum: `ADMIN`, `USER`; default `USER` | Role-based access control level |
| `isActive` | `Boolean` | Required, default `true` | Account activation status |
| `mustChangePassword` | `Boolean` | Required, default `true` | Forces password rotation on next login |
| `createdAt` | `Date` | Mongoose timestamp | Account creation timestamp |
| `updatedAt` | `Date` | Mongoose timestamp | Last profile/credential update |

**Indexes**:
- `{ username: 1 }` (`unique: true`)
- `{ email: 1 }` (`unique: true`, `partialFilterExpression: { email: { $type: 'string' } }`)
- `{ role: 1, isActive: 1 }`

---

### 2. `sessions` (`Session`)

| Field | Type | Constraints | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Session identifier |
| `userId` | `ObjectId` | Ref `User`, required, indexed | Owner user ID |
| `tokenHash` | `String` | Required, unique | SHA-256 hex digest of issued JWT session token |
| `expiresAt` | `Date` | Required, TTL index | Expiration timestamp |
| `userAgent` | `String` | Default `""` | Browser/client user agent |
| `ipAddress` | `String` | Default `""` | Client IP address |
| `createdAt` | `Date` | Default `Date.now` | Session creation timestamp |

**Indexes**:
- `{ tokenHash: 1 }` (`unique: true`)
- `{ userId: 1 }`
- `{ expiresAt: 1 }` (`expireAfterSeconds: 0` MongoDB TTL auto-cleanup)

---

### 3. `ipos` (`Ipo`)

| Field | Type | Constraints | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Primary identifier |
| `companyName` | `String` | Required, 2–140 chars | Issuing company legal name |
| `ipoName` | `String` | Required, 2–140 chars | Offering title (e.g., `Atomberg IPO`) |
| `ipoPrice` | `Number \| null` | Optional positive (`> 0`), default `null` | Issue price per share in INR (`null` renders `"Price not specified"` for legacy records) |
| `openDate` | `Date` | Required | Issue open date |
| `closeDate` | `Date` | Required (`>= openDate`) | Issue close date |
| `listingDate` | `Date \| null` | Optional (`>= closeDate` if provided) | Listing date |
| `status` | `String` | Enum: `UPCOMING`, `OPEN`, `CLOSED`, `LISTED` | Issue lifecycle stage |
| `publicationStatus` | `String` | Enum: `DRAFT`, `PUBLISHED`; default `DRAFT` | Controls visibility in users' Available IPOs |
| `publishedAt` | `Date \| null` | Default `null` | First publication timestamp |
| `isActive` | `Boolean` | Required, default `true` | Active availability flag |
| `description` | `String` | Max 1000 chars, default `""` | Optional notes |
| `createdAt` | `Date` | Mongoose timestamp | Creation timestamp |
| `updatedAt` | `Date` | Mongoose timestamp | Last modification timestamp |

**Indexes**:
- `{ isActive: 1, publicationStatus: 1, status: 1 }`
- `{ ipoName: 1, companyName: 1 }`

---

### 4. `ipo_requests` (`IpoRequest`)

Represents a user's request to the administrator to apply under a published IPO. Separated from `applications` because one approved IPO request can have multiple underlying account-holder applicant records (`X`, `Y`, `Z`).

| Field | Type | Constraints | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Primary identifier |
| `userId` | `ObjectId` | Ref `User`, required | Requesting regular user (from verified session) |
| `ipoId` | `ObjectId` | Ref `Ipo`, required | Target published IPO |
| `status` | `String` | Enum: `PENDING`, `APPROVED`, `REJECTED`; default `PENDING` | Request workflow state |
| `requestedAt` | `Date` | Required, default `Date.now` | Submission timestamp |
| `reviewedBy` | `ObjectId \| null` | Ref `User`, default `null` | Admin who approved/rejected |
| `reviewedAt` | `Date \| null` | Default `null` | Admin decision timestamp |
| `rejectionReason` | `String` | Max 500 chars, default `""` | Optional administrative rejection reason |
| `createdAt` | `Date` | Mongoose timestamp | Record creation timestamp |
| `updatedAt` | `Date` | Mongoose timestamp | Last modification timestamp |

**Indexes**:
- `{ userId: 1, ipoId: 1 }` (`unique: true`, `partialFilterExpression: { status: { $in: ['PENDING', 'APPROVED'] } }`) — prevents duplicate active/approved requests while supporting controlled re-requests after rejection
- `{ status: 1, requestedAt: -1 }`
- `{ userId: 1, requestedAt: -1 }`
- `{ ipoId: 1, status: 1 }`

---

### 5. `applications` (`Application`)

Represents an actual applicant/account-holder record entered by the administrator under an approved user + IPO request. Multiple independent documents are supported for the same `(userId, ipoId)` without arbitrary limits.

| Field | Type | Constraints | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Primary identifier |
| `userId` | `ObjectId` | Ref `User`, required | Owning user account |
| `ipoId` | `ObjectId` | Ref `Ipo`, required | Associated IPO |
| `applicantName` | `String` | Required, 1–120 chars | Account holder / applicant name (e.g., `X`, `Y`, `Z`) |
| `panEncrypted` | `String` | Required | AES-256-GCM encrypted PAN (`v1:<iv>:<tag>:<cipher>`) |
| `upiEncrypted` | `String` | Required | AES-256-GCM encrypted UPI ID (`v1:<iv>:<tag>:<cipher>`) |
| `status` | `String` | Enum: `APPLIED`, `ALLOTTED`, `NOT_ALLOTTED` | Allotment outcome state |
| `isDeleted` | `Boolean` | Required, default `false` | Soft deletion flag |
| `deletedAt` | `Date \| null` | Default `null` | Timestamp of soft deletion |
| `deletedBy` | `ObjectId \| null` | Ref `User`, default `null` | Admin ID who soft-deleted |
| `createdBy` | `ObjectId` | Ref `User`, required | Admin ID who created |
| `updatedBy` | `ObjectId` | Ref `User`, required | Admin ID who last modified |
| `createdAt` | `Date` | Mongoose timestamp | Creation timestamp |
| `updatedAt` | `Date` | Mongoose timestamp | Last update timestamp |

**Indexes**:
- `{ userId: 1, ipoId: 1, isDeleted: 1 }` (non-unique — supports multiple applicants per user + IPO)
- `{ ipoId: 1, isDeleted: 1 }`
- `{ userId: 1, isDeleted: 1, status: 1 }`
- `{ isDeleted: 1, updatedAt: -1 }`

---

### 6. `audit_logs` (`AuditLog`)

| Field | Type | Constraints | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Primary identifier |
| `adminId` | `ObjectId` | Ref `User`, required | Acting user/administrator ID |
| `action` | `String` | Required, max 80 chars | Event code (`PUBLISH_IPO`, `APPROVE_IPO_REQUEST`, `CREATE_APPLICATION`, etc.) |
| `entityType` | `String` | Enum: `USER`, `IPO`, `IPO_REQUEST`, `APPLICATION`, `AUTH` | Target entity domain |
| `entityId` | `ObjectId` | Required | Target document ID |
| `previousValues` | `Mixed \| null` | Sanitized object | Masked snapshot prior to mutation |
| `newValues` | `Mixed \| null` | Sanitized object | Masked snapshot after mutation |
| `timestamp` | `Date` | Required, default `Date.now` | Event timestamp |

**Security Rule**: Unmasked PAN, unmasked UPI IDs, and password hashes are strictly stripped/never written to `audit_logs`.

---

### 7. `notifications` (`Notification`)

| Field | Type | Constraints | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Primary identifier |
| `userId` | `ObjectId` | Ref `User`, required | Recipient user or admin ID |
| `applicationId` | `ObjectId \| null` | Ref `Application`, default `null` | Related application ID (if applicable) |
| `ipoRequestId` | `ObjectId \| null` | Ref `IpoRequest`, default `null` | Related IPO request ID (if applicable) |
| `ipoId` | `ObjectId \| null` | Ref `Ipo`, default `null` | Related IPO ID (if applicable) |
| `type` | `String` | Enum: `APPLICATION_CREATED`, `APPLICATION_UPDATED`, `APPLICATION_STATUS_CHANGED`, `APPLICATION_DELETED`, `IPO_PUBLISHED`, `IPO_REQUEST_CREATED`, `IPO_REQUEST_APPROVED`, `IPO_REQUEST_REJECTED` | Notification type |
| `message` | `String` | Required, max 400 chars | Human-readable event message |
| `isRead` | `Boolean` | Required, default `false` | Read status |
| `createdAt` | `Date` | Required, default `Date.now` | Event timestamp |

**Indexes**:
- `{ userId: 1, isRead: 1, createdAt: -1 }`

---

## Allotment Verification Collections

### 8. `allotment_consents`
Tracks dual-gate consent (`userGate` + `adminGate`) per application.
- **Indexes**: `{ applicationId: 1 }`, `{ userId: 1, ipoId: 1 }`, `{ 'userGate.status': 1, 'adminGate.status': 1 }`
- Reset automatically when an application's PAN, owning user, or IPO is modified.

### 9. `allotment_import_batches`
Tracks official registrar CSV/XLSX import runs (`PREVIEW` / `APPLY_EXACT_MATCHES`, SHA-256 digest, summary counters, status).
- **Indexes**: `{ ipoId: 1, createdAt: -1 }`

### 10. `allotment_verification_records`
Individual verification outcomes from report imports, manual checks, or scheduled sweeps (`panMasked` only stored in standard queries; optional `panHmac` hidden via `select: false`).
- **Indexes**: `{ ipoId: 1, reviewState: 1, createdAt: -1 }`, `{ batchId: 1, rowNumber: 1 }`, `{ applicationId: 1, reviewState: 1, nextRetryAt: 1 }`, `{ runId: 1 }`

### 11. `allotment_check_runs`
Execution history and metrics for manual and scheduled allotment verification sweeps.
- **Indexes**: `{ startedAt: -1 }`, `{ ipoId: 1, startedAt: -1 }`

*(Also note `ipos` includes `registrarCode`, `registrarReferenceId`, and `autoAllotmentCheckEnabled`; `sessions` includes `csrfTokenHash`; `audit_logs` includes allotment entity types; `notifications` includes `ALLOTMENT_CONSENT_UPDATED` and `ALLOTMENT_RESULT_VERIFIED`.)*
