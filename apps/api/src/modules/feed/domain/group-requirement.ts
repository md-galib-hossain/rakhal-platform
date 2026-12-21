import type { FitBands } from './program-fit';
import type { Requirements } from './requirements';

/**
 * Mixed-group warning for a recipe that targets an Animal Group (W1). Pure.
 *
 * A group recipe is scored against the MEAN of the members' requirements, so a high producer in a mixed group needs more
 * than the average ration gives. For each core nutrient (DM, CP, ME) the member with the highest need is compared with the
 * mean; when that member needs more than the mean by more than the farm's "below" alert band, the average ration will
 * underfeed them. This is a warning only: it never blocks saving or feeding.
 */
export type GroupNutrient = 'dm' | 'cp' | 'me';

export interface MixedGroupWarning {
  /** The nutrient with the biggest gap between the hungriest member and the mean. */
  nutrient: GroupNutrient;
  /** (max member need / mean need - 1) x 100, one decimal. */
  maxOverMeanPct: number;
  /** Members whose need exceeds the mean by more than the band on at least one core nutrient. */
  underfedMembers: number;
  memberCount: number;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

const PICK: Record<GroupNutrient, (r: Requirements) => number> = {
  dm: (r) => r.dmKg,
  cp: (r) => r.cpKg,
  me: (r) => r.meMj,
};

function belowBand(n: GroupNutrient, b: FitBands): number {
  return n === 'dm' ? b.dmBelowPct : n === 'cp' ? b.cpBelowPct : b.meBelowPct;
}

export function mixedGroupWarning(
  members: readonly Requirements[],
  bands: FitBands,
): MixedGroupWarning | null {
  const n = members.length;
  if (n < 2) return null;
  const underfed = new Array<boolean>(n).fill(false);
  let worst: { nutrient: GroupNutrient; pct: number } | null = null;
  for (const nutrient of ['dm', 'cp', 'me'] as const) {
    const needs = members.map(PICK[nutrient]);
    const mean = needs.reduce((a, b) => a + b, 0) / n;
    if (!(mean > 0)) continue;
    const band = belowBand(nutrient, bands);
    let max = 0;
    needs.forEach((need, i) => {
      const over = round1((need / mean - 1) * 100);
      if (over > band) underfed[i] = true;
      if (over > max) max = over;
    });
    if (max > band && (worst === null || max > worst.pct)) {
      worst = { nutrient, pct: max };
    }
  }
  if (!worst) return null;
  return {
    nutrient: worst.nutrient,
    maxOverMeanPct: worst.pct,
    underfedMembers: underfed.filter(Boolean).length,
    memberCount: n,
  };
}
