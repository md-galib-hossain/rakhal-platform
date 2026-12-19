import { describe, expect, it } from "vitest";
import type { FeedItem } from "@/features/inventory/types";
import { buildFormulationParams, FORMULATION_SEARCH_MAX } from "@/features/inventory/formulation-query";
import {
  groupItemsByClass,
  isConcentrateMix,
  isSelectableForFormulation,
  itemStockState,
  matchesSearch,
  mergeSelectedItems,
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

describe("buildFormulationParams", () => {
  it("trims, drops an empty term and keeps the class", () => {
    expect(buildFormulationParams("  maize ", "CONCENTRATE")).toEqual({ search: "maize", feedClass: "CONCENTRATE" });
    expect(buildFormulationParams("   ")).toEqual({ search: undefined, feedClass: undefined });
    expect(buildFormulationParams("", null)).toEqual({ search: undefined, feedClass: undefined });
  });

  it("caps the term at the route's 120-char limit", () => {
    const params = buildFormulationParams("x".repeat(300));
    expect(params.search).toHaveLength(FORMULATION_SEARCH_MAX);
  });
});

describe("late (beyond the first page) concentrate item", () => {
  // A farm with 3,800 items: the server's first page only holds FORAGE rows, so the promoted mix is
  // reachable only through a server-side search. The picker model must show whatever the search returns.
  const firstPage = Array.from({ length: 50 }, (_, n) => item({ id: `f${n}`, name: `Forage ${n}`, feedClass: "FORAGE" }));
  const lateMix = item({ id: "late", name: "ZZ-TEST Dairy Mix", feedClass: "CONCENTRATE", sourceConcentrationId: "c9", preparedStockKg: 45 } as never);

  it("is absent from the first page but present in the search result", () => {
    expect(groupItemsByClass(firstPage, "").flatMap((g) => g.items).some((i) => i.id === "late")).toBe(false);
    const searched = groupItemsByClass([lateMix], "").flatMap((g) => g.items);
    expect(searched.map((i) => i.id)).toEqual(["late"]);
    expect(isConcentrateMix(searched[0]!)).toBe(true);
  });

  it("stays visible once selected even when the page that holds it is not loaded", () => {
    const merged = mergeSelectedItems(firstPage, [lateMix], {});
    expect(merged).toHaveLength(51);
    expect(groupItemsByClass(merged, "").find((g) => g.feedClass === "CONCENTRATE")?.items[0]?.id).toBe("late");
  });

  it("does not add selected items that the current search or class excludes, nor duplicates", () => {
    expect(mergeSelectedItems(firstPage, [lateMix], { search: "forage" })).toBe(firstPage);
    expect(mergeSelectedItems(firstPage, [lateMix], { feedClass: "FORAGE" })).toBe(firstPage);
    expect(mergeSelectedItems([lateMix], [lateMix], {})).toHaveLength(1);
    expect(mergeSelectedItems(firstPage, [lateMix], { search: "dairy mix", feedClass: "CONCENTRATE" })).toHaveLength(51);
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
