# Host Nexora on one Linux server

Use a server with Docker Engine, Docker Compose v2 or later and OpenSSL. These instructions start a fresh workspace. The local development database and uploaded files stay on your computer. Never copy a development database with demo passwords to a public server.

Review the [security checklist](10-security.md) before upgrading an existing installation.

## Prepare the server

1. Point a DNS A record such as tasks.yourdomain.com at the server. Only add an AAAA record if IPv6 reaches it too. Allow inbound TCP 80 and 443 for [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https). Leave database and API ports private. Check that your provider permits outbound SMTP on port 587 or 465.
2. Extract the release archive into a dedicated directory and run `./deploy.sh` there. On first use it creates a private `.env.production` with four random secrets. Keep an encrypted backup. Preserve these values on future releases.
3. Edit `.env.production` on the server. Set DOMAIN to the bare hostname with no https prefix or path. Set ADMIN_EMAIL to a mailbox you control. Check the spelling before starting. Set SMTP_USER to the sending account and MAIL_FROM to the authorized sender address. For Gmail use the same address in both fields. Set SMTP_PASS to a [Google app password](https://support.google.com/accounts/answer/185833?hl=en) with 2-Step Verification enabled. If the account does not offer app passwords, use a transactional SMTP provider with a verified sender. Use single quotes around values containing dollar signs or spaces.
4. Keep SMTP_PORT=587 with SMTP_SECURE=false for STARTTLS. Nexora requires a TLS upgrade. For implicit TLS use SMTP_PORT=465 and SMTP_SECURE=true. Never place credentials in frontend files or share the production env file.
5. Run `./deploy.sh` again. It builds the images, checks SMTP login without sending a message, applies migrations, starts the API and serves the web app. The hostname supplies both the public invitation URL and the allowed browser origin. Only the web container publishes ports. The production stack has its own volumes and skips the demo seed.

## Check launch

- Open https://YOUR_DOMAIN/api/health and check for status ok. If HTTPS is unavailable, check DNS and ports, then inspect the web logs.
- Use **Forgot password** with ADMIN_EMAIL. On a fresh database this sets the first administrator password. Use the latest six-digit code within 10 minutes. Sign in with the new password. Changing ADMIN_EMAIL later does not grant another account admin access.
- Create a department and project. Invite a second address you control in **Projects → Invite members**. Check the hostname in the email. Open the link in a private window and finish signup. Invite that user to a second project and confirm they can accept or decline in Nexora. Also test a workspace invitation with an unused address. Invitations expire after 48 hours.
- SMTP login alone cannot confirm inbox delivery. Check spam, sender authorization, provider delivery logs and SMTP limits. Revoke and reissue invitations created with an old domain. A failed SMTP check stops the deploy before the new services start.

## Operations

Run these commands in the release directory.

```sh
docker compose --env-file .env.production -f compose.production.yaml ps
docker compose --env-file .env.production -f compose.production.yaml logs --tail=80 backend web
docker compose --env-file .env.production -f compose.production.yaml run --rm --no-deps --entrypoint node backend scripts/verify-mail.cjs
```

Back up PostgreSQL and the uploads volume off-server and test restores before upgrading. Keep the env file in place when extracting a new release, then run `./deploy.sh`. Avoid volume deletion. Before accepting public traffic, configure rate limits for authentication requests with your edge provider. Self-registration is enabled. Uploaded files are accessible to anyone with their URL, so keep sensitive documents out of this deployment until downloads require authorization.
