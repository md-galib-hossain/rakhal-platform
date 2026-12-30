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
An existing account is linked only when Google is authoritative for the address: it ends in `@gmail.com` or
`@googlemail.com`, or the token carries `hd` (Workspace). Otherwise, and when the account is already linked
to a different Google account, the answer is 409 "sign in with your password, or use Forgot password".
Creating a new account is allowed for any verified Google email.

- **Verified account:** link; password and sessions stay.
- **Unverified account:** link, and in the same transaction remove the password, revoke all sessions and
  refresh tokens, delete push device tokens, mark the email verified.

Why: anyone can register someone else's address. Without this, that person keeps a password into the
account after the real owner signs in with Google (pre-hijacking). For the same reason a password login and
a password change write only if the hash they verified is still stored.

A password reset removes every Google link: it proves control of the mailbox, and is the way out if the
wrong person is linked.

Trade-offs: a real user who never clicked the verification link loses their password on their first Google
sign-in (they can keep using Google, or set a new password with "Forgot password"). A user on a domain
Google does not host cannot add Google to an existing password account.

Email matching ignores case everywhere (register, login, forgot password, Google), because register stores
the address as typed. Password login uses another spelling only when exactly one exists.

## Known limits
- **Pre-hijack verified by the victim:** someone registers another person's address, and that person clicks
  the verification mail. The account is now verified, so linking keeps the first holder's password.
- **A taken-over account keeps its farms, members and pending invitations.** Whoever pre-created it, and
  anyone they invited, stays a member and can read whatever the real owner later enters in that farm. This
  is a data disclosure; whether to remove members and cancel invitations on takeover is an **open owner
  decision**.
- No nonce: a stolen ID token works until it expires (about an hour).
- No email or in-app notice when Google is linked, and no way to unlink it or to see which sign-in methods
  an account has (a password reset unlinks).

## Setup (owner)
In Google Cloud Console create an OAuth client of type "Web application". Authorized JavaScript origins:
the farm app origin (and `http://localhost:3005` plus `http://localhost` for local work). Put the client ID
in the API's `GOOGLE_OAUTH_CLIENT_IDS`, in the web's `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (for the images: the
repository variable `GOOGLE_WEB_CLIENT_ID`, then rebuild).
