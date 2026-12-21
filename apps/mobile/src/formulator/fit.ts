/**
 * Fit of a recipe against a requirement (T-20261221-galib-01). Pure TypeScript.
 *
 * Port of the server's `classifyDelta` (`apps/api/.../domain/program-fit.ts`): delta = supply / need - 1, rounded to one
 * decimal first (the number the user sees), inside the farm's band = ok, up to twice the band = warn, beyond = bad. The
 * three core nutrients use the farm's `alert*Pct` bands; every other nutrient uses the energy band (the web does the same
 * through `nutrients[].severity`). A nutrient that is not measured is "unknown", never ok.
 */
import { NUTRIENT_ORDER, type NutrientId, type NutrientTotals } from './formula-math.ts';

export type FitSeverity = 'ok' | 'warn' | 'bad';
export type FitState = FitSeverity | 'unknown' | 'none';

/** The farm's tolerance bands in percent (`GET /feed/requirement-settings` `effective.alert*Pct`). */
export interface FitBands {
  dmBelowPct: number;
  dmAbovePct: number;
  cpBelowPct: number;
  cpAbovePct: number;
  meBelowPct: number;
  meAbovePct: number;
}

/** The server defaults (also the fallback when settings cannot be read). */
export const DEFAULT_BANDS: FitBands = {
  dmBelowPct: 10,
  dmAbovePct: 10,
  cpBelowPct: 10,
  cpAbovePct: 20,
  meBelowPct: 10,
  meAbovePct: 10,
};

export interface NutrientNeed {
  /** Requirement in the same unit as the supply (kg, MJ, grams for minerals). */
  need: number;
  /** Upper limit (NDF max) in the same unit, if the requirement model has one. */
  max: number | null;
}

export type NeedMap = Partial<Record<NutrientId, NutrientNeed>>;

export interface FitRow {
  id: NutrientId;
  supply: number;
  need: number | null;
  max: number | null;
  /** (supply / need - 1) x 100, one decimal; null without a need. */
  deltaPct: number | null;
  state: FitState;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

export function classifyDelta(supply: number, need: number, belowPct: number, abovePct: number): { deltaPct: number | null; severity: FitSeverity } {
  if (!(need > 0)) return { deltaPct: null, severity: 'ok' };
  const delta = round1((supply / need - 1) * 100);
  let severity: FitSeverity = 'ok';
  if (delta < -belowPct) severity = -delta <= belowPct * 2 ? 'warn' : 'bad';
  else if (delta > abovePct) severity = delta <= abovePct * 2 ? 'warn' : 'bad';
  return { deltaPct: delta, severity };
}

function bandsFor(id: NutrientId, b: FitBands): [number, number] {
  if (id === 'dm') return [b.dmBelowPct, b.dmAbovePct];
  if (id === 'cp') return [b.cpBelowPct, b.cpAbovePct];
  return [b.meBelowPct, b.meAbovePct];
}

/** One row per nutrient, in display order. A nutrient with no requirement keeps its supply but gets no verdict. */
export function fitRows(
  totals: NutrientTotals,
  unmeasured: readonly NutrientId[],
  needs: NeedMap,
  bands: FitBands = DEFAULT_BANDS,
): FitRow[] {
  const rows: FitRow[] = [];
  for (const id of NUTRIENT_ORDER) {
    const n = needs[id];
    const supply = totals[id];
    if (!n || !(n.need > 0)) {
      rows.push({ id, supply, need: null, max: null, deltaPct: null, state: 'none' });
      continue;
    }
    if (unmeasured.includes(id)) {
      rows.push({ id, supply, need: n.need, max: n.max, deltaPct: null, state: 'unknown' });
      continue;
    }
    const [below, above] = bandsFor(id, bands);
    const { deltaPct, severity } = classifyDelta(supply, n.need, below, above);
    let state: FitState = severity;
    // NDF has a ceiling: above it is at least a warning, whatever the lower-band maths says.
    if (n.max !== null && supply > n.max && state === 'ok') state = 'warn';
    rows.push({ id, supply, need: n.need, max: n.max, deltaPct, state });
  }
  return rows;
}

const RANK: Record<FitState, number> = { none: 0, ok: 0, unknown: 1, warn: 2, bad: 3 };

/** The worst verdict among the three core nutrients (DM, CP, ME): the headline of the recipe. */
export function overallFit(rows: readonly FitRow[]): FitState {
  let worst: FitState = 'none';
  for (const r of rows) {
    if (r.id !== 'dm' && r.id !== 'cp' && r.id !== 'me') continue;
    if (RANK[r.state] > RANK[worst]) worst = r.state;
    else if (worst === 'none' && r.state === 'ok') worst = 'ok';
  }
  return worst;
}
