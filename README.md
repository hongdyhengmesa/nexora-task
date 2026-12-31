# Nexora — Task Assignment Module

[Admin security setup and review checklist](docs/10-security.md)

[Free hosting with Render, Neon and Brevo](docs/09-free-hosting.md)

[Production hosting and email setup](docs/08-hosting.md)

A complete task assignment module where managers create tasks, assign them to
employees or whole departments, set priorities, dates, categories, attachments,
and control who can edit what.

Built as a monorepo:

| Layer      | Stack                                              |
| ---------- | -------------------------------------------------- |
| Backend    | NestJS 11 + Prisma ORM + PostgreSQL                |
| Frontend   | React 18 + Vite + TypeScript + TanStack Query      |
| Auth       | JWT (access tokens) + role/ownership permissions   |
| Contracts  | OpenAPI 3.1 spec + Postman collection              |

## Quick start

### Everything in Docker (recommended)

```bash
docker compose up -d --build
```

The API container applies migrations and seeds demo data on first start.

| Service | URL |
| --- | --- |
| Web UI | http://localhost:8081 |
| API | http://localhost:3000/api |
| Swagger UI | http://localhost:3000/docs |
| PostgreSQL (from the host) | `localhost:5434` |

```bash
docker compose logs -f backend   # migrations, seed, request logs
docker compose down              # stop, keep data
docker compose down -v           # stop and delete database + uploads
```

### Local development (host Node)

```bash
# 1. Start PostgreSQL only (host port 5434)
docker compose up -d db

# 2. Backend
cd backend
cp .env.example .env
# DATABASE_URL="postgresql://taskflow:taskflow@localhost:5434/taskflow?schema=public"
npm install
npx prisma migrate dev --name init
npm run seed
npm run start:dev
# API:     http://localhost:3000/api
# Swagger: http://localhost:3000/docs

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev
# App: http://localhost:5173
```

Demo accounts (created by the seed):

| Role     | Email                   | Password     |
| -------- | ----------------------- | ------------ |
| Admin    | admin@taskflow.dev      | Password123! |
| Manager  | manager@taskflow.dev    | Password123! |
| Employee | employee@taskflow.dev   | Password123! |

## Password recovery

Choose **Forgot password?** on sign-in or signup. Enter the registered address,
then the six-digit code and a new password. Codes expire in ten minutes. Each
code permits five guesses. Wait one minute to resend. A successful reset
invalidates previous access tokens and returns the user to sign-in.

For local Docker testing, add the following to the repository root `.env` and
run `docker compose up -d --build`.

```dotenv
COMPOSE_PROFILES=local-mail
LOCAL_RESET_INBOX=true
```

Open [Mailpit](http://127.0.0.1:8025) on the development machine. Anyone with
access to that inbox can see all test codes. Use it only with local test accounts.
For a host Node backend, set `SMTP_HOST=127.0.0.1` and `SMTP_PORT=1025` in
`backend/.env` while Mailpit is running.

For real email, disable the local inbox and remove the local-mail profile.
Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`
and `MAIL_FROM` in the root `.env` for Docker or `backend/.env` for host Node.
Set `RESET_CODE_SECRET` to a private random value (for example, the output of
`openssl rand -hex 32`) shared across instances. Recreate the API after changes.
For Gmail, set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, and `SMTP_SECURE=true`.
Use the sender address for `SMTP_USER` and a Google app password for `SMTP_PASS`.
Keep these values in the private environment file. Run `npm run mail:verify`
in `backend` to check the host configuration without sending a message.
Restart the API after editing the environment. A missing or unreachable
transport or a failed SMTP login returns HTTP 503. SMTP verification alone
does not confirm inbox delivery.

## Documentation

Start here and read in order:

1. [Project overview](docs/01-project-overview.md) — goals, features, roles, user flows
2. [Architecture](docs/02-architecture.md) — system design, folders, request lifecycle
3. [Database design](docs/03-database-design.md) — ERD, tables, relationships, indexes
4. [API contract](docs/04-api-contract.md) — every endpoint with examples
5. [Permissions model](docs/05-permissions.md) — role + ownership rules
6. [Getting started](docs/06-getting-started.md) — local setup and troubleshooting
7. [Roadmap](docs/07-roadmap.md) — what to build next

Machine-readable contract: [`docs/openapi.yaml`](docs/openapi.yaml)
Postman: [`postman/`](postman/)

## Feature checklist

- [x] Create / edit / delete tasks (soft delete)
- [x] Assign tasks to one or more employees **or** departments
- [x] Priorities: LOW, MEDIUM, HIGH, URGENT
- [x] Status workflow: TODO → IN_PROGRESS → IN_REVIEW → COMPLETED (plus BLOCKED/CANCELLED)
- [x] Descriptions, start dates, deadlines, completion timestamps
- [x] Task categories with colors
- [x] File attachments (local upload, swappable for S3)
- [x] Responsible persons (primary assignee) and department ownership
- [x] Comments and an activity log
- [x] Email invitations with expiring one-time links and a public accept page
- [x] Role + ownership based editing permissions and per-task edit grants
- [x] Filtering, search, pagination, and dashboard stats
- [x] Swagger UI + OpenAPI spec + Postman collection
