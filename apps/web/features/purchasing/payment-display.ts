import { EXTERNALLY_POSTED_EXPENSE_CATEGORIES, type ExpenseCategory, type PayableStatus } from "./types";

/** What a payment badge shows. `PART_PAID` is derived from the amounts: a purchase part-paid at the counter has
 * `paidAmount > 0` and `outstanding > 0`, but the server says UNPAID because no payment is allocated to its
 * payable yet. The server's PARTIALLY_PAID filter keeps its meaning; only the badge tells the truth. */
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
