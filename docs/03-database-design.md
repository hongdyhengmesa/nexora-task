# 03 · Database Design

The data model is defined in [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma)
and materialised by the migration in
[`backend/prisma/migrations`](../backend/prisma/migrations). PostgreSQL is the
target database.

## Entity-relationship diagram

```mermaid
erDiagram
  DEPARTMENT ||--o{ USER : "members"
  USER ||--o{ DEPARTMENT : "manages"
  USER ||--o{ TASK : "creates"
  DEPARTMENT ||--o{ TASK : "owns"
  TASK_CATEGORY ||--o{ TASK : "classifies"
  TASK ||--o{ TASK_ASSIGNMENT : "has"
  USER ||--o{ TASK_ASSIGNMENT : "assigned to"
  DEPARTMENT ||--o{ TASK_ASSIGNMENT : "assigned to"
  USER ||--o{ TASK_ASSIGNMENT : "assigned by"
  TASK ||--o{ ATTACHMENT : "has"
  USER ||--o{ ATTACHMENT : "uploads"
  TASK ||--o{ TASK_COMMENT : "has"
  USER ||--o{ TASK_COMMENT : "authors"
  TASK ||--o{ TASK_EDIT_GRANT : "grants"
  USER ||--o{ TASK_EDIT_GRANT : "receives"
  USER ||--o{ TASK_EDIT_GRANT : "granted by"
  TASK ||--o{ TASK_ACTIVITY_LOG : "logs"
  USER ||--o{ TASK_ACTIVITY_LOG : "acts"
  USER ||--o{ INVITATION : "sends"
  DEPARTMENT ||--o{ INVITATION : "targets"

  DEPARTMENT {
    uuid id PK
    string name UK
    string code UK
    string description
    uuid managerId FK
    timestamptz createdAt
    timestamptz updatedAt
  }

  USER {
    uuid id PK
    string email UK
    string passwordHash
    string fullName
    enum role
    string jobTitle
    string avatarUrl
    boolean isActive
    uuid departmentId FK
    timestamptz createdAt
    timestamptz updatedAt
  }

  INVITATION {
    uuid id PK
    string email
    string tokenHash UK
    enum role
    uuid departmentId FK
    uuid invitedById FK
    timestamptz expiresAt
    timestamptz acceptedAt
    timestamptz revokedAt
    timestamptz createdAt
  }

  TASK_CATEGORY {
    uuid id PK
    string name UK
    string color
    string description
    uuid createdById FK
    timestamptz createdAt
    timestamptz updatedAt
  }

  TASK {
    uuid id PK
    string title
    text description
    enum priority
    enum status
    timestamptz startDate
    timestamptz dueDate
    timestamptz completedAt
    uuid categoryId FK
    uuid departmentId FK
    uuid createdById FK
    timestamptz createdAt
    timestamptz updatedAt
    timestamptz deletedAt
  }

  TASK_ASSIGNMENT {
    uuid id PK
    uuid taskId FK
    enum type
    uuid userId FK
    uuid departmentId FK
    boolean isPrimary
    uuid assignedById FK
    timestamptz assignedAt
  }

  ATTACHMENT {
    uuid id PK
    uuid taskId FK
    string fileName
    string storedName
    string fileUrl
    int fileSize
    string mimeType
    uuid uploadedById FK
    timestamptz createdAt
  }

  TASK_COMMENT {
    uuid id PK
    uuid taskId FK
    uuid authorId FK
    text body
    timestamptz createdAt
    timestamptz updatedAt
  }

  TASK_EDIT_GRANT {
    uuid id PK
    uuid taskId FK
    uuid userId FK
    uuid grantedById FK
    timestamptz grantedAt
  }

  TASK_ACTIVITY_LOG {
    uuid id PK
    uuid taskId FK
    uuid actorId FK
    enum action
    jsonb metadata
    timestamptz createdAt
  }
```

## Design principles

1. **UUID primary keys** — safe to expose in URLs, no enumeration, easy to merge
   across environments.
2. **Soft delete on tasks only** — tasks carry history and relationships, so
   `deletedAt` hides them from views without destroying audit data. Comments,
   attachments and logs cascade when a task row is ultimately removed.
3. **Explicit assignment table** — a task can be assigned to many people and/or
   many departments. Modelling this as a join table (rather than two nullable
   columns on `tasks`) keeps cardinality clean and records who assigned what and
   when.
4. **Owning department vs. assigned department** — `tasks.departmentId` is the
   accountable department; `task_assignments` with `type = DEPARTMENT` is the
   working queue. This lets a task be *owned* by Engineering but *worked on* by
   Design.
5. **Explicit edit grants** — per-task delegation is a first-class row, not a
   role change.
6. **Enums in the database** — status, priority, role, assignment type and
   activity action are Postgres enums, so bad values cannot be stored.

## Enumerations

| Enum | Values | Notes |
| --- | --- | --- |
| `Role` | `ADMIN`, `MANAGER`, `EMPLOYEE` | Coarse-grained capability level |
| `TaskPriority` | `LOW`, `MEDIUM`, `HIGH`, `URGENT` | Declaration order used for sorting |
| `TaskStatus` | `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `BLOCKED`, `COMPLETED`, `CANCELLED` | `COMPLETED`/`CANCELLED` are "closed" |
| `AssignmentType` | `USER`, `DEPARTMENT` | Discriminates the assignment target |
| `ActivityAction` | `CREATED`, `UPDATED`, `STATUS_CHANGED`, `ASSIGNED`, `UNASSIGNED`, `COMMENTED`, `ATTACHMENT_ADDED`, `ATTACHMENT_REMOVED`, `DELETED`, `EDIT_GRANTED`, `EDIT_REVOKED` | Activity timeline actions |

## Tables

### `departments`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK, default uuid | Department id |
| `name` | text | unique, not null | Display name |
| `code` | text | unique, not null | Short code (ENG, MKT…) |
| `description` | text | nullable | Purpose of the department |
| `managerId` | uuid | FK → users, nullable, `ON DELETE SET NULL` | Department manager |
| `createdAt` | timestamptz | default now() | |
| `updatedAt` | timestamptz | auto | |

Index: `managerId`.

### `users`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `email` | text | unique, not null | Login identifier (stored lowercase) |
| `passwordHash` | text | not null | bcrypt hash |
| `fullName` | text | not null | |
| `role` | `Role` | default `EMPLOYEE` | |
| `jobTitle` | text | nullable | e.g. "Backend Engineer" |
| `avatarUrl` | text | nullable | Optional image URL |
| `isActive` | boolean | default true | Inactive users cannot log in |
| `departmentId` | uuid | FK → departments, nullable, `ON DELETE SET NULL` | Membership |
| `createdAt` | timestamptz | default now() | |
| `updatedAt` | timestamptz | auto | |

Indexes: `departmentId`, `role`.

### `invitations`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `email` | text | not null | Invitee address (stored lowercase) |
| `tokenHash` | text | unique, not null | SHA-256 of the one-time link token |
| `role` | `Role` | default `EMPLOYEE` | Role granted when accepted |
| `departmentId` | uuid | FK → departments, nullable, `ON DELETE SET NULL` | Department on accept |
| `invitedById` | uuid | FK → users, not null, `ON DELETE CASCADE` | Who sent it |
| `expiresAt` | timestamptz | not null | Link lifetime (`INVITE_EXPIRES_HOURS`, default 48h) |
| `acceptedAt` | timestamptz | nullable | Set when the account is created |
| `revokedAt` | timestamptz | nullable | Set when the sender revokes |
| `createdAt` | timestamptz | default now() | |

Indexes: `email`, `departmentId`, `invitedById`, `expiresAt`.

Only the hash is stored; the raw token exists in the emailed link and in the
create/resend response so the UI can offer a copy button. Status is **derived**
from `acceptedAt`, `revokedAt`, and `expiresAt` (`PENDING`, `ACCEPTED`,
`REVOKED`, `EXPIRED`) rather than stored in a column that could drift.

### `task_categories`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `name` | text | unique, not null | |
| `color` | text | default `#6366f1` | Hex color for UI |
| `description` | text | nullable | |
| `createdById` | uuid | FK → users, `ON DELETE SET NULL` | |
| `createdAt` / `updatedAt` | timestamptz | | |

Index: `createdById`.

### `tasks`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `title` | text | not null | |
| `description` | text | nullable | |
| `priority` | `TaskPriority` | default `MEDIUM` | |
| `status` | `TaskStatus` | default `TODO` | |
| `startDate` | timestamptz | nullable | Planned start |
| `dueDate` | timestamptz | nullable | Deadline |
| `completedAt` | timestamptz | nullable | Set when status becomes `COMPLETED` |
| `categoryId` | uuid | FK → task_categories, nullable, `ON DELETE SET NULL` | |
| `departmentId` | uuid | FK → departments, nullable, `ON DELETE SET NULL` | Owning department |
| `createdById` | uuid | FK → users, not null | Creator |
| `createdAt` / `updatedAt` | timestamptz | | |
| `deletedAt` | timestamptz | nullable | Soft-delete marker |

Indexes: `status`, `priority`, `dueDate`, `categoryId`, `departmentId`,
`createdById`, `deletedAt`.

> **Date rule:** the API rejects a `dueDate` earlier than `startDate`
> (`400 Bad Request`). This is enforced in the service layer, not the database,
> so the rule can evolve without a migration.

### `task_assignments`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `taskId` | uuid | FK → tasks, `ON DELETE CASCADE`, not null | |
| `type` | `AssignmentType` | not null | `USER` or `DEPARTMENT` |
| `userId` | uuid | FK → users, nullable, `ON DELETE CASCADE` | Required for `USER` |
| `departmentId` | uuid | FK → departments, nullable, `ON DELETE CASCADE` | Required for `DEPARTMENT` |
| `isPrimary` | boolean | default false | Primary responsible person |
| `assignedById` | uuid | FK → users, not null | Who made the assignment |
| `assignedAt` | timestamptz | default now() | |

Constraints:
- `UNIQUE (taskId, userId)` — a user is assigned to a task at most once.
- `UNIQUE (taskId, departmentId)` — a department is assigned at most once.
- Postgres treats `NULL` as distinct, so the unique constraints apply to the
  non-null side of each assignment type, exactly as desired.
- The service enforces that `type = USER` has a `userId` and
  `type = DEPARTMENT` has a `departmentId`.

Indexes: `taskId`, `userId`, `departmentId`.

### `attachments`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `taskId` | uuid | FK → tasks, `ON DELETE CASCADE` | |
| `fileName` | text | not null | Original client file name |
| `storedName` | text | not null | Name on disk |
| `fileUrl` | text | not null | Public URL (`/uploads/...`) |
| `fileSize` | integer | not null | Bytes |
| `mimeType` | text | not null | |
| `uploadedById` | uuid | FK → users | |
| `createdAt` | timestamptz | default now() | |

Index: `taskId`.

### `task_comments`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `taskId` | uuid | FK → tasks, `ON DELETE CASCADE` | |
| `authorId` | uuid | FK → users | |
| `body` | text | not null | |
| `createdAt` / `updatedAt` | timestamptz | | |

Index: `taskId`.

### `task_edit_grants`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `taskId` | uuid | FK → tasks, `ON DELETE CASCADE` | |
| `userId` | uuid | FK → users, `ON DELETE CASCADE` | Employee who may edit |
| `grantedById` | uuid | FK → users | Manager/admin who granted |
| `grantedAt` | timestamptz | default now() | |

Constraint: `UNIQUE (taskId, userId)`. Indexes: `taskId`, `userId`.

### `task_activity_logs`

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `taskId` | uuid | FK → tasks, `ON DELETE CASCADE` | |
| `actorId` | uuid | FK → users | Who performed the action |
| `action` | `ActivityAction` | not null | |
| `metadata` | jsonb | nullable | Action-specific details |
| `createdAt` | timestamptz | default now() | |

Indexes: `taskId`, `createdAt`.

## Relationship summary

| Relationship | Cardinality | Delete behaviour |
| --- | --- | --- |
| Department → Users (members) | 1 : N | `SET NULL` on department delete |
| User → Departments (managed) | 1 : N | `SET NULL` on manager delete |
| User → Invitations (sent) | 1 : N | `CASCADE` |
| Department → Invitations | 1 : N | `SET NULL` |
| User → Tasks (created) | 1 : N | restrict (creator required) |
| Department → Tasks (owned) | 1 : N | `SET NULL` |
| Category → Tasks | 1 : N | `SET NULL` |
| Task → Assignments | 1 : N | `CASCADE` |
| Task → Attachments | 1 : N | `CASCADE` |
| Task → Comments | 1 : N | `CASCADE` |
| Task → Edit grants | 1 : N | `CASCADE` |
| Task → Activity logs | 1 : N | `CASCADE` |

## Common queries

**Tasks visible to an employee (assignee or department assignment):**

```sql
SELECT DISTINCT t.*
FROM tasks t
JOIN task_assignments a ON a.task_id = t.id
WHERE t.deleted_at IS NULL
  AND (
    a.user_id = $userId
    OR a.department_id = $departmentId
  );
```

**Overdue open tasks in a department:**

```sql
SELECT t.id, t.title, t.due_date
FROM tasks t
WHERE t.deleted_at IS NULL
  AND t.department_id = $departmentId
  AND t.due_date < now()
  AND t.status NOT IN ('COMPLETED', 'CANCELLED')
ORDER BY t.due_date ASC;
```

**Workload per assignee:**

```sql
SELECT u.id, u.full_name, COUNT(a.id) AS open_tasks
FROM users u
JOIN task_assignments a ON a.user_id = u.id
JOIN tasks t ON t.id = a.task_id
WHERE t.deleted_at IS NULL
  AND t.status NOT IN ('COMPLETED', 'CANCELLED')
GROUP BY u.id, u.full_name
ORDER BY open_tasks DESC;
```

**Who can edit a task (resolved in application code):**

1. any `ADMIN`;
2. the task creator;
3. a manager of the owning/assigned department;
4. a user with a row in `task_edit_grants` for that task.

## Seed data

`backend/prisma/seed.ts` creates:

- Departments: `ENG`, `MKT`, `OPS` with managers.
- Users: admin, engineering manager/employee/designer, marketing manager/
  content strategist, operations manager. Password for all: `Password123!`.
- Categories: Development, Design, Marketing, Operations, Bug.
- Seven demo tasks covering assignment to people, assignment to departments,
  every priority, several statuses, comments, and edit grants.

The seed is idempotent for users/departments/categories. Demo tasks are only
created when the `tasks` table is empty, so re-running it on a real database
will not duplicate or destroy work.
