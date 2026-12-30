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
  - apps/api/test/admin-analytics.e2e-spec.ts
  - apps/api/test/admin-communications.e2e-spec.ts
  - apps/api/test/admin-subscriptions.e2e-spec.ts
  - apps/api/test/admin-support-actions.e2e-spec.ts
  - apps/api/test/admin-user-session.e2e-spec.ts
  - apps/api/test/finance-v2-ledger-accounts.e2e-spec.ts
  - apps/api/test/legal-consent.e2e-spec.ts
  - apps/api/test/notification-schedules.e2e-spec.ts
  - apps/api/test/onboarding.e2e-spec.ts
  - apps/api/test/referral.e2e-spec.ts
  - apps/api/test/reports-api.e2e-spec.ts
  - apps/api/test/reports-pdf.e2e-spec.ts
  - apps/api/test/reproduction-semen-source.e2e-spec.ts
  - apps/api/test/service-provider.e2e-spec.ts
  - apps/api/test/support-feedback.e2e-spec.ts
  - apps/api/test/transactional-comms.e2e-spec.ts
  - apps/api/test/utils/e2e.ts
  - apps/api/test/utils/purge.ts
  - docs/work/LESSONS.md
  - docs/work/LESSONS-INDEX.md
---
Follow-up of E2E-FARMS. Specs under `apps/api/test/` create farms and users and leave them in the shared
local dev database. Done: farm count unchanged across a batched e2e run. Rows already in the database are
not deleted by this task (owner decides).
