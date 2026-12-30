# 05 · Permissions

Nexora uses **role + ownership** authorization with optional **per-task edit
grants**. It is intentionally coarse at the workspace level and precise at the
task level: roles decide who can create and administer, while ownership,
assignment, and department authority decide who can see and change a specific
task.

The implementation lives in
[`backend/src/tasks/task-permissions.service.ts`](../backend/src/tasks/task-permissions.service.ts).
Every task mutation goes through it. The task detail response also includes a
`permissions` snapshot so the UI can hide actions, but the server never trusts
the client — each call is re-checked.

## Principles

1. **Least privilege by default.** Employees can act on their own assigned work,
   not on everything their department touches.
2. **Accountability has authority.** The task creator and the manager of the
   owning/assigned department can edit, delete, assign, and delegate.
3. **Progress is not the same as ownership.** An assignee can move status
   forward without being able to rewrite the task.
4. **Delegation is explicit and scoped.** An edit grant unlocks field edits for
   one person on one task. It does not change their role or grant assignment,
   deletion, or grant-management rights.
5. **Visibility is enforced before filtering.** Filters and search can only
   narrow the set the caller may already see.
6. **One source of truth.** Controllers never hand-roll `if (role === …)`
   task checks; they call the permissions service.

## Actors

| Actor | How recognized |
| --- | --- |
| **Admin** | `user.role === ADMIN` |
| **Manager** | `user.role === MANAGER` |
| **Employee** | `user.role === EMPLOYEE` |
| **Creator** | `task.createdById === user.id` |
| **Assignee** | A direct `USER` assignment to the user, a `DEPARTMENT` assignment to the user's own department, or a `DEPARTMENT` assignment to a department the user manages |
| **Department manager** | The user's id is the department's `managerId`, or the department is in the user's `managedDepartmentIds`, or it is the user's own department |
| **Edit grantee** | A row in `task_edit_grants` for `(task, user)` |

`AuthUser` carries `departmentId` and `managedDepartmentIds`, loaded from the
database on every authenticated request. Department membership alone does **not**
give edit rights.

## Workspace capability matrix

| Capability | Admin | Manager | Employee |
| --- | --- | --- | --- |
| Log in / view own profile | yes | yes | yes |
| Update own profile | yes | yes | yes |
| Change own role or active status | no | no | no |
| List users | workspace | own and managed departments | no |
| List departments | workspace | own and managed departments | own department |
| Create, update and deactivate other users | employees and managers | no | no |
| Create, update and delete departments | yes | no | no |
| Manage categories | yes | yes | no |
| Create tasks | yes | yes | no |
| Review submissions | workspace | tasks created or managed | no |

Public signup creates an employee without a department. An invitation or an
admin can assign department membership. Only admins can promote employees to
managers. The account management UI and API protect peer admin accounts.

## Invitations

Inviting is a separate capability from creating a user with a password.

| Actor | Can invite | Roles they may grant | Departments |
| --- | --- | --- | --- |
| Admin | yes | `EMPLOYEE`, `MANAGER` | any, or none |
| Manager | yes | `EMPLOYEE` only | only departments they manage, or their own |
| Employee | no | — | — |

Rules:

- Only the **sender** or an **admin** can resend or revoke an invitation.
  Admins see every invitation; managers see only the ones they sent.
- The accept endpoint is public. Each token is one-time, stored only as a
  SHA-256 hash, and expires after `INVITE_EXPIRES_HOURS` (default 48).
- The invitee inherits the invited `role` and `departmentId`; they cannot choose
  either at accept time. Self-registration still always creates an `EMPLOYEE`.
- Resending rotates the token and revoking sets `revokedAt`; both invalidate the
  previous link immediately.
- The invitation is consumed atomically with account creation: either the user
  exists and `acceptedAt` is set, or neither happens.

## Task visibility

A user can view a task when **any** of these is true:

1. They are an **admin**.
2. They **created** the task.
3. They are an **assignee** (directly, via their department, or via a department
   they manage).
4. They hold an **edit grant** for the task.
5. They are a **manager** of the task's owning department or of a department
   assigned to the task.

What this means in practice:

| Relationship to the task | Employee sees it? | Manager sees it? |
| --- | --- | --- |
| Created it | yes | yes |
| Directly assigned | yes | yes |
| Assigned to their own department | yes | yes |
| Assigned to a department they manage | — | yes |
| Owned by their department but assigned elsewhere | **no** | yes (own department) |
| Owned by a department they manage but assigned elsewhere | — | yes |
| Edit grant only | yes | yes |
| Unrelated | no | no |

> **Owning department vs. assigned department:** owning (`tasks.departmentId`) is
> accountability; assignment is the working queue. An employee only sees work
> assigned to their department, not everything the department owns. A manager
> sees both. This prevents an entire department's backlog from leaking to every
> member.

`GET /tasks/stats` and every list query use the same visibility predicate, so
counts always match what the caller can open. Edit-granted tasks appear in the
list even if the grantee is not an assignee.

## Task capability rules

### View

`canView` = admin **or** creator **or** assignee **or** edit grantee **or**
manager of an owning/assigned department.

Viewing unlocks: task detail, comments, activity, attachment list.

### Edit

`canEdit` = admin **or** creator **or** manager of an owning/assigned department
**or** edit grantee.

Editing unlocks: title, description, priority, dates and category via
`PATCH /tasks/:id`.

It does **not** unlock:

- changing assignments (`assigneeIds`, `departmentIds`, `primaryAssigneeId`);
- changing the owning department (`departmentId`);
- deleting the task;
- adding, removing, or managing edit grants for other users.

Those require the **assign** capability below. This closes the privilege-
escalation path where an edit-granted employee could reassign a task to
themselves, change its owning department, or grant edit rights onward.

### Delete

`canDelete` = admin or a manager who created the task or manages an owning or assigned department.

An edit grant does **not** allow deletion. Deletion is a soft delete
(`deletedAt`), but it still removes the task from every view.

### Assign and manage grants

`canAssign` = `canManageGrants` = admin or a manager who created the task or manages an owning or assigned department.

This covers:

- `POST /tasks/:id/assignments`
- `DELETE /tasks/:id/assignments/:assignmentId`
- assignment fields on `PATCH /tasks/:id`
- changing `departmentId` on `PATCH /tasks/:id`
- `POST /tasks/:id/edit-grants`
- `DELETE /tasks/:id/edit-grants/:userId`

### Change status

The server returns the valid next steps in `permissions.allowedStatuses`.
Use `PATCH /tasks/:id/status` to move between states.

- Assignees and editors can start or block work, resume it and submit work
  from `IN_PROGRESS` to `IN_REVIEW`.
- Only admins and responsible managers can approve a submission or send it
  back to `IN_PROGRESS`. Change requests require feedback, saved in task chat.
- Approval sets `completedAt`. Reviewers can reopen closed tasks as `TODO`.
- The review queue uses `GET /tasks?scope=review`. A direct assignment or an
  edit grant alone gives no review authority.
- The server checks the previous state and update timestamp before recording
  a decision. A concurrent update returns HTTP 409.

### Comments and activity

`canComment` / `canReadActivity` = `canView`. Anyone who can see a task can
discuss it and read its history. Comment authorship is always the authenticated
user; clients cannot spoof `authorId`.

### Attachments

| Action | Requirement |
| --- | --- |
| List attachments | `canView` |
| Upload | `canEdit` |
| Delete | `canEdit` **and** (uploader, task creator, admin, or manager) |

So:

- Task attachments require edit access. Chat files require task view access.
- An edit-granted employee can upload and can delete files they uploaded.
- They cannot delete someone else's upload unless they are the creator or a
  manager/admin with edit access.
- If a grant is revoked after upload, the former grantee loses edit access and
  therefore cannot delete even their own file. Managers can clean it up.
- Files are stored with randomized names, size-limited by `MAX_FILE_SIZE_MB`,
  and only reachable through the task's permission check for metadata; the
  static `/uploads/<storedName>` URL itself is unguessable but not otherwise
  protected. See the [roadmap](07-roadmap.md) for signed URLs.

## Edit grants in detail

An edit grant is a row in `task_edit_grants`:

| Field | Meaning |
| --- | --- |
| `taskId` | The task being delegated |
| `userId` | The person receiving edit rights |
| `grantedById` | Who granted it |
| `grantedAt` | When |

Rules:

- Granted by anyone with the **assign** capability (admin, creator, managing
  manager).
- Unique per `(task, userId)`; granting twice is idempotent.
- Grants visibility in addition to field edit, so the grantee can open the task.
- Grants field edits only. It never grants assign, delete, or grant management.
- Revocation is immediate and writes an `EDIT_REVOKED` activity row.
- Grants survive assignment changes; they are independent rows. A grantee who
  is later unassigned still sees and edits the task until the grant is revoked.
- Managers can grant access to people in their own and managed departments.
  Admins can grant access across departments.

> **Why both assignment and grants?** Assignment answers "whose queue is this
> in?" Grants answer "who may change the details?" Separating them lets a
> manager invite a specialist to edit a task without adding them to the
> assignee list or changing their role.

## Assignment semantics

A task can have:

- zero or more **user** assignments (`type = USER`);
- zero or more **department** assignments (`type = DEPARTMENT`);
- at most one user flagged `isPrimary`.

Consequences:

- Assigning a department puts the task in every member's queue and makes every
  member an assignee for status purposes.
- Assigning a user directly is independent of their department.
- Only users can be primary; a department cannot.
- `primaryAssigneeId` must be among the submitted `assigneeIds`; otherwise the
  API returns `400`.
- Submitting only `primaryAssigneeId` requires that user to already be assigned.
- Replacing assignments (`PATCH` with assignment fields, or
  `POST /assignments` with `replace: true`) does not remove edit grants.

## Authorization pseudocode

```ts
function isAssignee(user, task) {
  return task.assignments.some(a =>
    a.userId === user.id ||
    (a.departmentId != null && (
      a.departmentId === user.departmentId ||
      user.managedDepartmentIds.includes(a.departmentId)
    ))
  );
}

function managesTaskDepartment(user, task) {
  if (user.role !== 'MANAGER') return false;
  const departments = new Set([
    task.departmentId,
    ...task.assignments.map(a => a.departmentId),
  ].filter(Boolean));
  return [...departments].some(id =>
    user.managedDepartmentIds.includes(id) || user.departmentId === id
  );
}

function canView(user, task) {
  return user.role === 'ADMIN'
    || task.createdById === user.id
    || isAssignee(user, task)
    || task.editGrants.some(g => g.userId === user.id)
    || managesTaskDepartment(user, task);
}

function canEdit(user, task) {
  return user.role === 'ADMIN'
    || task.createdById === user.id
    || task.editGrants.some(g => g.userId === user.id)
    || managesTaskDepartment(user, task);
}

function canDelete(user, task) {
  return user.role === 'ADMIN'
    || task.createdById === user.id
    || managesTaskDepartment(user, task);
}

function canAssign(user, task) {
  return user.role === 'ADMIN'
    || task.createdById === user.id
    || managesTaskDepartment(user, task);
}

function canChangeStatus(user, task) {
  return canEdit(user, task) || isAssignee(user, task);
}
```

Visibility query (Prisma shape):

```ts
if (role === 'ADMIN') return {}; // no restriction

const or = [
  { createdById: user.id },
  { assignments: { some: { userId: user.id } } },
  { editGrants: { some: { userId: user.id } } },
];

if (user.departmentId) {
  or.push({ assignments: { some: { departmentId: user.departmentId } } });
}

if (role === 'MANAGER') {
  const managed = new Set([...user.managedDepartmentIds, user.departmentId]);
  or.push({ departmentId: { in: [...managed] } });
  or.push({ assignments: { some: { departmentId: { in: [...managed] } } } });
}

return { OR: or };
```

## Worked examples

Assume the seeded world:

- **Elliot** — `EMPLOYEE`, Engineering.
- **Morgan** — `MANAGER`, Engineering (manager of ENG).
- **Mike** — `MANAGER`, Marketing (manager of MKT).
- **Lisa** — `EMPLOYEE`, Marketing.
- **Avery** — `ADMIN`.

### Example 1 — Direct assignment

Task *“Release v1.0”* is owned by ENG, created by Morgan, assigned directly to
Elliot (primary).

| User | View | Edit | Delete | Assign | Status | Upload |
| --- | --- | --- | --- | --- | --- | --- |
| Elliot | yes | **no** | no | no | **yes** | no |
| Morgan | yes | yes | yes | yes | yes | yes |
| Mike | no | no | no | no | no | no |
| Avery | yes | yes | yes | yes | yes | yes |

Elliot can progress the work and comment, but the title, dates, and ownership
stay under Morgan's control.

### Example 2 — Edit grant

Morgan grants Elliot edit access to the same task.

| Capability | Before | After |
| --- | --- | --- |
| View detail | yes | yes |
| Edit fields | no | **yes** |
| Change status | yes | yes |
| Change assignees / owning department | no | **no** |
| Delete task | no | no |
| Manage grants | no | no |

Elliot can now fix a description or adjust a due date, but cannot hand the task
to someone else or delete it. Revoking the grant instantly removes field edits.

### Example 3 — Department assignment

Task *“Q1 campaign”* is owned by MKT, created by Mike, assigned to the **MKT
department** (no individual assignee).

| User | View | Status | Edit |
| --- | --- | --- | --- |
| Lisa (MKT member) | yes | **yes** | no (unless granted) |
| Mike (MKT manager) | yes | yes | yes |
| Elliot (ENG) | no | no | no |
| Morgan (ENG manager) | no | no | no |

Every MKT member sees the task and can move its status. Only Mike (as manager)
can rewrite or reassign it. If the task were instead *owned* by ENG and assigned
to MKT, Morgan would also see and manage it through the owning department, while
Elliot (ENG member) still would not see it because he is not assigned.

### Example 4 — Creator without a manager role

Suppose an employee created a task before being demoted, or an admin creates
tasks on an employee's behalf and later changes roles. The creator rule is
independent of role:

- creator can view, edit, delete, assign, and manage grants;
- creator cannot perform admin-only actions elsewhere.

Ownership follows the `createdById` column, not the role.

### Example 5 — Grant without assignment

Morgan grants **Lisa** (Marketing) edit access to an ENG task she is not
assigned to.

- Lisa can now open the task (grant implies view).
- She can edit fields.
- She cannot reassign it, change its owning department, delete it, or grant
  access to anyone else.
- If Morgan removes the grant and Lisa has no other relationship to the task,
  her next request returns `403` (and the task disappears from her list).

### Example 6 — Unrelated manager

Olivia manages Operations. A task owned by Engineering and assigned to
Marketing is invisible to her unless she created it, is assigned to it, or holds
a grant. Being a manager is not global authority. Only admins are global.

## Security properties

- **No client-trusted permissions.** The `permissions` object on task detail is
  for UI convenience; every route re-evaluates access.
- **No assignment escalation through edits.** Assignment fields and
  `departmentId` on `PATCH /tasks/:id` require the assign capability.
- **No grant chaining.** An edit grantee cannot create further grants.
- **No spoofed identity.** Author, actor, uploader, and assigner ids come from
  the JWT, never from the request body.
- **No password leakage.** All user projections use `SAFE_USER_SELECT`, which
  excludes `passwordHash`.
- **Soft delete is not a permission bypass.** Every task read includes
  `deletedAt: null`.
- **Inactive users cannot authenticate**, so deactivation is an effective
  revocation of all access. Existing JWTs remain valid until expiry (default
  `1d`) — see the roadmap for token revocation.

## Known trade-offs

- **Flat workspace.** There are no organizations or per-workspace roles.
- **Department membership is visible.** Any authenticated user can list the
  directory (names and emails) to build assignee pickers.
- **Managers are not global.** Their authority is scoped to departments they
  manage plus their own department.
- **Grants do not expire.** They persist until revoked or the task is deleted.
- **Static uploads are not signed.** URLs are randomized but not access
  controlled at the file server. The metadata endpoints are protected.
- **No field-level history.** Activity records which fields changed, not their
  before/after values (except status).

These are deliberate scope choices for a single-workspace task module. The
[roadmap](07-roadmap.md) describes how to evolve them.

## Implementation map

| Concern | File |
| --- | --- |
| Capability functions | [`task-permissions.service.ts`](../backend/src/tasks/task-permissions.service.ts) |
| Visibility and filtering | [`tasks.service.ts`](../backend/src/tasks/tasks.service.ts) (`visibilityWhere`, `buildWhere`) |
| Route-level role checks | Controllers + [`roles.guard.ts`](../backend/src/common/guards/roles.guard.ts) |
| Authentication | [`jwt.strategy.ts`](../backend/src/auth/jwt.strategy.ts) + global `JwtAuthGuard` |
| Attachment checks | [`attachments.service.ts`](../backend/src/attachments/attachments.service.ts) |
| Grant persistence | `task_edit_grants` in [`schema.prisma`](../backend/prisma/schema.prisma) |
