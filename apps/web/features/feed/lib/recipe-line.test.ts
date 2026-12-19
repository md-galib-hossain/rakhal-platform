import { describe, expect, it } from "vitest";
import type { FeedItem } from "@/features/inventory/types";
import { distributionLineKey, effectiveFromFigures, effectiveFromItem, formLineKey, itemStockKg } from "./recipe-line";

const profile = (dmPct: number, cpPct: number, meMjPerKgDm: number) =>
  ({
    id: "p",
    dmPct,
    cpPct,
    meMjPerKgDm,
    moisturePct: 100 - dmPct,
    nutritionSource: "FARM_ESTIMATE",
    sourceRef: null,
    note: null,
    supersedesId: null,
    createdAt: "",
    fatPct: null,
    ndfPct: null,
    adfPct: null,
    rdpPct: null,
    rupPct: null,
    starchPct: null,
    sugarsPct: null,
    calciumPct: null,
    phosphorusPct: null,
    tdnPct: null,
  }) as const;

const lot = (id: string, stock: number, cost: number, cp: number) => ({
  id,
  batchCode: id,
  currentStock: stock,
  costPerUnit: cost,
  purchaseDate: "",
  notes: null,
  createdAt: "",
  updatedAt: "",
  nutritionProfileId: "p",
  nutrition: profile(90, cp, 10),
});

const item = (batches: ReturnType<typeof lot>[], extra: Partial<FeedItem> = {}) =>
  ({
    unit: { dimension: "WEIGHT", conversionToBase: 1 },
    kgPerUnit: null,
    nutrition: profile(88, 12, 9),
    effectivePricePerKg: 6,
    batches,
    ...extra,
  }) as unknown as FeedItem;

describe("formLineKey", () => {
  it("keys an inventory line by its item, plus the pinned lot", () => {
    expect(formLineKey({ feedItemId: "item" })).toBe("item");
    expect(formLineKey({ feedItemId: "item", feedItemBatchId: "lot" })).toBe("item:lot");
  });

  it("keys a prepared-batch line by stock:<id>, like the backend", () => {
    expect(formLineKey({ feedStockId: "s1" })).toBe("stock:s1");
    expect(formLineKey({ feedItemId: "item", feedStockId: "s1" })).toBe("item");
  });
});

describe("distributionLineKey", () => {
  it("uses the item id and falls back to the prepared batch", () => {
    expect(distributionLineKey({ feed_item_id: "item", feed_stock_id: "s1" })).toBe("item");
    expect(distributionLineKey({ feed_item_id: null, feed_stock_id: "s1" })).toBe("s1");
  });
});

describe("effectiveFromItem", () => {
  it("uses the item's own profile and effective price, never its stock", () => {
    const zeroStock = item([], { currentStock: 0, inStock: false } as Partial<FeedItem>);
    const eff = effectiveFromItem(zeroStock);
    expect(eff.dmPct).toBe(88);
    expect(eff.cpPct).toBe(12);
    expect(eff.pricePerKg).toBe(6);
  });

  it("is identical for a zero-stock and a stocked item with the same profile and price", () => {
    const a = effectiveFromItem(item([], { currentStock: 0 } as Partial<FeedItem>));
    const b = effectiveFromItem(item([lot("a", 50, 6, 12)], { currentStock: 50 } as Partial<FeedItem>));
    expect(a).toEqual(b);
  });

  it("uses a pinned lot's profile and cost instead of the item's", () => {
    const two = item([lot("a", 10, 5, 9), lot("b", 20, 8, 15)]);
    const pinned = effectiveFromItem(two, "b");
    expect(pinned.cpPct).toBe(15);
    expect(pinned.pricePerKg).toBe(8);
  });

  it("prices at 0 when the item has no kg weight and no price", () => {
    expect(effectiveFromItem(item([], { effectivePricePerKg: null } as Partial<FeedItem>)).pricePerKg).toBe(0);
  });
});

describe("effectiveFromFigures", () => {
  it("recovers per-kg rates from a server-computed line", () => {
    // 10 kg fed at 90% DM, 15% CP, ME 10, ৳80 total.
    const eff = effectiveFromFigures({
      amount_kg: 10,
      dm_kg: 9,
      cp_kg: 1.35,
      me_mj: 90,
      fat_kg: 0,
      ndf_kg: 0,
      rdp_kg: 0,
      rup_kg: 0,
      starch_kg: 0,
      adf_kg: 0,
      calcium_kg: 0,
      phosphorus_kg: 0,
      tdn_kg: 0,
      cost_tk: 80,
    });
    expect(eff?.dmPct).toBeCloseTo(90);
    expect(eff?.cpPct).toBeCloseTo(15);
    expect(eff?.meMjPerKgDm).toBeCloseTo(10);
    expect(eff?.pricePerKg).toBe(8);
  });

  it("returns null when the line has no amount to divide by", () => {
    const zero = {
      amount_kg: 0,
      dm_kg: 0,
      cp_kg: 0,
      me_mj: 0,
      fat_kg: 0,
      ndf_kg: 0,
      rdp_kg: 0,
      rup_kg: 0,
      starch_kg: 0,
      adf_kg: 0,
      calcium_kg: 0,
      phosphorus_kg: 0,
      tdn_kg: 0,
      cost_tk: 0,
    };
    expect(effectiveFromFigures(zero)).toBeNull();
  });
});

describe("itemStockKg", () => {
  it("calculates total kg based on unit conversion", () => {
    const feedItem = {
      currentStock: 10,
      kgEquivalent: null,
      unit: { dimension: "WEIGHT", conversionToBase: 25 },
      kgPerUnit: null,
    } as unknown as FeedItem;
    expect(itemStockKg(feedItem)).toBe(250);
  });

  it("prefers kgEquivalent if already set", () => {
    const feedItem = {
      currentStock: 10,
      kgEquivalent: 500,
      unit: { dimension: "WEIGHT", conversionToBase: 25 },
      kgPerUnit: null,
    } as unknown as FeedItem;
    expect(itemStockKg(feedItem)).toBe(500);
  });
});
