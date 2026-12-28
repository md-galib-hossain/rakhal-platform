-- What breaks a tie between equal scores (ADR-009 "Equal scores"). Null for rows rated before this migration.
ALTER TABLE "AnimalRatingMonth" ADD COLUMN "tieMerit" DOUBLE PRECISION, ADD COLUMN "tieRecords" INTEGER;
