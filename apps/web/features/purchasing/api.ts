"use client";

import { apiFetch, apiFetchPage } from "@/lib/api/client";
import type { CursorPage } from "@/types/api";
import type {
  CreatePurchasePayload,
  Expense,
  ExpenseListRow,
  ExpensesListFilters,
  PayablePayment,
  PayPayablePayload,
  Purchase,
  PurchaseListRow,
  PurchasingListFilters,
  PurchasingSummary,
  RecordExpensePayload,
} from "./types";

/**
 * RAKHAL-391 (MILESTONE 22) — Purchasing API functions, rewritten onto the v2 cursor+filter list
 * routes RAKHAL-375 shipped (`ListPurchasesQueryDto`/`ListExpensesQueryDto`, both
 * `CursorPaginationQueryDto` subclasses) + the new `GET /purchasing/summary?from&to`
 * (`PurchasingSummaryService`). Confirmed against `purchase.controller.ts`/`expense.controller.ts`/
 * `purchasing-summary.controller.ts` directly, not guessed. `listPurchases`/`listExpenses` now use
 * `apiFetchPage` — RAKHAL-359's old plain-array note no longer applies.
 */
export const purchasingApi = {
  /** Every create / pay carries an `Idempotency-Key`, so a double click or a retry after a lost response never posts twice. */
  createExpense(dto: RecordExpensePayload, idempotencyKey: string): Promise<Expense> {
    return apiFetch<Expense>("/purchasing/expenses", { method: "POST", body: dto, headers: { "Idempotency-Key": idempotencyKey } });
  },
  listExpenses(filters: ExpensesListFilters, cursor: string | undefined, limit = 20): Promise<CursorPage<ExpenseListRow>> {
    return apiFetchPage<ExpenseListRow>("/purchasing/expenses", { searchParams: { ...filters, cursor, limit } });
  },
  findExpense(id: string): Promise<Expense> {
    return apiFetch<Expense>(`/purchasing/expenses/${id}`);
  },

  createPurchase(dto: CreatePurchasePayload, idempotencyKey: string): Promise<Purchase> {
    return apiFetch<Purchase>("/purchasing/purchases", { method: "POST", body: dto, headers: { "Idempotency-Key": idempotencyKey } });
  },
  listPurchases(filters: PurchasingListFilters, cursor: string | undefined, limit = 20): Promise<CursorPage<PurchaseListRow>> {
    return apiFetchPage<PurchaseListRow>("/purchasing/purchases", { searchParams: { ...filters, cursor, limit } });
  },
  findPurchase(id: string): Promise<Purchase> {
    return apiFetch<Purchase>(`/purchasing/purchases/${id}`);
  },

  /** `GET /purchasing/summary?from&to` (RAKHAL-375) — the "This Month Summary" panel. */
  getSummary(from: string, to: string): Promise<PurchasingSummary> {
    return apiFetch<PurchasingSummary>("/purchasing/summary", { searchParams: { from, to } });
  },

  /** `GET /purchasing/payables/:id/payments` — one payable's payment history, oldest first, in one request. */
  listPayablePayments(payableId: string): Promise<PayablePayment[]> {
    return apiFetch<PayablePayment[]>(`/purchasing/payables/${payableId}/payments`);
  },
  /** `POST /purchasing/payables/:id/payments` — pays a purchase or expense payable atomically (payment, allocation and
   * ledger in one transaction; needs `purchasing.create`). Replaces the two-step `/finance/payments` + `/allocations`. */
  payPayable(payableId: string, dto: PayPayablePayload, idempotencyKey: string): Promise<unknown> {
    return apiFetch<unknown>(`/purchasing/payables/${payableId}/payments`, {
      method: "POST",
      body: dto,
      headers: { "Idempotency-Key": idempotencyKey },
    });
  },

  /** `POST /purchasing/purchases/:id/void` (RAKHAL-377) — `finance.reverse`. Refuses if the
   * purchase's payable has any allocation (surfaced via `ApiError.message`). */
  voidPurchase(id: string): Promise<Purchase> {
    return apiFetch<Purchase>(`/purchasing/purchases/${id}/void`, { method: "POST" });
  },
  /** `POST /purchasing/expenses/:id/void` (RAKHAL-377) — same rule as `voidPurchase`. */
  voidExpense(id: string): Promise<Expense> {
    return apiFetch<Expense>(`/purchasing/expenses/${id}/void`, { method: "POST" });
  },
};
