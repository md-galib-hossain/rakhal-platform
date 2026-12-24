---
id: T4-FIX
title: Healthcare device findings (clipped status badge, date picker footer, empty animal list on large farms)
status: review
agent: claude
harness: claude-code
branch: fix/mobile-t4-device-findings
paths:
  - apps/mobile/src/components/picker/DatePickerSheet.tsx
  - apps/mobile/src/components/picker/DatePicker.test.tsx
  - apps/mobile/src/offline/pull.ts
  - apps/mobile/src/offline/sync-engine.ts
  - apps/mobile/test/pull-large-farm.test.ts
  - apps/mobile/src/health/SickBayCard.tsx
  - apps/mobile/src/health/CaseDetailSheet.tsx
  - apps/mobile/src/more/MoreScreen.tsx
started: 2026-12-24
updated: 2026-12-24
---

Follow-up to T4 (PR #224), from the emulator check of 2026-12-24. Owner asked: "Fix all three".

1. StatusBadge labels painted clipped on Android ("Awaiting" for "Awaiting treatment").
2. DatePickerSheet Cancel/Apply scroll out of view; footer must be pinned.
3. Farm with more than 10 000 animals: the cattle pull throws "Too many pages" (and page 101 is rate limited), so the offline animal list stays empty.
