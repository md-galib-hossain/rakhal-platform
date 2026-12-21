# ADR-026: Inventory `FeedItem` is the single source of feed definitions

Status: accepted (owner decision 2026-12-19, claim `T-20261219-galib-01`, milestone 28). Builds on the
nutrition-profile work of milestone 26 (immutable `NutritionProfile`, per-lot profiles).

## Context

Feed was defined twice: a global/farm `FeedIngredient` catalogue (nutrition + price, used by the Concentrate
Mixer, TMR and Feed Formulator) and the inventory `FeedItem` (what the farm buys and stocks). Keeping them in
step needed copy, resync and "differs from catalogue" machinery, and a recipe could not use an item the farm
had run out of.

## Decision

1. `FeedIngredient`, `FeedIngredientOverride`, farm custom ingredients and the catalogue are removed
   (schema, services, routes, admin controller, OpenAPI, clients, seeds, tests).
2. `FeedItem` (table `Forage`) is the only feed definition. Its existence does not depend on stock; stock lives
   on `FeedItemBatch.currentStock`. Zero stock never deletes, deactivates or hides an item.
3. Nutrition reuses `NutritionProfile`. `FeedItem.nutritionProfileId` is required. Editing an item's nutrition
   appends a profile (supersedes the old one) and repoints the item. A lot defaults to the item's profile.
4. `FeedItem.defaultCostPerUnit` is the reference price (Tk per item unit, same basis as `FeedItemBatch.costPerUnit`).
   Effective price = newest live lot cost, else the default. Price per kg = effective / kg-per-unit.
5. Recipe lines (Concentrate Mixer, TMR, Formulator) reference only `feedItemId` or `feedStockId`. Formulation is
   virtual and works with zero stock. Finalize and quick feed still deduct real stock and fail clearly on a shortfall
   (`GET /feed/concentrations/:id/inventory-check`).
6. A finalized Concentrate Mixer is published as a zero-stock `FeedItem` (class CONCENTRATE, unique
   `sourceConcentrationId`), profile and price computed from the recipe and kept in sync on every save. The
   old `sourceConcentrationVersion` / `isLatestVersion` mechanics are gone. The prepared batch is still a `FeedStock`.
7. The starter catalogue is seed data only (`inventory/domain/starter-feed-catalogue.ts`): zero-stock items with a
   profile and a seeded price, created for new farms at creation, for existing farms by the one-off
   `prisma/backfill-starter-feed-items.ts`, and by `pnpm seed`. No job, no new infrastructure.

## Consequences

- Breaking API change for web and mobile (see the claim notes). `FeedDistributionItem.ingredientId/ingredientName`
  became `sourceId/feedName` (a plain snapshot; no FK).
- Old formulas that used custom ingredients were remapped where a farm item existed, otherwise dropped (owner accepted).
- Migration `20261219120000_inventory_feed_single_source` is hand-written; apply with `prisma db execute` then
  `migrate resolve --applied`.

### Note 2026-12-19 (live web test fixes, additive)
- `GET /inventory/feed-items/formulation` is no longer capped silently. Optional query: `search` (name contains, case-insensitive), `feedClass`, `limit` (1..500, default 500), `cursor`. Order stays feed class, name, id; keyset-paginated. Response is the usual paginated envelope (`data` is still the item array, plus `meta.hasNextPage` / `meta.endCursor`), so a client sending no params gets the same `data` and can see truncation.
- A promoted concentrate item (`sourceConcentrationId` set) now reports its prepared batches: new field `preparedStockKg` (sum of live `FeedStock.currentStockKg` of that concentrate; `null` for other items), counted into `currentStock` (converted by kg-per-unit), `inStock`, `stockStatus`, `kgEquivalent` in detail, list, formulation and mutation responses (one grouped query per page). Known gap: the list `stock=` filter still derives from purchased lots only.

## Note 2026-12-21: recipes may target an Animal Group again (T-20261221-galib-04)

RAKHAL-452 moved feed targets from a dedicated feed group to `AnimalGroup` and, for recipes, converted GROUP targets to HERD. This note reverses that part for recipes only: `FeedTargetType` has `GROUP` again, with `FeedConcentration.animalGroupId`. The requirement of a group recipe is the mean of its current members' per-cow requirements, computed on read and never stored, so membership changes are picked up without editing the recipe. Rows converted to HERD in 2026, and recipes saved for a group's first cow, are not restored. Feed Plan assignments already supported GROUP and are unchanged.
