@AGENTS.md

# Rakhal Web — Claude Code memory (auto-loaded)

Next.js 16 (App Router) + React 19 + Tailwind v4 web app for **Rakhal** (dairy-farm SaaS, Bangla-first,
currency ৳). Consumes the NestJS backend in `apps/api` via `/api/v1` (customer surface only).
**Scale level: MS. Do not redesign — follow the established plan.**

## ⚠️ Parallel agents — claim FIRST (root AGENTS.md protocol)
Task state lives in `docs/work/claims/<id>.md`, not in this directory. Before editing anything:
`node scripts/work.mjs list` → take an `open` claim → branch from `origin/develop` → commit the claim
file first. Stay inside your claim's `paths`. Never edit files covered by another `active`/`review`
claim; if you need one, extend your claim's `paths` in the same PR.

Historical task boards from the old `rakhal-consumer-frontend` repo (IN_FLIGHT, PROJECT_PROGRESS,
CURRENT_STATE) are archived in [`docs/archive/`](../../docs/archive/README.md) — read-only history,
do not claim tickets there.

## Read first
1. Root [`AGENTS.md`](../../AGENTS.md) — ground rules, commands, claim protocol.
2. `docs/ARCHITECTURE.md` — stack, folder rules, API/auth contract, perf budgets, **Definition of Done**
3. `docs/DESIGN_SYSTEM.md` — tokens, component inventory, **Figma access protocol**

Engineering law (outranks preferences): `D:\Projects\Templates\02-FRONTEND-WEB-ENGINEERING-FRAMEWORK.md`
+ `04-UNIVERSAL-ENGINEERING-RULES.md`. Backend spec: OpenAPI `apps/api/openapi/customer-api.json`
(the running API is authoritative) > `D:\Projects\Rakhal\docs\Rakhal_API.md` > `Rakhal_PRD_v3_Complete.md`.

## Hard rules (violations = review-blockers)
- **Never guess API shapes** — check `apps/api/openapi/customer-api.json` and the real response from
  the running API; unclear → stop and report it in the PR.
- All fetches through `lib/api/client.ts` via the feature's `api.ts`; **cursor** pagination (not page numbers);
  no `farmId` in bodies; tokens never in localStorage.
- Server Components by default; `'use client'` only at interactive leaves with a justification comment.
- Semantic tokens only (no raw hex); components from `components/ui|shared` — search before creating.
- Every data view: loading + error + empty + success states.
- Every string in `i18n/messages/{bn,en}.json` — `bn` is the default locale.
- Permissions via `<Can I="resource.action">` — never role string comparisons.
- Forms: react-hook-form + zod in `schemas.ts`, server 422 details mapped to fields, pending states.
- **Lighthouse 100 mandate**: `next/image`, `next/font`, dynamic-import heavy components, route JS ≤170KB gz,
  a11y always (see `ARCHITECTURE.md` §7).
- Next 16 APIs differ from training data — read `node_modules/next/dist/docs/` when unsure (per AGENTS.md).

## Done = all green
`pnpm lint` + `pnpm typecheck` + `pnpm build` + `pnpm test` (+ Playwright for auth/money/critical flows) +
both locales render, then follow the AGENTS.md claim lifecycle: PR open → `status <id> review`;
last commit before merge → `status <id> done`, update the plan row and `docs/mobile/HANDOVER.md` if
applicable, add `docs/work/LESSONS.md` traps. Full DoD: `docs/ARCHITECTURE.md` §8.
