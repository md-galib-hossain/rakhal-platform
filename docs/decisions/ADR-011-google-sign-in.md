# ADR-011: Sign in with Google

Date: 2026-12-30. Status: accepted (WP6). Scope: API and web. The mobile app is a later task.

## Decision
- The client gets a Google **ID token**; `POST /api/v1/auth/google` verifies it with `google-auth-library`
  against the audiences in `GOOGLE_OAUTH_CLIENT_IDS`. No client secret, no redirect flow. Unset: the app
  boots and the route answers 404 "Google sign-in is not configured" (not 5xx, whose message is hidden in
  production).
- Same throttle, cookie, `X-Client: mobile` and response as `/auth/login`. The same accounts are refused
  (deleted, blocked, locked) with the same generic 401.
- `email_verified` is required. The account is found by Google's `sub`, else by email ignoring case
  (register stores it as typed), else created with no password and a verified email. No verification mail.
- Web uses the Google Identity Services script; `NEXT_PUBLIC_GOOGLE_CLIENT_ID` unset hides the button.

## Linking rule
- **Verified account:** link; password and sessions stay.
- **Unverified account:** link, and in the same transaction remove the password, revoke all sessions and
  refresh tokens, delete push device tokens, mark the email verified.

Why: anyone can register someone else's address. Without this, that person keeps a password into the
account after the real owner signs in with Google (pre-hijacking).

Trade-off: a real user who never clicked the verification link loses their password on their first Google
sign-in. They can keep using Google, or set a new password with "Forgot password".

## Known limits
- An unverified account that is taken over keeps whatever its first holder put in it (name, username,
  farms and members they invited).
- Google is authoritative for `@gmail.com` and Workspace addresses. For other domains `email_verified`
  means Google checked the address once; we accept that, as a password reset by email would.
- No nonce: a stolen ID token works until it expires (about an hour).
- No way yet to unlink Google, or to see which sign-in methods an account has.

## Setup (owner)
In Google Cloud Console create an OAuth client of type "Web application". Authorized JavaScript origins:
the farm app origin (and `http://localhost:3005` plus `http://localhost` for local work). Put the client ID
in the API's `GOOGLE_OAUTH_CLIENT_IDS`, in the web's `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (for the images: the
repository variable `GOOGLE_WEB_CLIENT_ID`, then rebuild).
