# Rakhal Backend — Claude Code memory (auto-loaded)

NestJS + Prisma + PostgreSQL dairy-farm SaaS backend. **Do not redesign — follow existing patterns.**

## Read first
- **Root [`AGENTS.md`](../../AGENTS.md) — the claim protocol is mandatory.** Run
  `node scripts/work.mjs list`, take an `open` claim, branch from `origin/develop` in a worktree, commit
  the claim file first. Stay inside your claim's `paths`. Hot shared files (`prisma/seed.ts`,
  `src/app.module.ts`) belong to whoever holds the claim that lists them.
- `docs/TEMPLATE_OVERVIEW.md` — the bible: layering + conventions (§2), guard chain (§6), gaps (§13), reusable building blocks (§16).
- API spec: `openapi/customer-api.json` (`pnpm gen:openapi` after route changes; `pnpm gen:openapi:check` in CI). Product specs live outside the repo (`D:\Projects\Rakhal\docs\`).

Historical status docs (`IN_FLIGHT.md`, `PROJECT_PROGRESS.md`, the auth stage tracker) are archived in
[`docs/archive/`](../../docs/archive/README.md) — read-only history.

## Reference module
Copy `src/modules/inventory/` for any new module.

## Hard rules
- Layering: `domain → application → infrastructure → presentation`.
- Farm-scoped routes: `@UseGuards(JwtAuthGuard, SessionGuard, FarmContextGuard, PermissionGuard)` + `@CurrentFarmId()`/`@CurrentUserId()` + `@RequirePermission('resource.action')`. **No `farmId` in the body.**
- Lists: cursor pagination (`CursorPaginationQueryDto`, `getCursorArgs`, `toCursorPage`, orderBy ends with `id`).
- DTOs: class-validator; every prop needs a validator decorator (whitelist strips undecorated). Reuse `src/common/dto` helpers.
- Services hold business logic + farm scoping; soft-delete; throw exceptions (global filter envelops). Map Prisma `P2002` → Conflict.
- AQR/Activity: `AqrService.applyEvent(...)` / `ActivityLogService.record(...)`. Module tasks: `TaskService.createInternal(...)`.
- Cost & scale: No Kafka or heavy architecture; ask target scale (QPS, writes/sec) before introducing costly optimizations; keep schedulers/jobs from preventing DB idle suspension (e.g. Neon 24/7 wakeups).
- Mobile offline writes queue through `IdempotencyService` (`src/common/idempotency/`) — see ADR-006.

## Commands
- `pnpm prisma:generate`, `prisma migrate dev --name <x>`, `pnpm seed`.
- `pnpm build` / `pnpm lint` / `pnpm test` / `pnpm test:e2e`.
- Dev stack: `pnpm redis:up` + Docker `rakhal-postgres` (Docker Desktop must run). Demo: `owner@demo.rakhal.test` / `DemoPass123`.

## Definition of done
`nest build` (0) + `eslint` (0) + `jest` (green) + **`pnpm test:e2e` (green)** — add/extend an e2e spec
under `test/` for new routes (harness: `test/utils/e2e.ts` → `createTestApp()` + `loginAs()`; demo
owner/manager/worker + finance data come from `pnpm seed`). Needs the dev stack (Postgres + Redis) up.
Then record knowledge where it belongs (root `AGENTS.md`): plan row, `docs/mobile/HANDOVER.md`,
`docs/work/LESSONS.md`, an ADR note if a decision changed.
