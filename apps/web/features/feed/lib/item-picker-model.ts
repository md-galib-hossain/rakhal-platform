import type { FeedClass, FeedItem } from "@/features/inventory/types";

/** Display order of the picker's groups (and the i18n key under `feed.*` for each heading). */
export const FEED_CLASS_ORDER: { feedClass: FeedClass; labelKey: string }[] = [
  { feedClass: "FORAGE", labelKey: "classForage" },
  { feedClass: "CONCENTRATE", labelKey: "classConcentrate" },
  { feedClass: "MINERAL", labelKey: "classMineral" },
  { feedClass: "VITAMIN", labelKey: "classVitamin" },
  { feedClass: "ADDITIVE", labelKey: "classAdditive" },
  { feedClass: "OTHER", labelKey: "classOther" },
];

/** `feed.*` i18n key of a feed class' plural label (never show the raw enum word). */
export function feedClassLabelKey(feedClass: FeedClass): string {
  return FEED_CLASS_ORDER.find((c) => c.feedClass === feedClass)?.labelKey ?? "classOther";
}

export interface PickerGroup {
  feedClass: FeedClass;
  labelKey: string;
  items: FeedItem[];
}

/**
 * Whether an item can be put in a recipe. Always true: stock never gates formulation (ADR-026) — a
 * zero-stock item is as selectable as a stocked one. Kept as a named function so every picker states the
 * rule in one place, and a test pins it.
 */
export function isSelectableForFormulation(_item: FeedItem): boolean {
  return true;
}

/** Stock badge state. `out` and `low` get an icon + text in the UI (never colour alone) but never hide or
 * disable the item. */
export type ItemStockState = "out" | "low" | "in";

export function itemStockState(item: FeedItem): ItemStockState {
  if (!item.inStock) return "out";
  return item.stockStatus === "low" ? "low" : "in";
}

/** True for the zero-stock item promoted from a finalized Concentrate Mixer ("concentrate mix" tag). */
export function isConcentrateMix(item: Pick<FeedItem, "sourceConcentrationId">): boolean {
  return item.sourceConcentrationId != null;
}

/** Case-insensitive name match; an empty query matches everything. */
export function matchesSearch(item: FeedItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || item.name.toLowerCase().includes(q);
}

/**
 * The picker only holds the pages loaded so far, so an item already in the recipe may be missing from them.
 * Append such selected items (those matching the current search and class) so a ticked item never vanishes;
 * items already loaded are left where the server put them.
 */
export function mergeSelectedItems(
  loaded: FeedItem[],
  selected: Iterable<FeedItem>,
  params: { search?: string; feedClass?: FeedClass },
): FeedItem[] {
  const have = new Set(loaded.map((i) => i.id));
  const extra: FeedItem[] = [];
  for (const item of selected) {
    if (have.has(item.id)) continue;
    if (params.feedClass && item.feedClass !== params.feedClass) continue;
    if (!matchesSearch(item, params.search ?? "")) continue;
    have.add(item.id);
    extra.push(item);
  }
  return extra.length === 0 ? loaded : [...loaded, ...extra];
}

/** Search, then group by feed class in the fixed display order; empty groups are dropped and items keep
 * their incoming (name) order inside a group. Excluded ids are removed. */
export function groupItemsByClass(items: FeedItem[], query: string, excludeIds: readonly string[] = []): PickerGroup[] {
  const excluded = new Set(excludeIds);
  const matched = items.filter((item) => !excluded.has(item.id) && matchesSearch(item, query));
  return FEED_CLASS_ORDER.map(({ feedClass, labelKey }) => ({
    feedClass,
    labelKey,
    items: matched.filter((item) => item.feedClass === feedClass),
  })).filter((group) => group.items.length > 0);
}
