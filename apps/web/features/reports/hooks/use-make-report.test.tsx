import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { reportsApi } from "../api";
import { useMakeReport } from "./use-make-report";
import { reportMonthsKey } from "./use-report-months";

vi.mock("../api", () => ({ reportsApi: { makeMonthly: vi.fn() } }));

describe("useMakeReport", () => {
  it("re-reads the months when the request fails", async () => {
    vi.mocked(reportsApi.makeMonthly).mockRejectedValue(new Error("offline"));
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useMakeReport(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    act(() => result.current.mutate({ month: "2025-12", refresh: true }));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(reportsApi.makeMonthly).toHaveBeenCalledWith("2025-12", true);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: reportMonthsKey });
  });
});
