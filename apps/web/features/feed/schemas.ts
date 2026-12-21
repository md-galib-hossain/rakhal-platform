import { z } from "zod";
import type { EffectiveNutrition } from "./lib/formula-math";

/**
 * "Create New Feed Formulator" wizard — Figma Step 1 "Estimated Daily Requirements of Cow Group"
 * (`1065:35227`) + Step 2 item table / Feed Mixture (`1065:35817`), file
 * `SCfMPdxP6vgW1uTxfqCtz7`. One flat schema for both steps (`trigger()` a step's fields before
 * advancing) — same shape as `finance/schemas.ts#recordTransactionFormSchema`.
 *
 * Mirrors `CreateConcentrationDto`: `targetType` picks Whole Herd vs Individual Cow (Figma's
 * "Tabular Option" tab-pill, `1065:35268`); `cattleId` is required for the Individual Cow tab.
 *
 * As of 2026-07-18, `kind` splits this into two genuinely different required-field shapes (see
 * `types.ts`'s doc comment on `FeedConcentrationKind` for why): a `CONCENTRATE_TEMPLATE` needs only
 * `name`/`items` — no target fields are shown or required for it, on purpose, since making them
 * required unconditionally for *every* concentration was the exact bug behind "why does creating a
 * concentrate add to my feeds" (every concentration ended up with a target, hence a balance score,
 * hence always bucketed as a mixture). A `FEED_MIXTURE` requires a real target (whole herd, or
 * `cattleId`).
 *
 * `targetWeightKg`/`targetMilkL` are **deliberately not required** here (Phase 12.3, 2026-07-18
 * follow-up, reversing the previous unconditional-required rule) — once a real cow target is
 * picked, the backend already resolves them from that target's own weight/milk records (same
 * derivation `GET /feed/requirements` uses for the live "Estimated Daily Requirements" preview), so
 * forcing manual entry on top would just be busywork most of the time. They stay in the schema as
 * plain optional numeric fields — a farmer can still type an override, and the backend falls back to
 * it when the target's own records are incomplete.
 */
/** `HERD` ("herd default -> individual override, most specific wins") requires no `cattleId`, so
 * it deliberately isn't named in the `.refine()` below — that only fires when `targetType` is
 * INDIVIDUAL. */
export const feedTargetTypes = ["INDIVIDUAL", "GROUP", "HERD"] as const;
export const feedConcentrationKinds = ["CONCENTRATE_TEMPLATE", "FEED_MIXTURE"] as const;

/** One recipe line in the form. Backed by exactly one of an inventory item (`feedItemId`, optionally pinned
 * to one lot) or a prepared batch (`feedStockId`) — identify it with `formLineKey`. Stock never gates it. */
export const createFeedConcentrationItemSchema = z.object({
  /** Display name (client only, never sent). */
  name: z.string(),
  amountKg: z.number().min(0),
  feedItemId: z.string().optional(),
  /** Pin the line to one lot of `feedItemId`; absent = the FIFO head at the time of use. */
  feedItemBatchId: z.string().optional(),
  feedStockId: z.string().optional(),
  /** Client-only preview of the line's nutrition + price (never sent): drives the live totals. */
  effective: z.custom<EffectiveNutrition>().optional(),
  /** Client-only: kg on hand, shown as an informational badge (never a limit). */
  availableStockKg: z.number().optional(),
  /** Client-only: the item was promoted from a finalized Concentrate Mixer ("concentrate mix" tag). */
  isConcentrateMix: z.boolean().optional(),
});

export const createFeedFormSchema = z
  .object({
    kind: z.enum(feedConcentrationKinds),
    name: z.string().trim().min(1, { message: "errNameRequired" }),
    durationDays: z.number().int().min(1).optional(),
    targetType: z.enum(feedTargetTypes),
    cattleId: z.string().optional(),
    groupId: z.string().optional(),
    targetWeightKg: z.number().min(1).max(2000).optional(),
    targetMilkL: z.number().min(0).max(100).optional(),
    items: z.array(createFeedConcentrationItemSchema),
  })
  .refine((v) => v.kind !== "FEED_MIXTURE" || v.targetType !== "INDIVIDUAL" || Boolean(v.cattleId), {
    message: "errCattleRequired",
    path: ["cattleId"],
  })
  .refine((v) => v.kind !== "FEED_MIXTURE" || v.targetType !== "GROUP" || Boolean(v.groupId), {
    message: "errGroupRequired",
    path: ["groupId"],
  });

export type CreateFeedFormInput = z.infer<typeof createFeedFormSchema>;
export type CreateFeedFormItem = z.infer<typeof createFeedConcentrationItemSchema>;

/** "Feed Today" (Phase 12.4, 2026-07-18) — logs an actual feeding against a TMR's own target
 * (one cow or the herd, derived server-side from `concentrationId`). Mirrors `LogDistributionDto`:
 * every field but `concentrationId` is optional, since a farmer confirming exactly the planned
 * amounts needs to enter nothing at all beyond opening the dialog. */
export const logDistributionItemSchema = z.object({
  /** The item id (or prepared-batch id) the line is keyed by — `POST /feed/distributions` `sourceId`. */
  sourceId: z.string().min(1),
  name: z.string(),
  plannedKg: z.number(),
  actualKg: z.number().min(0),
  refusalKg: z.number().min(0).optional(),
});

export const logDistributionFormSchema = z.object({
  concentrationId: z.string().min(1),
  distributedAt: z.string().optional(),
  notes: z.string().trim().optional(),
  items: z.array(logDistributionItemSchema),
});

export type LogDistributionFormInput = z.infer<typeof logDistributionFormSchema>;
export type LogDistributionFormItem = z.infer<typeof logDistributionItemSchema>;

/**
 * A cow's manual requirement (MILESTONE 28, RFE-129) — mirrors `SetRequirementOverrideDto`: DM 0.5–40 kg,
 * ME 5–400 MJ, CP above 0 and below DM. Unusual-but-plausible values are not blocked here; the server saves them
 * and returns soft warnings. Inputs are strings (typed decimals); `z.coerce` would turn "" into 0. The messages are
 * i18n keys under `cattle.feeding.requirement.form.error`.
 */
const requiredNumber = z.string().trim().min(1, "required");

/** Every nutrient a manager can set by hand (MILESTONE 28b, RAKHAL-463/464). Mirrors the API's hard rules. */
export const requirementOverrideFormSchema = z
  .object({
    dmKg: requiredNumber,
    cpKg: requiredNumber,
    meMj: requiredNumber,
    ndfKg: requiredNumber,
    ndfMaxKg: requiredNumber,
    adfKg: requiredNumber,
    fatKg: requiredNumber,
    tdnKg: requiredNumber,
    calciumKg: requiredNumber,
    phosphorusKg: requiredNumber,
    rdpPct: requiredNumber,
    rupPct: requiredNumber,
    note: z.string().trim().max(300).optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: keyof typeof v, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
    const dm = num(v.dmKg);
    const cp = num(v.cpKg);
    const me = num(v.meMj);
    if (v.dmKg && !(dm >= 0.5 && dm <= 40)) issue("dmKg", "dmRange");
    if (v.meMj && !(me >= 5 && me <= 400)) issue("meMj", "meRange");
    if (v.cpKg && !(cp > 0)) issue("cpKg", "cpPositive");
    else if (v.cpKg && dm >= 0.5 && cp >= dm) issue("cpKg", "cpBelowDm");

    // Each fibre / fat / digestible figure is a part of the dry matter: above 0 and below it.
    for (const key of ["ndfKg", "ndfMaxKg", "adfKg", "fatKg", "tdnKg"] as const) {
      const n = num(v[key]);
      if (!v[key]) continue;
      if (!Number.isFinite(n) || !(n > 0)) issue(key, "positive");
      else if (dm >= 0.5 && n >= dm) issue(key, "belowDm");
    }
    for (const key of ["calciumKg", "phosphorusKg"] as const) {
      if (v[key] && !(num(v[key]) >= 0)) issue(key, "nonNegative");
    }
    for (const key of ["rdpPct", "rupPct"] as const) {
      const n = num(v[key]);
      if (v[key] && !(n >= 0 && n <= 100)) issue(key, "pctRange");
    }
    if (v.ndfKg && v.ndfMaxKg && num(v.ndfMaxKg) < num(v.ndfKg)) issue("ndfMaxKg", "ndfMaxBelowNdf");
    if (v.calciumKg && v.phosphorusKg && dm >= 0.5 && num(v.calciumKg) + num(v.phosphorusKg) >= dm) {
      issue("calciumKg", "mineralsBelowDm");
    }
  });
export type RequirementOverrideFormValues = z.infer<typeof requirementOverrideFormSchema>;
