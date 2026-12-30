# 07 · Roadmap

This page records what is already built, what is intentionally out of scope, and
how the next iterations would slot in without reworking the data model.

## Shipped in v1

### Backend

- JWT authentication (`login`, `register`, `me`) with bcrypt password hashing.
- Role guard and global authentication guard.
- Users: list/search/filter, profile update, admin create, admin role/status
  management, deactivation.
- Email invitations: hashed one-time tokens, expiring links, department/role
  scoping, resend/revoke, console fallback when SMTP is not configured, and a
  public accept endpoint.
- Departments: CRUD, manager assignment, members, task/member counts.
- Categories: CRUD with hex color validation.
- Tasks: create, list with filters/search/sort/pagination, detail, update, soft
  delete.
- Assignment to many users and many departments, with one primary responsible
  person and assignment provenance.
- Status workflow including `BLOCKED`, `CANCELLED`, and automatic
  `completedAt` handling.
- Per-task edit grants, with visibility and field-edit semantics.
- Role + ownership permissions in a single service, including an advisory
  `permissions` snapshot on task detail.
- Comments and a full activity timeline.
- Attachments: multipart upload, listing, deletion, static serving, size limit.
- Dashboard statistics scoped to the caller's visibility.
- Seeded demo data and an idempotent seed script.
- Swagger UI, OpenAPI contract, Postman collection.

### Frontend

- Login and protected routing with token persistence.
- Dashboard with counts, status/priority breakdowns, and recent tasks.
- Task list with search, filters, pagination, and a Kanban-style board.
- Task detail with status actions, comments, attachments, edit grants, and
  activity.
- Create/edit modal with assignments, department assignment, primary
  responsible person, category, priority, and dates.
- Team directory and category management for managers.
- Invite modal on the Team page with copyable links, pending-invitation table,
  resend/revoke actions, and a public accept-invitation page.
- Responsive layout with loading, empty, and error states.

## Known limitations

These are conscious scope choices, not hidden bugs.

| Limitation | Impact | Planned fix |
| --- | --- | --- |
| No automated tests | Regressions rely on manual testing | Unit + e2e suite (Phase 1) |
| Single workspace | No tenant isolation | Organizations (Phase 4) |
| JWTs expire after one day or on password reset | Users must sign in again after expiry | Refresh tokens and individual session revocation |
| No rate limiting | Login and API abuse are possible | Throttler at the proxy and app (Phase 1) |
| Local disk uploads | Not horizontal-friendly; URLs are unguessable but not authorized | S3 + signed URLs + scanning (Phase 2) |
| In-app task alerts only | Offline users see alerts on their next visit | Email reminders |
| Invitation email needs SMTP | Without `SMTP_*` the link is logged/returned instead of emailed | Configure a provider (Resend/SES/Postmark) |
| No real-time updates | Lists refresh on navigation/mutation | WebSockets/SSE + query invalidation (Phase 2) |
| Activity stores changed fields, not values | Audit is coarse | Before/after diff snapshots (Phase 2) |
| Edit grants never expire | Stale delegation persists | Expiry / review date (Phase 2) |
| No bulk operations | Repetitive assignment/editing | Bulk actions (Phase 3) |
| No subtasks/dependencies | Complex projects need workarounds | Task hierarchy + links (Phase 3) |
| No custom fields or templates | Every team uses the same shape | Custom fields/templates (Phase 4) |
| No localization or formal a11y audit | English-only UI | i18n + WCAG pass (Phase 4) |

## Phase 1 — Make it dependable

**Goal:** confidence to change the code and operate it safely.

### Automated tests

- **Unit:** `TaskPermissionsService` truth table (every role × relationship),
  date validation, assignment building, visibility query construction.
- **Integration:** auth, task CRUD, assignment replacement, grant lifecycle,
  attachment limits, soft-delete visibility, stats.
- **E2E:** login → create task → assign → grant → employee edits → status change
  → comment → upload.
- Run against a disposable PostgreSQL database (Testcontainers or a CI service
  container), not mocks, because most risk lives in the SQL/Prisma layer.
- Add coverage thresholds for the permissions and tasks modules.

### CI pipeline

```yaml
# .github/workflows/ci.yml (sketch)
jobs:
  verify:
    services:
      postgres:
        image: postgres:16-alpine
        env: { POSTGRES_USER: taskflow, POSTGRES_PASSWORD: taskflow, POSTGRES_DB: taskflow_test }
        ports: ["5432:5432"]
    steps:
      - checkout
      - setup-node (20, cache npm)
      - backend: npm ci, prisma migrate deploy, lint, test, build
      - frontend: npm ci, lint, test, build
      - contract: validate openapi.yaml
```

### Auth hardening

- Short-lived access token (15 minutes) plus a rotating refresh token.
- Store a `tokenVersion` (or `passwordChangedAt`) per user; bump it on password
  change, deactivation, or forced logout, and reject older tokens.
- Rate-limit `POST /auth/login` and `POST /auth/register`.
- Add password reset via single-use, expiring tokens.
- Optionally enforce stronger password rules and breached-password checks.

### Observability

- Structured JSON logs with request id, user id, route, latency, status.
- Health endpoints split into liveness and readiness (readiness checks the DB).
- Error tracking (Sentry or equivalent) with PII scrubbing.
- Basic metrics: request rate, latency histogram, 4xx/5xx ratio, upload failures.

## Phase 2 — Collaboration and files

**Goal:** make the module feel alive for a working team.

### Notifications

- In-app notification table: recipient, type, task, actor, readAt, payload.
- Triggers: assigned to you, assigned to your department, status changed on a
  task you own, comment, mention, due soon, overdue, grant granted/revoked.
- Email delivery through a provider (Resend/SES/Postmark) with a preferences
  page and a digest option.
- Deduplicate and batch to avoid notification storms.

```prisma
model Notification {
  id        String   @id @default(uuid())
  userId    String
  type      String
  taskId    String?
  actorId   String?
  payload   Json?
  readAt    DateTime?
  createdAt DateTime @default(now())
  @@index([userId, readAt])
}
```

### Real-time updates

- WebSocket gateway (or SSE) publishing `task.created`, `task.updated`,
  `task.status_changed`, `comment.created`, `notification.created`.
- Authorize subscriptions with the same visibility predicate used by REST.
- On the client, invalidate TanStack Query keys instead of patching caches
  blindly.
- Start with a single Node process; move to Redis pub/sub when scaling out.

### Object storage and file safety

- Move uploads to S3-compatible storage with server-side encryption.
- Return short-lived signed URLs; keep `/tasks/:id/attachments` as the
  authorization gate.
- Store checksum, size, and content type; validate the real content type, not
  only the client-declared MIME.
- Add malware scanning (ClamAV or a managed service) and quarantine before the
  file is downloadable.
- Enforce per-task and per-user quotas.
- Delete storage objects asynchronously when an attachment or task is removed;
  add a reconciliation job for orphans.

### Richer audit trail

- Store `before` and `after` snapshots (or a JSON patch) in activity metadata.
- Record field-level changes for title, description, priority, dates, category,
  department, and assignments.
- Add filtering and export for admins.
- Consider an append-only audit table separated from the task timeline if
  compliance requires retention beyond the task.

### Edit grant lifecycle

- Optional `expiresAt` and a "review grants" view.
- Notify the grantee and the grantor before expiry.
- Auto-revoke on user deactivation (currently implicit because they cannot log
  in) and surface stale grants in the UI.

## Phase 3 — Planning depth

**Goal:** support real project plans without abandoning the simple core.

### Subtasks and hierarchy

- Add `parentId` to `Task` with a self-relation and a depth limit.
- Roll up status/progress to the parent.
- Keep permissions inheriting from the parent unless overridden.
- Update list queries to optionally include/exclude children.

### Dependencies and blockers

- `TaskLink` table (`BLOCKS`, `BLOCKED_BY`, `RELATES_TO`).
- Prevent `COMPLETED` while a blocker is open, or warn and require a reason.
- Show a dependency graph in the detail view.

### Recurring tasks

- Store an RRULE and a template; a scheduled job materialises the next instance.
- Handle time zones explicitly and keep one "series" id for history.

### Bulk actions and saved views

- Select many tasks → set status, priority, assignee, department, or category in
  one transaction with per-item permission checks.
- Saved filters per user (query JSON + name), shareable with a department.
- Calendar view driven by `startDate`/`dueDate`.

### Time tracking (optional)

- `TimeEntry` rows (task, user, minutes, note, date).
- Aggregate actual vs. estimated effort; keep it opt-in per workspace.

## Phase 4 — Scale and customization

**Goal:** serve multiple teams and organizations without forking.

### Organizations and tenancy

- `Organization` table; add `organizationId` to users, departments, tasks, and
  categories.
- Enforce tenant scoping in every query and in the JWT.
- Consider PostgreSQL row-level security as defence in depth.
- Per-organization roles and settings (default priority, working days, upload
  limits).

### Fine-grained roles and permissions

- Replace the fixed enum with permission strings (`task.edit`, `task.assign`,
  `user.manage`, …) grouped into roles.
- Keep the current three roles as presets so existing behavior is unchanged.
- Allow department-scoped role assignments for matrix organizations.
- Always keep the "resource-level" checks (ownership/assignment/grants) in
  addition to role permissions.

### Custom fields and templates

- `FieldDefinition` (name, type, options, required, applies-to) and
  `FieldValue` (task, field, value).
- Templates create a task with predefined fields, checklist, and assignments.
- Validate values in the service layer; index the fields used for filtering.

### Search at scale

- PostgreSQL full-text search (`tsvector` + GIN) for title/description/comments.
- If volume demands it, mirror to OpenSearch/Meilisearch and keep Postgres as
  the source of truth.
- Add search result highlighting and permission-aware filtering.

### Internationalization and accessibility

- Extract UI strings; add at least one second locale to prove the pipeline.
- Date/number formatting through `Intl`.
- WCAG 2.2 AA pass: keyboard navigation, focus management in modals, contrast,
  screen-reader labels for icon-only buttons, reduced motion.

### Mobile

- The SPA is responsive; a PWA wrapper with offline read-only caching is a
  low-cost next step.
- A native app should wait until notifications and real-time are stable.

## Phase 5 — Operations and governance

- **Data lifecycle:** retention policy for soft-deleted tasks, restore UI for
  admins, export (CSV/JSON) per task/department, GDPR delete/anonymize.
- **Backups:** automated PostgreSQL backups with restore drills; object storage
  versioning.
- **Performance:** load test list/stats endpoints; add covering indexes based on
  real query plans; cache stats per user for a short TTL if needed.
- **Security:** dependency scanning, secret scanning, SAST, authorization
  regression tests for every new route.
- **Documentation:** keep OpenAPI, this doc set, and the Postman collection in
  the same change as the code; add ADRs for major decisions.

## Suggested order of work

```mermaid
flowchart LR
  P1["Phase 1<br/>tests · CI · auth hardening"]
  P2["Phase 2<br/>notifications · realtime · S3"]
  P3["Phase 3<br/>subtasks · dependencies · bulk"]
  P4["Phase 4<br/>tenancy · custom roles · custom fields"]
  P5["Phase 5<br/>retention · scale · governance"]

  P1 --> P2 --> P3 --> P4 --> P5
```

Phase 1 is deliberately first: every later phase adds routes and queries, and
the permission matrix is the highest-risk area to change without tests. Phase 2
delivers the most visible user value. Phases 3–4 should be driven by real usage
rather than built speculatively.

## What not to change casually

- **The permission service contract.** If you add a capability, add its truth
  table tests and update `docs/05-permissions.md` in the same commit.
- **Ownership semantics.** Owning department, assignments, and grants answer
  different questions. Collapsing them will recreate the accountability problems
  this design avoids.
- **Soft delete.** Task history and activity are valuable; prefer restore and
  retention jobs over hard deletes.
- **Server-side checks.** The `permissions` snapshot is a UI hint, never an
  authorization decision.
