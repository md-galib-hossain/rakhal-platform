"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/query/keys";
import { useCursorPager } from "@/lib/hooks/use-cursor-pager";
import { financeV2Api } from "../api-v2";
import type { ListPayablesFilters, ListReceivablesFilters, SettlementPayload, UpdateFinancialAccountPayload } from "../types-v2";

const STALE_TIME = 60_000;

/** `GET /finance/accounts` — backs `AccountPicker`'s search list. */
export function useFinancialAccounts() {
  return useQuery({
    queryKey: qk.finance.accountsV2(),
    queryFn: () => financeV2Api.listAccounts(),
    staleTime: STALE_TIME,
  });
}

/** `GET /finance/accounts/farm-account` — the one account every money form pays from / into. */
export function useFarmAccount() {
  return useQuery({
    queryKey: [...qk.finance.accountsV2(), "farm-account"] as const,
    queryFn: () => financeV2Api.farmAccount(),
    staleTime: STALE_TIME,
  });
}

/** RAKHAL-356 — edit an account's name/bank-or-MFS detail. `type` is not editable (see
 * `types-v2.ts#UpdateFinancialAccountPayload`'s doc comment). */
export function useUpdateFinancialAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateFinancialAccountPayload }) => financeV2Api.updateAccount(id, dto),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: qk.finance.accountsV2() }),
  });
}

/** Set / correct the account's opening balance; the account balance and Rakhal Balance both move. */
export function useSetOpeningBalance() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: ({ id, openingBalance }: { id: string; openingBalance: number }) => financeV2Api.setOpeningBalance(id, openingBalance),
    onSuccess: () => invalidate(),
  });
}

/** Make an account the farm's primary (default) wallet — pickers pre-select it. */
export function useSetPrimaryFinancialAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeV2Api.setPrimaryAccount(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: qk.finance.accountsV2() }),
  });
}

/** RAKHAL-356 — archive (soft-delete) an account. Also invalidates the balance projection since an
 * archived account drops out of `GET /finance/balance`'s per-account list. */
export function useArchiveFinancialAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeV2Api.archiveAccount(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.finance.accountsV2() });
      void queryClient.invalidateQueries({ queryKey: qk.finance.balanceV2() });
    },
  });
}

/** RAKHAL-356 — `GET /finance/balance`. Rakhal Balance headline + Cash/Bank/MFS breakdown + the
 * receivable/payable placeholder block. */
export function useRakhalBalance() {
  return useQuery({
    queryKey: qk.finance.balanceV2(),
    queryFn: () => financeV2Api.getBalance(),
    staleTime: STALE_TIME,
  });
}

/** RAKHAL-356 — `GET /finance/transfers`, most recent first (backend orders by `transactionDate
 * desc, id desc`). */
export function useTransfers() {
  return useQuery({
    queryKey: qk.finance.transfersV2(),
    queryFn: () => financeV2Api.listTransfers(),
    staleTime: STALE_TIME,
  });
}

// ---------------------------------------------------------------------------------------------
// RAKHAL-358 — Payments, receivables, payables, allocation.
// ---------------------------------------------------------------------------------------------

/** `GET /finance/receivables`, cursor-paginated via the shared `useCursorPager` (same adapter
 * `useLedgerPagedList`/V1's `useReceivablesPagedList` use). */
export function useReceivablesV2PagedList(filters: ListReceivablesFilters) {
  return useCursorPager(
    qk.finance.receivablesV2(filters as Record<string, string | undefined>),
    (cursor, limit) => financeV2Api.listReceivables(filters, cursor, limit),
    { staleTime: STALE_TIME },
  );
}

/** The open receivables due soonest, for the Overview panel. */
export function useOpenReceivables(limit: number) {
  const filters: ListReceivablesFilters = { open: "true", sortBy: "dueDate", sortOrder: "asc" };
  return useQuery({
    queryKey: [...qk.finance.receivablesV2(filters as Record<string, string | undefined>), limit],
    queryFn: () => financeV2Api.listReceivables(filters, undefined, limit),
    staleTime: STALE_TIME,
    select: (page) => page.items,
  });
}

/** `GET /purchasing/payables`, same pager shape as `useReceivablesV2PagedList`. */
export function usePayablesV2PagedList(filters: ListPayablesFilters) {
  return useCursorPager(
    qk.finance.payablesV2(filters as Record<string, string | undefined>),
    (cursor, limit) => financeV2Api.listPayables(filters, cursor, limit),
    { staleTime: STALE_TIME },
  );
}

/** Every screen that shows money moved by a payment or an opening balance: finance (lists, balance, summary,
 * transactions, reports, aging), the sales / purchasing documents, buyer dues and the dashboard. */
function useInvalidateMoney() {
  const queryClient = useQueryClient();
  return () => {
    for (const root of ["finance", "sales", "purchasing", "buyers", "dashboard"]) {
      void queryClient.invalidateQueries({ queryKey: [root] });
    }
  };
}

/**
 * The Receive / Make Payment dialogs' single mutation: one atomic call per document. `documentId` is the sale id
 * for `RECEIVABLE` and the payable id for `PAYABLE`. The `Idempotency-Key` makes a retry safe.
 */
export function useSettlePayment(kind: "RECEIVABLE" | "PAYABLE") {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: ({ documentId, dto, idempotencyKey }: { documentId: string; dto: SettlementPayload; idempotencyKey: string }) =>
      kind === "RECEIVABLE"
        ? financeV2Api.receiveSalePayment(documentId, dto, idempotencyKey)
        : financeV2Api.paySupplier(documentId, dto, idempotencyKey),
    onSuccess: () => invalidate(),
  });
}

/** Payments applied to one document (sale id for `RECEIVABLE`, payable id for `PAYABLE`), oldest first. Disabled
 * while `documentId` is `undefined` (e.g. a closed sheet). */
export function usePaymentHistory(kind: "RECEIVABLE" | "PAYABLE", documentId: string | undefined) {
  const query = useQuery({
    queryKey: qk.finance.paymentHistoryV2(kind, documentId ?? ""),
    queryFn: () =>
      kind === "RECEIVABLE" ? financeV2Api.listSalePayments(documentId!) : financeV2Api.listPayablePayments(documentId!),
    enabled: documentId != null,
    staleTime: STALE_TIME,
  });
  const rows = useMemo(() => (query.data ?? []).map((row) => ({ ...row, amount: Number(row.amount) })), [query.data]);
  return { rows, isLoading: query.isLoading, isError: query.isError };
}
