# Security notes
- Never commit credentials. `.gitignore` blocks `.env*` (except examples), `*.pem`, `*adminsdk*.json`, `conf/`.
- Admin auth, sessions and RBAC are enforced by rakhal-backend; UI gating is UX only.
- Before release, work through [release-security.md](release-security.md). Add a line there with any new secret, account, port or public route.
