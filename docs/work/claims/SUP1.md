---
id: SUP1
title: "API: Telegram alert to the Rakhal team when a support ticket is created"
status: active
agent: nexus
harness: claude-code
branch: feat/support-ticket-telegram-alert
started: 2027-01-01
updated: 2027-01-01
paths:
  - apps/api/src/modules/support/**
  - apps/api/src/core/config/env/env.schema.ts
  - apps/api/src/core/config/env/telegram.config.ts
  - apps/api/test/support-feedback.e2e-spec.ts
  - .env.api.example
  - .env.docker.example
  - docs/operations/release-security.md
shared: []
depends_on: []
blocked_by: []
resolved: []
---

# SUP1: new-ticket Telegram alert

Owner asked (2027-01-01): the team must hear about a new ticket. Send to one private Telegram admin group using the
existing bot. No message text or screenshot in the alert. Best-effort: never fails or delays the user's submit.
