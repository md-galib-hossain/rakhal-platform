-- M28: inventory FeedItem ("Forage") becomes the single source of feed definitions.
-- Removes FeedIngredient / FeedIngredientOverride and every reference to them. Hand-written (not
-- `migrate dev`) so existing data is carried over where feasible. Safe to run on a populated DB.
-- Starter-catalogue items for EXISTING farms are created by `prisma/backfill-starter-feed-items.ts`
-- (run once after this migration; idempotent).

-- ---------------------------------------------------------------------------------------------
-- 1. Forage: new columns (nullable first), profile backfill, price backfill
-- ---------------------------------------------------------------------------------------------
ALTER TABLE "Forage"
  ADD COLUMN "nutritionProfileId" TEXT,
  ADD COLUMN "defaultCostPerUnit" DOUBLE PRECISION,
  ADD COLUMN "sourceConcentrationId" TEXT;

-- 1a. the item's previous default profile
UPDATE "Forage" SET "nutritionProfileId" = "defaultNutritionProfileId"
WHERE "nutritionProfileId" IS NULL AND "defaultNutritionProfileId" IS NOT NULL;

-- 1b. else the profile of its head lot (oldest lot with stock, else newest lot)
UPDATE "Forage" f SET "nutritionProfileId" = h."nutritionProfileId"
FROM (
  SELECT DISTINCT ON (b."feedItemId") b."feedItemId", b."nutritionProfileId"
  FROM "FeedItemBatch" b
  WHERE b."deletedAt" IS NULL
  ORDER BY b."feedItemId", (b."currentStock" > 0) DESC,
           CASE WHEN b."currentStock" > 0 THEN b."purchaseDate" END ASC,
           b."purchaseDate" DESC, b."createdAt" DESC
) h
WHERE f."id" = h."feedItemId" AND f."nutritionProfileId" IS NULL;

-- 1c. else a fresh profile built from the linked ingredient (+ the farm's override), else a neutral
--     placeholder (dm 100 / cp 0 / me 0 — the old "quick-add" convention).
CREATE TEMP TABLE "_m28_profile_map" AS
SELECT f."id" AS "feedItemId", gen_random_uuid()::text AS "profileId"
FROM "Forage" f WHERE f."nutritionProfileId" IS NULL;

INSERT INTO "NutritionProfile" (
  "id", "farmId", "dmPct", "cpPct", "meMjPerKgDm", "fatPct", "ndfPct", "adfPct", "rdpPct", "rupPct",
  "starchPct", "sugarsPct", "calciumPct", "phosphorusPct", "tdnPct",
  "nutritionSource", "note", "createdBy", "createdAt"
)
SELECT m."profileId", f."farmId",
  COALESCE(o."customDmPct", i."dmPct", 100),
  COALESCE(o."customCpPct", i."cpPct", 0),
  COALESCE(o."customMeMjPerKgDm", i."meMjPerKgDm", 0),
  COALESCE(o."customFatPct", i."fatPct"),
  COALESCE(o."customNdfPct", i."ndfPct"),
  COALESCE(o."customAdfPct", i."adfPct"),
  COALESCE(o."customRdpPct", i."rdpPct"),
  COALESCE(o."customRupPct", i."rupPct"),
  COALESCE(o."customStarchPct", i."starchPct"),
  i."sugarsPct",
  COALESCE(o."customCalciumPct", i."calciumPct"),
  COALESCE(o."customPhosphorusPct", i."phosphorusPct"),
  COALESCE(o."customTdnPct", i."tdnPct"),
  'FARM_ESTIMATE'::"NutritionSource",
  CASE WHEN i."id" IS NULL THEN 'Placeholder created by the inventory single-source migration.'
       ELSE 'Carried over from the retired ingredient catalogue.' END,
  f."createdBy", NOW()
FROM "_m28_profile_map" m
JOIN "Forage" f ON f."id" = m."feedItemId"
LEFT JOIN "FeedIngredient" i ON i."id" = f."ingredientId"
LEFT JOIN "FeedIngredientOverride" o ON o."ingredientId" = f."ingredientId" AND o."farmId" = f."farmId";

UPDATE "Forage" f SET "nutritionProfileId" = m."profileId"
FROM "_m28_profile_map" m WHERE m."feedItemId" = f."id";

DROP TABLE "_m28_profile_map";

-- 1d. reference price per unit from the linked ingredient (override wins); kg units price 1:1,
--     other units need kgPerUnit, otherwise the price is left null (newest lot cost still applies).
UPDATE "Forage" f SET "defaultCostPerUnit" = p."pricePerKg" * COALESCE(f."kgPerUnit", CASE WHEN u."symbol" = 'kg' THEN 1 END)
FROM (
  SELECT f2."id" AS "feedItemId", COALESCE(o."customPricePerKg", i."currentPricePerKg") AS "pricePerKg"
  FROM "Forage" f2
  JOIN "FeedIngredient" i ON i."id" = f2."ingredientId"
  LEFT JOIN "FeedIngredientOverride" o ON o."ingredientId" = f2."ingredientId" AND o."farmId" = f2."farmId"
) p, "Unit" u
WHERE p."feedItemId" = f."id" AND u."id" = f."unitId"
  AND COALESCE(f."kgPerUnit", CASE WHEN u."symbol" = 'kg' THEN 1 END) IS NOT NULL;

ALTER TABLE "Forage" ALTER COLUMN "nutritionProfileId" SET NOT NULL;

-- ---------------------------------------------------------------------------------------------
-- 2. Promoted-concentrate ingredients become zero-stock CONCENTRATE FeedItems (kg, system unit)
-- ---------------------------------------------------------------------------------------------
CREATE TEMP TABLE "_m28_promoted_map" AS
SELECT i."id" AS "ingredientId", gen_random_uuid()::text AS "itemId", gen_random_uuid()::text AS "profileId"
FROM "FeedIngredient" i
JOIN "FeedConcentration" c ON c."id" = i."sourceConcentrationId"
WHERE i."sourceConcentrationId" IS NOT NULL AND i."farmId" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "Unit" u WHERE u."symbol" = 'kg' AND u."farmId" IS NULL);

INSERT INTO "NutritionProfile" (
  "id", "farmId", "dmPct", "cpPct", "meMjPerKgDm", "fatPct", "ndfPct", "adfPct", "rdpPct", "rupPct",
  "starchPct", "sugarsPct", "calciumPct", "phosphorusPct", "tdnPct", "nutritionSource", "note", "createdBy", "createdAt"
)
SELECT m."profileId", i."farmId", i."dmPct", i."cpPct", i."meMjPerKgDm", i."fatPct", i."ndfPct", i."adfPct",
  i."rdpPct", i."rupPct", i."starchPct", i."sugarsPct", i."calciumPct", i."phosphorusPct", i."tdnPct",
  'REFERENCE'::"NutritionSource", 'Computed from the concentrate recipe.', c."createdBy", NOW()
FROM "_m28_promoted_map" m
JOIN "FeedIngredient" i ON i."id" = m."ingredientId"
JOIN "FeedConcentration" c ON c."id" = i."sourceConcentrationId"
-- one promoted item per concentration (unique link): take the newest ingredient row only
WHERE i."id" = (
  SELECT i2."id" FROM "FeedIngredient" i2
  WHERE i2."sourceConcentrationId" = i."sourceConcentrationId" ORDER BY i2."updatedAt" DESC, i2."id" LIMIT 1
);

INSERT INTO "Forage" (
  "id", "farmId", "name", "feedClass", "feedSubType", "unitId", "lowStockThreshold", "nutritionProfileId",
  "defaultCostPerUnit", "sourceConcentrationId", "deletedAt", "createdBy", "createdAt", "updatedAt"
)
SELECT m."itemId", i."farmId", i."nameEn", 'CONCENTRATE'::"FeedClass", 'COMPOUND_PELLET'::"FeedSubType",
  (SELECT u."id" FROM "Unit" u WHERE u."symbol" = 'kg' AND u."farmId" IS NULL ORDER BY u."id" LIMIT 1),
  0, m."profileId", i."currentPricePerKg", i."sourceConcentrationId",
  COALESCE(i."deletedAt", c."deletedAt"), c."createdBy", NOW(), NOW()
FROM "_m28_promoted_map" m
JOIN "FeedIngredient" i ON i."id" = m."ingredientId"
JOIN "FeedConcentration" c ON c."id" = i."sourceConcentrationId"
WHERE i."id" = (
  SELECT i2."id" FROM "FeedIngredient" i2
  WHERE i2."sourceConcentrationId" = i."sourceConcentrationId" ORDER BY i2."updatedAt" DESC, i2."id" LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM "Forage" x WHERE x."sourceConcentrationId" = i."sourceConcentrationId");

DROP TABLE "_m28_promoted_map";

-- ---------------------------------------------------------------------------------------------
-- 3. Recipe lines: ingredient-only lines are re-pointed at inventory items, or removed
-- ---------------------------------------------------------------------------------------------
-- 3a. promoted ingredient -> its new item
UPDATE "FeedConcentrationItem" ci SET "feedItemId" = f."id"
FROM "FeedIngredient" i, "Forage" f
WHERE ci."ingredientId" = i."id" AND ci."feedItemId" IS NULL AND ci."feedStockId" IS NULL
  AND i."sourceConcentrationId" IS NOT NULL AND f."sourceConcentrationId" = i."sourceConcentrationId";

-- 3b. catalogue ingredient -> the farm's oldest live item linked to it
UPDATE "FeedConcentrationItem" ci SET "feedItemId" = (
  SELECT f."id" FROM "Forage" f
  JOIN "FeedConcentration" c ON c."id" = ci."concentrationId"
  WHERE f."ingredientId" = ci."ingredientId" AND f."farmId" = c."farmId" AND f."deletedAt" IS NULL
  ORDER BY f."createdAt" ASC LIMIT 1
)
WHERE ci."ingredientId" IS NOT NULL AND ci."feedItemId" IS NULL AND ci."feedStockId" IS NULL;

-- 3c. anything still unresolved is lost (owner-accepted)
DELETE FROM "FeedConcentrationItem" WHERE "feedItemId" IS NULL AND "feedStockId" IS NULL;

-- 3d. distribution history keeps its snapshot, re-keyed to the inventory item when one is linked
ALTER TABLE "FeedDistributionItem" RENAME COLUMN "ingredientId" TO "sourceId";
ALTER TABLE "FeedDistributionItem" RENAME COLUMN "ingredientName" TO "feedName";
ALTER INDEX "FeedDistributionItem_ingredientId_idx" RENAME TO "FeedDistributionItem_sourceId_idx";

UPDATE "FeedDistributionItem" di SET "sourceId" = COALESCE((
  SELECT f."id" FROM "Forage" f
  JOIN "FeedDistribution" d ON d."id" = di."distributionId"
  WHERE f."ingredientId" = di."sourceId" AND f."farmId" = d."farmId"
  ORDER BY f."createdAt" ASC LIMIT 1
), di."sourceId");

-- ---------------------------------------------------------------------------------------------
-- 4. Drop everything ingredient-shaped
-- ---------------------------------------------------------------------------------------------
ALTER TABLE "FeedConcentrationItem" DROP CONSTRAINT "FeedConcentrationItem_ingredientId_fkey";
ALTER TABLE "FeedIngredient" DROP CONSTRAINT "FeedIngredient_farmId_fkey";
ALTER TABLE "FeedIngredient" DROP CONSTRAINT "FeedIngredient_sourceConcentrationId_fkey";
ALTER TABLE "FeedIngredientOverride" DROP CONSTRAINT "FeedIngredientOverride_farmId_fkey";
ALTER TABLE "FeedIngredientOverride" DROP CONSTRAINT "FeedIngredientOverride_ingredientId_fkey";
ALTER TABLE "Forage" DROP CONSTRAINT "Forage_defaultNutritionProfileId_fkey";
ALTER TABLE "Forage" DROP CONSTRAINT "Forage_ingredientId_fkey";

DROP INDEX "FeedConcentrationItem_ingredientId_idx";
DROP INDEX "Forage_defaultNutritionProfileId_idx";
DROP INDEX "Forage_ingredientId_idx";

ALTER TABLE "FeedConcentrationItem" DROP COLUMN "ingredientId";
ALTER TABLE "Forage" DROP COLUMN "defaultNutritionProfileId", DROP COLUMN "ingredientId";
ALTER TABLE "NutritionProfile" DROP COLUMN "copiedFromIngredientId";

DROP TABLE "FeedIngredient";
DROP TABLE "FeedIngredientOverride";
DROP TYPE "FeedNutrientGroup";

CREATE UNIQUE INDEX "Forage_sourceConcentrationId_key" ON "Forage"("sourceConcentrationId");
CREATE INDEX "Forage_nutritionProfileId_idx" ON "Forage"("nutritionProfileId");
ALTER TABLE "Forage" ADD CONSTRAINT "Forage_nutritionProfileId_fkey" FOREIGN KEY ("nutritionProfileId") REFERENCES "NutritionProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Forage" ADD CONSTRAINT "Forage_sourceConcentrationId_fkey" FOREIGN KEY ("sourceConcentrationId") REFERENCES "FeedConcentration"("id") ON DELETE SET NULL ON UPDATE CASCADE;
