# Feed Formulator: findings (2026-12-21, claim T-20261221-galib-01)

Source: web `/feed` (`apps/web/features/feed/**`) exercised in the browser on Demo Farm (owner account), plus a read of
`apps/api/src/modules/feed/**` and real responses from the running API (port 5005). Numbers below were checked against
those responses, not guessed.

What I did by hand in the browser: opened all four tabs; Concentrate Mixer create wizard (step 1 validation, item picker
search/class chips/stock badge, amounts, live totals, wide nutrient table, save); TMR wizard step 1 (single cow / group /
herd); Plans tab and the plan wizard step 1; Requirements tab in manual mode. What I only read in code (not clicked):
TMR step 2, edit, delete, bulk delete, finalize, Feed Today, apply plan, assigned-cattle dialog, requirement settings
sheet, requirement override. The test mixer I created (`ZZ-FORMULATOR-TEST mix`) is deleted at the end of the run.

## What the web page is

One page, four tabs:

| Tab | What it does | Main endpoints |
|---|---|---|
| Concentrate Mixer | recipe of inventory feed items (kg per day x duration). No target. "Finalize" produces a batch, deducts stock, promotes a zero-stock inventory item | `GET/POST /feed/concentrations`, `GET/PATCH/DELETE /feed/concentrations/:id`, `POST .../normalize`, `.../bulk-delete`, `GET .../inventory-check`, `POST .../finalize` |
| TMR (Total Mixed Ration) | recipe with a target (one cow, a group, whole herd) and live requirement; must contain at least one finalized concentrate; Finalize produces a stock lot; "Feed Today" logs a distribution | same, plus `GET /feed/requirements`, `POST /feed/distributions` |
| Feed plans | named daily ration per head (lines = feed item or prepared recipe, kg/day), fit vs requirement, apply to cows / group / herd, archive | `/feed/plans` (CRUD, `:id/fit`, `preview-fit`, `:id/apply`), `/feed/plan-assignments` |
| Requirements | what a cow/group/manual animal needs per day (16 outputs), farm tuning model (settings sheet) | `GET /feed/requirements`, `GET/PUT/DELETE /feed/requirement-settings`, `/feed/cattle/:id/requirement-override` |

Permissions: owner/manager `feed.*`; worker `feed.read` + `feed.distribution-log` only. So a worker sees all four tabs
read-only and cannot create, edit, delete, finalize or apply (create button is behind `<Can I="feed.create">`; the server
is the real gate).

## Maths (verified)

- Item contribution: `dm = as_fed x dm%`; CP, ME, NDF, fat, starch, ADF, Ca, P, TDN come off the **DM** (`dm x pct`);
  RDP/RUP come off **CP** (`cp x pct`); cost `= as_fed x price per kg`. Checked: Green maize fodder 10 kg (DM 22%, CP 9%,
  ME 9.5) gives DM 2.2, CP 0.198, ME 20.9; Crushed maize 5 kg (DM 88%, CP 9%, ME 13.5) gives DM 4.4, ME 59.4; cost 300+210.
  Saved totals returned by the API: dm 6.6, cp 0.6, me 80.3, cost 510. Matches web.
- Requirement (550 kg, 20 L): DM 17.85, CP 2.13, ME 155.65. Re-derived by hand from the settings for 450 kg / 15 L (DM 14.56,
  CP 1.65, ME 122.87): equal to the API and the web.
- Fit: `delta = supply/requirement - 1`, inside the farm band ok, up to twice the band warn, beyond bad (`program-fit.ts`).
  Bands come from `GET /feed/requirement-settings` (`alert*Pct`, default 10/10/10/20/10/10).
- Balance score (`balanceScore`): mean of `min(total/req, 1)` over DM, CP, ME.
- Normalize: one factor so DM hits the requirement.

## Gaps (web and API)

Web bugs / UX (mobile does not copy these):

1. **W1 (RESOLVED in T-20261221-galib-09) Group TMR is the first animal of the group.** `create-feed-dialog.tsx`: `groupTargetCattleId = groupCattle[0]?.id`; the
   TMR is saved as `INDIVIDUAL` for that one cow, and only page one of the group is read. A group ration is sized for one cow.
2. **W2 "Normalize to 100%" silently does nothing for a cow or group TMR.** `handleNormalize` returns when `targetWeightKg` is
   empty, but those inputs only exist in Herd mode. It is also not offered for a Concentrate Mixer (no requirement).
3. **W3 Normalize is not "balanced".** It scales by DM only. Real call (550 kg, 20 L, 10 kg + 5 kg of the two items above
   scaled to 27.05 + 13.52 kg): DM 17.85 (met), CP 1.61 vs 2.13 (24% short), ME 217 vs 156 (40% over), balance score **92**.
   The score caps surplus at 100%, so a 40% energy excess is invisible.
4. **W4 Step 1 validation shows raw zod English** ("Too small: expected string to have >=1 characters") in a Bangla UI.
5. **W5 The concentration list is one unpaged, unsearchable array.** The dev farm returns 3,495 rows in one call and the page
   renders them all as cards (1,709 TMR + 1,786 mixers). `GET /feed/concentrations` has only `kind` and `includeArchived`.
6. **W6 Unmeasured nutrients show as 0.** Items with no starch/ADF/TDN/Ca/P print `0` and `0%` like a measured zero, and the
   total row's percentages are computed from already-rounded kg (CP shows 9.09% for 9% items).
7. **W7 Finalize and Feed Today have no idempotency key.** `POST /feed/concentrations/:id/finalize` deducts stock and creates a
   new batch **every call**; a double click or a retry after a timeout feeds twice. The web only has a `pending` flag.
8. **W8 Two engines, two roundings.** Concentration totals round every line to 2 dp before summing (CP 0.6); the plan engine
   (`preview-fit`) does not (CP 0.59). The same recipe shows different CP in two tabs.
9. **W9 Minerals in kg at 2 dp.** The Ca requirement for 550 kg / 20 L is 41.45 g, returned as `0.04` kg; supply per line
   rounds the same way, so Ca and P totals are noise. Needs grams (or 4 dp).
10. **W10 Per-cow vs herd.** TMR step 2 uses `cowCount = 1` always; the herd requirement is a mean (`per_cow`), so a herd
    ration is "per average cow" and nothing says so.

API gaps:

11. **A1 No paging or search on concentrations** (W5). **Fixed in this PR:** `GET /feed/concentrations/page`.
12. **A2 No idempotency on finalize** (W7). **Fixed in this PR:** `Idempotency-Key` on `POST /feed/concentrations/:id/finalize`.
13. `POST /feed/plans/preview-fit` takes `cattleId` or `manual`, not `weightKg` at the top level (400 "property weightKg should not
    exist"); fine, just undocumented in the web types.
14. Finalize of a Concentrate Mixer promotes the item and produces the stock in two separate transactions; if the second fails
    the item exists with no batch.
15. `balanceScore` ignores NDF/fat/minerals and caps surplus. A product decision (the code comment says so); not changed.
    Mobile shows per-nutrient over/under with the farm's bands instead of leaning on the score.

Permission holes: none found on the formulator routes (each has `@RequirePermission`; reads need `feed.read`, writes
`feed.create|update|delete`, distributions `feed.distribution-log`). Reads include prices and costs, by design.

## Decisions for the mobile build

- Pure TS in `apps/mobile/src/formulator/`: `formula-math.ts` (totals without per-line rounding, one rounding at the end,
  `null` = not measured), `fit.ts` (same bands as `program-fit.ts`), `requirement-model.ts` (group = mean of the per-cow list
  from `GET /feed/requirements?cattleIds=`), `recipe-model.ts` (draft, validation, payload).
- A group TMR keeps the group's mean requirement (fixes W1) and sends the same `INDIVIDUAL`/`HERD` target the API accepts
  today, because the API has no group target type for a recipe (see PR notes).
- Normalize is local and shown with the per-nutrient result, so it can never be a silent no-op.
- Everything here is online-only (ADR-006 section 2 lists no feed writes); finalize and apply are guarded by a synchronous
  ref and carry an `Idempotency-Key`.

## Web status after the web fix commits (same PR)
Resolved on web (tsc, eslint, unit tests green; hand-checked in the browser only where noted):
- **W2** normalize now runs locally from the requirement on screen (cow, group, average cow), hidden for a Concentrate Mixer, disabled with an explanation when no target. Not hand-checked.
- **W4** step 1 errors are i18n keys. Hand-checked in Bangla.
- **W5** list uses `GET /feed/concentrations/page`, debounced server search, infinite scroll footer. Hand-checked (paged call, search, empty state).
- **W6** unmeasured nutrients show a dash per line and in totals. Not hand-checked.
- **W7** `Idempotency-Key` on finalize and Feed Today (API + web), double-submit guard. e2e covers replay; not hand-clicked.
- **W8** totals round once at the end (API and web mirror), unit test added.
- **W9** minerals to 4 dp in the maths, shown in grams on web. Not hand-checked.
- **W10** whole-herd target shows an "average cow" note. Not hand-checked.
- Finalize of a Concentrate Mixer is now one transaction (item promotion + deductions + stock).

Still open:
- **W1 resolved (T-20261221-galib-09):** a TMR can target an Animal Group (`targetType: GROUP` + `animalGroupId`). The requirement is the mean of the current members' per-cow requirements, computed on read; Feed Today logs for every current member; a mixed group (members differ by more than the farm's alert band) shows a warning that never blocks. Old recipes saved as INDIVIDUAL for a first cow, or converted GROUP to HERD in 2026, are NOT restored.
- **W3** balance score unchanged (product decision); per-nutrient over/under not added.
