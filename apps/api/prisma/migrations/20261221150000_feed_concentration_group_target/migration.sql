-- W1 (T-20261221-galib-04): a TMR recipe can target an Animal Group again (live membership).
-- Reverses, for recipes only, the 2026 drop of GROUP in 20260924150000_rakhal_452_animal_group_drop_feed_group.
-- Old rows are NOT restored: recipes saved for a first cow (INDIVIDUAL) or converted to HERD stay as they are.

ALTER TYPE "FeedTargetType" ADD VALUE IF NOT EXISTS 'GROUP';

ALTER TABLE "FeedConcentration" ADD COLUMN "animalGroupId" TEXT;

ALTER TABLE "FeedConcentration"
  ADD CONSTRAINT "FeedConcentration_animalGroupId_fkey"
  FOREIGN KEY ("animalGroupId") REFERENCES "AnimalGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "FeedConcentration_farmId_animalGroupId_idx" ON "FeedConcentration"("farmId", "animalGroupId");

-- Group consistency. Compared as text: a value added by ALTER TYPE cannot be used in the same transaction.
-- GROUP needs animalGroupId and no cattleId; any other type carries no animalGroupId. (INDIVIDUAL needing a cattleId is
-- enforced in the service, not here, so legacy rows that predate that rule stay editable.)
ALTER TABLE "FeedConcentration"
  ADD CONSTRAINT "FeedConcentration_group_matches_type" CHECK (
    ("targetType"::text = 'GROUP' AND "animalGroupId" IS NOT NULL AND "cattleId" IS NULL)
    OR ("targetType"::text <> 'GROUP' AND "animalGroupId" IS NULL)
  );
