---
id: RPTM2
title: Mobile monthly reports screen
status: done
agent: nexus
harness: claude-code
branch: feat/mobile-reports
depends_on: [RPTM1]
paths:
  - apps/mobile/src/reports/**
  - apps/mobile/app/(tabs)/**
  - apps/mobile/test/reports-*.test.ts
  - apps/mobile/package.json
  - apps/mobile/app.json
  - pnpm-lock.yaml
  - docs/mobile/device-testing.md
  - apps/mobile/src/navigation/nav-config.ts
  - apps/mobile/src/navigation/TabButton.tsx
  - apps/mobile/test/nav-more-menu.test.ts
  - apps/mobile/test/permissions-nav.test.ts
  - packages/api-client/src/http.ts
  - packages/api-client/test/http.test.ts
  - apps/mobile/src/auth/AuthProvider.tsx
  - docs/mobile/M4-mobile-plan-2026-11-15.md
shared:
  - apps/mobile/src/i18n/messages.ts
started: 2026-12-29
updated: 2026-12-29
---

Team task T-20261229-galib-06, stacked on `feat/reports-monthly` (API contract in `RPTM1.md`). Monthly reports on
mobile: month picker, report view, make/update, open or share the PDF. Online only.

Forma (2026-12-29): paths extended for the More entry (nav-config, its icon in TabButton, the two nav tests) and for
`ApiClient.download` (the PDF is binary and the access token is private to the client). `packages/api-client/**` is also
in RPTM1: mark RPTM1 `done` before this claim's PR, or the overlap check fails.
