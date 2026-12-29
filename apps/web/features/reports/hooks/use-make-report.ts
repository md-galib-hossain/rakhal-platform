"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/query/keys";
import { reportsApi } from "../api";
import type { ReportDetail, ReportMonth } from "../types";
import { reportMonthsKey } from "./use-report-months";

/** `POST /reports/monthly`: get or create, retry a failed month, or (`refresh`) rebuild a finished one. */
export function useMakeReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ month, refresh }: { month: string; refresh?: boolean }) => reportsApi.makeMonthly(month, refresh),
    onSuccess: ({ report }, { month }) => {
      queryClient.setQueryData<ReportDetail>(qk.reports.detail(report.id), (old) => old ?? { ...report, payload: null });
      queryClient.setQueryData<{ items: ReportMonth[] }>(reportMonthsKey, (old) =>
        old ? { items: old.items.map((m) => (m.month === month ? { month, report } : m)) } : old,
      );
      // An existing report may have been returned without its payload: fetch it.
      void queryClient.invalidateQueries({ queryKey: qk.reports.detail(report.id) });
    },
    // The server may have created the report before the request failed: ask what the month holds now.
    onError: () => void queryClient.invalidateQueries({ queryKey: reportMonthsKey }),
  });
}
