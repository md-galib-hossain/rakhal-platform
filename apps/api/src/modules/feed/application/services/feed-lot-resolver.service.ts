import { Injectable } from '@nestjs/common';
import { NutritionProfile } from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  EffectiveFeed,
  effectiveFromProfile,
} from '../../domain/effective-feed';
import { resolveKgPerUnit } from 'src/modules/inventory/application/services/unit.service';
import { effectiveCostPerUnit } from 'src/modules/inventory/domain/feed-item-price';
import { isItemLine, lineKey, RecipeLineRef } from '../../domain/recipe-line';
import { NUTRIENT_KEYS, NutritionValues } from '../../domain/nutrition-profile';

/**
 * The one place nutrition is resolved (MILESTONE 26/28, ADR-026). Nutrition always comes from an
 * immutable `NutritionProfile`: the inventory item's current profile (or a pinned lot's), or a prepared
 * batch's. Price is the item's effective price (newest lot cost, else its reference price). Nothing
 * here reads stock quantity, so a zero-stock item formulates exactly like a stocked one. Read-only.
 *
 * Nothing here filters `deletedAt`: ids come from saved recipe lines / historical distributions, which
 * must keep resolving even after an item is archived (RAKHAL-310).
 */
@Injectable()
export class FeedLotResolver {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Effective nutrition + price for recipe lines, keyed by `lineKey`: an item line takes its pinned
   * lot's profile (else the item's profile) and the item's effective price; a prepared-batch line takes
   * the batch's profile and its produced cost per kg.
   */
  async effectiveLines(
    farmId: string,
    lines: RecipeLineRef[],
  ): Promise<Map<string, EffectiveFeed>> {
    const out = new Map<string, EffectiveFeed>();

    const itemLines = lines.filter(isItemLine);
    if (itemLines.length > 0) {
      const items = await this.prisma.feedItem.findMany({
        where: {
          farmId,
          id: {
            in: [...new Set(itemLines.map((l) => l.feedItemId as string))],
          },
        },
        include: {
          unit: true,
          nutritionProfile: true,
          batches: {
            where: { deletedAt: null },
            orderBy: [{ purchaseDate: 'asc' }, { createdAt: 'asc' }],
            include: { nutritionProfile: true },
          },
        },
      });
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const l of itemLines) {
        const item = byId.get(l.feedItemId as string);
        if (!item) continue;
        const pinned = l.feedItemBatchId
          ? item.batches.find((b) => b.id === l.feedItemBatchId)
          : undefined;
        const profile = pinned?.nutritionProfile ?? item.nutritionProfile;
        const kgPerUnit = resolveKgPerUnit(item.unit, item.kgPerUnit);
        const newest = item.batches[item.batches.length - 1];
        // A pinned lot prices at its own cost; an unpinned line at the item's effective cost.
        const costPerUnit = pinned
          ? pinned.costPerUnit
          : effectiveCostPerUnit(newest?.costPerUnit, item.defaultCostPerUnit);
        out.set(
          lineKey(l),
          effectiveFromProfile(
            lineKey(l),
            profile,
            kgPerUnit && kgPerUnit > 0 ? costPerUnit / kgPerUnit : 0,
          ),
        );
      }
    }

    const stockLines = lines.filter((l) => !isItemLine(l) && l.feedStockId);
    if (stockLines.length > 0) {
      const stocks = await this.prisma.feedStock.findMany({
        where: {
          farmId,
          id: {
            in: [...new Set(stockLines.map((l) => l.feedStockId as string))],
          },
        },
        include: { nutritionProfile: true },
      });
      const byId = new Map(stocks.map((s) => [s.id, s]));
      for (const l of stockLines) {
        const s = byId.get(l.feedStockId as string);
        if (!s) continue;
        out.set(
          lineKey(l),
          effectiveFromProfile(
            lineKey(l),
            s.nutritionProfile,
            s.producedQtyKg > 0 ? s.producedCostTk / s.producedQtyKg : 0,
          ),
        );
      }
    }
    return out;
  }

  /** Effective nutrition/price of whole inventory items by id (the item's own profile, no pinned lot). */
  async effectiveItems(
    farmId: string,
    itemIds: string[],
  ): Promise<Map<string, EffectiveFeed>> {
    const ids = [...new Set(itemIds)];
    if (ids.length === 0) return new Map();
    const eff = await this.effectiveLines(
      farmId,
      ids.map((feedItemId) => ({ feedItemId })),
    );
    return eff;
  }

  /** Display names for recipe lines, keyed by `lineKey` (item name; prepared batch -> its recipe name). */
  async lineNames(
    farmId: string,
    lines: RecipeLineRef[],
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const itemIds = lines.filter(isItemLine).map((l) => l.feedItemId as string);
    const stockIds = lines
      .filter((l) => !isItemLine(l) && l.feedStockId)
      .map((l) => l.feedStockId as string);
    const [items, stocks]: [
      { id: string; name: string }[],
      { id: string; concentration: { name: string } }[],
    ] = await Promise.all([
      itemIds.length
        ? this.prisma.feedItem.findMany({
            where: { farmId, id: { in: [...new Set(itemIds)] } },
            select: { id: true, name: true },
          })
        : [],
      stockIds.length
        ? this.prisma.feedStock.findMany({
            where: { farmId, id: { in: [...new Set(stockIds)] } },
            select: { id: true, concentration: { select: { name: true } } },
          })
        : [],
    ]);
    const itemName = new Map(items.map((i) => [i.id, i.name]));
    const stockName = new Map(stocks.map((s) => [s.id, s.concentration.name]));
    for (const l of lines) {
      const name = isItemLine(l)
        ? itemName.get(l.feedItemId as string)
        : stockName.get(l.feedStockId as string);
      if (name) out.set(lineKey(l), name);
    }
    return out;
  }

  /** Immutable profile rows by id (farm-scoped — a profile from another farm resolves to nothing). */
  async profiles(
    farmId: string,
    profileIds: string[],
  ): Promise<Map<string, NutritionProfile>> {
    const ids = [...new Set(profileIds)];
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.nutritionProfile.findMany({
      where: { id: { in: ids }, farmId },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** The profile that nutrition-of-record for a purchased-feed lot comes from. */
  async batchProfile(
    farmId: string,
    batchId: string,
  ): Promise<NutritionProfile | null> {
    const batch = await this.prisma.feedItemBatch.findFirst({
      where: { id: batchId, farmId },
      include: { nutritionProfile: true },
    });
    return batch?.nutritionProfile ?? null;
  }

  /** Flattens a stored profile row to the value shape used by validation/diff/snapshots. */
  toValues(profile: NutritionProfile): NutritionValues {
    const values = {} as NutritionValues;
    for (const key of NUTRIENT_KEYS) {
      (values as unknown as Record<string, number | null>)[key] = profile[key];
    }
    return values;
  }
}
