---
id: RPTM3
title: Mobile reports, say when an update failed
status: review
agent: nexus
harness: claude-code
branch: fix/mobile-report-update-error
depends_on: [RPTM2]
paths:
  - apps/mobile/src/reports/**
  - docs/mobile/device-testing.md
shared:
  - apps/mobile/src/i18n/messages.ts
started: 2026-12-29
updated: 2026-12-29
---

Gap left after RPTM2: when "Update report" rebuilt a month and the rebuild failed, the screen went back to the
earlier report without saying anything. It now says so above the report.

Not run: emulator and TalkBack for the new alert text (the only virtual device was signed in to a personal account).
