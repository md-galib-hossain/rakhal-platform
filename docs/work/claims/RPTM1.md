---
id: RPTM1
title: Monthly-only farm reports (API + web rebuild)
status: done
agent: nexus
harness: claude-code
branch: feat/reports-monthly
paths:
  - apps/api/src/modules/reports/**
  - apps/api/test/reports-*.e2e-spec.ts
  - apps/api/openapi/**
  - apps/web/features/reports/**
  - apps/web/app/(app)/reports/**
  - apps/web/i18n/messages/**
  - apps/web/tests/**
  - apps/web/lib/query/keys.ts
  - docs/migration/baseline/web-routes-92e24e8.txt
  - packages/api-client/**
started: 2026-12-29
updated: 2026-12-29
---

Team task T-20261229-galib-06. Owner decisions (chat, 2026-12-29): rebuild `/reports` only (`/finance/reports`
unchanged); monthly reports only; any finished month can be opened (made on demand if missing); remove the custom
wizard and weekly report, and stop weekly background generation. Mobile screen is a follow-up claim.

## API contract

- Which report answers for a month (both routes, any origin): among the caller's visible MONTHLY reports, the newest
  non-FAILED one, else the newest FAILED one. For a caller with `finance.read`, a report without finance counts as
  absent. Without `finance.read`, only finance-free reports are visible.
- `GET /reports/months` (`reports.read`): `{ items: [{ month: "YYYY-MM", report: ReportSummary | null }] }`, newest
  first; finished farm-local months from the farm's creation month, at most 36.
- `POST /reports/monthly` `{ month: "YYYY-MM", refresh?: boolean }` (`reports.create` + feature `reports.generate`): get or create.
  That report exists and is not FAILED: 200 `{ created: false, report }`. Otherwise 201
  `{ created: true, report }` (type MONTHLY, origin ON_DEMAND, latest MONTHLY template, scope ALL_ELIGIBLE,
  finance only if the caller has `finance.read`). Unfinished, future, pre-farm or malformed month: 400 with
  `details.reason = REPORT_INVALID_PERIOD`. Same advisory lock and in-flight cap as `POST /reports`.
  `refresh: true` does not reuse a COMPLETED report: 201 with a new one, or 200 with the one already QUEUED or
  PROCESSING for that month and visibility. Older rows stay; the new one wins by the rule above.
- `GET /reports/:id`, `/download`, `/retry` are unchanged.
