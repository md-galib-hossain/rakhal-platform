---
id: RPTM2
title: Mobile monthly reports screen
status: active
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
shared:
  - apps/mobile/src/i18n/messages.ts
started: 2026-12-29
updated: 2026-12-29
---

Team task T-20261229-galib-06, stacked on `feat/reports-monthly` (API contract in `RPTM1.md`). Monthly reports on
mobile: month picker, report view, make/update, open or share the PDF. Online only.
