import type { FeedIntakeTrendResponse } from "./types";

export interface FeedIntakeTrendSummary {
  hasLoggedData: boolean;
  loggedDaysCount: number;
  todayDmKg: number | null;
  avg7dDmKg: number | null;
  todayAsFedKg: number | null;
  avg7dAsFedKg: number | null;
}

export interface FeedIntakeTrendRow {
  date: string;
  isLogged: boolean;
  actualDmKg: number | null;
  expectedDmKg: number | null;
  netAsFedKg: number | null;
  milkL: number | null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Formats a numeric intake/milk figure to 1 decimal place, or `"—"` when missing/unlogged.
 * Never coerces `null` to `0`.
 */
export function formatTrendValue(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return round1(value).toFixed(1);
}

/**
 * Summarizes a 7-day feed intake trend response.
 * Averages are computed strictly over logged days (`is_logged === true`).
 * If `todayIso` is missing or not logged, `todayDmKg` and `todayAsFedKg` are `null`.
 */
export function summarizeFeedIntakeTrend(
  response: FeedIntakeTrendResponse | undefined,
  todayIso: string,
): FeedIntakeTrendSummary {
  const points = response?.points ?? [];
  const logged = points.filter((p) => p.is_logged);
  if (logged.length === 0) {
    return {
      hasLoggedData: false,
      loggedDaysCount: 0,
      todayDmKg: null,
      avg7dDmKg: null,
      todayAsFedKg: null,
      avg7dAsFedKg: null,
    };
  }

  const todayPoint = points.find((p) => p.date.slice(0, 10) === todayIso);
  let dmSum = 0;
  let dmCount = 0;
  let asFedSum = 0;
  let asFedCount = 0;
  for (const p of logged) {
    if (p.actual_dm_kg != null) {
      dmSum += p.actual_dm_kg;
      dmCount += 1;
    }
    if (p.net_as_fed_kg != null) {
      asFedSum += p.net_as_fed_kg;
      asFedCount += 1;
    }
  }

  return {
    hasLoggedData: true,
    loggedDaysCount: logged.length,
    todayDmKg: todayPoint?.is_logged && todayPoint.actual_dm_kg != null ? round1(todayPoint.actual_dm_kg) : null,
    avg7dDmKg: dmCount > 0 ? round1(dmSum / dmCount) : null,
    todayAsFedKg: todayPoint?.is_logged && todayPoint.net_as_fed_kg != null ? round1(todayPoint.net_as_fed_kg) : null,
    avg7dAsFedKg: asFedCount > 0 ? round1(asFedSum / asFedCount) : null,
  };
}

/**
 * Builds chronologically ordered daily rows for the 7-day feed intake trend card,
 * optionally joined with daily milk totals (`recent_milk_records`).
 * Unlogged days (`is_logged === false`) always yield `null` for feed metrics.
 */
export function buildFeedIntakeTrendRows(
  response: FeedIntakeTrendResponse,
  milkRecords?: readonly { date: string; total_l: number }[],
): FeedIntakeTrendRow[] {
  const milkByDate = new Map<string, number>();
  for (const rec of milkRecords ?? []) {
    const day = rec.date.slice(0, 10);
    milkByDate.set(day, round1((milkByDate.get(day) ?? 0) + rec.total_l));
  }

  const expectedDmKg = response.expected_dm_kg !== null ? round1(response.expected_dm_kg) : null;

  return [...response.points]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((point) => {
      const day = point.date.slice(0, 10);
      return {
        date: day,
        isLogged: point.is_logged,
        actualDmKg: point.is_logged && point.actual_dm_kg != null ? round1(point.actual_dm_kg) : null,
        expectedDmKg,
        netAsFedKg: point.is_logged && point.net_as_fed_kg != null ? round1(point.net_as_fed_kg) : null,
        milkL: milkByDate.get(day) ?? null,
      };
    });
}
