import {
  DEFAULT_FARM_TIMEZONE,
  localDateIso,
} from 'src/common/farm-time/farm-time';

/**
 * A season is a calendar month in Bangladesh time for every farm, whatever its own timezone, so all farms start and
 * finish together.
 */
export const seasonOf = (now: Date): string =>
  localDateIso(DEFAULT_FARM_TIMEZONE, now).slice(0, 7);

export function previousSeason(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}

/** Days left in the running season, today included. */
export function seasonDaysLeft(now: Date): number {
  const [y, m, d] = localDateIso(DEFAULT_FARM_TIMEZONE, now)
    .split('-')
    .map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate() - d + 1;
}
