/**
 * Feed Formulator types — matched directly to `feed.controller.ts`/`feed-*.service.ts` response
 * shapes (Repos/rakhal-backend), which are genuinely **snake_case** (unlike every other module's
 * camelCase JSON) per those services' own "matches API §8" doc comments — not a typo carried over
 * from this file.
 *
 * Real gap vs the Figma "Feed Formulator" list frame (`1048:33190`), flagged not fabricated: the
 * mock's per-card "Weight Range (kg)" / "Avg. Daily Milk Yield (L)" stat boxes show a *range*
 * (e.g. "400-500"), but `FeedConcentration` only stores a single `target_weight_kg`/`target_milk_l`
 * point value (the one figure used to compute `requirements`/`balance_score`) — no min/max range
 * exists anywhere in the schema. Rendered honestly as "Target Weight (kg)"/"Target Milk (L/day)"
 * single values instead of inventing a range. "Number of Cow" *is* real, sourced from
 * 1 for an `INDIVIDUAL`-target concentration (not shown for a whole-herd one).
 *
 * "Concentrate Mixer" (`kind: 'CONCENTRATE_TEMPLATE'`) and "Total Mixed Ration (TMR)"
 * (`kind: 'FEED_MIXTURE'`) are still the same `FeedConcentration` resource, but as of 2026-07-18
 * `kind` is an explicit, immutable, server-enforced discriminator — not an inferred "does it have a
 * target" heuristic. A Concentrate Mixer never carries a target (server nulls them out even if sent)
 * and can be promoted into a reusable inventory item via `POST /concentrations/:id/finalize`; a TMR
 * always carries a target and is the thing actually fed to a cow/group. (User request 2026-07-18
 * follow-up: standardized on "Concentrate Mixer"/"Total Mixed Ration (TMR)" everywhere — dialog
 * titles, confirmations, toasts — after these two names had drifted inconsistently across the UI.)
 */

/** `HERD` is the whole-herd default ration, fallen through to when a cow has no INDIVIDUAL
 * override ("herd default -> individual override, most specific wins"). */
export type FeedTargetType = "INDIVIDUAL" | "HERD" | "GROUP";

/** W1: the average ration may underfeed the hungriest members of a mixed group (warning only). */
export interface MixedGroupWarning {
  nutrient: "dm" | "cp" | "me";
  max_over_mean_pct: number;
  underfed_members: number;
  member_count: number;
}

/** `GET /feed/requirements?animalGroupId=`: the mean per-cow requirement of the group's current members. */
export interface FeedGroupRequirementResult {
  animal_group_id: string;
  animal_group_name: string | null;
  group_member_count: number | null;
  group_removed: boolean;
  mixed_group_warning: MixedGroupWarning | null;
  data_source: { weight: string; milk_yield: string };
  /** Null when the group was deleted or has no active animals. */
  requirements: FeedRequirements | null;
}
/** See this file's top-of-file doc comment — explicit, immutable, server-enforced. */
export type FeedConcentrationKind = "CONCENTRATE_TEMPLATE" | "FEED_MIXTURE";
/** Feed is the umbrella term; `FeedClass` is its scientific class. `FeedSubType` is the optional operational
 * detail (silage vs hay vs straw are all FORAGE, grain vs oilcake vs by-product are all CONCENTRATE). */
export type FeedClass = "FORAGE" | "CONCENTRATE" | "MINERAL" | "VITAMIN" | "ADDITIVE" | "OTHER";
export type FeedSubType =
  | "GREEN_FODDER"
  | "ROUGHAGE"
  | "SILAGE"
  | "HAY"
  | "STRAW"
  | "GRAIN"
  | "OILCAKE"
  | "BY_PRODUCT"
  | "COMPOUND_PELLET"
  | "PREMIX"
  | "SUPPLEMENT"
  | "OTHER";
/** Component decomposition behind each headline number (RAKHAL-258's `breakdown`). */
export interface FeedRequirementBreakdown {
  dm: { lactation: number; pregnancy: number; heiferGrowth: number; bcsAdjustment: number };
  me: { maintenance: number; milk: number; pregnancy: number; heiferGrowth: number };
  cp: { maintenance: number; milk: number; pregnancy: number; heiferGrowth: number };
}

/** All 16 outputs the engine has returned since RAKHAL-258. The five originals kept their
 * names; the rest were simply never declared here, which is why the wizard showed only five. */
export interface FeedRequirements {
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  ndf_kg: number;
  fat_kg: number;
  /** Net energy for lactation, Mcal/day. */
  ne_mcal: number;
  /** How energy-dense the ration has to be. */
  energy_density_mj_per_kg_dm: number;
  /** The diet-density target nutritionists actually formulate to. */
  cp_pct_of_dm: number;
  tdn_kg: number;
  /** `null` for a manual requirement (MILESTONE 28): Ca/P need her live weight and milk, so they are "not set". */
  calcium_kg: number | null;
  phosphorus_kg: number | null;
  adf_kg: number;
  /** Rumen-degradable protein, % of total CP. */
  rdp_pct: number;
  /** Rumen-undegradable protein, % of total CP. */
  rup_pct: number;
  /** `ndf_kg` is the minimum; over-supply depresses intake. */
  ndf_max_kg: number;
  ca_p_ratio_target: number;
  /** Absent or `null` for a manual requirement. */
  breakdown?: FeedRequirementBreakdown | null;
}

/** Where a cow's requirement came from (MILESTONE 28): the calculated model, or figures typed by hand. */
export type RequirementSource = "DYNAMIC" | "MANUAL";

/** Present only when `source` is `MANUAL`. `stale` = her calculated need has moved since the values were set. */
export interface ManualRequirementInfo {
  override_id: string;
  set_at: string;
  set_by: string;
  note: string | null;
  stale: boolean;
  drift: { dm_pct: number; cp_pct: number; me_pct: number };
  animal_type_changed: boolean;
}

/** `GET /feed/requirements` — shape varies by mode (`FeedRequirementsService.calc`): manual/`cattleId`
 * modes return a flat `requirements`.
 * `data_source` (added 2026-07-18 for the standalone nutrition calculator, user request — "help the
 * farmer track... how much comes from real cattle records vs a manual guess") flags whether each of
 * weight/milk-yield came from a real record, a 7-day milk-log average, a manual override, or
 * (cattle mode only, no manual fallback given) an assumed zero. */
export interface FeedRequirementsResult {
  inputs: {
    weight_kg: number;
    milk_target_l: number;
    milk_fat_pct: number;
    gestation_days?: number | null;
    bcs?: number | null;
    dim?: number | null;
    milk_protein_pct?: number | null;
    animal_type?: string;
  };
  data_source?: { weight: string; milk_yield: string };
  requirements?: FeedRequirements;
  /** MILESTONE 28 — absent on an older backend, meaning calculated. */
  source?: RequirementSource;
  /** What the calculated model says today; only for a manual cow. */
  dynamic_requirements?: FeedRequirements;
  manual?: ManualRequirementInfo;
}

export interface FeedFormulaTotals {
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  ndf_kg: number;
  fat_kg: number;
  rdp_kg: number;
  rup_kg: number;
  starch_kg: number;
  adf_kg: number;
  calcium_kg: number;
  phosphorus_kg: number;
  tdn_kg: number;
  total_cost_tk: number;
}

/** One recipe line of a concentration (`ConcentrationLineDto`). Backed by exactly one of an inventory
 * item (`feed_item_id`, optionally pinned to one lot) or a prepared batch (`feed_stock_id`). Key it with
 * `formLineKey`. */
export interface FeedConcentrationLine {
  feed_item_id: string | null;
  /** The lot this line is pinned to; `null` = the FIFO head at the time of use. */
  feed_item_batch_id: string | null;
  feed_stock_id: string | null;
  name: string | null;
  amount_kg: number;
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  ndf_kg: number;
  fat_kg: number;
  rdp_kg: number;
  rup_kg: number;
  starch_kg: number;
  adf_kg: number;
  calcium_kg: number;
  phosphorus_kg: number;
  tdn_kg: number;
  cost_tk: number;
}

/** `GET /feed/concentrations` list row (not detailed — no `lines`). */
export interface FeedConcentrationSummary {
  id: string;
  kind: FeedConcentrationKind;
  name: string;
  target_type: FeedTargetType;
  cattle_id: string | null;
  /** W1: set for a GROUP recipe (live membership). */
  animal_group_id: string | null;
  animal_group_name: string | null;
  group_member_count: number | null;
  /** The group was deleted: no requirement until a new group is chosen. */
  group_removed: boolean;
  mixed_group_warning: MixedGroupWarning | null;
  duration_days: number | null;
  target_weight_kg: number | null;
  target_milk_l: number | null;
  totals: FeedFormulaTotals;
  balance_score: number | null;
  requirements: FeedRequirements | null;
  /** Has this recipe ever been finalized (Finalize produces a `FeedStock` lot unconditionally for
   * both kinds — its existence is what this reflects). A never-finalized TMR has no inventory batch to
   * feed from. */
  is_finalized: boolean;
  created_at: string;
}

/** `GET /feed/concentrations/:id` / create / update — adds the recipe lines. */
export interface FeedConcentrationDetail extends FeedConcentrationSummary {
  lines: FeedConcentrationLine[];
}

/** A recipe line on the wire (`ConcentrationItemDto`): exactly one of `feedItemId` / `feedStockId`. */
export interface FeedConcentrationItemInput {
  amountKg: number;
  /** An inventory item — zero stock is fine, formulation never looks at stock quantity. */
  feedItemId?: string;
  /** Pin this line to one lot of `feedItemId`; omitted = the FIFO head. */
  feedItemBatchId?: string;
  /** A prepared batch (a finalized concentrate's `FeedStock`). */
  feedStockId?: string;
}

/** `targetWeightKg`/`targetMilkL` are optional as of Phase 12.3 (2026-07-18) — once a real
 * `cattleId` target is set, the backend resolves both from that target's own
 * weight/milk records when omitted (same derivation `GET /feed/requirements` already exposes for
 * the wizard's live preview); they stay available as a manual override/fallback. */
export interface CreateFeedConcentrationPayload {
  kind: FeedConcentrationKind;
  name: string;
  durationDays?: number;
  targetType: FeedTargetType;
  cattleId?: string;
  /** Required with `targetType: "GROUP"`. */
  animalGroupId?: string;
  targetWeightKg?: number;
  targetMilkL?: number;
  items: FeedConcentrationItemInput[];
}

/** `PATCH /feed/concentrations/:id` — every field optional (partial update); `items`, if present,
 * wholesale-replaces the existing lines (matches `UpdateConcentrationDto`'s doc comment). */
export interface UpdateFeedConcentrationPayload {
  name?: string;
  durationDays?: number;
  targetType?: FeedTargetType;
  cattleId?: string;
  animalGroupId?: string;
  targetWeightKg?: number;
  targetMilkL?: number;
  items?: FeedConcentrationItemInput[];
}

export interface NormalizeConcentrationPayload {
  weightKg: number;
  milkTargetL: number;
  milkFatPct?: number;
  items: FeedConcentrationItemInput[];
}

/** `POST /feed/concentrations/:id/finalize` response. As of Phase 12.1/12.2 (2026-07-18):
 * `finalize()` is an upsert (no more `version` field — the promoted item is kept in sync in
 * place, not versioned) and `feed_item` is `null` for a `FEED_MIXTURE` (a TMR produces stock only,
 * never a reusable item — see the backend's `finalize()` doc comment).
 *
 * **Superseded 2026-09-13 (RAKHAL-421, MILESTONE 8c):** the 2026-07-19 stance this comment used to
 * carry — "`stock` is `null` for a `CONCENTRATE_TEMPLATE`, only a TMR produces a real stock lot" —
 * is no longer true. **Both** kinds now produce a `FeedStock` lot (`stock` is non-null for either),
 * distinguished by the lot's own `kind` field. See `docs/EPIC_PREPARED_FEED.md`, ADR-025. Only the
 * fields the frontend actually reads are typed here. */
export interface FinalizeConcentrationResult {
  concentration_id: string;
  stock: FeedStock | null;
  /** The zero-stock inventory item promoted from a Concentrate Mixer (carries `source_concentration_id`). */
  feed_item: { id: string; name: string; source_concentration_id: string | null; effective_price_per_kg: number } | null;
  /** Populated only for a `FEED_MIXTURE` finalize whose unlinked (unlinked) cost is above
   * zero — the `FinanceTransaction` (and, if paid via `WALLET`, the `WalletTransaction`) created to
   * pay for that portion (RAKHAL-424: linked-batch cost is an inventory transfer, no cash moves).
   * `null` for a `CONCENTRATE_TEMPLATE` finalize — a Concentrate Mixer's own finalize never posts a
   * journal regardless of unlinked cost, unlike a TMR's (confirmed by reading `finalize()` directly,
   * 2026-09-14 — worth a debt ticket if that asymmetry isn't deliberate). */
  finance: { transaction_id: string; reference: string; wallet_transaction_id: string | null } | null;
}

/** `POST /feed/concentrations/:id/finalize` body. Finalize never pays (2026-09-24): every recipe
 * line must already be in inventory, so no wallet is sent. `batchQuantityKg` optional override. */
export interface FinalizeConcentrationPayload {
  batchQuantityKg?: number;
}

/** `GET /feed/concentrations/:id/inventory-check` — which recipe lines are backed by inventory the
 * farm owns. A recipe can be *built* from anything, but only *finalized* when `can_finalize`. */
export interface ConcentrationInventoryCheck {
  can_finalize: boolean;
  lines: {
    name: string;
    amount_kg: number;
    status: "IN_INVENTORY" | "MISSING";
    feed_item_id: string | null;
    feed_stock_id: string | null;
    /** Kg on hand; `null` when it can't be computed (a feed item with no kg-per-unit). */
    available_kg: number | null;
  }[];
  /** Lines the farm doesn't stock — must be added to Inventory before finalizing. */
  missing: {
    feed_item_id: string | null;
    feed_stock_id: string | null;
    name: string;
    amount_kg: number;
    feed_class: FeedClass | null;
    feed_sub_type: FeedSubType | null;
    /** Made from a Concentrate Mixer — restocked by finalizing that concentrate, not by buying. */
    is_prepared_feed: boolean;
  }[];
  /** Items with less on hand than the recipe needs — a zero-stock item shows here with `available_kg` 0.
   * A TMR cannot be finalized while any exist (400 "Not enough ... in stock"); a Concentrate Mixer can
   * always be *formulated*. */
  shortfalls: { name: string; needed_kg: number; available_kg: number }[];
}

/** `POST /feed/concentrations/bulk-delete` — multi-select delete (user request 2026-07-18). */
export interface BulkDeleteConcentrationPayload {
  ids: string[];
}

export interface NormalizeConcentrationResult {
  requirements: FeedRequirements;
  items: { feed_item_id: string | null; feed_item_batch_id: string | null; feed_stock_id: string | null; amount_kg: number }[];
  totals: FeedFormulaTotals;
  balance_score: number;
}

/** `FeedStockService.mapStock` — one physical batch produced by finalizing a Concentrate Mixer or
 * TMR (`sourceConcentrationId` points at whichever produced it). Phase 12.4 (2026-07-18) frontend —
 * the backend has had this since Phase 4, this is the first frontend type/consumer for it. */
export interface FeedStock {
  id: string;
  /** RAKHAL-421 (2026-09-13): both a Concentrate Mixer and a Total Mixed Ration finalize now
   * produce a `FeedStock` lot — this discriminates which recipe kind produced it. Existing rows
   * backfilled to `FEED_MIXTURE`; the `feed-stock-columns.tsx`/`feed-stock-grid.tsx` badge already
   * read this via a `source_concentration_id` join against `useConcentrations()`, so it renders
   * correctly for both kinds without further UI change — this field surfaces the batch's own
   * value directly, matching what `mapStock()` already returns. */
  kind: FeedConcentrationKind;
  source_concentration_id: string;
  source_concentration_version: number;
  produced_at: string;
  produced_qty_kg: number;
  current_stock_kg: number;
  produced_cost_tk: number;
  created_at: string;
}

export interface FeedStockMovement {
  id: string;
  change_kg: number;
  reason: "PRODUCED" | "FED" | "ADJUSTMENT";
  distribution_id: string | null;
  created_at: string;
}

export interface FeedStockDetail extends FeedStock {
  movements: FeedStockMovement[];
}

/** `POST /feed/distributions` — "Feed Today" (Phase 12.4, 2026-07-18). The target (one cow vs
 * the herd) is never supplied directly — it's derived server-side from `concentrationId`'s own
 * `targetType`, matching how a TMR is already either INDIVIDUAL- or HERD-targeted from creation. */
export interface LogDistributionItemInput {
  /** The inventory item id (or the producing concentration id for a prepared-batch line). */
  sourceId: string;
  actualKg?: number;
  refusalKg?: number;
  stockId?: string;
}

export interface LogDistributionPayload {
  concentrationId: string;
  items?: LogDistributionItemInput[];
  distributedAt?: string;
  notes?: string;
}

export interface FeedDistributionItemLine {
  /** The inventory item id (or the producing concentration id for a prepared batch). */
  source_id: string;
  name: string;
  planned_kg: number;
  actual_kg: number;
  refusal_kg: number;
  price_per_kg: number;
  line_cost: number;
}

export interface FeedDistribution {
  id: string;
  concentration_id: string;
  cattle_id: string | null;
  distributed_at: string;
  total_planned_kg: number;
  total_actual_kg: number;
  total_refusal_kg: number;
  total_planned_cost: number;
  total_actual_cost: number;
  notes: string | null;
  forage_decrements: number | null;
  items: FeedDistributionItemLine[];
  created_at: string;
}

export interface FeedDistributionSummary {
  id: string;
  concentration_id: string;
  cattle_id: string | null;
  distributed_at: string;
  total_actual_kg: number;
  total_actual_cost: number;
  created_at: string;
}

/** `GET /feed/efficiency` — planned-vs-actual + feed cost/litre for a single cow (`cattleId`). */
export interface FeedEfficiencyResult {
  cattle_id: string | null;
  cattle_name: string | null;
  period: string;
  distributions: number;
  planned_kg: number;
  actual_kg: number;
  refusal_kg: number;
  consumed_kg: number;
  planned_cost: number;
  actual_cost: number;
  adherence_pct: number | null;
  refusal_pct: number | null;
  litres_produced: number;
  feed_cost_per_litre: number | null;
}

// ==== Feeding-system upgrade (2026-08-13, user request) =====================================

/** `GET /feed/cattle/:cattleId/resolved-ration` — layered targeting resolution: which active
 * `FEED_MIXTURE` ration this cow is actually on, most-specific-wins (INDIVIDUAL > HERD). */
export interface ResolvedRation {
  match_level: "INDIVIDUAL" | "GROUP" | "HERD" | null;
  concentration: FeedConcentrationDetail | null;
}

/** `GET /feed/cattle/:cattleId/dmi` — actual vs expected dry-matter intake for a cow. */
export interface DmiComparison {
  expected_dmi_kg: number;
  actual_dmi_kg: number | null;
  delta_pct: number | null;
  match_level: "INDIVIDUAL" | "GROUP" | "HERD" | null;
}

/** `GET /feed/today-requirement` — farm-wide rollup of every active ration's feed
 * requirement for today, aggregated across all rations by feed item. */
/** What the animals need, computed from live cattle records (RAKHAL-412). Present whenever the
 * farm has cattle — it does not depend on a ration existing. `null` only for a farm with no
 * cattle, or none with a recorded weight. */
export interface HerdRequirementBlock {
  headcount: number;
  /** MILESTONE 28: how many of them are on a hand-set requirement. Absent on an older backend. */
  manual_headcount?: number;
  /** How many carry Ca/P (a manual cow has none), so the Ca/P totals cover only that many. */
  ca_p_headcount?: number;
  inputs: {
    weight_kg: number;
    milk_target_l: number;
    bcs: number | null;
    cattle_with_weight: number;
    cattle_with_milk_data: number;
  };
  data_source: { weight: string; milk_yield: string };
  per_cow: FeedRequirements;
  herd_total: FeedRequirements;
}

export interface TodaysFeedRequirement {
  by_feed: { feed_id: string; name: string; total_kg: number }[];
  /** One row per active ration (INDIVIDUAL = 1 cow, HERD = the whole herd). */
  by_ration: {
    /** `null` for a plan-based row (RAKHAL-458: grid feedings resolve through plans, not a recipe). */
    concentration_id: string | null;
    name: string;
    headcount: number;
    total_kg: number;
  }[];
  grand_total_kg: number;
  /** RAKHAL-412 — the animal requirement, independent of any ration. */
  requirement?: HerdRequirementBlock | null;
  has_active_ration?: boolean;
}

/** Which inventory list a Feeding Grid entry pulls from — a Purchased `FeedItem` (bought
 * feed) or a Prepared `FeedStock` lot (a finalized Total Mixed Ration batch). */
export type FeedGridSourceType = "FEED_ITEM" | "FEED_STOCK";

/** One already-saved (not yet confirmed) draft line for a cow on the Feeding Grid, as returned by
 * `GET /feed/grid`. A cow can carry more than one draft (e.g. two different items across two
 * separate Save actions on the same date), though the grid's own bulk-assign flow only ever writes
 * one source item per Save/Confirm call. */
export interface FeedGridDraft {
  id: string;
  source_type: FeedGridSourceType;
  feed_item_id: string | null;
  feed_stock_id: string | null;
  offered_kg: number;
}

/** RAKHAL-431 resolution ladder result: a cow's own last-used source (past the availability
 * guard, with batch fall-forward) — `null` when it doesn't resolve. The UI pre-fills a row's source picker from this; it never auto-submits. */
export interface FeedGridSource {
  source_type: FeedGridSourceType;
  feed_item_id: string | null;
  feed_stock_id: string | null;
}

/** `GET /feed/grid` row — one cow. `default_offered_kg` is the backend-computed carry-forward
 * value (yesterday's confirmed per-head amount) — the frontend only ever displays/edits it, never
 * recomputes it. `null` when the cow has no prior confirmed feeding to carry forward (confirmed
 * live against the real dev stack — a fresh group with no feeding history returns `null`, not `0`).
 * `default_source` (RAKHAL-431/RFE-115) is the same kind of pre-fill, for the per-row source cell. */
export interface FeedGridCow {
  cattle_id: string;
  name: string | null;
  tag_number: string;
  drafts: FeedGridDraft[];
  default_offered_kg: number | null;
  default_source: FeedGridSource | null;
  /** RAKHAL-440/RD-099: sum of whatever's *already confirmed* for this exact date — `null` when
   * nothing has been confirmed yet. Distinct from `default_offered_kg`, which is only a carried-
   * forward suggestion from the most recent PRIOR confirmed day and renders identically whether or
   * not today itself has been touched — the bug this field exists to let the UI fix. */
  confirmed_offered_kg: number | null;
}

/** `GET /feed/grid?date` — the Feeding Grid's own per-day, per-cow view; replaces the
 * single-item Quick Feed dialog (2026-08-15). */
export interface FeedGridResult {
  date: string;
  cows: FeedGridCow[];
}

/** One calendar day's status (RAKHAL-434) — shared shape for both the Feed Grid and Milk Log
 * missed-entry calendars. `before_farm`/`future` are never colorable as a miss. */
export type EntryCalendarDayStatus = "complete" | "partial" | "missing" | "future" | "before_farm";

export interface EntryCalendarDay {
  date: string;
  status: EntryCalendarDayStatus;
}

/** `GET /feed/grid/calendar?month=YYYY-MM` result. */
export interface EntryCalendarResult {
  month: string;
  days: EntryCalendarDay[];
}

/** RAKHAL-441 frontend twin (per-cow) — `GET /feed/grid/cattle/:cattleId/history` row: one
 * confirmed `FeedDistributionCattleItem` for that cow on the queried date, voided or not (the
 * panel is also the correction audit trail — a voided row is shown struck-through, not hidden).
 * Carries the ids (`distribution_id`/`id`) `POST grid/distributions/:id/cattle/:id/void` needs.
 * Corrected twice per user request: day+group-scoped → per-cow multi-day trail → per-cow single
 * date (defaults to today, changeable via a date picker) — matches "what did THIS cow eat today". */
export interface FeedCattleHistoryEntry {
  id: string;
  distribution_id: string;
  offered_kg: number;
  refusal_kg: number;
  cost_tk: number | null;
  feed_name: string | null;
  source_type: FeedGridSourceType | null;
  fed_at: string;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
}

/** `GET /feed/grid/cattle/:cattleId/history?date=` result — one exact day (server defaults to
 * today when `date` is omitted). */
/** Total nutrition actually fed that day, over active (non-voided) entries only — same field
 * names/units `requirements.ts`'s `computeRequirements()` output uses, so a future "fed vs
 * required" comparison is a straight match. */
export interface FeedCattleHistoryTotals {
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  fat_kg: number;
  ndf_kg: number;
  adf_kg: number;
  starch_kg: number;
  tdn_kg: number;
  calcium_kg: number;
  phosphorus_kg: number;
  rdp_kg: number;
  rup_kg: number;
}

/** The cow's full requirement for that day — the same resolver the cow profile's Nutrition requirement card uses
 * (a manual override wins), so the sheet, the profile and the grid agree. `calcium_kg`/`phosphorus_kg` are `null` on a
 * manual requirement that doesn't set them. RDP/RUP are % of crude protein. */
export interface FeedCattleHistoryRequirement {
  source: "DYNAMIC" | "MANUAL";
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  ndf_kg: number;
  fat_kg: number;
  tdn_kg: number;
  calcium_kg: number | null;
  phosphorus_kg: number | null;
  adf_kg: number;
  rdp_pct: number;
  rup_pct: number;
  ndf_max_kg: number;
}

export interface FeedCattleHistoryResult {
  cattle_id: string;
  date: string;
  /** Older backends omit these two — the sheet then shows fed totals only. */
  requirement?: FeedCattleHistoryRequirement | null;
  /** Per nutrient: did ANY fed feed carry a value? `false` = "not measured", not "0 kg". */
  measured?: Record<keyof FeedCattleHistoryTotals, boolean>;
  entries: FeedCattleHistoryEntry[];
  totals: FeedCattleHistoryTotals;
}

/** `POST /feed/grid/distributions/:distributionId/cattle/:cattleItemId/void` body — optional
 * correction reason. */
export interface VoidFeedCattleItemPayload {
  reason?: string;
}

/** `POST .../void` response — the same shape as one `FeedCattleHistoryEntry`'s void fields, not
 * the full row (the backend's `presentVoid()` returns only what changed). */
export interface VoidFeedCattleItemResult {
  id: string;
  cattle_id: string;
  offered_kg: number;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
}

/** RAKHAL-430/RFE-115: `sourceType`/`feedItemId`/`feedStockId` here are this entry's OWN source,
 * overriding the call's top-level default — what lets one grid submission feed different cows from
 * different sources. Omit to fall back to the top-level source. */
export interface FeedGridEntryInput {
  cattleId: string;
  offeredKg: number;
  /** User request 2026-09-23: this farm's cows each eat from their own container, so leftover is
   * reliably measurable per cow. Optional — omit when not weighed back. */
  refusalKg?: number;
  sourceType?: FeedGridSourceType;
  feedItemId?: string;
  feedStockId?: string;
}

/** `POST /feed/grid/draft` — saves per-cow quantities. `sourceType`/`feedItemId`/`feedStockId`
 * (RAKHAL-430) are now only the *default* for any `entries[]` line that doesn't name its own — no
 * inventory effect either way. */
export interface SaveFeedGridDraftPayload {
  date: string;
  sourceType?: FeedGridSourceType;
  feedItemId?: string;
  feedStockId?: string;
  entries: FeedGridEntryInput[];
}

export interface SaveFeedGridDraftResult {
  saved: number;
  drafts: FeedGridDraft[];
}

/** `POST /feed/grid/confirm` — same shared fields as the draft save; `entries` is optional per cow —
 * when omitted for a cow, the backend falls back to that cow's own draft/`default_offered_kg`.
 * Decrements inventory — "the feeding actually happened" step. RAKHAL-430: `sourceType` is now only
 * the default for lines without their own source, so it's optional here too — an all-per-entry
 * confirm needs no top-level source at all. */
export interface ConfirmFeedGridPayload {
  date: string;
  sourceType?: FeedGridSourceType;
  feedItemId?: string;
  feedStockId?: string;
  entries?: FeedGridEntryInput[];
}

/** RAKHAL-430 rewrote `confirm()`'s response into a real multi-source shape — one
 * `FeedDistributionItem` per distinct resolved source, not always exactly one — and each cow now
 * carries its own resolved source back. This replaces the pre-RAKHAL-430 single top-level
 * `source_type`/`feed_item_id`/`feed_stock_id` shape, which the backend no longer returns (a stale
 * type this ticket fixes — no frontend code read those 3 fields, only `cows.length`, so nothing else
 * was broken by the drift). */
export interface ConfirmFeedGridResult {
  id: string;
  date: string;
  total_actual_kg: number;
  total_actual_cost: number;
  sources: {
    source_type: FeedGridSourceType;
    feed_item_id: string | null;
    feed_stock_id: string | null;
    total_kg: number;
  }[];
  cows: {
    cattle_id: string;
    offered_kg: number;
    refusal_kg: number;
    source_type: FeedGridSourceType;
    feed_item_id: string | null;
    feed_stock_id: string | null;
  }[];
}

/** `PATCH /feed/distributions/:id/refusal` — next-day leftover weigh-in. */
export interface PatchRefusalPayload {
  items: { sourceId: string; refusalKg: number }[];
}

/** `GET /feed/concentrations/:id/versions` — explicit-checkpoint version history (`FEED_MIXTURE`
 * only). Day-to-day edits stay live-sync; a version is only created on an explicit "Save as
 * Template" or the first `finalize()`. */
export interface FeedConcentrationVersion {
  id: string;
  version_number: number;
  name: string | null;
  items?: Record<string, unknown>[];
  total_cost_per_day: number;
  created_at: string;
}

/** `GET /feed/cost-summary` — farm-wide feed cost/cow/day + cost/litre + trend, for the
 * Dashboard widget. */
export interface FeedCostSummary {
  days: number;
  total_cost: number;
  cost_per_cow_per_day: number | null;
  cost_per_litre: number | null;
  headcount: number;
  total_litres: number;
  trend: { date: string; total_cost: number }[];
}

/** Which layer supplied a setting's effective value (RFE-104 / RAKHAL-409). */
export type RequirementSettingSource = "farm" | "preset" | "default";

/** Everything an editor needs to render one tuning number, straight from the backend so the
 * labels, units and bounds have exactly one definition. */
export interface RequirementSettingField {
  group: string;
  label: string;
  /** Empty for dimensionless factors. */
  unit: string;
  min: number;
  max: number;
}

/** `GET /feed/requirement-settings`. `fields` covers the 32 editable scalars; `sources` also
 * includes `pregnancyIntakeStages`, the nested stage table, which this sheet does not edit. */
export interface RequirementSettingsResult {
  effective: Record<string, unknown>;
  defaults: Record<string, unknown>;
  preset: { id: string; name: string; version: number; effective_from: string } | null;
  farm_changes: Record<string, number>;
  sources: Record<string, RequirementSettingSource>;
  fields: Record<string, RequirementSettingField>;
}

// ---- Manual requirement per cow (MILESTONE 28, RFE-129) --------------------------------------------

/** One cow's requirement after the source decision — the shape of `GET /feed/requirements?cattleIds=` rows. */
export interface ResolvedCowRequirement {
  cattle_id: string;
  source: RequirementSource;
  /** The calculated model's inputs (also in manual mode). */
  inputs: {
    weight_kg: number;
    milk_target_l: number;
    gestation_days?: number | null;
    bcs?: number | null;
    dim?: number | null;
    animal_type?: string;
  };
  /** Data-quality flags only; empty when manual. */
  flags: string[];
  requirements: FeedRequirements;
  /** What the calculated model says today; only when `source` is `MANUAL`. */
  dynamic_requirements?: FeedRequirements;
  manual?: ManualRequirementInfo;
}

/** One row of a cow's manual-requirement history. `dynamic_snapshot` = the calculated figures when it was set. */
export interface RequirementOverrideRow {
  id: string;
  cattle_id: string;
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  /** MILESTONE 28b: the rest of the profile. `null` on a row saved before 28b (core fields only). */
  ndf_kg: number | null;
  ndf_max_kg: number | null;
  adf_kg: number | null;
  fat_kg: number | null;
  tdn_kg: number | null;
  calcium_kg: number | null;
  phosphorus_kg: number | null;
  rdp_pct: number | null;
  rup_pct: number | null;
  note: string | null;
  dynamic_snapshot: { dm_kg: number; cp_kg: number; me_mj: number; animal_type: string };
  effective_from: string;
  /** `null` = still in force. */
  effective_to: string | null;
  end_reason: "REPLACED" | "TURNED_OFF" | null;
  set_by: string;
  /** Display name of who set it / ended it; `null` when the user no longer exists. */
  set_by_name: string | null;
  ended_by: string | null;
  ended_by_name: string | null;
}

/** `GET /feed/cattle/:id/requirement-override`. `last` = newest closed row, to pre-fill "turn back on". */
export interface RequirementOverrideDetail {
  active: RequirementOverrideRow | null;
  resolved: ResolvedCowRequirement;
  /** MILESTONE 28b: the calculated model's full profile today, in BOTH modes. Optional only for old fixtures. */
  calculated?: FeedRequirements;
  last: RequirementOverrideRow | null;
}

export interface SetRequirementOverridePayload {
  dmKg: number;
  cpKg: number;
  meMj: number;
  // The full profile (MILESTONE 28b). The card always sends all of them; the API treats them as optional.
  ndfKg?: number;
  ndfMaxKg?: number;
  adfKg?: number;
  fatKg?: number;
  tdnKg?: number;
  calciumKg?: number;
  phosphorusKg?: number;
  rdpPct?: number;
  rupPct?: number;
  note?: string;
}

/** Saved anyway — shown after the save so the manager can double-check an unusual figure. */
export interface RequirementOverrideWarning {
  /** Open-ended: `dm_body_weight`, `cp_share`, `energy_density`, `ndf_share`, `adf_share`, `fat_share`,
   * `tdn_share`, `ca_p_ratio`, `protein_split`, … An unknown code falls back to `message`. */
  code: string;
  /** Which input the warning is about (the API's field name, e.g. `fatKg`). */
  field?: string;
  message: string;
}

export interface SetRequirementOverrideResult {
  active: RequirementOverrideRow;
  resolved: ResolvedCowRequirement;
  warnings: RequirementOverrideWarning[];
}

export interface TurnOffRequirementOverrideResult {
  active: null;
  resolved: ResolvedCowRequirement;
}

// ---- Per-animal 7-day feed intake trend (`GET /feed/cattle/:cattleId/intake-trend`) ---------------

export interface FeedIntakeTrendPoint {
  date: string;
  offered_kg: number | null;
  refusal_kg: number | null;
  net_as_fed_kg: number | null;
  actual_dm_kg: number | null;
  is_logged: boolean;
}

export interface FeedIntakeTrendResponse {
  cattle_id: string;
  days: number;
  expected_dm_kg: number | null;
  points: FeedIntakeTrendPoint[];
}
