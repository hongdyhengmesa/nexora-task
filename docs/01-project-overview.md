# 01 · Project Overview

## What this project is

**Nexora** is a task assignment module for teams. Managers create tasks and
assign them to individual employees, entire departments, or both. Every task
carries a priority, description, category, start date, deadline, attachments,
comments, and an audit timeline. The module is designed so that task management
stays simple for employees while managers keep full control over ownership and
editing rights.

The repository contains a working implementation:

- **REST API** built with NestJS, Prisma and PostgreSQL
- **Web UI** built with React and Vite
- **Database design** (schema + migration + seed)
- **Machine-readable contract** (`docs/openapi.yaml`)
- **Postman collection** for manual and automated testing

## The problem it solves

Teams often track work in scattered spreadsheets, chat threads and ad-hoc
documents. That creates four recurring problems:

1. **No single source of truth** for who owns a task.
2. **Ambiguous accountability** — is the task owned by a person or a team?
3. **Weak permissions** — either everyone can edit everything, or nobody can
   help without sharing an account.
4. **No history** of what changed, when, and by whom.

Nexora addresses these with an explicit ownership model, a role + ownership
permission system, optional per-task edit grants, and an activity log.

## Roles and personas

| Role | Who they are | Primary goals |
| --- | --- | --- |
| **ADMIN** | Workspace administrator | Manage people, departments, categories; see and fix anything |
| **MANAGER** | Team lead / department manager | Create tasks, assign work, track deadlines, delegate edit access |
| **EMPLOYEE** | Individual contributor | See assigned work, update progress, comment, attach files |

A person belongs to at most one department. A department has at most one manager.
Managers automatically gain visibility and edit rights over tasks owned by, or
assigned to, the departments they manage.

## Core concepts

| Concept | Meaning |
| --- | --- |
| **Task** | A unit of work with title, description, priority, status, dates, category and attachments |
| **Owning department** | The department accountable for a task (`tasks.departmentId`) |
| **Assignment** | A link that puts a task in a person's or department's queue (`task_assignments`) |
| **Primary responsible** | The single person flagged as the main owner of a task (`isPrimary`) |
| **Edit grant** | Explicit permission for a specific employee to edit a specific task |
| **Category** | A colored label used to group tasks (Development, Design, …) |
| **Activity log** | Immutable record of task events for auditing |

> **Owning department vs. assigned department:** a task can be *owned* by
> Engineering (accountability) while being *assigned* to the Design department
> (who actually does the work). This distinction is explained in
> [03 · Database design](03-database-design.md).

## Feature list

### Task management
- Create, read, update and soft-delete tasks.
- Title, free-text description, priority (`LOW`, `MEDIUM`, `HIGH`, `URGENT`).
- Status workflow: `TODO` → `IN_PROGRESS` → `IN_REVIEW` → `COMPLETED`, plus
  `BLOCKED` and `CANCELLED`.
- Start date, deadline, and automatic completion timestamp.
- Colored categories.
- File attachments with size and MIME metadata.

### Assignment
- Assign to one or many **employees**.
- Assign to one or many **departments** (every active member sees it).
- Mix both on the same task.
- Mark one employee as the **primary responsible person**.
- Reassign or add/remove individual assignments later.

### Collaboration
- Comments on tasks.
- Activity timeline (created, updated, status changed, assigned, commented,
  attachment added/removed, edit granted/revoked, deleted).

### Permissions
- Three roles with a clear capability matrix.
- Ownership-based editing for managers and task creators.
- Per-task edit grants for employees.
- Assignees can always move their own task's status forward.
- Full visibility rules documented in [05 · Permissions](05-permissions.md).

### Finding work
- Search by title and description.
- Filter by status, priority, category, department, assignee, and overdue.
- Scope filters: all / assigned to me / created by me / my department.
- Sort and paginate.
- List view and Kanban-style board view.
- Dashboard statistics.

## Key user flows

### 1. A manager creates and assigns a task

```mermaid
sequenceDiagram
  actor M as Manager
  participant UI as React UI
  participant API as NestJS API
  participant DB as PostgreSQL

  M->>UI: Fill "New task" form
  UI->>API: POST /api/tasks (JWT)
  API->>API: Check role = MANAGER/ADMIN
  API->>API: Validate dates, category, assignees
  API->>DB: Insert task + assignments + activity (transaction)
  DB-->>API: Task row
  API-->>UI: Task with assignments and permissions
  UI-->>M: Task appears on board
```

### 2. An employee progresses their work

1. Employee opens a task assigned to them or their department.
2. They can change **status** (allowed because they are an assignee) and add
   comments or attachments.
3. If they try to edit the title/priority/dates, the API returns `403` unless a
   manager has granted them edit access.

### 3. A manager delegates editing

1. Manager opens the task → **Edit access** panel.
2. Picks an employee → `POST /api/tasks/:id/edit-grants`.
3. The employee now passes the `canEdit` check for that task only.
4. Manager can revoke at any time.

### 4. Department assignment

1. Manager assigns a task to the **Marketing** department.
2. Every active Marketing employee sees it in their task list.
3. The department manager can edit it.
4. Individual employees still can only update status unless granted edit rights.

## Scope

**In scope for this version**

- Single workspace (all users share one workspace).
- JWT authentication with email/password.
- Local disk file storage for attachments.
- REST API + React SPA.
- Seed data for demos.

**Out of scope (candidates for the roadmap)**

- Multi-tenant organizations.
- Email/push notifications and reminders.
- Recurring tasks and subtasks.
- Real-time updates (WebSockets).
- Object storage (S3) and virus scanning.
- Fine-grained custom roles (the current model is intentionally simple).
- SSO / OAuth providers.

See [07 · Roadmap](07-roadmap.md) for how these would slot in.

## Non-functional characteristics

- **Security:** passwords hashed with bcrypt; JWT bearer auth; role and
  ownership checks on every task operation; uploads limited by size and stored
  outside the client bundle.
- **Auditability:** every meaningful mutation writes an activity log row.
- **Data safety:** tasks use soft delete, so history survives accidental deletes.
- **Consistency:** task creation with assignments is transactional; assignment
  uniqueness is enforced at the database level.
- **Developer experience:** typed DTOs, Prisma types, Swagger UI, seed script,
  OpenAPI and Postman artifacts.
