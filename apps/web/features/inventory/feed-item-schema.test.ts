import { describe, expect, it } from "vitest";
import { feedItemFormSchema, type FeedItemFormInput } from "./schemas";
import { toCreatePayload, toUpdatePayload } from "./feed-item-payload";
import { profileToDraft } from "./nutrition";
import type { FeedItem, NutritionProfile } from "./types";

const base = {
  name: "Maize bran",
  feedClass: "CONCENTRATE" as const,
  unitId: "u1",
  nutrition: { dmPct: 88, cpPct: 12, meMjPerKgDm: 11 },
  addStock: false,
};

describe("feedItemFormSchema (Create Feed Item)", () => {
  it("accepts a zero-stock item: no stock fields at all", () => {
    expect(feedItemFormSchema.safeParse(base).success).toBe(true);
  });

  it("requires name, class, unit", () => {
    expect(feedItemFormSchema.safeParse({ ...base, name: " " }).success).toBe(false);
    expect(feedItemFormSchema.safeParse({ ...base, unitId: "" }).success).toBe(false);
    expect(feedItemFormSchema.safeParse({ ...base, feedClass: undefined }).success).toBe(false);
  });

  it("requires DM, CP and ME; the rest of the profile is optional", () => {
    expect(feedItemFormSchema.safeParse({ ...base, nutrition: { dmPct: 88, cpPct: 12 } }).success).toBe(false);
    expect(feedItemFormSchema.safeParse({ ...base, nutrition: { cpPct: 12, meMjPerKgDm: 11 } }).success).toBe(false);
    expect(feedItemFormSchema.safeParse({ ...base, nutrition: undefined }).success).toBe(false);
    const full = { ...base.nutrition, fatPct: 3, ndfPct: 30, adfPct: 20, rdpPct: 60, rupPct: 40, starchPct: 25, sugarsPct: 5, calciumPct: 0.5, phosphorusPct: 0.4, tdnPct: 70 };
    expect(feedItemFormSchema.safeParse({ ...base, nutrition: full }).success).toBe(true);
  });

  it("keeps an unmeasured nutrient null, never zero", () => {
    const parsed = feedItemFormSchema.safeParse({ ...base, nutrition: { ...base.nutrition, fatPct: null } });
    expect(parsed.success).toBe(true);
    const payload = toCreatePayload(parsed.data as FeedItemFormInput);
    expect(payload.nutrition).not.toHaveProperty("fatPct");
  });

  it("rejects out-of-range nutrition", () => {
    expect(feedItemFormSchema.safeParse({ ...base, nutrition: { ...base.nutrition, dmPct: 120 } }).success).toBe(false);
  });

  it("opening stock is optional, but once switched on it needs an amount above zero, a cost and a date", () => {
    expect(feedItemFormSchema.safeParse({ ...base, addStock: true }).success).toBe(false);
    expect(feedItemFormSchema.safeParse({ ...base, addStock: true, initialStock: 0, costPerUnit: 40, purchaseDate: "2026-12-01" }).success).toBe(false);
    expect(feedItemFormSchema.safeParse({ ...base, addStock: true, initialStock: 10, costPerUnit: 40, purchaseDate: "2026-12-01" }).success).toBe(true);
    // stock fields typed and then switched off are ignored, not validated
    expect(feedItemFormSchema.safeParse({ ...base, addStock: false, initialStock: 0 }).success).toBe(true);
  });
});

describe("toCreatePayload", () => {
  it("creates a zero-stock item by default: no initialStock, cost, date or batch code on the wire", () => {
    const payload = toCreatePayload({ ...base, defaultCostPerUnit: 35, batchCode: "ignored", initialStock: 5, costPerUnit: 9 } as FeedItemFormInput);
    expect(payload.defaultCostPerUnit).toBe(35);
    expect(payload).not.toHaveProperty("initialStock");
    expect(payload).not.toHaveProperty("costPerUnit");
    expect(payload).not.toHaveProperty("purchaseDate");
    expect(payload).not.toHaveProperty("batchCode");
    expect(payload).not.toHaveProperty("currentStock");
    expect(payload.nutrition).toMatchObject({ dmPct: 88, cpPct: 12, meMjPerKgDm: 11 });
  });

  it("sends the opening lot only when stock is switched on and above zero", () => {
    const payload = toCreatePayload({ ...base, addStock: true, initialStock: 10, costPerUnit: 40, purchaseDate: "2026-12-01", batchCode: "B1" } as FeedItemFormInput);
    expect(payload).toMatchObject({ initialStock: 10, costPerUnit: 40, purchaseDate: "2026-12-01", batchCode: "B1" });
    const off = toCreatePayload({ ...base, addStock: true, initialStock: 0 } as FeedItemFormInput);
    expect(off).not.toHaveProperty("initialStock");
  });
});

describe("toUpdatePayload", () => {
  const profile = {
    id: "p1",
    dmPct: 88,
    cpPct: 12,
    meMjPerKgDm: 11,
    moisturePct: 12,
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
  } as NutritionProfile;
  const item = { nutrition: profile } as FeedItem;

  it("leaves nutrition off an edit that did not change it (no new profile is appended)", () => {
    const payload = toUpdatePayload({ ...base, nutrition: { ...profileToDraft(profile) } } as FeedItemFormInput, item);
    expect(payload).not.toHaveProperty("nutrition");
    expect(payload).not.toHaveProperty("currentStock");
  });

  it("sends nutrition when a value changed", () => {
    const payload = toUpdatePayload({ ...base, nutrition: { ...profileToDraft(profile), cpPct: 14 } } as FeedItemFormInput, item);
    expect(payload.nutrition).toMatchObject({ cpPct: 14 });
  });
});
