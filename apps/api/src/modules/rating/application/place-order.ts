import { Prisma } from '@prisma/client';

/**
 * The order of the scoreboard (ADR-009 "Equal scores"): one animal or farm per place, everywhere a place is shown or
 * rewarded. Both expect the rating row as `r`. Use them with `ROW_NUMBER()`, never `RANK()`.
 *
 * After score, merit and records the month's draw decides: a hash of month and ID, so it is the same on every read and
 * in every list of that month, and does not favour the same one every month.
 */
export const ANIMAL_PLACE_ORDER = Prisma.sql`
  r."score" DESC, r."tieMerit" DESC NULLS LAST, r."tieRecords" DESC NULLS LAST,
  md5(r."month" || ':' || r."cattleId"), r."cattleId"`;

export const FARM_PLACE_ORDER = Prisma.sql`
  r."score" DESC, r."litresPerCow" DESC NULLS LAST, r."loggedDays" DESC,
  md5(r."month" || ':' || r."farmId"), r."farmId"`;
