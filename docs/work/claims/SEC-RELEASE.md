---
id: SEC-RELEASE
title: Code and config items from the release security checklist
status: review
paths:
  - apps/api/prisma/seed.ts
  - .env.api.example
  - docker/Caddyfile
  - .gitignore
  - apps/web/app/api/backend/**
  - apps/web/lib/api/bridge-target*
started: 2026-12-31
updated: 2026-12-31
agent: claude-release-hardening
harness: claude-code
branch: fix/release-hardening
---

Pre-release hardening: seed admin bootstrap, proxy configuration, ignore rules.
The admin app reaches the admin API over the internal network only.

Notes (2026-12-31): done, PR to `develop`. Not checked on the server.
Open, not in this task: `billing.e2e-spec.ts` checkout total differs from the expected price with or without this change.
The web and admin apps do not pass the visitor IP to the API.
