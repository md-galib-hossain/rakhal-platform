"use client";

import { useQuery } from "@tanstack/react-query";
import { shouldRetryInfinite } from "@/lib/hooks/use-infinite-cursor-list";
import { qk } from "@/lib/query/keys";
import { reportsApi } from "../api";

export const reportMonthsKey = [...qk.reports.all(), "months"] as const;

/** `GET /reports/months`: the only list request on the screen. */
export function useReportMonths(enabled: boolean) {
  return useQuery({
    queryKey: reportMonthsKey,
    queryFn: () => reportsApi.months(),
    enabled,
    staleTime: 5 * 60_000,
    retry: shouldRetryInfinite,
  });
}
