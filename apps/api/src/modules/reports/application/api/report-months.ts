/** Calendar-month rules for monthly reports. Pure: the caller supplies the clock and the farm timezone. */
import { localDateIso } from '../../../../common/farm-time/farm-time';
import type { ReportPeriod } from '../../domain/contracts/period';
import { resolvePreset } from '../../domain/period/period-resolver';
import { addDaysYmd } from '../../domain/period/ymd';

/** Longest month list `GET /reports/months` returns. */
export const MAX_LISTED_MONTHS = 36;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The `YYYY-MM` before `month`. */
const previousMonth = (month: string): string =>
  addDaysYmd(`${month}-01`, -1).slice(0, 7);

const farmMonth = (instant: Date, timezone: string): string =>
  localDateIso(timezone, instant).slice(0, 7);

/** Finished farm-local months since the farm's creation month, newest first. */
export function finishedMonths(
  farmCreatedAt: Date,
  now: Date,
  timezone: string,
  max: number = MAX_LISTED_MONTHS,
): string[] {
  const first = farmMonth(farmCreatedAt, timezone);
  const out: string[] = [];
  let month = previousMonth(farmMonth(now, timezone));
  while (month >= first && out.length < max) {
    out.push(month);
    month = previousMonth(month);
  }
  return out;
}

/** True for a well-formed month that has finished and is not before the farm's creation month. */
export function isReportableMonth(
  month: string,
  farmCreatedAt: Date,
  now: Date,
  timezone: string,
): boolean {
  return (
    MONTH_RE.test(month) &&
    month >= farmMonth(farmCreatedAt, timezone) &&
    month < farmMonth(now, timezone)
  );
}

/** The report period of a `YYYY-MM` month (noon on the 15th is inside that month in every timezone). */
export function monthReportPeriod(
  month: string,
  timezone: string,
): ReportPeriod {
  return resolvePreset(
    'this_month',
    new Date(`${month}-15T12:00:00Z`),
    timezone,
  );
}
