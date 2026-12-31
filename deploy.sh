#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if [ ! -f .env.production ]; then
  # Never overwrite a server's existing database or signing secrets.
  set -C
  db=$(openssl rand -hex 32)
  jwt=$(openssl rand -hex 32)
  mfa=$(openssl rand -hex 32)
  reset=$(openssl rand -hex 32)
  sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$db/" \
      -e "s/^JWT_SECRET=.*/JWT_SECRET=$jwt/" \
      -e "s/^MFA_ENCRYPTION_KEY=.*/MFA_ENCRYPTION_KEY=$mfa/" \
      -e "s/^RESET_CODE_SECRET=.*/RESET_CODE_SECRET=$reset/" \
      .env.production.example > .env.production
  echo "Created .env.production. Fill in DOMAIN, ADMIN_EMAIL, SMTP_USER, SMTP_PASS and MAIL_FROM, then run ./deploy.sh again."
  exit 0
fi

production_compose() {
  docker compose --env-file .env.production -f compose.production.yaml "$@"
}
production_compose config --quiet
production_compose build
production_compose run --rm --no-deps --entrypoint node backend scripts/verify-mail.cjs
production_compose up -d --wait --wait-timeout 180
production_compose ps
