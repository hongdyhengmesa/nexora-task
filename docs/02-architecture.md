# 02 · Architecture

## High-level view

```mermaid
flowchart LR
  subgraph Browser
    SPA["React SPA<br/>Vite + TypeScript"]
  end

  subgraph Server
    API["NestJS API<br/>REST /api"]
    Guards["JWT Auth Guard<br/>Roles Guard"]
    Perms["TaskPermissionsService"]
    Prisma["Prisma ORM"]
    Files["Local uploads/<br/>served at /uploads"]
  end

  DB[("PostgreSQL 16")]

  SPA -- "HTTPS + JSON<br/>Bearer JWT" --> API
  API --> Guards --> Perms --> Prisma --> DB
  API --> Files
  SPA -- "GET /uploads/*" --> Files
```

## Technology stack

| Concern | Choice | Why |
| --- | --- | --- |
| Backend framework | NestJS 11 | Modular structure, guards, DI, first-class TypeScript |
| ORM | Prisma 6 | Type-safe queries, declarative schema, migrations, seed |
| Database | PostgreSQL 16 | Strong relational integrity, enums, JSONB, UUIDs |
| Auth | `@nestjs/jwt` + `passport-jwt` | Stateless bearer tokens |
| Validation | `class-validator` + `class-transformer` | DTO validation with whitelisting |
| API docs | `@nestjs/swagger` + `docs/openapi.yaml` | Live Swagger UI and a portable contract |
| Frontend | React 18 + Vite | Fast dev server, simple SPA deployment |
| Data fetching | TanStack Query + axios | Caching, invalidation, loading/error states |
| Routing | React Router 6 | Protected routes |
| Icons | lucide-react | Lightweight icon set |
| Styling | Hand-written CSS | No build-time UI dependency |

## Repository structure

```
task-management/
├── README.md
├── docker-compose.yml            # PostgreSQL for local dev
├── docs/                         # This documentation set
│   ├── 01-project-overview.md
│   ├── 02-architecture.md
│   ├── 03-database-design.md
│   ├── 04-api-contract.md
│   ├── 05-permissions.md
│   ├── 06-getting-started.md
│   ├── 07-roadmap.md
│   └── openapi.yaml
├── postman/                      # Runnable API collection + environment
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma         # Data model (source of truth)
│   │   ├── migrations/           # SQL migrations
│   │   └── seed.ts               # Demo data
│   └── src/
│       ├── main.ts               # Bootstrap, CORS, Swagger, static files
│       ├── app.module.ts         # Root module + global guards
│       ├── common/               # Decorators, guards, interfaces, selects
│       ├── prisma/               # PrismaModule + PrismaService
│       ├── auth/                 # Login, register, JWT strategy
│       ├── users/                # People management
│       ├── departments/          # Departments + managers
│       ├── categories/           # Task categories
│       ├── tasks/                # Tasks, assignments, permissions, comments
│       ├── attachments/          # File upload/download/delete
│       └── health/               # Unauthenticated health check
└── frontend/
    └── src/
        ├── api/                  # Axios client, typed endpoints, types
        ├── auth/                 # AuthContext (token + current user)
        ├── components/           # Layout, guards, modal, cards, badges, UI
        ├── lib/                  # Formatting helpers
        ├── pages/                # Login, Dashboard, Tasks, Detail, Team, Categories
        ├── App.tsx               # Routes
        ├── main.tsx              # Providers
        └── index.css             # Design system
```

## Backend modules

| Module | Responsibility |
| --- | --- |
| `PrismaModule` | Global database client lifecycle |
| `AuthModule` | Credential validation, JWT signing, `/auth/me` |
| `UsersModule` | List/create/update/deactivate users |
| `DepartmentsModule` | CRUD departments, assign managers, list members |
| `CategoriesModule` | CRUD task categories |
| `TasksModule` | Task CRUD, assignment, status, edit grants, comments, activity, stats |
| `TaskPermissionsService` | Single source of truth for authorization decisions |
| `AttachmentsModule` | Multipart uploads, metadata, deletion |
| `HealthModule` | Liveness endpoint |

## Request lifecycle

Every request passes through the same pipeline:

```mermaid
sequenceDiagram
  participant C as Client
  participant G1 as JwtAuthGuard
  participant G2 as RolesGuard
  participant V as ValidationPipe
  participant Ctrl as Controller
  participant Svc as Service
  participant P as Permissions
  participant DB as Prisma/PostgreSQL

  C->>G1: HTTP request
  G1->>G1: @Public? else verify Bearer JWT
  G1->>G2: request.user attached
  G2->>G2: @Roles(...) satisfied?
  G2->>V: continue
  V->>V: whitelist + transform DTO
  V->>Ctrl: typed body/query
  Ctrl->>Svc: call business method
  Svc->>P: canView / canEdit / canAssign…
  P-->>Svc: allow / deny
  Svc->>DB: Prisma query (transaction if multi-step)
  DB-->>Svc: rows
  Svc-->>Ctrl: response object
  Ctrl-->>C: JSON
```

### Guard order

1. **`JwtAuthGuard`** (global) — skips routes marked `@Public()`, otherwise
   validates the token and loads the user. The loaded user includes
   `managedDepartmentIds`, which permission checks need.
2. **`RolesGuard`** (global) — enforces `@Roles(Role.ADMIN, Role.MANAGER)` at
   controller or handler level.
3. **`ValidationPipe`** (global) — strips unknown fields and transforms payloads.

Authorization that depends on the *specific task* (ownership, assignment,
grants) cannot be expressed by a static role decorator, so it lives in
`TaskPermissionsService`, invoked inside the task service.

## Permission evaluation

`TaskPermissionsService` receives two things:

- the authenticated `AuthUser` (`id`, `role`, `departmentId`, `managedDepartmentIds`)
- a lightweight task shape (`createdById`, `departmentId`, `assignments`, `editGrants`)

It returns booleans: `canView`, `canEdit`, `canDelete`, `canAssign`,
`canManageGrants`, `canChangeStatus`, `isAssignee`. The task detail endpoint also
returns a `permissions` snapshot so the UI can hide actions the user cannot
perform. Full rules are in [05 · Permissions](05-permissions.md).

## Multi-step consistency

These operations run in a Prisma transaction:

- Create task → insert task, assignments, activity log.
- Update task → update row, replace assignments, log activity.
- Delete task → soft delete + activity log.
- Add comment → insert comment + activity log.
- Add/remove attachment → DB row + activity log (file unlink after commit).

## Frontend architecture

```
main.tsx
  QueryClientProvider
    BrowserRouter
      AuthProvider            ← token in localStorage, /auth/me on boot
        App (routes)
          /login              LoginPage (public)
          ProtectedRoute      redirects to /login when unauthenticated
            Layout            sidebar + topbar
              /               DashboardPage (stats + recent)
              /tasks          TasksPage (filters, list + board)
              /tasks/:id      TaskDetailPage (actions, comments, files)
              /team           TeamPage (departments + people)
              /categories     CategoriesPage (CRUD for managers)
```

- **Auth state** lives in `AuthContext`. The JWT is stored in `localStorage`
  under `tf_token` and attached to requests by an axios interceptor.
- **Server state** is managed by TanStack Query. Mutations invalidate the
  `tasks`, `stats`, `task`, and `categories` keys as appropriate.
- **Dev proxy:** Vite proxies `/api` and `/uploads` to `http://localhost:3000`,
  so the browser uses same-origin URLs and no CORS issues arise in development.

## Configuration

Backend environment variables (`backend/.env`):

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | — |
| `JWT_SECRET` | Token signing secret | dev fallback |
| `JWT_EXPIRES_IN` | Token lifetime | `1d` |
| `PORT` | API port | `3000` |
| `CORS_ORIGIN` | Allowed frontend origin(s) | `http://localhost:5173` |
| `UPLOAD_DIR` | Attachment directory | `./uploads` |
| `MAX_FILE_SIZE_MB` | Upload size limit | `10` |

Frontend optional variable: `VITE_API_URL` (defaults to `/api`).

## Deployment notes

- Build backend with `npm run build` → run `node dist/main.js`.
- Build frontend with `npm run build` → serve `frontend/dist` from a static host
  or CDN, reverse-proxying `/api` and `/uploads` to the API.
- Replace the local upload directory with S3-compatible storage before scaling.
- Run `prisma migrate deploy` (not `migrate dev`) in production.
- Terminate TLS at the proxy; set a strong `JWT_SECRET`.
- Consider adding rate limiting on `/auth/login` and a refresh-token strategy.
