#!/bin/sh
set -eu

if [ "${SERVE_WEB:-false}" = true ]; then
  export FRONTEND_URL="${FRONTEND_URL:-${RENDER_EXTERNAL_URL:?Missing public URL}}"
  export CORS_ORIGIN="$FRONTEND_URL"
  : "${BREVO_API_KEY:?Missing Brevo API key}" "${MAIL_FROM:?Missing verified sender}"
fi

echo "[entrypoint] applying database migrations..."
npx prisma migrate deploy

if [ "${NEXORA_PRODUCTION:-false}" = true ]; then
  node scripts/first-admin.cjs
elif [ "${SEED_DEMO:-false}" = true ]; then
  npx ts-node --transpile-only prisma/seed.ts --if-empty
fi

echo "[entrypoint] starting Nexora API..."
exec node dist/main.js
