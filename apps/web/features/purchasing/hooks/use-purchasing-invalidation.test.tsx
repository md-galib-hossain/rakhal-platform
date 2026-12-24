import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useSettlePayment } from "@/features/finance/hooks/use-finance-v2";
import { apiFetch } from "@/lib/api/client";
import { NetworkError } from "@/lib/api/errors";
import { useCreateExpense, useCreatePurchase, usePayPayable } from "./use-purchasing";

vi.mock("@/lib/api/client", () => ({ apiFetch: vi.fn(), apiFetchPage: vi.fn() }));

const ROOTS = ["finance", "sales", "purchasing", "buyers", "dashboard", "suppliers"];

describe("money mutations refresh money queries", () => {
  describe.each([
    ["on success", () => Promise.resolve({})],
    ["after a lost response", () => Promise.reject(new NetworkError("offline"))],
  ])("%s", (_name, answer) => {
    it.each([
      ["useSettlePayment", () => useSettlePayment("RECEIVABLE")],
      ["usePayPayable", () => usePayPayable()],
      ["useCreateExpense", () => useCreateExpense()],
      ["useCreatePurchase", () => useCreatePurchase()],
    ] as const)("%s", async (_hook, useHook) => {
      vi.mocked(apiFetch).mockImplementation(answer as never);
      const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      for (const root of ROOTS) queryClient.setQueryData([root, "x"], {});
      const { result } = renderHook(() => useHook(), {
        wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
      });
      const variables = { documentId: "d", payableId: "d", dto: {}, idempotencyKey: "k" };
      await act(() => (result.current.mutateAsync as (v: unknown) => Promise<unknown>)(variables).catch(() => undefined));
      for (const root of ROOTS) expect(queryClient.getQueryState([root, "x"])?.isInvalidated, root).toBe(true);
    });
  });
});
