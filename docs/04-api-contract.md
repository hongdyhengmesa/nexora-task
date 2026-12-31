# 04 · API Contract

The API is a JSON REST service built with NestJS. Every endpoint below is
implemented and exercised by the seed data and Postman collection.

- **Base URL (development):** `http://localhost:3000/api`
- **Interactive docs:** `http://localhost:3000/docs` (Swagger UI)
- **Machine-readable spec:** [`openapi.yaml`](openapi.yaml) (OpenAPI 3.1)
- **Postman:** [`../postman/Nexora.postman_collection.json`](../postman/Nexora.postman_collection.json)

## Conventions

| Topic | Rule |
| --- | --- |
| Format | JSON (`application/json`), except file uploads (`multipart/form-data`) |
| IDs | UUID v4 strings |
| Dates | ISO-8601 UTC strings, e.g. `2026-12-31T17:00:00.000Z` |
| Auth | `Authorization: Bearer <accessToken>` on every route except `POST /auth/login`, `POST /auth/register`, `GET /health` |
| Token lifetime | `JWT_EXPIRES_IN`, default `1d` |
| Pagination | `page` (default 1) and `limit` (default 20, max 100) |
| Unknown fields | Stripped by the global `ValidationPipe` (`whitelist: true`) |
| Soft delete | Deleted tasks return `404` everywhere, but their history remains in the database |
| File URLs | `fileUrl` is server-relative (`/uploads/<storedName>`) |

### Success responses

- Single resource → the resource object.
- Collection → either a bare array (`users`, `departments`, `categories`,
  `comments`, `activity`, `attachments`) or a paginated envelope (`tasks`).
- Mutations that do not return a resource → `{ "success": true }`.

Paginated task envelope:

```json
{
  "data": [ /* TaskSummary[] */ ],
  "meta": { "total": 42, "page": 1, "limit": 20, "totalPages": 3 }
}
```

### Error responses

NestJS uses a consistent error envelope:

```json
{
  "statusCode": 403,
  "message": "You do not have permission to edit this task",
  "error": "Forbidden"
}
```

Validation errors return an array of messages:

```json
{
  "statusCode": 400,
  "message": [
    "title must be longer than or equal to 3 characters",
    "priority must be one of the following values: LOW, MEDIUM, HIGH, URGENT"
  ],
  "error": "Bad Request"
}
```

| Status | Meaning in Nexora |
| --- | --- |
| `200 OK` | Read or update succeeded |
| `201 Created` | Resource created (Nest default for `POST`) |
| `400 Bad Request` | Validation failure, bad relation id, `dueDate < startDate`, primary assignee not in assignee list, missing upload file |
| `401 Unauthorized` | Missing/expired/invalid token, or wrong login credentials |
| `403 Forbidden` | Authenticated but not allowed (role, ownership, assignment or grant check failed) |
| `404 Not Found` | Unknown id, soft-deleted task, or assignment/grant/attachment not on that task |
| `409 Conflict` | Registration email already exists |
| `413 Payload Too Large` | Upload exceeds `MAX_FILE_SIZE_MB` (default 10 MB) |
| `500 Internal Server Error` | Unexpected server failure |

> The current build has no rate limiting or refresh tokens. Both are listed in
> the [roadmap](07-roadmap.md).

## Authentication

### `POST /auth/login` — public

With two-factor authentication enabled, a correct password returns HTTP 200 with `{"requiresFactor":true}` and no session. Repeat the request with `factor` containing a fresh six-digit code or one unused recovery code. Admins without an authenticator can only access enrollment, their own identity and logout until setup is complete. See the [security endpoints](10-security.md).

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"manager@taskflow.dev","password":"Password123!"}'
```

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "29193802-879b-42e0-8c35-bec998b60859",
    "email": "manager@taskflow.dev",
    "fullName": "Morgan Manager",
    "role": "MANAGER",
    "jobTitle": "Engineering Manager",
    "avatarUrl": null,
    "isActive": true,
    "departmentId": "fbd3ea68-f74b-4db9-847b-0ffe5644e871",
    "createdAt": "2026-12-05T05:10:47.348Z",
    "department": { "id": "fbd3ea68-...", "name": "Engineering", "code": "ENG" },
    "managedDepartments": [
      { "id": "fbd3ea68-...", "name": "Engineering", "code": "ENG" }
    ]
  }
}
```

`401` for an unknown email, wrong password, or inactive user.

### `POST /auth/forgot-password` — public

Send `{ "email": "member@example.com" }`. The response is HTTP 202 with
`{ "success": true }` for active, unknown, inactive and throttled addresses.
An active member receives a six-digit code by email. A missing mail transport
returns HTTP 503. A new code supersedes the previous one after a 60-second cooldown.

### `POST /auth/verify-reset-code` — public

Send `email` and a six-digit string `code`, keeping any leading zeros. Codes
expire after ten minutes or five failed attempts. HTTP 200 consumes the code
and returns a single-use `resetToken` valid for ten minutes. Keep it in memory.
A new code invalidates any previous token.

### `POST /auth/reset-password` — public

Send `email`, `resetToken` and `newPassword` (at least eight characters and
at most 72 UTF-8 bytes). HTTP 400 covers invalid input and expired or used
tokens. HTTP 200 indicates the password changed and all existing sessions
ended. Sign in again to obtain a fresh JWT.

### `POST /auth/register` — public

Self-registration always creates an `EMPLOYEE`. Role changes require an admin.

```json
{
  "fullName": "Jane Doe",
  "email": "jane@taskflow.dev",
  "password": "Password123!"
}
```

Returns `{ accessToken, user }`. Public signup leaves the account unassigned.
Supplying a department returns HTTP 400. Use an invitation for team membership.
An existing email address returns HTTP 409.

### `POST /auth/accept-invite` — public

Consumes a one-time invitation token, creates the account with the role and
department chosen by the inviter, and returns the same `{ accessToken, user }`
shape as login.

```json
{
  "token": "d128d389a86c9c25094f2ce37f7e5ff22f273e7235c126603d3e404fd4db9231",
  "fullName": "Jordan Invitee",
  "password": "Password123!"
}
```

`201` on success. `400` when the token is invalid, already used, revoked, or
expired; `409` when an account already exists for the invited email.

### `GET /auth/me`

Returns the current user with `department` and `managedDepartments` briefs.

## Users

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `GET` | `/users` | admin or manager | List users in scope |
| `GET` | `/users/me` | any authenticated | Current user (same select as `/auth/me` minus managed departments) |
| `GET` | `/users/:id` | self, admin or scoped manager | One user |
| `POST` | `/users` | `ADMIN` | Create a user with an explicit role |
| `PATCH` | `/users/:id` | `ADMIN`, or self | Update profile / role / status / password |
| `DELETE` | `/users/:id` | `ADMIN` | Deactivate (sets `isActive: false`) |

Query parameters for `GET /users`:

| Param | Type | Description |
| --- | --- | --- |
| `q` | string | Case-insensitive search on name, email, job title |
| `role` | enum | `ADMIN`, `MANAGER`, `EMPLOYEE` |
| `departmentId` | uuid | Filter by department |

Example user object:

```json
{
  "id": "aff648a7-cc51-4374-bef9-169e70d167fd",
  "email": "employee@taskflow.dev",
  "fullName": "Elliot Employee",
  "role": "EMPLOYEE",
  "jobTitle": "Backend Engineer",
  "avatarUrl": null,
  "isActive": true,
  "departmentId": "fbd3ea68-f74b-4db9-847b-0ffe5644e871",
  "createdAt": "2026-12-05T05:10:47.348Z",
  "department": { "id": "fbd3ea68-...", "name": "Engineering", "code": "ENG" }
}
```

`POST /users` body:

```json
{
  "email": "newhire@taskflow.dev",
  "password": "Password123!",
  "fullName": "New Hire",
  "role": "EMPLOYEE",
  "departmentId": "fbd3ea68-f74b-4db9-847b-0ffe5644e871",
  "jobTitle": "Frontend Engineer"
}
```

`PATCH /users/:id` body (all optional): `fullName`, `jobTitle`, `avatarUrl`,
`departmentId`, `role`, `isActive`, `password`. Non-admins may only edit their
own profile and may **not** change `role`, `departmentId`, `isActive`, or
another user's password. Deactivating yourself returns `400`.

## Invitations

Email invitations let admins and managers add teammates without choosing a
password for them. The API stores only a SHA-256 hash of the one-time token; the
raw token is sent by email (or logged in development) and is never returned by
the list endpoint.

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `POST` | `/invitations` | `ADMIN`, `MANAGER` | Create an invitation |
| `GET` | `/invitations` | `ADMIN`, `MANAGER` | Admins see all; managers see invitations they sent |
| `POST` | `/invitations/:id/resend` | sender or `ADMIN` | Rotate the token and resend |
| `DELETE` | `/invitations/:id` | sender or `ADMIN` | Revoke a pending invitation |
| `GET` | `/invitations/verify?token=…` | public | Validate a link before showing the accept form |

`POST /invitations` body:

```json
{
  "email": "new.hire@taskflow.dev",
  "role": "EMPLOYEE",
  "departmentId": "fbd3ea68-f74b-4db9-847b-0ffe5644e871",
  "jobTitle": "Frontend Developer"
}
```

`role`, `departmentId`, and `jobTitle` are optional; `role` defaults to
`EMPLOYEE`. `jobTitle` is a specialty (not a permission role) and is copied to
the user's `jobTitle` when the invitation is accepted.
`201` response:

```json
{
  "id": "4712b0e5-...",
  "email": "new.hire@taskflow.dev",
  "role": "EMPLOYEE",
  "jobTitle": "Frontend Developer",
  "status": "PENDING",
  "department": { "id": "fbd3ea68-...", "name": "Engineering", "code": "ENG" },
  "invitedBy": {
    "id": "29193802-...",
    "fullName": "Morgan Manager",
    "email": "manager@taskflow.dev",
    "role": "MANAGER"
  },
  "expiresAt": "2026-12-07T05:47:01.000Z",
  "acceptedAt": null,
  "revokedAt": null,
  "createdAt": "2026-12-05T05:47:01.000Z",
  "inviteUrl": "http://localhost:8081/accept-invite?token=…",
  "emailDelivered": false,
  "emailMode": "console"
}
```

`inviteUrl` is returned once so the UI can offer a copy button even when SMTP is
not configured. `emailMode` is `smtp` when a mail server is configured, or
`console` when the link is only logged.

Rules and statuses:

- Managers may invite only `EMPLOYEE`s into departments they manage (or their
  own department). Admins may invite employees and managers across departments.
- Duplicate pending invitations for the same email return `409`; an existing
  account returns `409`.
- Invitations expire after `INVITE_EXPIRES_HOURS` (default 48 hours).
- Resending rotates the token, so the previous link stops working.
- Status is derived server-side: `PENDING`, `ACCEPTED`, `REVOKED`, `EXPIRED`.
- `GET /invitations/verify` returns `{ email, role, jobTitle, department,
  invitedByName, expiresAt }` for a valid token and `400` otherwise.

## Departments

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `GET` | `/departments` | any authenticated | List departments with manager and counts |
| `GET` | `/departments/:id` | admin or scoped manager | Department with member list |
| `POST` | `/departments` | `ADMIN` | Create a department |
| `PATCH` | `/departments/:id` | `ADMIN` | Rename / recode / set manager / set job titles |
| `DELETE` | `/departments/:id` | `ADMIN` | Delete a department |

A department manager must be an active manager or admin. Department codes use uppercase.

```json
{
  "id": "fbd3ea68-f74b-4db9-847b-0ffe5644e871",
  "name": "Engineering",
  "code": "ENG",
  "description": "Product & platform engineering",
  "jobTitles": ["Frontend Engineer", "Backend Engineer", "QA Engineer"],
  "managerId": "29193802-879b-42e0-8c35-bec998b60859",
  "manager": {
    "id": "29193802-879b-42e0-8c35-bec998b60859",
    "fullName": "Morgan Manager",
    "email": "manager@taskflow.dev",
    "role": "MANAGER"
  },
  "_count": { "members": 3, "tasks": 4 }
}
```

`POST` / `PATCH` accept an optional `jobTitles` array (max 50 strings, max 120
characters each); values are trimmed and de-duplicated case-insensitively. When
empty, the frontend falls back to built-in suggestions by department code/name.

`GET /departments/:id` additionally returns `members` (brief user objects).

## Categories

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `GET` | `/categories` | any authenticated | List categories with task counts |
| `GET` | `/categories/:id` | any authenticated | One category |
| `POST` | `/categories` | `ADMIN`, `MANAGER` | Create |
| `PATCH` | `/categories/:id` | `ADMIN`, `MANAGER` | Update |
| `DELETE` | `/categories/:id` | `ADMIN`, `MANAGER` | Delete (tasks become uncategorised) |

```json
{
  "id": "401dae3f-c2d4-408c-8da2-2e6e0dd6867d",
  "name": "Development",
  "color": "#6366f1",
  "description": "Engineering work",
  "createdById": "e6b34a37-4416-4bae-b25f-103dd8bae676",
  "createdAt": "2026-12-05T05:10:47.352Z",
  "updatedAt": "2026-12-05T05:10:47.352Z",
  "_count": { "tasks": 3 }
}
```

`color` must match `^#[0-9a-fA-F]{6}$`. Duplicate names return `400`.

## Tasks

### Endpoint summary

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `POST` | `/tasks` | `ADMIN`, `MANAGER` | Create a task (optionally with assignments) |
| `GET` | `/tasks` | any authenticated | List tasks visible to the caller, each with a `permissions` snapshot |
| `GET` | `/tasks/stats` | any authenticated | Dashboard counts |
| `GET` | `/tasks/:id` | anyone who can view | Full detail + `permissions` snapshot |
| `PATCH` | `/tasks/:id` | anyone who can edit | Update fields and/or replace assignments |
| `DELETE` | `/tasks/:id` | anyone who can delete | Soft delete |
| `PATCH` | `/tasks/:id/status` | editor **or** assignee | Change status |
| `POST` | `/tasks/:id/assignments` | anyone who can assign | Add or replace assignments |
| `DELETE` | `/tasks/:id/assignments/:assignmentId` | anyone who can assign | Remove one assignment |
| `POST` | `/tasks/:id/edit-grants` | anyone who can assign | Grant edit access |
| `DELETE` | `/tasks/:id/edit-grants/:userId` | anyone who can assign | Revoke edit access |
| `POST` | `/tasks/:id/comments` | anyone who can view | Add a comment |
| `GET` | `/tasks/:id/comments` | anyone who can view | List comments |
| `GET` | `/tasks/:id/activity` | anyone who can view | List activity (newest first) |

Visibility and editing rules are defined in
[05 · Permissions](05-permissions.md). In short: employees see tasks they
created, tasks assigned to them, and tasks assigned to their department;
managers additionally see tasks owned by or assigned to departments they manage;
admins see everything.

### `POST /tasks`

```bash
curl -X POST http://localhost:3000/api/tasks \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "title": "Ship the onboarding flow",
    "description": "Design, build and release the onboarding screens.",
    "priority": "HIGH",
    "status": "TODO",
    "categoryId": "401dae3f-c2d4-408c-8da2-2e6e0dd6867d",
    "departmentId": "fbd3ea68-f74b-4db9-847b-0ffe5644e871",
    "startDate": "2026-12-06T09:00:00.000Z",
    "dueDate": "2026-12-20T17:00:00.000Z",
    "assigneeIds": ["aff648a7-cc51-4374-bef9-169e70d167fd"],
    "departmentIds": ["fbd3ea68-f74b-4db9-847b-0ffe5644e871"],
    "primaryAssigneeId": "aff648a7-cc51-4374-bef9-169e70d167fd"
  }'
```

| Field | Required | Notes |
| --- | --- | --- |
| `title` | yes | 3–∞ characters |
| `description` | no | Free text |
| `priority` | no | Default `MEDIUM` |
| `status` | no | Default `TODO`; setting `COMPLETED` sets `completedAt` |
| `categoryId` | no | Must exist |
| `departmentId` | no | Owning department; defaults to the first assigned department, then the creator's department |
| `startDate`, `dueDate` | no | ISO-8601; `dueDate >= startDate` |
| `assigneeIds` | no | Unique user ids; must be active |
| `departmentIds` | no | Unique department ids |
| `primaryAssigneeId` | no | Must be included in `assigneeIds` |

Rules enforced by the service:

- If exactly one assignee is given and no primary is specified, that assignee
  becomes primary.
- A primary assignee cannot be a department.
- Creating a task writes a `CREATED` activity row in the same transaction.

Returns the full task detail object (`201`).

### `GET /tasks`

| Query | Type | Default | Description |
| --- | --- | --- | --- |
| `page` | integer | `1` | Page number |
| `limit` | integer | `20` | Page size, max 100 |
| `search` | string | — | Case-insensitive title/description search |
| `status` | enum | — | `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `BLOCKED`, `COMPLETED`, `CANCELLED` |
| `priority` | enum | — | `LOW`, `MEDIUM`, `HIGH`, `URGENT` |
| `categoryId` | uuid | — | Filter by category |
| `departmentId` | uuid | — | Filter by owning department |
| `assigneeId` | uuid | — | Tasks with a direct user assignment to this user |
| `createdById` | uuid | — | Filter by creator |
| `overdue` | boolean | — | `dueDate < now` and status not `COMPLETED`/`CANCELLED` |
| `scope` | enum | — | `all`, `assigned`, `created`, `department` |
| `sortBy` | enum | `createdAt` | `createdAt`, `dueDate`, `priority`, `status`, `title`, `updatedAt` |
| `sortOrder` | enum | `desc` | `asc`, `desc` |

Notes:

- Visibility is always applied first; filters can only narrow what the caller
  may already see.
- `scope=assigned` matches direct assignments plus assignments to the caller's
  own department (it does **not** expand to managed departments).
- `scope=department` requires a department; without one the filter is ignored.
- Overdue and due-soon counts exclude closed statuses.

Example:

```bash
curl "http://localhost:3000/api/tasks?status=IN_PROGRESS&priority=HIGH&scope=assigned&page=1&limit=20" \
  -H "Authorization: Bearer $TOKEN"
```

Each item in `data` is a **TaskSummary**:

```json
{
  "id": "a2693fe1-9d58-4252-9ab2-22bec1df57b4",
  "title": "Set up CI pipeline",
  "description": "Add lint, test and build stages.",
  "priority": "HIGH",
  "status": "IN_PROGRESS",
  "startDate": "2026-12-06T09:00:00.000Z",
  "dueDate": "2026-12-12T17:00:00.000Z",
  "completedAt": null,
  "categoryId": "401dae3f-c2d4-408c-8da2-2e6e0dd6867d",
  "departmentId": "fbd3ea68-f74b-4db9-847b-0ffe5644e871",
  "createdById": "29193802-879b-42e0-8c35-bec998b60859",
  "createdAt": "2026-12-05T05:12:05.641Z",
  "updatedAt": "2026-12-05T05:12:05.698Z",
  "deletedAt": null,
  "category": {
    "id": "401dae3f-...",
    "name": "Development",
    "color": "#6366f1",
    "description": "Engineering work",
    "createdById": "e6b34a37-...",
    "createdAt": "2026-12-05T05:10:47.352Z",
    "updatedAt": "2026-12-05T05:10:47.352Z"
  },
  "department": { "id": "fbd3ea68-...", "name": "Engineering", "code": "ENG" },
  "createdBy": { "id": "29193802-...", "email": "manager@taskflow.dev", "fullName": "Morgan Manager", "role": "MANAGER", "jobTitle": "Engineering Manager", "avatarUrl": null, "isActive": true, "departmentId": "fbd3ea68-...", "createdAt": "2026-12-05T05:10:47.348Z" },
  "assignments": [
    {
      "id": "077fcc5e-2b2e-41b9-a65a-c7edc9affbf4",
      "taskId": "a2693fe1-...",
      "type": "USER",
      "userId": "aff648a7-...",
      "departmentId": null,
      "isPrimary": true,
      "assignedById": "29193802-...",
      "assignedAt": "2026-12-05T05:12:05.642Z",
      "user": { "id": "aff648a7-...", "email": "employee@taskflow.dev", "fullName": "Elliot Employee", "role": "EMPLOYEE", "jobTitle": "Backend Engineer", "avatarUrl": null, "isActive": true, "departmentId": "fbd3ea68-...", "createdAt": "2026-12-05T05:10:47.348Z" },
      "department": null
    },
    {
      "id": "5d2dc954-7d0d-4321-815a-0f85c43de7ca",
      "taskId": "a2693fe1-...",
      "type": "DEPARTMENT",
      "userId": null,
      "departmentId": "fbd3ea68-...",
      "isPrimary": false,
      "assignedById": "29193802-...",
      "assignedAt": "2026-12-05T05:12:05.642Z",
      "user": null,
      "department": { "id": "fbd3ea68-...", "name": "Engineering", "code": "ENG" }
    }
  ],
  "_count": { "comments": 0, "attachments": 1 },
  "permissions": {
    "canEdit": true,
    "canDelete": false,
    "canAssign": false,
    "canManageGrants": false,
    "canChangeStatus": true,
    "isAssignee": true
  }
}
```

`permissions` is the caller-scoped snapshot also returned by task detail. The
board view uses `canChangeStatus` to decide which cards can be dragged to another
status column; the server still re-checks permission on every status change.

### `GET /tasks/:id`

Returns the **TaskDetail**: everything in TaskSummary plus:

- `assignments[].assignedBy`
- `editGrants[]` with `user` and `grantedBy`
- `attachments[]` with `uploadedBy`
- `comments[]` with `author` (oldest first)
- `activityLogs[]` with `actor` (newest first)
- `permissions` snapshot

```json
{
  "id": "a2693fe1-...",
  "title": "Set up CI pipeline",
  "editGrants": [
    {
      "id": "42be035d-d641-4cee-b995-9e9b2fce439b",
      "taskId": "a2693fe1-...",
      "userId": "aff648a7-...",
      "grantedById": "29193802-...",
      "grantedAt": "2026-12-05T05:12:05.689Z",
      "user": { "id": "aff648a7-...", "fullName": "Elliot Employee", "...": "..." },
      "grantedBy": { "id": "29193802-...", "fullName": "Morgan Manager", "...": "..." }
    }
  ],
  "attachments": [
    {
      "id": "cb204b58-c325-432c-852c-cd51c98172ca",
      "taskId": "a2693fe1-...",
      "fileName": "taskflow-test.txt",
      "storedName": "1796447525657-b2473a02-...-taskflow-test.txt",
      "fileUrl": "/uploads/1796447525657-b2473a02-...-taskflow-test.txt",
      "fileSize": 17,
      "mimeType": "text/plain",
      "uploadedById": "29193802-...",
      "createdAt": "2026-12-05T05:12:05.659Z",
      "uploadedBy": { "id": "29193802-...", "fullName": "Morgan Manager", "...": "..." }
    }
  ],
  "comments": [],
  "activityLogs": [
    {
      "id": "0f06252e-5456-486a-b7b8-6882bcb7ffd0",
      "taskId": "a2693fe1-...",
      "actorId": "aff648a7-...",
      "action": "STATUS_CHANGED",
      "metadata": { "from": "TODO", "to": "IN_PROGRESS" },
      "createdAt": "2026-12-05T05:12:05.681Z",
      "actor": { "id": "aff648a7-...", "fullName": "Elliot Employee", "...": "..." }
    }
  ],
  "permissions": {
    "canEdit": true,
    "canDelete": false,
    "canAssign": false,
    "canManageGrants": false,
    "canChangeStatus": true,
    "isAssignee": true
  }
}
```

`permissions` is computed for the **calling user** and changes per request. The
UI uses it to render or hide actions. It is advisory only — every mutation is
re-checked server side.

`404` if the task does not exist or was soft-deleted. `403` if the caller cannot
view it.

### `PATCH /tasks/:id`

Accepts any subset of the create fields. Only include what should change.

```json
{
  "title": "Ship onboarding flow v2",
  "priority": "URGENT",
  "dueDate": "2026-12-24T17:00:00.000Z"
}
```

Special semantics:

- `categoryId: null` or `departmentId: null` clears the relation.
- Sending `assigneeIds` and/or `departmentIds` **replaces the entire assignment
  set**. Omitting both leaves assignments untouched.
- Sending only `primaryAssigneeId` moves the primary flag without touching the
  other assignments; the user must already be assigned or the API returns
  `400`.
- Changing assignments requires the assign capability, even if the caller has an
  edit grant. An edit grant lets someone change task fields, not who owns them.
- Change workflow state through `PATCH /tasks/:id/status`. A different status in a general edit returns HTTP 403.
- Each update writes an `UPDATED` activity row; assignment replacement also
  writes an `ASSIGNED` row.

Returns the full TaskDetail.

### `DELETE /tasks/:id`

Soft-deletes: sets `deletedAt`, writes a `DELETED` activity row, returns
`{ "success": true }`. The task disappears from all list/detail/stats queries.
Requires admin, creator, or a manager of the owning/assigned department.

### `PATCH /tasks/:id/status`

```json
{ "status": "IN_REVIEW" }
```

Use a value from `permissions.allowedStatuses`. Assignees submit work from
`IN_PROGRESS`. Responsible managers and admins open `GET /tasks?scope=review`
to find submissions. To approve, send `{"status":"COMPLETED"}`. To request
changes, send `{"status":"IN_PROGRESS","feedback":"Please attach the final report."}`.
The feedback appears in task chat.

Returns the updated TaskDetail. Setting `COMPLETED` stamps `completedAt`; moving
away from `COMPLETED` clears it. A `STATUS_CHANGED` activity row records `from`
and `to`.

### `POST /tasks/:id/assignments`

Add assignments without replacing existing ones unless `replace: true`.

```json
{
  "assigneeIds": ["aff648a7-cc51-4374-bef9-169e70d167fd"],
  "departmentIds": ["fbd3ea68-f74b-4db9-847b-0ffe5644e871"],
  "primaryAssigneeId": "aff648a7-cc51-4374-bef9-169e70d167fd",
  "replace": false
}
```

- Duplicate assignments are ignored (database unique constraints plus a
  pre-check).
- `primaryAssigneeId` must already be assigned.
- `replace: true` deletes all existing assignments first, then inserts the new
  set.
- Returns the full TaskDetail.

`DELETE /tasks/:id/assignments/:assignmentId` removes a single assignment. It
returns `404` if the assignment belongs to a different task. Removing the
primary assignment leaves the task with no primary until one is set again.

### `POST /tasks/:id/edit-grants`

```json
{ "userId": "aff648a7-cc51-4374-bef9-169e70d167fd" }
```

Grants that user permission to edit this task. Idempotent (upsert). Returns the
list of grants for the task, each with the target `user`. Requires the assign
capability (admin, creator, managing manager).

`DELETE /tasks/:id/edit-grants/:userId` revokes the grant and returns
`{ "success": true }`; `404` if no grant exists.

> Edit grants do **not** grant the right to reassign, delete, or manage other
> grants. They only unlock field edits.

### `GET /notifications/stream?taskId=<uuid>`

Open an authenticated server-sent event stream with the usual bearer header.
The optional task ID subscribes the current viewer to chat updates. On `ready`,
refresh notifications and the open task. On `chat`, refresh the task. Other
notification events carry the notification type. Ignore `ping` heartbeats.
Reconnect on disconnect. Events are ephemeral and local to one API instance.
Stored comments and alerts remain available through the REST endpoints.

### `POST /tasks/:id/comments`

```json
{ "body": "QA passed on staging. Waiting on the final changelog." }
```

Send a nonblank `body` of up to 4,000 characters as JSON, or use
`multipart/form-data` to send one non-empty `file` up to 10 MiB with an
optional `body`. Any user with current task view access can share a file.
For a quoted reply, include
`replyToId` with the UUID of a message in this task. A different task's message
or a missing message returns HTTP 400. Everyone with task access can read the
conversation. The response includes `author` and nullable `replyToId`. Saving a
message also records a `COMMENTED` activity.

The optional `file` response contains `fileName`, `fileSize` in bytes and
`mimeType`. Chat files are stored in PostgreSQL with their message. Download
one using authenticated `GET /tasks/:id/comments/:commentId/file` with the
matching task and message IDs. PNG, JPEG and WebP files support preview.
Other files are returned as `application/octet-stream`.

The creator, assignees, assignment authors and the person being replied to can
receive comment notifications. The sender, inactive users, former participants
without task access and users who muted comments are excluded.

```json
{
  "id": "3d1f...",
  "taskId": "a2693fe1-...",
  "authorId": "aff648a7-...",
  "body": "QA passed on staging. Waiting on the final changelog.",
  "createdAt": "2026-12-05T06:00:00.000Z",
  "updatedAt": "2026-12-05T06:00:00.000Z",
  "author": { "id": "aff648a7-...", "fullName": "Elliot Employee", "...": "..." }
}
```

`GET /tasks/:id/comments` returns an array ordered oldest → newest.
`GET /tasks/:id/activity` returns an array ordered newest → oldest. Activity
`metadata` varies by action:

| Action | Metadata |
| --- | --- |
| `CREATED` | `{ title }` |
| `UPDATED` | `{ fields: string[] }` |
| `STATUS_CHANGED` | `{ from, to }` |
| `ASSIGNED` | `{ users, departments, replaced }` or `{ replaced: true, assignees }` |
| `UNASSIGNED` | `{ userId?, departmentId? }` |
| `COMMENTED` | `{ commentId }` |
| `ATTACHMENT_ADDED` / `ATTACHMENT_REMOVED` | `{ fileName, attachmentId }` |
| `EDIT_GRANTED` / `EDIT_REVOKED` | `{ userId }` |
| `DELETED` | none |

### `GET /tasks/stats`

Counts are computed over the caller's visible tasks only.

```json
{
  "total": 7,
  "overdue": 0,
  "dueSoon": 2,
  "assignedToMe": 3,
  "createdByMe": 5,
  "byStatus": {
    "TODO": 2,
    "IN_PROGRESS": 2,
    "IN_REVIEW": 1,
    "BLOCKED": 1,
    "COMPLETED": 1
  },
  "byPriority": {
    "LOW": 1,
    "MEDIUM": 3,
    "HIGH": 2,
    "URGENT": 1
  }
}
```

- `overdue`: `dueDate < now` and not `COMPLETED`/`CANCELLED`.
- `dueSoon`: due within the next 7 days and not closed.
- `assignedToMe`: direct assignments plus assignments to the caller's own
  department.
- `createdByMe`: tasks created by the caller.
- Empty groups are omitted from `byStatus` / `byPriority`.

## Attachments

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `GET` | `/tasks/:id/attachments` | anyone who can view | List attachments |
| `POST` | `/tasks/:id/attachments` | anyone who can edit | Upload a file |
| `DELETE` | `/attachments/:id` | uploader, task creator, or admin/manager with edit access | Delete |

Upload uses `multipart/form-data` with the field name **`file`**:

```bash
curl -X POST "http://localhost:3000/api/tasks/$TASK_ID/attachments" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@./spec.pdf"
```

Limits: `MAX_FILE_SIZE_MB` (default 10), enforced by Multer → `413` when
exceeded. Files are stored under `UPLOAD_DIR` with a randomized prefix and
served at `/uploads/<storedName>`. The original name is preserved in the
database.

Attachment response:

```json
{
  "id": "cb204b58-c325-432c-852c-cd51c98172ca",
  "taskId": "a2693fe1-...",
  "fileName": "spec.pdf",
  "storedName": "1796447525657-b2473a02-...-spec.pdf",
  "fileUrl": "/uploads/1796447525657-b2473a02-...-spec.pdf",
  "fileSize": 248102,
  "mimeType": "application/pdf",
  "uploadedById": "29193802-...",
  "createdAt": "2026-12-05T05:12:05.659Z",
  "uploadedBy": { "id": "29193802-...", "fullName": "Morgan Manager", "...": "..." }
}
```

Attachment deletion removes the database row and logs the event; the file on disk
is unlinked after the transaction (a missing file does not fail the request).

## Health

### `GET /health` — public

```json
{
  "status": "ok",
  "service": "taskflow-api",
  "timestamp": "2026-12-05T06:00:00.000Z",
  "uptime": 123.45
}
```

## End-to-end example

```bash
BASE=http://localhost:3000/api

# 1. Log in
TOKEN=$(curl -s -X POST "$BASE/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"manager@taskflow.dev","password":"Password123!"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')

# 2. Pick a category and an assignee
CATEGORY=$(curl -s "$BASE/categories" -H "Authorization: Bearer $TOKEN" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0))[0].id')
ASSIGNEE=$(curl -s "$BASE/users?role=EMPLOYEE" -H "Authorization: Bearer $TOKEN" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0))[0].id')

# 3. Create a task
TASK=$(curl -s -X POST "$BASE/tasks" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"title\":\"API demo task\",\"priority\":\"HIGH\",\"categoryId\":\"$CATEGORY\",\"assigneeIds\":[\"$ASSIGNEE\"],\"primaryAssigneeId\":\"$ASSIGNEE\"}" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')

# 4. Upload a file
echo "hello taskflow" > /tmp/demo.txt
curl -s -X POST "$BASE/tasks/$TASK/attachments" \
  -H "Authorization: Bearer $TOKEN" -F "file=@/tmp/demo.txt"

# 5. Comment
curl -s -X POST "$BASE/tasks/$TASK/comments" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"body":"Created from the API contract example."}'

# 6. Read it back with permissions
curl -s "$BASE/tasks/$TASK" -H "Authorization: Bearer $TOKEN"
```

## Contract maintenance

- The Nest Swagger decorators remain the development source of truth for the
  live UI; `docs/openapi.yaml` is the reviewed, portable contract.
- When an endpoint changes, update in this order: DTO/service → Swagger
  decorators → `openapi.yaml` → this document → Postman collection.
- The Postman collection's login request stores the token automatically, so the
  whole folder can be run top-to-bottom against a seeded database.
