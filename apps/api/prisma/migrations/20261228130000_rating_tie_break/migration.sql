-- What breaks a tie between equal scores (ADR-009 "Equal scores"). Null for rows rated before this migration.
ALTER TABLE "AnimalRatingMonth" ADD COLUMN "tieMerit" DOUBLE PRECISION, ADD COLUMN "tieRecords" INTEGER;

-- Rate every farm again on its next visit, so one re-rated animal does not pass the others only because theirs is null.
UPDATE "FarmRatingMonth" SET "ratedOn" = "ratedOn" - 1
WHERE "month" = to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM');
