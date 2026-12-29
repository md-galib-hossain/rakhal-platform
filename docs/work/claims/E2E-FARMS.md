---
id: E2E-FARMS
title: API e2e specs never write into a farm they did not create
status: active
agent: claude-e2e-farms
harness: claude-code
branch: fix/e2e-own-farms
started: 2026-12-29
updated: 2026-12-29
paths:
  - apps/api/test/rakhal-339-sale.e2e-spec.ts
  - apps/api/test/sell-inventory.e2e-spec.ts
  - apps/api/test/utils/e2e.ts
---
Owner request: `E2E-...` rows kept appearing in a real user farm in the shared local dev database.
Cause: two tenant-isolation tests picked "any farm that is not the demo farm" with an unordered
`farm.findFirst` and wrote a row into it. Fix: each makes its own throwaway farm and deletes it.
Rows already left behind are not deleted by this task (owner decides).
