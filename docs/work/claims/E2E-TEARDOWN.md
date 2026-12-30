---
id: E2E-TEARDOWN
title: API e2e specs delete every farm and user they create
status: review
agent: claude-e2e-teardown
harness: claude-code
branch: test/e2e-farm-teardown
started: 2026-12-30
updated: 2026-12-30
paths:
  - apps/api/test/**
  - docs/work/LESSONS.md
  - docs/work/LESSONS-INDEX.md
---
Follow-up of E2E-FARMS. Specs under `apps/api/test/` create farms and users and leave them in the shared
local dev database. Done: farm count unchanged across a batched e2e run. Rows already in the database are
not deleted by this task (owner decides).
