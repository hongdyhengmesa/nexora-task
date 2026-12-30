# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Nexora API — NestJS + Prisma
# Debian slim (not Alpine) so Prisma's native engine and bcrypt work without
# extra libc shims.
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# --- dependencies + Prisma client ------------------------------------------
FROM base AS deps
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate

# --- compile TypeScript ----------------------------------------------------
FROM deps AS build
COPY . .
RUN npm run build

# --- runtime ---------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

# Runtime keeps dev dependencies because the entrypoint uses the Prisma CLI
# and ts-node for migrations/seed. Split into a lean production image later.
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/prisma ./prisma
COPY --from=build /app/dist ./dist
COPY package.json package-lock.json ./
# ts-node needs the project tsconfig to compile prisma/seed.ts at startup.
COPY tsconfig.json ./
COPY scripts ./scripts
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh && mkdir -p /app/uploads

EXPOSE 3000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
