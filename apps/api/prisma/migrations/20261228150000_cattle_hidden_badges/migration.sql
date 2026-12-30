-- Which earned badges the farm hides on an animal. Empty by default, so every badge shows.
ALTER TABLE "Cattle" ADD COLUMN "hiddenBadgeCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
