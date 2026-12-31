#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
dir=$(mktemp -d /tmp/nexora-security.XXXXXX)
initdb -D "$dir/db" -A trust --no-locale -E UTF8 > "$dir/log"
pg_ctl -D "$dir/db" -o "-k $dir -h '' -p 55594" -l "$dir/log" start
trap 'pg_ctl -D "$dir/db" stop' EXIT
export DATABASE_URL="postgresql://$(whoami)@localhost:55594/postgres?host=$dir"
export JWT_SECRET=$(openssl rand -hex 32) RESET_CODE_SECRET=$(openssl rand -hex 32) MFA_ENCRYPTION_KEY=$(openssl rand -hex 32)
export ADMIN_EMAIL=admin@example.org BREVO_API_KEY='' SMTP_HOST='' LOCAL_RESET_INBOX=false
./node_modules/.bin/prisma migrate deploy > "$dir/migrations"
node test/security.integration.cjs
