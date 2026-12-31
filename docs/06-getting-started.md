# 06 · Getting Started

This guide takes a clean machine to a running Nexora API and web UI, then
verifies it with a few requests.

Before admin sign-in, generate a [local authenticator key](10-security.md).

## Prerequisites

| Tool | Version | Check |
| --- | --- | --- |
| Node.js | 20 LTS or newer | `node --version` |
| npm | 10+ | `npm --version` |
| PostgreSQL | 16+ (18 is fine) | `psql --version` |
| Docker (optional) | any recent version | `docker --version` |

You need **either** Docker **or** a local PostgreSQL installation. The
repository ships a `docker-compose.yml` for the Docker path.

## Ports used

| Service | Default URL |
| --- | --- |
| Web UI (Docker) | `http://localhost:8081` |
| React dev server (local) | `http://localhost:5173` |
| API | `http://localhost:3000/api` |
| Swagger UI | `http://localhost:3000/docs` (also `/docs` on the web UI origin) |
| PostgreSQL (Docker, from the host) | `localhost:5434` |
| PostgreSQL (bundled local cluster) | `localhost:5433` |

Inside the Docker network the API reaches PostgreSQL as `db:5432`; the host
mapping is `5434` only so the container does not collide with a local Postgres
on `5432`.

## 1. Get the code

```bash
cd task-management
```

## Fastest path — everything in Docker

Runs PostgreSQL, the API, and the built web UI as three containers. The API
container applies migrations and seeds demo data on startup, so there are no
manual database steps.

```bash
docker compose up -d --build
docker compose ps          # wait until db and backend say "healthy"
```

| Service | URL |
| --- | --- |
| Web UI | `http://localhost:8081` |
| API | `http://localhost:3000/api` |
| Swagger UI | `http://localhost:3000/docs` (also `http://localhost:8081/docs`) |
| PostgreSQL from the host | `localhost:5434` (user `taskflow`, password `taskflow`, db `taskflow`) |

Log in with `manager@taskflow.dev` / `Password123!` (see the full list under
[Demo accounts](#demo-accounts)). Data and uploaded files live in the named
volumes `taskflow_pgdata` and `taskflow_uploads`, so they survive a restart.

```bash
docker compose logs -f backend     # migrations + seed + request logs
docker compose down                # stop, keep data
docker compose down -v             # stop and delete database + uploads
```

Then jump to [Verify the API](#7-verify-the-api). The PostgreSQL, backend, and
frontend steps below are for running the app **outside** containers.

## 2. Choose and start PostgreSQL

> Running the whole stack in Docker? Use the fastest path above. The options in
> this section are only needed when the backend and frontend run on the host.

### Option A — Docker database only (recommended for a clean machine)

```bash
docker compose up -d db
docker compose ps          # wait for "healthy"
```

This starts only PostgreSQL 16 with:

- user `taskflow`
- password `taskflow`
- database `taskflow`
- host port `5434` (inside the compose network it is `db:5432`)
- a named volume so data survives restarts

The connection string from the host is:

```text
postgresql://taskflow:taskflow@localhost:5434/taskflow?schema=public
```

### Option B — existing local PostgreSQL

Create a role and database with your own superuser, for example:

```bash
createuser --createdb taskflow
createdb -O taskflow taskflow
```

Then use:

```text
postgresql://taskflow@localhost:5432/taskflow?schema=public
```

Adjust host, port, user, and password to match your installation. On macOS with
Homebrew, `brew services start postgresql@16` is usually enough once the role and
database exist.

### Option C — bundled development cluster (port 5433)

This checkout may already contain a gitignored PostgreSQL cluster at
`backend/.pgdata`, created during development so the project could run without
Docker. It uses trust authentication and is **for local development only**.

```bash
# from the repository root
pg_ctl -D backend/.pgdata -o "-p 5433" -l backend/.pgdata/server.log start
pg_isready -h localhost -p 5433 -U taskflow
```

If the cluster does not exist yet:

```bash
initdb -D backend/.pgdata -U taskflow --auth=trust
pg_ctl -D backend/.pgdata -o "-p 5433" -l backend/.pgdata/server.log start
createdb -h localhost -p 5433 -U taskflow taskflow
```

Connection string:

```text
postgresql://taskflow@localhost:5433/taskflow?schema=public
```

Stop it when you are done:

```bash
pg_ctl -D backend/.pgdata stop
```

> The important rule is: **`DATABASE_URL` in `backend/.env` must match whichever
> server is actually running.** Docker publishes PostgreSQL on host port 5434
> with a password; the bundled cluster uses 5433 without one. Inside the
> full-stack compose network the API uses `db:5432` and never touches the host
> mapping.

## 3. Configure the backend

```bash
cd backend
cp .env.example .env
```

Edit `backend/.env` so `DATABASE_URL` matches your database:

```dotenv
# Docker database (published on host port 5434)
DATABASE_URL="postgresql://taskflow:taskflow@localhost:5434/taskflow?schema=public"

# or bundled local cluster
# DATABASE_URL="postgresql://taskflow@localhost:5433/taskflow?schema=public"
```

When using the full-stack compose file you do **not** edit `backend/.env`:
`docker-compose.yml` injects `DATABASE_URL=postgresql://taskflow:taskflow@db:5432/taskflow?schema=public`
directly into the API container.

Full reference:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes | — | PostgreSQL connection string |
| `JWT_SECRET` | yes in production | dev fallback | HMAC secret for access tokens |
| `JWT_EXPIRES_IN` | no | `1d` | Token lifetime |
| `PORT` | no | `3000` | API port |
| `CORS_ORIGIN` | no | `http://localhost:5173` | Comma-separated allowed origins |
| `UPLOAD_DIR` | no | `./uploads` | Attachment directory, relative to the backend working directory |
| `MAX_FILE_SIZE_MB` | no | `10` | Per-file upload limit |
| `FRONTEND_URL` | no | `http://localhost:5173` | Base URL used to build invitation links |
| `INVITE_EXPIRES_HOURS` | no | `48` | Invitation token lifetime |
| `SMTP_HOST` | no | — | Mail server host; when empty, invite links are logged instead |
| `SMTP_PORT` | no | `587` | Mail server port |
| `SMTP_SECURE` | no | `false` | `true` for implicit TLS (usually port 465) |
| `SMTP_USER` / `SMTP_PASS` | no | — | SMTP credentials when the server requires auth |
| `MAIL_FROM` | no | `Nexora <no-reply@nexora.local>` | Sender address |

> `UPLOAD_DIR` is resolved from the backend process's current working
> directory. Run the backend from `backend/` (the npm scripts do this) so files
> land in `backend/uploads/`.

> **Email invitations:** admins and managers invite from the Team page. With no
> `SMTP_HOST` configured, no email is sent — the API logs the link and the UI
> shows a copy button. Set the `SMTP_*` variables to deliver real email.

## 4. Install and prepare the database

```bash
cd backend
npm install
npx prisma migrate dev     # applies the existing migration(s)
npm run seed               # demo users, departments, categories, tasks
```

What each step does:

- `npm install` also runs `prisma generate` through the package lifecycle, but
  you can run `npx prisma generate` explicitly if the client is ever missing.
- `prisma migrate dev` applies `prisma/migrations/*` and regenerates the client.
  Use `--name <label>` only when you have changed `schema.prisma` and want to
  create a new migration.
- `npm run seed` is idempotent for users/departments/categories. It creates demo
  tasks **only when the `tasks` table is empty**.

Expected seed output:

```text
Seed complete.
Demo accounts (password for all: Password123!):
  admin@taskflow.dev     (ADMIN)
  manager@taskflow.dev   (MANAGER, Engineering)
  employee@taskflow.dev  (EMPLOYEE, Engineering)
```

## 5. Run the backend

Development (watch mode, recompiles on change):

```bash
cd backend
npm run start:dev
```

Or build once and run the compiled output:

```bash
npm run build
node dist/main.js
```

You should see:

```text
Nexora API listening on http://localhost:3000/api
Swagger UI:            http://localhost:3000/docs
```

## 6. Run the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` and log in with a demo account.

The Vite dev server proxies `/api` and `/uploads` to `http://localhost:3000`, so
the browser uses same-origin URLs and no CORS configuration is needed in
development. If you change the backend port, update the proxy target in
`frontend/vite.config.ts`.

Production build:

```bash
npm run build     # outputs frontend/dist
npm run preview   # serves the build locally
```

Deploy `frontend/dist` to a static host and reverse-proxy `/api` and `/uploads`
to the API.

## Demo accounts

All demo users use the password **`Password123!`**.

| Email | Role | Department | Name |
| --- | --- | --- | --- |
| `admin@taskflow.dev` | ADMIN | — | Avery Admin |
| `manager@taskflow.dev` | MANAGER | Engineering (manager) | Morgan Manager |
| `employee@taskflow.dev` | EMPLOYEE | Engineering | Elliot Employee |
| `sarah@taskflow.dev` | EMPLOYEE | Engineering | Sarah Chen |
| `mike@taskflow.dev` | MANAGER | Marketing (manager) | Mike Rivera |
| `lisa@taskflow.dev` | EMPLOYEE | Marketing | Lisa Park |
| `olivia@taskflow.dev` | MANAGER | Operations (manager) | Olivia Ops |

The seed also creates categories (Development, Design, Marketing, Operations,
Bug) and seven demo tasks covering direct assignment, department assignment,
priorities, statuses, comments, and edit grants.

## 7. Verify the API

```bash
curl http://localhost:3000/api/health
```

```json
{
  "status": "ok",
  "service": "taskflow-api",
  "timestamp": "2026-12-05T06:00:00.000Z",
  "uptime": 12.34
}
```

Log in and store the token (uses the `jq` CLI; see the fallback below if you do
not have it):

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"manager@taskflow.dev","password":"Password123!"}' \
  | jq -r .accessToken)
```

Without `jq`, use Node (already required for this project):

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"manager@taskflow.dev","password":"Password123!"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')
```

Then:

```bash
# Current user
curl -s http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer $TOKEN"

# Visible tasks
curl -s "http://localhost:3000/api/tasks?limit=5" \
  -H "Authorization: Bearer $TOKEN"

# Dashboard counts
curl -s http://localhost:3000/api/tasks/stats \
  -H "Authorization: Bearer $TOKEN"
```

Create a task:

```bash
curl -s -X POST http://localhost:3000/api/tasks \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "title": "My first Nexora task",
    "priority": "HIGH",
    "dueDate": "2026-12-31T17:00:00.000Z"
  }'
```

Upload an attachment to it:

```bash
echo "hello taskflow" > /tmp/taskflow-demo.txt
TASK_ID=<id returned above>
curl -s -X POST "http://localhost:3000/api/tasks/$TASK_ID/attachments" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@/tmp/taskflow-demo.txt"
```

## Swagger and contracts

- **Swagger UI:** `http://localhost:3000/docs`
- **OpenAPI file:** [`openapi.yaml`](openapi.yaml)
- **API reference with examples:** [04 · API contract](04-api-contract.md)
- **Postman:** import
  [`postman/Nexora.postman_collection.json`](../postman/Nexora.postman_collection.json)
  and
  [`postman/Nexora.postman_environment.json`](../postman/Nexora.postman_environment.json),
  select the environment, run **Auth → Login** (it stores the token), then run
  the rest.

## npm scripts

### Backend (`backend/package.json`)

| Script | Command | Purpose |
| --- | --- | --- |
| `npm run start:dev` | `nest start --watch` | Development server with reload |
| `npm start` | `nest start` | Run without watch |
| `npm run build` | `nest build` | Compile to `dist/` |
| `npm run start:prod` | `node dist/main.js` | Run the build |
| `npm run prisma:generate` | `prisma generate` | Regenerate the Prisma client |
| `npm run prisma:migrate` | `prisma migrate dev` | Create/apply migrations |
| `npm run prisma:studio` | `prisma studio` | Browse the database |
| `npm run seed` | `ts-node prisma/seed.ts` | Seed demo data |
| `npm run lint` | `eslint "src/**/*.ts" --fix` | Lint and fix |

### Frontend (`frontend/package.json`)

| Script | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server on 5173 |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Preview the production build |

## Reset or start over

**Reset the database** (drops all data, re-applies migrations, runs the seed):

```bash
cd backend
npx prisma migrate reset --force
npm run seed        # optional; reset already runs the configured seed
```

**Re-seed only** (safe to re-run; does not duplicate demo tasks):

```bash
cd backend
npm run seed
```

**Delete uploaded files:**

```bash
rm -rf backend/uploads/*
```

**Reset the bundled cluster entirely:**

```bash
pg_ctl -D backend/.pgdata stop
rm -rf backend/.pgdata
# then repeat Option C above
```

**Remove the Docker database:**

```bash
docker compose down          # keeps the volume
docker compose down -v       # deletes the volume and all data
```

## Troubleshooting

### `Can't reach database server` / Prisma `P1001`

The database is not running, or the port is wrong.

```bash
pg_isready -h localhost -p 5434   # Docker (host mapping)
pg_isready -h localhost -p 5433   # bundled cluster
```

- Docker: `docker compose ps` should say `healthy`; check `docker compose logs db`.
- Local: start the service or the cluster as shown above.
- Confirm the port in `backend/.env` matches the server you started.

### Prisma `P1000` authentication failed

The user, password, or auth method in `DATABASE_URL` is wrong. Docker uses
`taskflow:taskflow`. The bundled cluster uses trust auth and no password.

### `The table 'tasks' does not exist`

Migrations were not applied:

```bash
cd backend
npx prisma migrate dev
```

### `@prisma/client did not initialize yet`

Regenerate the client, then restart the API:

```bash
cd backend
npx prisma generate
```

### `Docker daemon is not running`

Start Docker Desktop, or use the bundled local cluster (Option C). The project
does not need Docker if PostgreSQL is installed locally.

### Port 3000, 8081, or 5173 already in use

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
lsof -nP -iTCP:8081 -sTCP:LISTEN
lsof -nP -iTCP:5173 -sTCP:LISTEN
```

Stop the other process, or change the host side of the port mapping in
`docker-compose.yml` (for example `"8082:80"`). For local development, change
`PORT` **and** the Vite proxy target together. Vite can also auto-select the
next port; if it does, use the URL it prints.

### `401 Unauthorized`

- The request is missing `Authorization: Bearer <token>`.
- The token expired (default `1d`); log in again.
- The user was deactivated; inactive users cannot authenticate.
- The login endpoint itself returns `401` for wrong credentials — it does not
  reveal whether the email exists.

### `403 Forbidden`

This is expected when the action is not allowed. Open
`GET /api/tasks/:id` and inspect `permissions`, or read
[05 · Permissions](05-permissions.md). Common cases:

- An employee tries to edit task fields without an edit grant.
- An edit-granted employee tries to change assignees or the owning department.
- A manager from an unrelated department opens a task they do not own.

### `413 Payload Too Large`

The file exceeds `MAX_FILE_SIZE_MB` (default 10 MB). Increase it in
`backend/.env` and restart the API. The limit is applied by Multer before the
controller runs.

### Uploads return 404

- The API must be running from `backend/` so `UPLOAD_DIR` resolves.
- Files are served at `/uploads/<storedName>`, not `/api/uploads/...`.
- `backend/uploads/` is gitignored; a fresh checkout has no files.

### Dates rejected

`dueDate` cannot be earlier than `startDate`. Send ISO-8601 strings, for example
`2026-12-31T17:00:00.000Z`.

### CORS errors in the browser

Use the Vite dev server (which proxies `/api`) or add your origin to
`CORS_ORIGIN` in `backend/.env` and restart. Multiple origins are
comma-separated.

### Seed skips tasks

By design, demo tasks are only created when the `tasks` table is empty. Run
`npx prisma migrate reset --force` if you want the demo tasks back. Users,
departments, and categories are upserted on every run.

### Prisma migration drift

If Prisma reports drift after manual SQL changes:

```bash
cd backend
npx prisma migrate reset --force   # destructive, development only
```

For a shared or production database, use `npx prisma migrate deploy` and never
reset.

### `bcrypt` fails to install or load

Use a current Node LTS release and reinstall native modules:

```bash
cd backend
rm -rf node_modules package-lock.json
npm install
npm rebuild bcrypt
```

### Frontend loads but every request fails

- Confirm the API is on port 3000.
- Check the Vite proxy target in `frontend/vite.config.ts`.
- Open the browser devtools Network tab; a proxy error appears as a 500 from
  Vite when the backend is down.

## Stopping everything

```bash
# Ctrl-C the two npm dev servers, then:
docker compose down                 # if using Docker
pg_ctl -D backend/.pgdata stop      # if using the bundled cluster
```

## Production checklist

- Set a strong, unique `JWT_SECRET`.
- Use `npx prisma migrate deploy` instead of `migrate dev`.
- Build both apps (`npm run build`) and run the API with
  `node dist/main.js` behind a TLS-terminating proxy.
- Set `CORS_ORIGIN` to the real frontend origin.
- Move attachments to object storage and serve them through signed URLs.
- Back up PostgreSQL and configure log retention.
- Add rate limiting on `/auth/login` and a refresh-token strategy.

See [02 · Architecture](02-architecture.md) for deployment notes and
[07 · Roadmap](07-roadmap.md) for the production hardening backlog.
