# Rakhal Platform

Rakhal is a dairy-farm SaaS for Bangladesh (Bangla-first, currency BDT): a pnpm + turbo monorepo
with a NestJS backend, three frontends (customer web, admin, mobile) and shared TypeScript packages.

> Working in this repo (people or coding agents)? Read [`AGENTS.md`](AGENTS.md) first — claim
> protocol, ground rules, commands. Mobile state: [`docs/mobile/HANDOVER.md`](docs/mobile/HANDOVER.md).

## Layout

| Path | What | Stack |
|---|---|---|
| `apps/api` | customer + admin backend, prefix `/api/v1`, port from `.env` | NestJS, Prisma 7, PostgreSQL, Redis |
| `apps/web` | customer web app | Next 16, React 19, Tailwind v4 |
| `apps/admin` | internal admin panel (port 3010) | Next 16 |
| `apps/mobile` | native app (Android first) | Expo SDK 58, React Native 0.88, expo-router |
| `packages/api-client` | typed mobile API client, generated from the OpenAPI spec | TypeScript, source-exported |
| `packages/domain` | pure TS helpers (money, numbers, dates, digits, locale) | zero deps |
| `packages/ui` / `admin-api-client` / `config` | web UI primitives, admin client, shared tsconfig/eslint | |

Workspace packages export TypeScript source (no `dist` step) and are consumed through `transpilePackages`.

## Commands (repo root)

```bash
pnpm install
pnpm dev                          # runs the dev apps it finds (admin on :3010)
# api (cd apps/api) — needs Docker Desktop: rakhal-postgres + rakhal-redis (pnpm redis:up)
pnpm prisma:generate && pnpm build && pnpm exec jest
pnpm test:e2e                     # real Postgres + Redis + demo seed (pnpm seed)
pnpm gen:openapi && pnpm gen:openapi:check
# mobile (cd apps/mobile)
pnpm exec tsc --noEmit && pnpm exec eslint . && pnpm run test:node && pnpm exec jest --ci
```

Full commands and per-app conventions: [`AGENTS.md`](AGENTS.md), [`apps/api/CLAUDE.md`](apps/api/CLAUDE.md), [`apps/web/CLAUDE.md`](apps/web/CLAUDE.md).

## API contract

`apps/api/openapi/customer-api.json` is the customer API spec (`pnpm gen:openapi` regenerates it;
`pnpm gen:openapi:check` gates it in CI). Never guess response shapes — check the spec or the
running API. Backend conventions and the module template: [`apps/api/docs/TEMPLATE_OVERVIEW.md`](apps/api/docs/TEMPLATE_OVERVIEW.md).

## Docs map

| What | Where |
|---|---|
| Agent/team rules, claim protocol | [`AGENTS.md`](AGENTS.md), [`docs/work/README.md`](docs/work/README.md), claims in `docs/work/claims/` |
| Mobile plan (requirements, WPs, owner decisions D1..D10) | [`docs/mobile/M4-mobile-plan-2026-11-15.md`](docs/mobile/M4-mobile-plan-2026-11-15.md) |
| What is built / device testing | [`docs/mobile/HANDOVER.md`](docs/mobile/HANDOVER.md), [`docs/mobile/device-testing.md`](docs/mobile/device-testing.md) |
| Decisions (ADR-001..008) | [`docs/decisions/`](docs/decisions/) |
| Traps database (append-only) | [`docs/work/LESSONS.md`](docs/work/LESSONS.md) |
| Monorepo migration guides + status | [`docs/migration/README.md`](docs/migration/README.md) |
| Superseded/historical docs (old ticket boards, finished trackers) | [`docs/archive/`](docs/archive/README.md) |
| Deployment (single VPS, Docker) | [`docs/operations/deployment.md`](docs/operations/deployment.md), `docker-compose*.yml`, ADR-008 |

## Admin panel

`apps/admin` talks to the admin API in `apps/api` through a same-origin BFF (`app/api/auth/*`); the
browser never sees a token. Cookies (httpOnly, SameSite=Strict): `rk_admin_at` (access),
`rk_admin_rt` (rotating refresh), `rk_admin_setup` (10-minute 2FA-setup token). `proxy.ts` sends
signed-out visitors to `/login` and rotates the refresh token before the access token expires.
Page gating (`PermissionGate`) and nav filtering are UX only; the backend enforces every permission.
Config: `ADMIN_API_BASE_URL` (see `apps/admin/.env.example`).

## CI

`.github/workflows/`: API (install/migrate/build/unit tests + E2E advisory), Web (verify + route
parity against `docs/migration/baseline/web-routes-92e24e8.txt` + visual gate), `claims` (PR/claim
validation), Visual. CI runs typecheck/lint/unit tests only — device checks are manual and reported
honestly in the PR.
