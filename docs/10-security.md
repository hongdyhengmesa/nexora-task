# Nexora security review

## Before enabling the new version

- Plan a sign-in interruption. Existing tokens lack a session ID. Deploy the matching API and web versions together and avoid running older API replicas that accept legacy tokens.
- Revoke any exposed Brevo keys, reset exposed Neon role passwords and replace affected database URLs. Generate new independent JWT_SECRET and RESET_CODE_SECRET values. Keep all secrets in the backend environment. Never put them in Vite variables, screenshots or source control.
- Generate MFA_ENCRYPTION_KEY once with `openssl rand -hex 32`. Store the 64 hex characters in the server secret manager and back them up separately from PostgreSQL. All replicas need the same key. Changing it without migrating the encrypted authenticator secrets can lock users out. For local development use backend/.env for native Node or the root .env for Docker Compose. Keep test and production keys separate.
- Check TRUST_PROXY_HOPS before releasing. Direct connections default to 0. The production Compose setup uses 1 for its private backend behind Caddy. Render startup requires an explicit count from 1 through 3. Verify the actual trusted forwarding chain with the host and a private staging service. Compare the recorded address on two known networks with their actual egress addresses. The Netlify site serving static JavaScript does not itself forward a browser request sent directly to Render. If proxy paths differ in length, use a consistent private ingress before enabling this configuration. See [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/).
- Back up the database. The existing entrypoint applies the additive security migration. Enroll the administrator immediately in a trusted browser using a private password. Before first enrollment anyone with that password can register a factor. Verify alerts go to the intended ADMIN_EMAIL and test one controlled new-device sign-in after approval.
- An old backend can bypass MFA. If deployment fails, keep access restricted while restoring service. Preserve the database and encryption key.

## Using the controls

Administrators must finish setup before using the workspace. Other users can opt in from **My profile**. Scan the QR code locally or enter its setup key. Confirm within 10 minutes. Save the eight recovery codes privately. Setup ends every session, so wait for a new authenticator code before signing in again.

If you lose a phone, sign in with one recovery code and use another with your password under **My profile → Replace authenticator**. Replacement invalidates the old codes and signs out all sessions once confirmed. Password reset does not remove MFA. There is no self-service bypass if you lose every factor.

**Security center** shows the latest 100 matching events, totals for the selected period, current sessions and current address blocks. A warning is a reason to investigate. Confirm unexpected activity with the user, revoke affected sessions and suspend the account through Team management when needed. A 24-hour manual block applies to everyone sharing that address. You cannot block your current address from this page. Blocks apply to guarded API requests except health checks. They do not protect static files or stop network floods.

- Login reserves capacity before password checks and refunds successful checks. The fixed ten-minute limits are five failed or pending attempts per account and IP, fifteen per account across addresses, and sixty authentication POSTs per IP. Twenty failed credentials from one IP across accounts trigger a fifteen-minute block. Requests already rejected with HTTP 429 do not count as additional credential failures.
- Registration and reset requests each have a ten-minute cap of ten per IP. Reset requests also have a cap of five per email. The API returns retryAfter in seconds on HTTP 429.
- Ten authenticated access denials per user and IP in ten minutes raise a high-risk event. Alerts for repeated denials and automatic blocks go to ADMIN_EMAIL. New device, recovery and authenticator alerts go to the account owner. Delivery is best effort and limited to once per recipient and action per hour. Device recognition uses a browser identifier and coarse device description as hints only.
- Events contain time, address, coarse device description, risk, action and optional account or target. Cleanup runs at startup and every six hours. Events expire after 30 days and sessions are deleted 30 days after expiry. Revocation invalidates the next authenticated request. Open notification streams check revocation every 20 seconds. Offline logout clears local credentials but cannot guarantee server revocation.

## API paths under /api/security

| Method and path | Access and result |
| --- | --- |
| POST setup | Current password and, for replacement, existing factor. Returns a private setup URI and key. |
| POST confirm | Current enrollment session and six-digit code. Returns recovery codes once. |
| POST logout | Revoke the current session. |
| GET sessions | Own sessions. Admins can use scope=all. |
| DELETE sessions or sessions/:id | End all own sessions or one permitted session. |
| GET overview | Admin only. Optional days of 1, 7 or 30 and risk of normal, warning or high. |
| POST blocks or unblock | Admin only. Accepts an IP address in the ip field. |

## Local verification

Install dependencies from both lockfiles. With Node, OpenSSL and PostgreSQL tools on PATH, run as an unprivileged user.

```sh
cd backend
npm run prisma:generate
npm run build
node --test -r ts-node/register test/*.test.cjs
sh test/security-local.sh
```

The integration runner creates a temporary Unix-socket-only database, applies the migrations, uses fake accounts and intercepts alert delivery. It stops PostgreSQL on exit. To include Chrome, first build the frontend with VITE_API_URL=/api and set TEST_BROWSER to the absolute path of a local playwright-core installation. Browser requests are restricted to the test server.
