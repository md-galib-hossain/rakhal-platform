"use client";

import { apiFetch } from "@/lib/api/client";
import { unwrapEnvelope } from "@/lib/api/envelope";
import { NetworkError } from "@/lib/api/errors";
import type { ApiEnvelope } from "@/types/api";
import { toReportApiError } from "./lib/errors";
import { fallbackReportFilename, parseContentDispositionFilename } from "./lib/filename";
import type { MonthlyReportResponse, ReportDetail, ReportDownload, ReportMonth } from "./types";

/**
 * `/reports*` (customer-api, monthly reports). Everything goes through the generic `/api/backend` proxy
 * (tokens attached server-side) EXCEPT the PDF, which is binary: the proxy always `res.json()`s the backend
 * body, so the PDF goes through the bespoke same-origin route {@link reportDownloadPath} (the same pattern as the
 * billing receipt). The browser never holds a token and no token is ever placed in a URL.
 *
 * Every 4xx is rethrown as a `ReportApiError` (an `ApiError` subclass) carrying the typed `details.reason`.
 */

/** Same-origin route handler that streams the backend PDF with auth + one refresh retry. */
export const reportDownloadPath = (id: string) => `/api/reports/${encodeURIComponent(id)}/download`;

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toReportApiError(error);
  }
}

export const reportsApi = {
  /** `GET /reports/months` (`reports.read`): finished months, newest first, each with its report if one exists. */
  months(): Promise<{ items: ReportMonth[] }> {
    return guarded(() => apiFetch<{ items: ReportMonth[] }>("/reports/months"));
  },

  /**
   * `POST /reports/monthly` (`reports.create` + plan feature `reports.generate`): get or create one month.
   * `refresh` builds a new snapshot (a report already building is returned instead).
   */
  makeMonthly(month: string, refresh?: boolean): Promise<MonthlyReportResponse> {
    return guarded(() =>
      apiFetch<MonthlyReportResponse>("/reports/monthly", { method: "POST", body: refresh ? { month, refresh } : { month } }),
    );
  },

  /** `GET /reports/:id` — `payload` is present only when COMPLETED. Unknown / other-farm / finance-hidden = 404. */
  get(id: string): Promise<ReportDetail> {
    return guarded(() => apiFetch<ReportDetail>(`/reports/${encodeURIComponent(id)}`));
  },

  /** `GET /reports/:id/download` as a Blob + filename (from Content-Disposition). Non-2xx responses carry the JSON error envelope. */
  download(id: string): Promise<ReportDownload> {
    return guarded(async () => {
      let res: Response;
      try {
        res = await fetch(reportDownloadPath(id), { method: "GET", credentials: "same-origin" });
      } catch (cause) {
        throw new NetworkError(cause);
      }
      if (!res.ok) {
        let envelope: ApiEnvelope<unknown>;
        try {
          envelope = (await res.json()) as ApiEnvelope<unknown>;
        } catch (cause) {
          throw new NetworkError(cause);
        }
        // `unwrapEnvelope` throws the ApiError for a `success:false` body; a 2xx-shaped body on a non-ok status is still a failure.
        unwrapEnvelope(envelope, res.status);
        throw new NetworkError(new Error(`Unexpected ${res.status} on report download`));
      }
      const blob = await res.blob();
      const filename = parseContentDispositionFilename(res.headers.get("content-disposition"), fallbackReportFilename(id));
      return { blob, filename };
    });
  },
};
