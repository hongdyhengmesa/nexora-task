# Free hosting for a small Nexora workspace

This setup uses a single [Render Free web service](https://render.com/docs/free), [Neon Free PostgreSQL](https://neon.com/docs/introduction/plans) and the [Brevo Free plan](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan). Use the free plans only. Stop if asked to purchase a plan. No custom domain is needed for the website.

## 1. Prepare six values

| Render secret | Where to get it |
| --- | --- |
| DATABASE_URL | In [Neon](https://console.neon.tech), create a free project and open Connect. Turn pooling off. Copy the full PostgreSQL connection string including SSL settings for the empty database. |
| ADMIN_EMAIL | An inbox you can open. Check spelling before deployment. Only an empty database gets the initial administrator. |
| MAIL_FROM | In [Brevo](https://app.brevo.com), [add and verify a sender](https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email). Enter the plain address only. This can be the admin inbox if approved by Brevo. |
| BREVO_API_KEY | In Brevo open SMTP & API, then API Keys. Generate an API key. Check that transactional sending is enabled. Gmail passwords and SMTP keys do not work here. |
| MFA_ENCRYPTION_KEY | Generate a separate persistent key with `openssl rand -hex 32`. Keep a private backup. |
| TRUST_PROXY_HOPS | Verify the exact proxy path first. See the [security checklist](10-security.md). |

Keep all six values in Render. Never commit keys or database URLs to GitHub. Free email addresses can have delivery restrictions. Check Brevo's sender approval and transactional logs.

## 2. Launch

1. Sign in to the [Render dashboard](https://dashboard.render.com/) with GitHub. Choose **New → Blueprint**. Connect **hongdyhengmesa/nexora-task**, branch **main**.
2. Select the root `render.yaml`. Confirm the preview lists just one **Free** web service. Enter the six values above and deploy. No separate Render database is needed.
3. Open the HTTPS address shown by Render. Nexora reads RENDER_EXTERNAL_URL to build invitation links. Check that `/api/health` returns status ok. A fresh deployment has no demo users or local data.
4. Select **Forgot password** and enter ADMIN_EMAIL. Use the latest six-digit code within ten minutes to create the first password. Sign in, enroll an authenticator, save the recovery codes privately and sign in again with a fresh code. Create a department and project, then invite a second inbox you control. Test the emailed link in a private window and check that it opens the same Render hostname. An existing user's next project invite should also appear in their notifications.

## Limits and troubleshooting

- Render sleeps after 15 minutes of inactivity. Allow about a minute for the first load. Free hosting is intended for testing and hobby use. Keep backups and check usage on each service.
- Render blocks standard SMTP ports on Free. Nexora uses the [Brevo HTTPS email API](https://developers.brevo.com/reference/send-transac-email) for resets and invitations. The Free plan currently allows 300 emails per day. Check the spam folder and Brevo transactional logs if a message is missing. If the API key is rejected, update it in Render and redeploy.
- This image stores task attachments in PostgreSQL with a 2 MB per-file cap. Attachments, chat files and backgrounds use database space. Use small files. The local development stack remains separate.
- If a secret changes, update it in Render's environment settings. Keep the generated JWT and reset secrets stable across deployments. Replacing ADMIN_EMAIL after initialization does not change an existing account.
