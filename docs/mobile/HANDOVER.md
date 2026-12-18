# Mobile handover (2026-11-16)

Written for agents taking over the mobile work from the Claude Code sessions that built WP4 to WP9. Read `AGENTS.md` (repo root) first; it holds the rules, commands and the run-it-locally steps. This file says **what exists, what is open, and one brief per task**.

State: `main` at `b1bc14b2` (WP9 merged). All numbers below were true then.

## 1. What is built

| WP | What | Where |
|---|---|---|
| WP4 | typed API client, envelope, single-flight refresh, `X-Client: mobile`, `headers` option | `packages/api-client` |
| WP5a-b | backend: refresh token in the body for native clients (no CSRF); login by email or username | `apps/api` auth |
| WP5c-d | auth provider, SecureStore token store, login and farm picker screens, auth gate | `apps/mobile/src/auth`, `src/screens`, `app/login.tsx`, `app/farm.tsx` |
| WP6 | tab shell (Home, Cattle, Milk, Tasks, More), header (farm name, language toggle), `can()` + `PermissionGate`, permissions from `/auth/me` cached offline | `src/navigation`, `src/permissions`, `app/(tabs)` |
| WP7 | ADR-006 offline sync design | `docs/decisions/ADR-006-offline-sync.md` |
| WP8a | backend: per-route `Idempotency-Key` (`IdempotencyService`), milk-log `baseUpdatedAt` version check with `conflicts[]`, tolerant repeat answers for task complete and milk submit | `apps/api/src/common/idempotency`, `modules/milk`, `modules/task`, `modules/health` |
| WP8b | SQLite outbox, sync loop, pull cache, header `SyncStatusPill` + sheet, sign-out guard | `apps/mobile/src/offline` |
| WP9 | read-only cattle list (local search) and cattle detail, offline fallback | `apps/mobile/src/cattle` |
| WP10 | offline milk log entry, queued save & submit, conflict resolution ("Use mine"), day grid pull cache | `apps/mobile/src/milk`, `apps/mobile/app/(tabs)/milk.tsx`, `apps/mobile/src/offline`, `apps/api/src/modules/milk` |
| T7 | Flaticon tab icons, bottom shell polish, sync banner cleanup, date range picker | `apps/mobile/src/navigation`, `src/assets/icons`, `src/components/picker`, `src/more` |
| AUTH1 | In-app registration, native forgot password screen, inline password visibility toggle, clear lockout messaging | `apps/mobile/app/forgot-password.tsx`, `app/register.tsx`, `src/screens/ForgotPasswordScreen.tsx`, `src/screens/RegisterScreen.tsx` |
| T-20261206-galib-02 | Events history: tapping an event opens the per-event detail sheet (type-specific payload/detail fields, animal context row, View-animal action, CUSTOM type names resolved) | `apps/mobile/src/events`, `apps/mobile/src/cattle/workspace` |
| T-20261206-galib-05 | Inventory tab (read-only): 6th bottom tab, 5 category lists (Medicine, Semen tanks+batches, Milk tanks, Feed, Equipment) with server search, icon-only filter sheets, detail sheets, stock/expiry StatusBadges, cursor load-more, offline-stale notes; write flows + photos deferred | `apps/mobile/src/inventory`, `src/navigation/nav-config.ts`, `app/(tabs)/inventory.tsx` |
| T-20261206-galib-06 | Inventory UI polish: web-parity Milk (stats container + hero can-fill SVG + Primary ribbon) and Semen (real sections, batch key/value cards + stat tiles), fit-to-width switcher, "Lots: {n}" plural fix, card anatomy upgrade across categories | `apps/mobile/src/inventory` |
| T-20261207-galib-04..07 | Inventory write series complete: medicine add/edit/adjust-stock, feed + equipment add/edit, semen tank + batch add/edit, milk tank add/edit/adjust-volume/set-primary. All online-only, gated by `inventory.create`/`inventory.update`, with the pinned validation summary contract; detail-sheet actions everywhere | `apps/mobile/src/inventory`, `apps/mobile/src/i18n/messages.ts` |
| T-20261216-claude-02 | Semen tab redesign: one card per tank with a see-through tank drawing (one tube per canister, filled by straws), canister/goblet/straw count tiles, and an inline tank > canister > goblet > batch tree (tap a batch for its sheet). Batches no longer repeat in a flat list: only tank-less batches get a "Not in a tank" group. Replaces the storage-map sheet; tree is a view over loaded batches (placement is free text, `semen-storage.ts`) | `apps/mobile/src/inventory/SemenTankTree.tsx`, `semen-tree-model.ts`, `SemenPlacementChip.tsx` |
| T3 (WP11) | Feeding screen (online-only): More, Feeding; program chips, per-animal cards (planned kg, fit badge, refusal stepper), "Confirm as planned (n)" posting scoped `entries`, server cost shown, skips animals already fed today, offline/permission disabled with a reason. Merged PR 128; confirm, shortfall, double tap, offline, Bangla and dark verified on the emulator (200% font, TalkBack, worker role not) | `apps/mobile/src/feed`, `apps/mobile/app/feed`, `src/more/MoreScreen.tsx` |
| T-20261216-galib-04 | Feeding screen redesign (supersedes the plan-first T3 screen above; online-only): one list of animals with stats, All / Not fed / Fed filter and search; each animal has her own feed lines. A feed plan only pre-fills them (tag Plan); any line can be edited or removed, and any feed item or plan can be added (tag Extra), so an animal is fed with a plan, without one, or both. Date button opens the calendar sheet (no prev/next), white page, per-animal summary with Edit / Add feed / Remove, one bar "Save daily feeding" posting `entries` (`planLineId` only on plan lines). Merged PR 131; run on the Pixel 8 emulator (Bangla, date picker, expand, summary). Not verified: a real narrow phone (OnePlus 9RT), 200% font, TalkBack, dark theme, add-feed sheet and Remove by hand. Prepared (recipe) plan lines cannot be added from the phone | `apps/mobile/src/feed`, `apps/mobile/app/feed` |
| T-20261216-galib-05 | Web feeding grid, same rule (PR 130): plans merge into a row instead of replacing it, lines tagged Plan / Extra, duplicate "Apply program" flow and requirement column removed, bulk quick-fill adds or updates a feed per ticked animal | `apps/web/features/feeding` |
| T-20261216-galib-07 | Feeding screen polish: the date is the same text field + calendar action as Date of Birth in Add Animal; each animal is one fixed-height card (initial avatar, name, tag, plan name or "No plan", total kg); tapping it opens a per-animal sheet: lines tagged From feed plan / Added, plain kg `TextField` (no stepper), Remove, Add feed = web-style picker (search, All / Feed plans / Feed items, checkbox rows with stock, plan rows apply the plan, Clear, Done), Remove plan (choose: remove the plan and its feed, then pick again; or keep the feed and unlink; shared plan untouched), Remove all feed, Select all / Clear selection on the list (skips animals already fed), leftover kg. Jest + node tests green. Not verified: device, 200% font, TalkBack, dark theme. The grid API has no animal photo, so the avatar is the initial | `apps/mobile/src/feed` |
| T-20261217-galib-01 | Feeding: KPI row scrolls away; search + date, filter chips and Select all are one sticky header with the Animal-list fog. Fed status by nutrient need, not fed once: unfed / partial (more than 5% of daily DM, CP or ME still missing, badge "Needs 0.5 kg more protein (CP)") / met, from the server `requirement` and `remaining_requirement`; KPI, chips and badge use it. Jest + node tests green. Not verified: emulator (sticky pinning, fog, dark theme, Bangla), 200% font, TalkBack | `apps/mobile/src/feed` |
| T-20261218-claude-03 | Feeding card: five vital nutrient meters (dry matter, protein, energy, fat, fibre) instead of the single "Needs 5 kg more dry matter" badge, each a thin bar with what is left (tick and "Met", or "No data" when no fed feed carries the figure). A small icon opens a sheet with the whole profile for the animal and day, grouped like the web table (dry matter, protein, energy, fibers, minerals): need, fed, left per nutrient, loaded from `GET /feed/grid/cattle/:id/history`. Backend: `GET /feed/grid` adds `fat_kg`, `ndf_kg` to `requirement`, `remaining_requirement`, `confirmed_supply` (+ `fat_measured`, `ndf_measured`); OpenAPI and api-client regenerated; e2e extended. "Need met / Needs feed" still follows DM, CP and ME only. Pure model: `nutrientProgress`, `detailGroups` (`feed-model.ts`); views `NutrientViews.tsx`; keys `feed.meter*`, `feed.group.*`, `feed.detail.*`. Jest, node, api jest + feed e2e green. Not verified: Bangla look, dark theme, TalkBack | `apps/mobile/src/feed`, `apps/api/src/modules/feed` |
| T-20261218-claude-04 | Feeding card height fix: the five vitals are now ONE compact stacked-bar chart (a row per nutrient: name, fed/left two-segment bar, what is left or tick + Met or No data; legend Fed/Left; the whole block opens the sheet, 48dp+). Nutrition sheet redesigned: summary card ("n of m targets met" + segmented bar), one card per group with a tinted header ("n of m met"), rows with a status pill (tick + Met / warning + left / No data / No daily target), stacked bar and "fed of need". Mobile only; keys `feed.legend*`, `feed.sheetSummary`, `feed.groupMet`. Jest, node, emulator green. Not verified: Bangla look, dark theme, TalkBack, 200% font on device | `apps/mobile/src/feed` |
| T-20261216-claude-03, -04, -07 | Bottom bar and More: bar is Home, Animal, Milk, Events + More (PR 133); More then became an inline expansion of the bar with the same item size, no sheet, and duplicate Settings rows dropped (PR 136); the page behind the open expansion is hidden from screen readers (PR 139). Deep links keep working through hidden triggers. TalkBack gestures not run by hand (adb taps bypass TalkBack on the emulator) | `apps/mobile/src/navigation/MoreExpansion.tsx`, `TabsShell.tsx`, `TabButton.tsx` |
| T-20261216-claude-06, -08 | Bottom bar and More labels at 200% font scale. PR 138 shrank labels to one line (`adjustsFontSizeToFit`, min 0.6). PR 140 replaced that above `shouldStack(fontScale)` (> 1.3): labels wrap by whole word at full size, the bar grows taller, the More panel uses two columns; a last-resort guard (`label-wrap.ts`, `splitsWord`) falls back to the shrink if a word still splits. At 1x nothing changes. Emulator: English and Bangla light, English dark at 2.0. Not checked: TalkBack, a real word split (guard is unit-tested only), screens under 360dp, scales between 1.3 and 2.0 | `apps/mobile/src/navigation/TabButton.tsx`, `label-wrap.ts` |
| T-20261216-claude-04 (inventory heading, PR 134) and T-20261216-claude-05 (PR 137) | Inventory at 200% font scale: the section heading row wraps so the Add tank button drops to its own line instead of splitting the Bangla title mid-word; the Medicine / Semen / Milk / Feed / Other switcher wraps onto two rows (3 + 2) above `shouldStack`. Emulator, English and Bangla at 2.0; 1x unchanged. Not checked: TalkBack, dark theme for these two. Note: id `T-20261216-claude-04` was reused by the More-expansion claim, whose file replaced the heading claim's text; PR 134 holds the record | `apps/mobile/src/inventory/InventoryVisuals.tsx`, `InventoryScreen.tsx` |

How the offline layer works, in one paragraph: a screen calls `useSync().enqueue({ endpoint, method, path, body, dependsOn? })`; the row is stored in SQLite and sent in order, one at a time, with the row's UUID as `Idempotency-Key`; network and 5xx errors retry with backoff, 4xx fail only that row (kept and shown), a milk save the server partly refused becomes a `conflict` row. After the queue drains the engine pulls sheds, milk tanks, cattle and tasks (+-30 days) into `cache_rows`; screens read them with `useSync().readCache(entity, { search, limit })`. `useSync().snapshot` has the pill numbers and `lastSyncedAt`. Full detail: ADR-006 "Implementation notes".

Not built: any screen that queues a real write, the milk log, tasks and notifications screens, push, the sickness report, tab icons, EAS builds, Sentry, iOS.

## 2. Owner decisions that block work

Open and **not yours to decide** (report if blocked): D2 session length, D3 platforms and app identity (bundle id, EAS project, stores), D4 EAS cost, D5 Sentry, D8 Firebase project and key, D9 carried-over design items (icons, haptics, number pad, toast, undo), D10 shared zod schemas timing. Decided: D1 (email or username login, no phone yet), D6 (queued writes: milk log, sickness report, task complete; everything else online-only), D7 (per-route `Idempotency-Key`).

## 3. Tasks and who can run in parallel

Task state (who holds what, branch, the `paths` each task may edit, dependencies, owner decisions blocking it) lives in one file per task: `docs/work/claims/T1.md` .. `T7.md`. Run `node scripts/work.mjs list`; claim and lifecycle rules are in `AGENTS.md` "Claim protocol" and `docs/work/README.md`. Do not copy that state back into this file. Update the "What is built" table in section 1 when a WP merges.

| # | Task | Claim file |
|---|---|---|
| T1 | WP10 offline milk log (needs its backend step first) | `docs/work/claims/T1.md` |
| T2 | WP12 tasks, notifications, push (blocked by D4, D8 for the push half) | `docs/work/claims/T2.md` |
| T3 | WP11 feed grid confirm (online-only) | `docs/work/claims/T3.md` |
| T4 | Sickness report (queued write), after T1 | `docs/work/claims/T4.md` |
| T5 | Path-filtered mobile CI | `docs/work/claims/T5.md` |
| T6 | Register `HealthGridCellDto` | `docs/work/claims/T6.md` |
| T7 | Tab icons (blocked by D9) | `docs/work/claims/T7.md` |

Safe in parallel: T1 + T2 (both append to `src/i18n/messages.ts` and `pull.ts`: those are `shared` in the claims, append-only, rebase carefully), T3, T5, T6. Run T4 after T1 merges.

## 4. Briefs

Each brief: do the task, one PR, report per `AGENTS.md`. "Done" always includes tsc, eslint, node tests and jest green, and an emulator run with screenshots you actually looked at.

### T1: WP10 offline milk log (the first real queued write)
**Goal.** A worker logs milk per cow per session without a connection; it syncs on reconnect, once, with conflicts handled.

**Step 1: backend first (small PR or the first commit of your PR, in `apps/api`).** `GET /api/v1/milk/log?date=&session=&shedId=` returns rows whose `log` (`MilkLogEntrySessionsDto`) has `morningL, noonL, eveningL, nightL, totalL, submittedSessions, tank, tankId, tankLocked, anomalyFlag, dispositions` but **no per-session `updatedAt`**. The phone needs it as `baseUpdatedAt` (ADR-006 section 6). Add an `updatedAt` (ISO) per session cell, keep the existing fields, regenerate OpenAPI (`pnpm gen:openapi`) and the client (`pnpm gen` in `packages/api-client`), add an e2e assertion in `apps/api/test/idempotency.e2e-spec.ts` or `milk-log.e2e-spec.ts`. The web app must keep working (additive only).

**Step 2: app.**
- Milk tab (`app/(tabs)/milk.tsx`, now a "coming soon" placeholder), gated by `milk.read`; logging needs `milk.log`.
- Session chips from the farm's configured sessions (`GET /milk/log` returns `sessionConfig`) defaulting by the clock; a shed filter (`/sheds` is cached as `sheds`); cow cards with the ghost values `prevDayYieldL` and `avgYield7d`; `StepperField` for litres (0 to 100); anomaly icon (server flags it; show it); a 5 s undo.
- Cows come from the cattle cache (reuse the WP9 list/search pieces in `src/cattle/`); cows with `withholding: true` are blocked (the server routes them to the withholding tank and a withheld cow can never go to a sellable tank).
- Save = `enqueue({ endpoint: 'milk.saveLog', method: 'POST', path: '/milk/log', body: { date, session, entries: [{ cattleId, yieldL, anomalyNote?, tankId?, baseUpdatedAt }] } })`. `baseUpdatedAt` is the `updatedAt` you last saw for that cow, or `null` when you saw no row. Omitting it means plain overwrite: do not omit it.
- Submit = `enqueue({ endpoint: 'milk.submit', ..., body: { date, session }, dependsOn: <the save's localId> })`. Editing an entry that is already **submitted** is online-only (ADR-006 section 2): disable it offline with a reason.
- Add the milk-log day grid to the pull (`src/offline/pull.ts`: a new `CacheEntity` and `PullSpec`, plus a unit test like `test/cattle-cache.test.ts`) so the screen opens offline; show "last updated".
- Each row shows saved / waiting / failed / needs review (icon + text + colour). The existing sheet (`SyncSheet`) already lists rows and has "Keep the saved version". **Build "Use mine"**: a new outbox row with a **new key**, `baseUpdatedAt` = the server `updatedAt` from the conflict, and an Activity Log line server-side (ADR-006 section 6: confirm whether `ActivityLogService.record` is already called on overwrite; if not, add it in `MilkService.saveLog` for the conflict-resolved path and say so in the PR).
- Double-tap and replay must produce one entry (the key guarantees it; test it).
- Remove or keep the dev-only "Queue a test milk entry" button on More: keep it only under `__DEV__`.

**Acceptance (from the plan).** Works in airplane mode and syncs on reconnect; each row saved/waiting/failed; double-tap and replay make one entry; withholding cows blocked; no secrets in logs; both languages, both themes. Emulator run: log offline (stop the API), kill the app, restart, reconnect, confirm one row server-side and a single `IdempotencyKey` row; force a conflict by saving the same cow/day from a second login (`manager@demo.rakhal.test`) and resolve it both ways.

**Do not.** Queue anything not listed in ADR-006 section 2; compute nutrients or tank balances on the device; change the outbox schema without a migration and a test in `test/offline-core.test.ts` style.

### T2: WP12 tasks, notifications, push
**Blocked until the owner answers D4 (EAS cost) and D8 (Firebase owner and key).** You can start the non-push half (tasks list and complete) without them; stop before the EAS dev client.
- Tasks tab (`app/(tabs)/tasks.tsx`): list from the tasks cache (`entity 'tasks'`, +-30 days) with open / overdue / done states; complete = `enqueue({ endpoint: 'task.complete', method: 'POST', path: '/tasks/{id}/complete', body: { notes? } })` (`task.complete` permission). The server answers a repeat with `alreadyCompleted: true` and `completedByName`; the outbox already treats that as done: show "Already done by <name>". Photos on completion stay online-only (ADR-006 section 2).
- Notifications: `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all` (online; cache reading is optional). Device registration: `POST /notifications/devices` with `RegisterDeviceDto { token (10-4096 chars), platform: 'android', provider: 'fcm' }` after login, `DELETE /notifications/devices` on logout.
- Push needs the first **EAS dev client** (Expo Go cannot receive FCM push on recent SDKs). The Firebase key comes from EAS secrets, never from the repo. Test push must open the right screen.
- Acceptance: token registered after login and removed on logout; test push opens the right screen; task complete works offline and syncs once.

### T3: WP11 feed grid confirm (online-only)
`GET /feed/grid`, `POST /feed/grid/draft`, `POST /feed/grid/confirm` (`FeedGridConfirmCowDto { offered_kg, refusal_kg, cost_tk }`). One-tap "as planned", refusal in kg. **Online-only** (it deducts stock and cost); disable offline with a reason. Show server cost totals; nutrient values are displayed, never computed on the device; a failed confirm keeps the draft; no horizontal-scroll table. Read the real payloads first (`FeedGridResponseDto`, `FeedGridDraftResponseDto`).

### T4: sickness report (queued write)
`POST /health/cases` (`CreateHealthCaseDto`: required `cattleId`, `careType`, `priority`; optional `condition`, `note`, `symptoms`, `temperature`, ...). Permission `healthcare.report-sickness`. Enqueue with `endpoint: 'health.createCase'`; the key is the only dedupe, so two devices reporting the same cow offline can create two cases (accepted in ADR-006: say so in the UI help text, do not try to merge). Entry point: an action on the cattle detail (`src/cattle/CattleDetailScreen.tsx`), gated by the permission.

### T5: path-filtered mobile CI
Add `.github/workflows/mobile.yml` that runs `pnpm exec tsc --noEmit`, `eslint .`, `pnpm run test:node` and jest in `apps/mobile` (and `packages/api-client` tests) only when `apps/mobile/**`, `packages/api-client/**`, `packages/domain/**` or the lockfile change. Today mobile is checked by `ci.yml` `verify` (turbo lint, typecheck, test and build for every package except web and api, on every PR). `web.yml` and `visual.yml` trigger on `packages/**`, so a change in `packages/api-client` (mobile-only) also runs the web build and the visual job: narrow those filters to the packages web actually uses. Keep job names stable (branch protection may require them). Prove it with a mobile-only and a web-only test PR, and say what you saw.

### T6: register `HealthGridCellDto`
`packages/api-client/scripts/generate.mjs` patches an unresolved `$ref` to `HealthGridCellDto` to `unknown` (known allowlist). Register the model in the API with `@ApiExtraModels(HealthGridCellDto)` where the health grid DTO is declared, regenerate OpenAPI, remove the allowlist entry, regenerate the client, confirm `pnpm gen:openapi:check` and `pnpm gen` are clean.

### T7: tab icons
Needs the owner to pick an icon library (owner decision D9) before you start. Then add icons to `TabButton`, keep the text label visible always, keep the 56dp height, check both themes and bn labels.

## 5. Before you open the PR
`AGENTS.md` "Pull request checklist". Then post, in the PR: checks run with results, emulator steps done with screenshots reviewed, **what you did not test**, and any owner decision you hit. Then stop and wait for review. Questions for the owner go in the PR description, not in a guess.
