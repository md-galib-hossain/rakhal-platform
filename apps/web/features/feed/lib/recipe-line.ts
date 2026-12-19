import type { FeedItem } from "@/features/inventory/types";
import type { EffectiveNutrition } from "./formula-math";

/** The bits of a recipe line that decide its identity (form item, API line, or payload). A line is backed
 * by exactly one of an inventory item (plus an optional pinned lot) or a prepared batch (`feedStockId`). */
export interface RecipeLineRef {
  feedItemId?: string | null;
  feedItemBatchId?: string | null;
  feedStockId?: string | null;
}

/**
 * A recipe line's key — identical to the backend's `lineKey` (`feed/domain/recipe-line.ts`). An inventory
 * item is keyed by its id (plus the pinned lot when there is one); a prepared batch by `stock:<id>`.
 * Server per-line figures and this form's rows meet on this key.
 */
export function formLineKey(line: RecipeLineRef): string {
  if (line.feedItemId) return line.feedItemBatchId ? `${line.feedItemId}:${line.feedItemBatchId}` : line.feedItemId;
  return line.feedStockId ? `stock:${line.feedStockId}` : "";
}

/**
 * The key a *distribution* line uses (`POST /feed/distributions` `items[].sourceId`, backend
 * `FeedDistributionService.create`): the item id, else the prepared batch id. Not `formLineKey` — a
 * distribution ignores the pinned lot in its key.
 */
export function distributionLineKey(line: { feed_item_id: string | null; feed_stock_id: string | null }): string {
  return line.feed_item_id ?? line.feed_stock_id ?? "";
}

/** kg in one unit of the item's stock (weight units convert through the unit itself). */
export function kgPerUnit(item: FeedItem): number | null {
  if (item.unit.dimension === "WEIGHT" && item.unit.conversionToBase != null) return item.unit.conversionToBase;
  return item.kgPerUnit;
}

/** Total available stock in kg for an inventory feed item. */
export function itemStockKg(item: FeedItem): number {
  if (item.kgEquivalent != null) return item.kgEquivalent;
  const kg = kgPerUnit(item);
  return kg && kg > 0 ? item.currentStock * kg : item.currentStock;
}

/**
 * Client-side nutrition + price of an inventory item, for the live totals preview. Formulation uses the
 * item's own nutrition profile and effective price and never its stock quantity (ADR-026), so a zero-stock
 * item computes exactly like a stocked one. A pinned lot overrides both with that lot's profile and cost.
 */
export function effectiveFromItem(item: FeedItem, batchId?: string | null): EffectiveNutrition {
  const lot = batchId ? item.batches.find((b) => b.id === batchId) : undefined;
  const n = lot ? lot.nutrition : item.nutrition;
  const kg = kgPerUnit(item);
  const pricePerKg = lot ? (kg && kg > 0 ? lot.costPerUnit / kg : 0) : (item.effectivePricePerKg ?? 0);
  return {
    dmPct: n.dmPct,
    cpPct: n.cpPct,
    meMjPerKgDm: n.meMjPerKgDm,
    fatPct: n.fatPct,
    ndfPct: n.ndfPct,
    rdpPct: n.rdpPct,
    rupPct: n.rupPct,
    starchPct: n.starchPct,
    adfPct: n.adfPct,
    calciumPct: n.calciumPct,
    phosphorusPct: n.phosphorusPct,
    tdnPct: n.tdnPct,
    pricePerKg,
  };
}

/** The per-line figures `GET /feed/concentrations/:id` returns (kg / MJ / Tk contributions). */
export interface LineFigures {
  amount_kg: number;
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  fat_kg: number;
  ndf_kg: number;
  rdp_kg: number;
  rup_kg: number;
  starch_kg: number;
  adf_kg: number;
  calcium_kg: number;
  phosphorus_kg: number;
  tdn_kg: number;
  cost_tk: number;
}

/**
 * Recovers a line's per-kg rates from the figures the server already computed for it, so an
 * edit/read-only view can preview a line without re-fetching its item. `null` when the line carries no
 * amount (nothing to divide by). Optional nutrients the lot never measured come back 0 here, not null —
 * the server's own formula math coerces them the same way (`?? 0`).
 */
export function effectiveFromFigures(line: LineFigures): EffectiveNutrition | null {
  if (line.amount_kg <= 0 || line.dm_kg <= 0) return null;
  const perDm = (kg: number) => (kg / line.dm_kg) * 100;
  return {
    dmPct: (line.dm_kg / line.amount_kg) * 100,
    cpPct: perDm(line.cp_kg),
    meMjPerKgDm: line.me_mj / line.dm_kg,
    fatPct: perDm(line.fat_kg),
    ndfPct: perDm(line.ndf_kg),
    rdpPct: line.cp_kg > 0 ? (line.rdp_kg / line.cp_kg) * 100 : 0,
    rupPct: line.cp_kg > 0 ? (line.rup_kg / line.cp_kg) * 100 : 0,
    starchPct: perDm(line.starch_kg),
    adfPct: perDm(line.adf_kg),
    calciumPct: perDm(line.calcium_kg),
    phosphorusPct: perDm(line.phosphorus_kg),
    tdnPct: perDm(line.tdn_kg),
    pricePerKg: line.cost_tk / line.amount_kg,
  };
}
