import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api/client";
import { qk } from "@/lib/query/keys";
import { usePaymentHistory, useSettlePayment } from "./use-finance-v2";

vi.mock("@/lib/api/client", () => ({ apiFetch: vi.fn(), apiFetchPage: vi.fn() }));
const fetchMock = vi.mocked(apiFetch);

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (queryClient: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };

const dto = { financialAccountId: "acc", amount: 50, method: "CASH" as const, transactionDate: "2026-12-24" };

beforeEach(() => fetchMock.mockReset().mockResolvedValue([] as never));

describe("useSettlePayment", () => {
  it.each([
    ["RECEIVABLE", "/sales/sale-1/payments"],
    ["PAYABLE", "/purchasing/payables/pay-1/payments"],
  ] as const)("settles a %s in one idempotent call", async (kind, path) => {
    const { result } = renderHook(() => useSettlePayment(kind), { wrapper: wrap(client()) });
    const documentId = kind === "RECEIVABLE" ? "sale-1" : "pay-1";
    await act(() => result.current.mutateAsync({ documentId, dto, idempotencyKey: "key-1" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(path, { method: "POST", body: dto, headers: { "Idempotency-Key": "key-1" } });
  });

  it("refreshes the summary, transaction and report queries", async () => {
    const queryClient = client();
    const keys = [
      qk.finance.summaryPositionV2(),
      qk.finance.summaryPeriodV2("p"),
      qk.finance.recentTransactionsV2(5),
      qk.finance.transactionsListV2({}),
      qk.finance.profitLossReportV2("p"),
      qk.finance.cashFlowReportV2("p"),
      qk.finance.receivablesAgingV2(),
    ];
    for (const key of keys) queryClient.setQueryData(key, {});
    const { result } = renderHook(() => useSettlePayment("RECEIVABLE"), { wrapper: wrap(queryClient) });
    await act(() => result.current.mutateAsync({ documentId: "sale-1", dto, idempotencyKey: "k" }));
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
  });
});

describe("usePaymentHistory", () => {
  it.each([
    ["RECEIVABLE", "/sales/doc/payments"],
    ["PAYABLE", "/purchasing/payables/doc/payments"],
  ] as const)("reads one per-document route for a %s", async (kind, path) => {
    fetchMock.mockResolvedValue([{ paymentId: "p1", amount: "12.50", method: "CASH", transactionDate: "2026-12-01", referenceNumber: null, financialAccountId: "acc" }] as never);
    const { result } = renderHook(() => usePaymentHistory(kind, "doc"), { wrapper: wrap(client()) });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0].amount).toBe(12.5);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([path]);
  });
});
