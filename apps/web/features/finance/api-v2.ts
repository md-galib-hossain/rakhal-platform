"use client";

import { apiFetch, apiFetchPage } from "@/lib/api/client";
import type { CursorPage } from "@/types/api";
import type {
  DocumentPayment,
  FinancialAccount,
  ListPayablesFilters,
  ListReceivablesFilters,
  Payable,
  RakhalBalanceResult,
  Receivable,
  SettlementPayload,
  Transfer,
  UpdateFinancialAccountPayload,
} from "./types-v2";

/**
 * RAKHAL-355 — Finance V2 API functions, live against the real backend (`GET`/`POST
 * /finance/accounts`, RAKHAL-335 — done, not a mock). Kept in a separate file from `./api.ts` for
 * the same reason as `./types-v2.ts` — V1's `api.ts` is frozen alongside the rest of
 * `features/finance/**`, and `-v2` mirrors the backend's own module folder name.
 */
export const financeV2Api = {
  /** `GET /finance/accounts` — not paginated (a farm's Cash/Bank/MFS account list is small; the
   * backend route itself returns a plain array via `findAll`, not a cursor page). */
  listAccounts(): Promise<FinancialAccount[]> {
    return apiFetch<FinancialAccount[]>("/finance/accounts");
  },
  /** `GET /finance/accounts/farm-account` — the farm's one account (created as "Main Wallet" on first use). */
  farmAccount(): Promise<FinancialAccount> {
    return apiFetch<FinancialAccount>("/finance/accounts/farm-account");
  },
  /** `PATCH /finance/accounts/:id` — RAKHAL-356. `type` is immutable, not part of the DTO. */
  updateAccount(id: string, dto: UpdateFinancialAccountPayload): Promise<FinancialAccount> {
    return apiFetch<FinancialAccount>(`/finance/accounts/${id}`, { method: "PATCH", body: dto });
  },
  /** `PATCH /finance/accounts/:id/opening-balance` — reverses + reposts the opening posting. */
  setOpeningBalance(id: string, openingBalance: number): Promise<FinancialAccount> {
    return apiFetch<FinancialAccount>(`/finance/accounts/${id}/opening-balance`, { method: "PATCH", body: { openingBalance } });
  },
  /** `PATCH /finance/accounts/:id/primary` — makes this the farm's one default wallet. No body. */
  setPrimaryAccount(id: string): Promise<FinancialAccount> {
    return apiFetch<FinancialAccount>(`/finance/accounts/${id}/primary`, { method: "PATCH" });
  },
  /** `PATCH /finance/accounts/:id/archive` — RAKHAL-356. No body; soft-delete, not a real delete. */
  archiveAccount(id: string): Promise<FinancialAccount> {
    return apiFetch<FinancialAccount>(`/finance/accounts/${id}/archive`, { method: "PATCH" });
  },
  /** `GET /finance/balance` — RAKHAL-356. Rakhal Balance = Cash+Bank+MFS, plus the still-`wired:
   * false` receivable/payable placeholder block (verified live against the current backend source,
   * see `types-v2.ts`'s doc comment — RAKHAL-340/348 landing did not re-point this endpoint). */
  getBalance(): Promise<RakhalBalanceResult> {
    return apiFetch<RakhalBalanceResult>("/finance/balance");
  },
  /** `GET /finance/transfers` — RAKHAL-356. Plain array, no cursor pagination (mirrors `listAccounts`). */
  listTransfers(): Promise<Transfer[]> {
    return apiFetch<Transfer[]>("/finance/transfers");
  },

  /** `GET /finance/receivables` — RAKHAL-358, cursor-paginated (`ReceivableController.list`,
   * `finance.read`). `status` is not a query filter — see `ListReceivablesFilters`'s own doc
   * comment. */
  listReceivables(filters: ListReceivablesFilters, cursor?: string, limit = 20): Promise<CursorPage<Receivable>> {
    return apiFetchPage<Receivable>("/finance/receivables", {
      searchParams: { ...filters, cursor, limit },
    });
  },
  /** `GET /finance/receivables/:id`. */
  getReceivable(id: string): Promise<Receivable> {
    return apiFetch<Receivable>(`/finance/receivables/${id}`);
  },

  /** `GET /purchasing/payables` — RAKHAL-358, cursor-paginated (`PayableController.list`,
   * `purchasing.read`). **Confirmed the real route path by reading `payable.controller.ts`
   * directly** — it is `purchasing/payables`, not `finance/payables` (V1's path); mirrors
   * `ReceivableController` exactly otherwise. */
  listPayables(filters: ListPayablesFilters, cursor?: string, limit = 20): Promise<CursorPage<Payable>> {
    return apiFetchPage<Payable>("/purchasing/payables", {
      searchParams: { supplierId: filters.supplierId, dueBefore: filters.dueBefore, dueAfter: filters.dueAfter, cursor, limit },
    });
  },
  /** `GET /purchasing/payables/:id`. */
  getPayable(id: string): Promise<Payable> {
    return apiFetch<Payable>(`/purchasing/payables/${id}`);
  },

  /** `POST /sales/:id/payments` — payment, allocation and ledger in one transaction (`sales.create`). */
  receiveSalePayment(saleId: string, dto: SettlementPayload, idempotencyKey: string): Promise<unknown> {
    return apiFetch<unknown>(`/sales/${saleId}/payments`, { method: "POST", body: dto, headers: { "Idempotency-Key": idempotencyKey } });
  },
  /** `POST /purchasing/payables/:id/payments` — the payable side of the same (`purchasing.create`). */
  paySupplier(payableId: string, dto: SettlementPayload, idempotencyKey: string): Promise<unknown> {
    return apiFetch<unknown>(`/purchasing/payables/${payableId}/payments`, {
      method: "POST",
      body: dto,
      headers: { "Idempotency-Key": idempotencyKey },
    });
  },
  /** Payment history of one sale, oldest first (`sales.read`). */
  listSalePayments(saleId: string): Promise<DocumentPayment[]> {
    return apiFetch<DocumentPayment[]>(`/sales/${saleId}/payments`);
  },
  /** Payment history of one payable, oldest first (`purchasing.read`). */
  listPayablePayments(payableId: string): Promise<DocumentPayment[]> {
    return apiFetch<DocumentPayment[]>(`/purchasing/payables/${payableId}/payments`);
  },
};
