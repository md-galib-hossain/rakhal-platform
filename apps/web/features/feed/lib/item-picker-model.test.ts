import { describe, expect, it } from "vitest";
import type { FeedItem } from "@/features/inventory/types";
import {
  groupItemsByClass,
  isConcentrateMix,
  isSelectableForFormulation,
  itemStockState,
  matchesSearch,
} from "./item-picker-model";

const item = (over: Partial<FeedItem> & { id: string; name: string }): FeedItem =>
  ({
    feedClass: "CONCENTRATE",
    inStock: true,
    stockStatus: "adequate",
    sourceConcentrationId: null,
    ...over,
  }) as FeedItem;

const maize = item({ id: "1", name: "Maize bran", feedClass: "CONCENTRATE", inStock: false, stockStatus: "out" });
const napier = item({ id: "2", name: "Napier grass", feedClass: "FORAGE" });
const salt = item({ id: "3", name: "Salt", feedClass: "MINERAL", stockStatus: "low" });
const mix = item({ id: "4", name: "Dairy mix", feedClass: "CONCENTRATE", sourceConcentrationId: "c1", inStock: false, stockStatus: "out" });

describe("isSelectableForFormulation", () => {
  it("is true for a zero-stock item (stock never gates formulation)", () => {
    expect(maize.inStock).toBe(false);
    expect(isSelectableForFormulation(maize)).toBe(true);
    expect(isSelectableForFormulation(mix)).toBe(true);
  });
});

describe("itemStockState", () => {
  it("reports out, low and in without hiding any item", () => {
    expect(itemStockState(maize)).toBe("out");
    expect(itemStockState(salt)).toBe("low");
    expect(itemStockState(napier)).toBe("in");
  });
});

describe("groupItemsByClass", () => {
  const all = [maize, napier, salt, mix];

  it("groups by feed class in the fixed order and keeps zero-stock items", () => {
    const groups = groupItemsByClass(all, "");
    expect(groups.map((g) => g.feedClass)).toEqual(["FORAGE", "CONCENTRATE", "MINERAL"]);
    expect(groups.find((g) => g.feedClass === "CONCENTRATE")?.items.map((i) => i.id)).toEqual(["1", "4"]);
  });

  it("filters by name, case-insensitively, and drops empty groups", () => {
    const groups = groupItemsByClass(all, "  NAPIER ");
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items[0]?.id).toBe("2");
    expect(groupItemsByClass(all, "zzz")).toEqual([]);
  });

  it("drops excluded ids", () => {
    const groups = groupItemsByClass(all, "", ["1", "2"]);
    expect(groups.flatMap((g) => g.items.map((i) => i.id))).toEqual(["4", "3"]);
  });
});

describe("matchesSearch / isConcentrateMix", () => {
  it("matches everything for an empty query", () => {
    expect(matchesSearch(salt, "")).toBe(true);
    expect(matchesSearch(salt, "pepper")).toBe(false);
  });

  it("tags a promoted concentrate item", () => {
    expect(isConcentrateMix(mix)).toBe(true);
    expect(isConcentrateMix(maize)).toBe(false);
  });
});
