/**
 * Effective feed nutrition + price for formula math (PRD §12.1/§12.4). Pure — no framework/Prisma.
 * The nutrition always comes from an immutable `NutritionProfile` (the inventory item's current profile,
 * a pinned lot's profile, or a prepared batch's); the price is a Tk/kg figure the caller resolved
 * (newest lot cost, else the item's reference price). Nothing here depends on stock quantity.
 *
 * Nutrient basis: every `xPct` is % of dry matter EXCEPT `rdpPct`/`rupPct`, which are % of crude
 * protein (NRC/INRA convention) — `formula-math.ts` computes their kg contribution off `cp_kg`, not
 * `dm_kg`. Never blur the two bases.
 */

/** Provenance ranking mirrors `prisma/schemas/feed/feed.prisma`'s `NutritionSource` enum. */
export type NutritionSource =
  | 'REFERENCE'
  | 'MANUFACTURER'
  | 'LAB'
  | 'FARM_ESTIMATE';

/** Nullable-optional nutrient columns, as stored on a `NutritionProfile` row. */
export interface ProfileLike {
  dmPct: number;
  cpPct: number;
  meMjPerKgDm: number;
  fatPct: number | null;
  ndfPct: number | null;
  rdpPct: number | null;
  rupPct: number | null;
  starchPct: number | null;
  adfPct: number | null;
  calciumPct: number | null;
  phosphorusPct: number | null;
  tdnPct: number | null;
  nutritionSource: NutritionSource;
}

export interface EffectiveFeed {
  id: string;
  pricePerKg: number;
  dmPct: number;
  cpPct: number;
  meMjPerKgDm: number;
  fatPct: number;
  ndfPct: number;
  rdpPct: number;
  rupPct: number;
  starchPct: number;
  adfPct: number;
  calciumPct: number;
  phosphorusPct: number;
  tdnPct: number;
  nutritionSource: NutritionSource;
}

/** Formula-math shape: an unmeasured optional nutrient counts as 0 (`null` = not measured). */
export function effectiveFromProfile(
  id: string,
  profile: ProfileLike,
  pricePerKg: number,
): EffectiveFeed {
  return {
    id,
    pricePerKg,
    dmPct: profile.dmPct,
    cpPct: profile.cpPct,
    meMjPerKgDm: profile.meMjPerKgDm,
    fatPct: profile.fatPct ?? 0,
    ndfPct: profile.ndfPct ?? 0,
    rdpPct: profile.rdpPct ?? 0,
    rupPct: profile.rupPct ?? 0,
    starchPct: profile.starchPct ?? 0,
    adfPct: profile.adfPct ?? 0,
    calciumPct: profile.calciumPct ?? 0,
    phosphorusPct: profile.phosphorusPct ?? 0,
    tdnPct: profile.tdnPct ?? 0,
    nutritionSource: profile.nutritionSource,
  };
}
