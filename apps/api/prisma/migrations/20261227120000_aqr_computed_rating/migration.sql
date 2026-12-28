-- ADR-009: AQR becomes a rating computed from records. Hand-written (`migrate dev` asks to reset).

-- Old values are totals of add-only points on a different scale. Clear them so no screen mixes the two; the next refresh
-- fills in real ratings. How each old score came about stays in the immutable "ActivityLog".
ALTER TABLE "Cattle" ALTER COLUMN "aqrScore" DROP DEFAULT;
UPDATE "Cattle" SET "aqrScore" = NULL WHERE "aqrScore" IS NOT NULL;

CREATE TABLE "AnimalRatingMonth" (
    "cattleId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "litresPerDay" DOUBLE PRECISION,
    "ratedOn" DATE NOT NULL,
    CONSTRAINT "AnimalRatingMonth_pkey" PRIMARY KEY ("cattleId", "month")
);
CREATE INDEX "AnimalRatingMonth_month_category_score_idx" ON "AnimalRatingMonth"("month", "category", "score");
CREATE INDEX "AnimalRatingMonth_farmId_month_category_score_idx" ON "AnimalRatingMonth"("farmId", "month", "category", "score");

CREATE TABLE "FarmRatingMonth" (
    "farmId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "milkPoints" DOUBLE PRECISION NOT NULL,
    "healthPoints" DOUBLE PRECISION NOT NULL,
    "breedingPoints" DOUBLE PRECISION NOT NULL,
    "recordPoints" DOUBLE PRECISION NOT NULL,
    "litresPerCow" DOUBLE PRECISION,
    "loggedDays" INTEGER NOT NULL,
    "streakDays" INTEGER NOT NULL,
    "animals" INTEGER NOT NULL,
    "herdSize" TEXT NOT NULL,
    "ratedOn" DATE NOT NULL,
    CONSTRAINT "FarmRatingMonth_pkey" PRIMARY KEY ("farmId", "month")
);
CREATE INDEX "FarmRatingMonth_month_herdSize_score_idx" ON "FarmRatingMonth"("month", "herdSize", "score");

CREATE TABLE "RatingBadge" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "cattleId" TEXT,
    "code" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RatingBadge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RatingBadge_farmId_code_subjectKey_key" ON "RatingBadge"("farmId", "code", "subjectKey");
CREATE INDEX "RatingBadge_farmId_earnedAt_idx" ON "RatingBadge"("farmId", "earnedAt");
CREATE INDEX "RatingBadge_cattleId_idx" ON "RatingBadge"("cattleId");

ALTER TABLE "AnimalRatingMonth" ADD CONSTRAINT "AnimalRatingMonth_cattleId_fkey" FOREIGN KEY ("cattleId") REFERENCES "Cattle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AnimalRatingMonth" ADD CONSTRAINT "AnimalRatingMonth_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FarmRatingMonth" ADD CONSTRAINT "FarmRatingMonth_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RatingBadge" ADD CONSTRAINT "RatingBadge_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RatingBadge" ADD CONSTRAINT "RatingBadge_cattleId_fkey" FOREIGN KEY ("cattleId") REFERENCES "Cattle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
