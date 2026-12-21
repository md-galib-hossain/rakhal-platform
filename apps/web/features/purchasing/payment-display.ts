import { EXTERNALLY_POSTED_EXPENSE_CATEGORIES, type ExpenseCategory, type PayableStatus } from "./types";

/** What a payment badge shows. `PART_PAID` is the server's PARTIALLY_PAID: since owner option A (T-20261221-galib-03)
 * the server counts the amount paid up front, so a purchase part-paid at the counter is PARTIALLY_PAID. The
 * amounts check below is kept as a safety net so the badge never contradicts the figures beside it. */
export type PaymentDisplay = PayableStatus | "PART_PAID";

export function paymentDisplay(row: {
  paymentStatus: PayableStatus | null;
  paidAmount: string | number;
  outstanding: string | number;
}): PaymentDisplay | null {
  if (!row.paymentStatus) return null;
  const outstanding = Number(row.outstanding);
  const paid = Number(row.paidAmount);
  if (outstanding <= 0) return "PAID";
  if (row.paymentStatus === "OVERDUE") return "OVERDUE";
  if (row.paymentStatus === "PARTIALLY_PAID" || paid > 0) return "PART_PAID";
  return row.paymentStatus;
}

/** Void is offered only for expenses Purchasing owns; HEALTH / BREEDING are posted by other modules. */
export function canVoidExpense(row: { category: ExpenseCategory; voidedAt: string | null }): boolean {
  return row.voidedAt == null && !EXTERNALLY_POSTED_EXPENSE_CATEGORIES.includes(row.category);
}

/** Fresh key for one create / pay attempt; reuse it for a retry after a network failure only. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
