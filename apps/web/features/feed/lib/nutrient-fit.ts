/**
 * Per-nutrient over/under readout next to the balance score (W3 option 1, display only).
 *
 * The balance score itself is unchanged (`balanceScore` in formula-math.ts): it caps every nutrient at 100%, so a
 * recipe 40% over on energy and 24% short on protein can still read "well balanced". This module only explains it.
 *
 * Mirrors the server's `classifyDelta` (`apps/api/.../domain/program-fit.ts`) and the mobile `fit.ts`: delta =
 * supply / need - 1, rounded to one decimal first (the number shown); inside the farm's band = ok, up to twice the
 * band = warn, beyond = bad. DM / CP / ME use the farm's `alert*Pct` bands; NDF and fat use the energy band (same as
 * mobile). A nutrient that no used line measures is "unknown" (a dash), never "ok".
 */
import type { FormulaTotals, Requirements } from "./formula-math";

export type FitSeverity = "ok" | "warn" | "bad";
export type FitState = FitSeverity | "unknown";
export type FitNutrientId = "dm" | "cp" | "me" | "ndf" | "fat";

export const FIT_NUTRIENT_ORDER: readonly FitNutrientId[] = ["dm", "cp", "me", "ndf", "fat"];

export interface FitBands {
  dmBelowPct: number;
  dmAbovePct: number;
  cpBelowPct: number;
  cpAbovePct: number;
  meBelowPct: number;
  meAbovePct: number;
}

/** Server defaults; also the fallback while settings load or fail. */
export const DEFAULT_FIT_BANDS: FitBands = {
  dmBelowPct: 10,
  dmAbovePct: 10,
  cpBelowPct: 10,
  cpAbovePct: 20,
  meBelowPct: 10,
  meAbovePct: 10,
};

/** Reads `GET /feed/requirement-settings` `effective`; any missing or non-numeric field falls back to the default. */
export function bandsFromSettings(effective: Record<string, unknown> | undefined | null): FitBands {
  const pick = (key: string, fallback: number) => {
    const v = effective?.[key];
    return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  return {
    dmBelowPct: pick("alertDryMatterBelowPct", DEFAULT_FIT_BANDS.dmBelowPct),
    dmAbovePct: pick("alertDryMatterAbovePct", DEFAULT_FIT_BANDS.dmAbovePct),
    cpBelowPct: pick("alertProteinBelowPct", DEFAULT_FIT_BANDS.cpBelowPct),
    cpAbovePct: pick("alertProteinAbovePct", DEFAULT_FIT_BANDS.cpAbovePct),
    meBelowPct: pick("alertEnergyBelowPct", DEFAULT_FIT_BANDS.meBelowPct),
    meAbovePct: pick("alertEnergyAbovePct", DEFAULT_FIT_BANDS.meAbovePct),
  };
}

export interface FitRow {
  id: FitNutrientId;
  /** (supply / need - 1) x 100 to one decimal; null when unmeasured. */
  deltaPct: number | null;
  state: FitState;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

export function classifyDelta(
  supply: number,
  need: number,
  belowPct: number,
  abovePct: number,
): { deltaPct: number; severity: FitSeverity } {
  const delta = round1((supply / need - 1) * 100);
  let severity: FitSeverity = "ok";
  if (delta < -belowPct) severity = -delta <= belowPct * 2 ? "warn" : "bad";
  else if (delta > abovePct) severity = delta <= abovePct * 2 ? "warn" : "bad";
  return { deltaPct: delta, severity };
}

function bandsFor(id: FitNutrientId, b: FitBands): [number, number] {
  if (id === "dm") return [b.dmBelowPct, b.dmAbovePct];
  if (id === "cp") return [b.cpBelowPct, b.cpAbovePct];
  return [b.meBelowPct, b.meAbovePct];
}

const SUPPLY: Record<FitNutrientId, (t: FormulaTotals) => number> = {
  dm: (t) => t.dmKg,
  cp: (t) => t.cpKg,
  me: (t) => t.meMj,
  ndf: (t) => t.ndfKg,
  fat: (t) => t.fatKg,
};
const NEED: Record<FitNutrientId, (r: Requirements) => number> = {
  dm: (r) => r.dmKg,
  cp: (r) => r.cpKg,
  me: (r) => r.meMj,
  ndf: (r) => r.ndfKg,
  fat: (r) => r.fatKg,
};

/** One row per nutrient that has a requirement (need > 0). `unmeasured` lists ids no used line measures. */
export function nutrientFitRows(
  totals: FormulaTotals,
  requirements: Requirements,
  unmeasured: ReadonlySet<FitNutrientId>,
  bands: FitBands = DEFAULT_FIT_BANDS,
): FitRow[] {
  const rows: FitRow[] = [];
  for (const id of FIT_NUTRIENT_ORDER) {
    const need = NEED[id](requirements);
    if (!(need > 0)) continue;
    if (unmeasured.has(id)) {
      rows.push({ id, deltaPct: null, state: "unknown" });
      continue;
    }
    const [below, above] = bandsFor(id, bands);
    const { deltaPct, severity } = classifyDelta(SUPPLY[id](totals), need, below, above);
    rows.push({ id, deltaPct, state: severity });
  }
  return rows;
}
