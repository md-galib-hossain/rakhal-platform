import type { FeedItemFormInput } from "./schemas";
import type { CreateFeedItemPayload, FeedItem, UpdateFeedItemPayload } from "./types";
import { profileToDraft, sameMeasured, toNutritionInput } from "./nutrition";

/** Create body. Stock is optional: without the switch no `initialStock` is sent, so the backend creates
 * a zero-stock item (no lot). The reference price is sent as `defaultCostPerUnit`. */
export function toCreatePayload(values: FeedItemFormInput): CreateFeedItemPayload {
  const withStock = values.addStock && (values.initialStock ?? 0) > 0;
  return {
    name: values.name,
    feedClass: values.feedClass,
    feedSubType: values.feedSubType,
    unitId: values.unitId,
    kgPerUnit: values.kgPerUnit,
    lowStockThreshold: values.lowStockThreshold,
    supplier: values.supplier || undefined,
    notes: values.notes || undefined,
    nutrition: toNutritionInput(values.nutrition),
    defaultCostPerUnit: values.defaultCostPerUnit,
    ...(withStock
      ? {
          initialStock: values.initialStock,
          costPerUnit: values.costPerUnit,
          purchaseDate: values.purchaseDate,
          batchCode: values.batchCode || undefined,
        }
      : {}),
  };
}

/** `PATCH /inventory/feed-items/:id` — nutrition is sent only when it was changed, and then appends a
 * new profile to the item (the old one stays in history). Stock never goes through an edit. */
export function toUpdatePayload(values: FeedItemFormInput, original: FeedItem): UpdateFeedItemPayload {
  const before = profileToDraft(original.nutrition);
  const nutritionChanged =
    !sameMeasured(values.nutrition, before) || (values.nutrition.nutritionSource ?? before.nutritionSource) !== before.nutritionSource;
  return {
    name: values.name,
    feedClass: values.feedClass,
    feedSubType: values.feedSubType,
    unitId: values.unitId,
    kgPerUnit: values.kgPerUnit,
    lowStockThreshold: values.lowStockThreshold,
    supplier: values.supplier || undefined,
    notes: values.notes || undefined,
    defaultCostPerUnit: values.defaultCostPerUnit,
    ...(nutritionChanged ? { nutrition: toNutritionInput(values.nutrition) } : {}),
  };
}

