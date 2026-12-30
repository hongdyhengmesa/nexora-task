#!/bin/sh
set -eu

echo "[entrypoint] applying database migrations..."
npx prisma migrate deploy

if [ "${NEXORA_PRODUCTION:-false}" = true ]; then
  node scripts/first-admin.cjs
elif [ "${SEED_DEMO:-false}" = true ]; then
  npx ts-node --transpile-only prisma/seed.ts --if-empty
fi

echo "[entrypoint] starting Nexora API..."
exec node dist/main.js
