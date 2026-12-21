/**
 * Feed Formulator maths (T-20261221-galib-01). Pure TypeScript: no React Native imports, so `node --test` runs it.
 *
 * Same convention as the server (`apps/api/.../domain/formula-math.ts`): dry matter = as-fed x DM%, and CP, ME, NDF, fat,
 * starch, ADF, Ca, P and TDN come off the DM; RDP and RUP come off the CP. Differences from the server and the web copy,
 * on purpose (findings W6, W8, W9):
 *  - no per-line rounding: the sum is rounded once at the end, so the screen agrees with itself at any line count;
 *  - a nutrient the feed item does not measure is reported as "unmeasured", never silently 0;
 *  - minerals are in grams (a cow needs 41 g of calcium, not "0.04 kg").
 */
import type { FeedNutrition } from '../inventory/inventory-model.ts';

export type NutrientId =
  | 'dm'
  | 'cp'
  | 'me'
  | 'fat'
  | 'ndf'
  | 'adf'
  | 'tdn'
  | 'starch'
  | 'rdp'
  | 'rup'
  | 'calcium'
  | 'phosphorus';

/** The three nutrients that drive the balance score and the headline fit. */
export const CORE_NUTRIENTS: readonly NutrientId[] = ['dm', 'cp', 'me'];

/** Display order of the compact grid: core first, then the rest. */
export const NUTRIENT_ORDER: readonly NutrientId[] = [
  'dm',
  'cp',
  'me',
  'ndf',
  'fat',
  'adf',
  'tdn',
  'starch',
  'rdp',
  'rup',
  'calcium',
  'phosphorus',
];

export type NutrientUnit = 'kg' | 'MJ' | 'g';

export const NUTRIENT_UNIT: Readonly<Record<NutrientId, NutrientUnit>> = {
  dm: 'kg',
  cp: 'kg',
  me: 'MJ',
  fat: 'kg',
  ndf: 'kg',
  adf: 'kg',
  tdn: 'kg',
  starch: 'kg',
  rdp: 'kg',
  rup: 'kg',
  calcium: 'g',
  phosphorus: 'g',
};

/** One recipe line as the maths sees it. `nutrition` null = the item has no profile; `pricePerKg` null = no price known. */
export interface MathLine {
  amountKg: number;
  nutrition: FeedNutrition | null;
  pricePerKg: number | null;
}

export type NutrientTotals = Record<NutrientId, number>;

export interface FormulaResult {
  asFedKg: number;
  /** Supply per nutrient (kg, MJ, or grams for minerals), rounded once. */
  totals: NutrientTotals;
  /** Nutrients that at least one line with an amount could not measure: the total is a lower bound. */
  unmeasured: NutrientId[];
  costTk: number;
  /** Lines with an amount but no price: the cost is a lower bound when this is above 0. */
  unpricedLines: number;
}

const round = (value: number, decimals: number): number => {
  const f = 10 ** decimals;
  return Math.round(value * f + Number.EPSILON * Math.sign(value)) / f;
};

/** `fraction of DM` nutrients: [totals key, nutrition key]. */
const OFF_DM: ReadonlyArray<readonly [NutrientId, keyof FeedNutrition]> = [
  ['cp', 'cpPct'],
  ['fat', 'fatPct'],
  ['ndf', 'ndfPct'],
  ['adf', 'adfPct'],
  ['tdn', 'tdnPct'],
  ['starch', 'starchPct'],
];

function emptyTotals(): NutrientTotals {
  return { dm: 0, cp: 0, me: 0, fat: 0, ndf: 0, adf: 0, tdn: 0, starch: 0, rdp: 0, rup: 0, calcium: 0, phosphorus: 0 };
}

export function computeFormula(lines: readonly MathLine[]): FormulaResult {
  const sum = emptyTotals();
  const missing = new Set<NutrientId>();
  let asFed = 0;
  let cost = 0;
  let unpriced = 0;

  for (const line of lines) {
    const kg = line.amountKg;
    if (!(kg > 0)) continue;
    asFed += kg;
    if (line.pricePerKg === null) unpriced += 1;
    else cost += kg * line.pricePerKg;

    const n = line.nutrition;
    const dmPct = n?.dmPct ?? null;
    if (n === null || dmPct === null) {
      // Without a dry-matter figure nothing else can be placed on a DM basis.
      for (const id of NUTRIENT_ORDER) missing.add(id);
      continue;
    }
    const dm = kg * (dmPct / 100);
    sum.dm += dm;

    for (const [id, key] of OFF_DM) {
      const pct = n[key];
      if (pct === null) missing.add(id);
      else sum[id] += dm * (pct / 100);
    }
    if (n.meMjPerKgDm === null) missing.add('me');
    else sum.me += dm * n.meMjPerKgDm;

    // Minerals: % of DM, reported in grams (kg x 1000).
    if (n.calciumPct === null) missing.add('calcium');
    else sum.calcium += dm * (n.calciumPct / 100) * 1000;
    if (n.phosphorusPct === null) missing.add('phosphorus');
    else sum.phosphorus += dm * (n.phosphorusPct / 100) * 1000;

    // RDP / RUP are a share of the CP (not of the DM).
    const cp = n.cpPct === null ? null : dm * (n.cpPct / 100);
    if (cp === null || n.rdpPct === null) missing.add('rdp');
    else sum.rdp += cp * (n.rdpPct / 100);
    if (cp === null || n.rupPct === null) missing.add('rup');
    else sum.rup += cp * (n.rupPct / 100);
  }

  const totals = emptyTotals();
  for (const id of NUTRIENT_ORDER) totals[id] = round(sum[id], NUTRIENT_UNIT[id] === 'g' ? 1 : 2);
  return {
    asFedKg: round(asFed, 2),
    totals,
    unmeasured: NUTRIENT_ORDER.filter((id) => missing.has(id)),
    costTk: round(cost, 2),
    unpricedLines: unpriced,
  };
}

/** Per-line contribution of dry matter (kg): used to show each ingredient's share of the mix. */
export function lineDmKg(line: MathLine): number | null {
  const pct = line.nutrition?.dmPct ?? null;
  return pct === null || !(line.amountKg > 0) ? null : line.amountKg * (pct / 100);
}

/** Share of the dry matter that each line supplies, in percent (null where unmeasured). Sums to ~100 when all measured. */
export function dmSharesPct(lines: readonly MathLine[]): Array<number | null> {
  const dms = lines.map(lineDmKg);
  const total = dms.reduce<number>((a, b) => a + (b ?? 0), 0);
  return dms.map((v) => (v === null || total <= 0 ? null : round((v / total) * 100, 1)));
}

/**
 * Scale every amount by one factor so the dry matter meets `targetDmKg`. The same idea as the server's `normalize`, but
 * kept local so it works for any target and shows its effect at once. It balances DM only: CP and ME can still be off,
 * which the per-nutrient fit shows (finding W3). Returns the lines unchanged when the DM is zero or the target missing.
 */
export function scaleToDm(lines: readonly MathLine[], targetDmKg: number): number[] {
  const { totals } = computeFormula(lines);
  if (!(totals.dm > 0) || !(targetDmKg > 0)) return lines.map((l) => l.amountKg);
  const factor = targetDmKg / totals.dm;
  return lines.map((l) => round(l.amountKg * factor, 2));
}

/**
 * 0-100 adequacy over DM, CP and ME: the mean of min(supply / need, 1), as the server's `balanceScore`. A surplus is not
 * penalised here (it caps at 100), so the fit grid must be read next to it.
 */
export function balanceScore(totals: NutrientTotals, need: { dm: number; cp: number; me: number }): number {
  const ratio = (supply: number, req: number): number => (req > 0 ? Math.min(supply / req, 1) : 1);
  const mean = (ratio(totals.dm, need.dm) + ratio(totals.cp, need.cp) + ratio(totals.me, need.me)) / 3;
  return Math.round(mean * 100);
}

/** Nutrient percentage of the dry matter (CP % of DM etc.), for the recipe's own composition line. Null when no DM. */
export function pctOfDm(totals: NutrientTotals, id: Exclude<NutrientId, 'dm' | 'me' | 'calcium' | 'phosphorus'>): number | null {
  return totals.dm > 0 ? round((totals[id] / totals.dm) * 100, 1) : null;
}

/** Dry-matter share of the whole as-fed mix, in percent. */
export function dmPctOfAsFed(result: FormulaResult): number | null {
  return result.asFedKg > 0 ? round((result.totals.dm / result.asFedKg) * 100, 1) : null;
}
