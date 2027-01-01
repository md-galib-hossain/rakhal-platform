# Release security checklist

Everything to rotate, create and lock down **before real users**. Work top to bottom and tick each box.
Server setup steps are in [deployment.md](deployment.md); this file says what must be true before release.

**This repository is public.** Never write here: secret values, server addresses, user names, account IDs, admin
emails, or anything that says a protection is currently missing. Keep values in a password manager.

**Keep it current:** a change that adds a secret, external account, open port or public route adds its line here in
the same PR.

## 0. Rules

- Every production secret is new. Nothing used in development is reused.
- A secret that was ever pasted into a chat, ticket, email, screenshot or log is deleted and replaced.
- Changing a secret is not done until the old one is revoked and the app is restarted and checked.
- Store each value in the password manager with the date it was made.

## 1. Application secrets (server env files)

Names and examples: `.env.api.example`, `.env.prod.example`, `apps/api/src/core/config/env/env.schema.ts`.

- [ ] `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ADMIN_SECRET`: new, random, all different (signs everyone out)
- [ ] `AUTH_CSRF_SECRET`: new, and set
- [ ] `METRICS_TOKEN`: set
- [ ] `POSTGRES_PASSWORD`: new. On an existing database also `ALTER ROLE`; editing the env file alone changes nothing. Update the backup `DATABASE_URL`
- [ ] `NODE_ENV=production` (anything else exposes OTP codes and API docs, and accepts any origin)
- [ ] `ALLOWED_ORIGINS`: production origins only
- [ ] Auth cookies: `Secure`, `SameSite` and domain checked
- [ ] `SESSION_SECRET` in `.env.api.example`: confirm it is used, else remove it
- [ ] Env files are mode `600`; a copy of all values is in the password manager

## 2. Google sign-in (ADR-011)

- [ ] Production OAuth clients are separate from development ones (own Google Cloud project is cleanest)
- [ ] Web client: production origin only, no `localhost`
- [ ] Android client with the release key SHA-1, plus one with the Play App Signing SHA-1 (Play re-signs the app)
- [ ] No client secret is used: delete every client secret on every client
- [ ] Consent screen: app name, support email, privacy policy link; **Publish app** (in Testing only test users can sign in)
- [ ] `GOOGLE_OAUTH_CLIENT_IDS` (API), repository variable `GOOGLE_WEB_CLIENT_ID` (web image) and EAS `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` hold the same production web client ID; images and APK rebuilt
- [ ] Owner decision made on ADR-011 "Known limits" (especially: members and invitations kept after an account is taken over)

## 3. Server (VPS)

- [ ] SSH by key only; root and password login off; unused keys and users removed
- [ ] Firewall: only SSH, 80, 443. No database, Redis or app ports. Set at the provider too (Docker bypasses `ufw`)
- [ ] 80/443 accept only Cloudflare ranges
- [ ] Container registry token: new, read-only, with an expiry date
- [ ] OS updated and rebooted; automatic security updates and fail2ban on
- [ ] Temporary database dumps deleted from the server and laptops

## 4. Proxy and admin

- [ ] Admin panel behind an access control (IP allowlist or Cloudflare Access)
- [ ] Admin API routes (`/api/v1/admin/*`) not reachable from the public API host
- [ ] Caddy trusts Cloudflare as proxy, so the API sees the real client IP; check rate limits and lockout with it
- [ ] Cloudflare: TLS **Full (strict)**, records proxied

## 5. Backups and storage

- [ ] Backup key pair made; private key kept off the server
- [ ] Real `AGE_PUBLIC_KEY` and `R2_BACKUP_*` values; token limited to the backup bucket
- [ ] A backup has run and a **restore has been tested**
- [ ] Backup health alert set up
- [ ] Uploads: `STORAGE_PROVIDER=r2`, private bucket, its own token

## 6. Data and accounts

- [ ] Start production from a fresh database, or delete all demo, test and E2E users and farms
- [ ] Never set staging or `SEED_*` variables on production
- [ ] `SUPERADMIN_EMAIL` and a strong `SUPERADMIN_PASSWORD` set. Confirm the seed code gives neither a default and never resets an existing password
- [ ] Every platform admin reviewed; two-factor enrolled by its real owner

## 7. External services

Skip what the release does not use.

- [ ] Resend: new API key; SPF, DKIM and DMARC on the sender domain
- [ ] bKash: `PAYMENT_PROVIDER=none` until live credentials; then live URL, HTTPS callback, callback flow security-reviewed
- [ ] Telegram: separate production bot, new token and webhook secret
- [ ] Ticket alerts: `TELEGRAM_ADMIN_CHAT_ID` is a private team-only group; `ADMIN_APP_URL` is the HTTPS admin panel
- [ ] SMS provider: keys added here when it is built
- [ ] Sentry: DSN set; check that no personal data or secrets are sent
- [ ] Firebase service account: new key, mounted read-only, old keys deleted (owner only, decision D8)
- [ ] `GOOGLE_SERVICES_JSON`: API key restricted to the package name and signing SHA

## 8. Mobile

- [ ] A `production` profile in `eas.json` with the production API URL and Google client ID
- [ ] Android keystore backed up offline; Play App Signing on
- [ ] iOS, when built: bundle ID, iOS OAuth client, APNs key, Sign in with Apple (App Store guideline 4.8)

## 9. GitHub and owner accounts

- [ ] Branch protection on `main` and `develop`; secret scanning and push protection on
- [ ] Container package visibility checked; unused repository secrets deleted
- [ ] `.gitignore` covers `*.jks`, `*.keystore`, `*.p8`, `*.key`, `credentials.json`, `client_secret*.json`
- [ ] Third-party actions pinned by commit SHA
- [ ] Two-factor and saved recovery codes: GitHub, Google, Cloudflare, VPS host, domain registrar, Expo, Play Console, Resend, payment provider

## 10. Final checks

- [ ] Secret scan of the full git history (for example `gitleaks`)
- [ ] Dependency audit (`pnpm audit`)
- [ ] Security review of sign-in, uploads, payments, logging, and mobile token storage
- [ ] From outside: only 80/443 open, API docs off, admin blocked, a wrong origin refused
- [ ] One full run of sign-up, sign-in, password reset and Google sign-in on production

## After release

Rotate a secret immediately when it may have been seen or a person with access leaves. Review this list before each
major release.
