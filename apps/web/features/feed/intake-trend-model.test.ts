import { describe, expect, it } from "vitest";
import {
  buildFeedIntakeTrendRows,
  formatTrendValue,
  summarizeFeedIntakeTrend,
} from "./intake-trend-model";
import type { FeedIntakeTrendResponse } from "./types";

function makeResponse(
  overrides: Partial<FeedIntakeTrendResponse> = {},
): FeedIntakeTrendResponse {
  return {
    cattle_id: "cattle-1",
    days: 7,
    expected_dm_kg: 14.5,
    points: [
      { date: "2026-11-25", offered_kg: 31, refusal_kg: 1, net_as_fed_kg: 30, actual_dm_kg: 13.2, is_logged: true },
      { date: "2026-11-26", offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
      { date: "2026-11-27", offered_kg: 32, refusal_kg: 0, net_as_fed_kg: 32, actual_dm_kg: 14.8, is_logged: true },
      { date: "2026-11-28", offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
      { date: "2026-11-29", offered_kg: 31, refusal_kg: 0, net_as_fed_kg: 31, actual_dm_kg: 14.0, is_logged: true },
      { date: "2026-11-30", offered_kg: 30, refusal_kg: 1, net_as_fed_kg: 29, actual_dm_kg: 13.0, is_logged: true },
      { date: "2026-12-01", offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
    ],
    ...overrides,
  };
}

describe("formatTrendValue", () => {
  it("formats numbers to one decimal place and renders null as em-dash", () => {
    expect(formatTrendValue(14)).toBe("14.0");
    expect(formatTrendValue(13.76)).toBe("13.8");
    expect(formatTrendValue(0)).toBe("0.0");
    expect(formatTrendValue(null)).toBe("—");
  });
});

describe("summarizeFeedIntakeTrend", () => {
  it("returns hasLoggedData=false when response is undefined or has no logged days", () => {
    expect(summarizeFeedIntakeTrend(undefined, "2026-12-01")).toEqual({
      hasLoggedData: false,
      loggedDaysCount: 0,
      todayDmKg: null,
      avg7dDmKg: null,
      todayAsFedKg: null,
      avg7dAsFedKg: null,
    });

    const unlogged = makeResponse({
      points: [
        { date: "2026-11-30", offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
        { date: "2026-12-01", offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
      ],
    });
    expect(summarizeFeedIntakeTrend(unlogged, "2026-12-01").hasLoggedData).toBe(false);
  });

  it("averages only logged days and returns null for today when today is not logged", () => {
    const summary = summarizeFeedIntakeTrend(makeResponse(), "2026-12-01");
    expect(summary.hasLoggedData).toBe(true);
    expect(summary.loggedDaysCount).toBe(4);
    expect(summary.todayDmKg).toBeNull();
    expect(summary.todayAsFedKg).toBeNull();
    // (13.2 + 14.8 + 14.0 + 13.0) / 4 = 55.0 / 4 = 13.75 -> 13.8
    expect(summary.avg7dDmKg).toBe(13.8);
    // (30 + 32 + 31 + 29) / 4 = 30.5
    expect(summary.avg7dAsFedKg).toBe(30.5);
  });

  it("includes today values when today is logged", () => {
    const summary = summarizeFeedIntakeTrend(makeResponse(), "2026-11-29");
    expect(summary.todayDmKg).toBe(14.0);
    expect(summary.todayAsFedKg).toBe(31.0);
  });
});

describe("buildFeedIntakeTrendRows", () => {
  it("sorts chronologically, maps unlogged days to null (never 0), and joins milk records", () => {
    const response = makeResponse({
      points: [
        { date: "2026-11-27", offered_kg: 32, refusal_kg: 0, net_as_fed_kg: 32, actual_dm_kg: 14.8, is_logged: true },
        { date: "2026-11-25", offered_kg: 31, refusal_kg: 1, net_as_fed_kg: 30, actual_dm_kg: 13.2, is_logged: true },
        { date: "2026-11-26", offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
      ],
    });

    const rows = buildFeedIntakeTrendRows(response, [
      { date: "2026-11-25", total_l: 18.4 },
      { date: "2026-11-27T08:00:00Z", total_l: 19.2 },
    ]);

    expect(rows).toEqual([
      {
        date: "2026-11-25",
        isLogged: true,
        actualDmKg: 13.2,
        expectedDmKg: 14.5,
        netAsFedKg: 30,
        milkL: 18.4,
      },
      {
        date: "2026-11-26",
        isLogged: false,
        actualDmKg: null,
        expectedDmKg: 14.5,
        netAsFedKg: null,
        milkL: null,
      },
      {
        date: "2026-11-27",
        isLogged: true,
        actualDmKg: 14.8,
        expectedDmKg: 14.5,
        netAsFedKg: 32,
        milkL: 19.2,
      },
    ]);
  });

  it("preserves expected_dm_kg: null and null fields on unlogged days (never coerces to 0)", () => {
    const response: FeedIntakeTrendResponse = {
      cattle_id: "cattle-2",
      days: 2,
      expected_dm_kg: null,
      points: [
        {
          date: "2026-11-30",
          offered_kg: 25,
          refusal_kg: 0,
          net_as_fed_kg: 25,
          actual_dm_kg: 11.4,
          is_logged: true,
        },
        {
          date: "2026-12-01",
          offered_kg: null,
          refusal_kg: null,
          net_as_fed_kg: null,
          actual_dm_kg: null,
          is_logged: false,
        },
      ],
    };

    const rows = buildFeedIntakeTrendRows(response);
    expect(rows).toEqual([
      {
        date: "2026-11-30",
        isLogged: true,
        actualDmKg: 11.4,
        expectedDmKg: null,
        netAsFedKg: 25,
        milkL: null,
      },
      {
        date: "2026-12-01",
        isLogged: false,
        actualDmKg: null,
        expectedDmKg: null,
        netAsFedKg: null,
        milkL: null,
      },
    ]);
  });
});
