/**
 * RAKHAL-359 — Purchasing types, matched to the live backend (`Repos/rakhal-backend/src/modules/
 * purchasing/**`, RAKHAL-348/349, `FINANCE_V2_DESIGN.md` §5.1). Real routes, not mocked — verified
 * against `purchase.controller.ts`/`expense.controller.ts`/`payable.controller.ts` directly.
 *
 * A `Purchase` always increases an inventory asset (Medicine/FeedItem/Equipment stock). An `Expense`
 * is consumed immediately and never becomes stock. Deliberately separate flows — see this feature's
 * own `docs/IN_FLIGHT.md` entry for the full reasoning.
 */

import type { EquipmentType, MedicineCategory, MedicineType, NutritionInput } from "@/features/inventory/types";
import type { FeedClass } from "@/features/feed/types";

/** Every `ExpenseCategory` the backend can return. OTHER is the catch-all (RAKHAL-367); HEALTH is posted by the
 * Health module at treatment time and BREEDING by Reproduction at AI time, so a row of either kind exists in the
 * ledger even though only the first five are offered on the Record Expense form (`EXPENSE_FORM_CATEGORIES`). */
export const EXPENSE_CATEGORIES = ["SALARY", "UTILITIES", "BREEDING", "TRANSFER_FEE", "DEPRECIATION", "OTHER", "HEALTH"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** What a farmer may record by hand. HEALTH rows are posted by the Health module, never typed here. */
export const EXPENSE_FORM_CATEGORIES = ["SALARY", "UTILITIES", "BREEDING", "TRANSFER_FEE", "DEPRECIATION", "OTHER"] as const;

/** Expenses another module posts: voiding one here voids the ledger document but not the treatment / insemination
 * it came from, so Purchasing does not offer Void for them. */
export const EXTERNALLY_POSTED_EXPENSE_CATEGORIES: readonly ExpenseCategory[] = ["HEALTH", "BREEDING"];

/** `ExpenseCategory` -> seeded `LedgerAccount.code` (RAKHAL-333's default chart, 5xxx range) —
 * mirrors `EXPENSE_CATEGORY_LEDGER_CODE` in `expense.service.ts` exactly. Internal-only (the ledger
 * is never farmer-facing, `FINANCE_V2_DESIGN.md` §4.4/§9) — used only for the small "posts to X"
 * caption on the category select, never as a real accounting surface. OTHER posts to 5900 (RAKHAL-367),
 * HEALTH to 5100 Medicine (RAKHAL-419). */
export const EXPENSE_CATEGORY_LEDGER_CODE: Record<ExpenseCategory, string> = {
  SALARY: "5200",
  UTILITIES: "5400",
  BREEDING: "5300",
  TRANSFER_FEE: "5500",
  DEPRECIATION: "5600",
  OTHER: "5900",
  HEALTH: "5100",
};

export interface Expense {
  id: string;
  farmId: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  expenseDate: string;
  financialAccountId: string | null;
  notes: string | null;
  createdById: string;
  createdAt: string;
  /** RAKHAL-392 — `Expense` has no `status` enum (unlike `Purchase.status`); void is tracked by
   * this timestamp instead (`VoidDocumentUseCase.voidExpense`). `null` means Posted. */
  voidedAt: string | null;
}

/** `GET /purchasing/expenses` row: the expense plus its server-derived payment state (the payable is joined
 * server-side, so the table never guesses from a page of payables). `payableId` is null for an expense paid in
 * full at creation. */
export type ExpenseListRow = Expense & {
  supplierName: string | null;
  payableId: string | null;
  dueDate: string | null;
  paymentStatus: PayableStatus | null;
  paidAmount: string;
  outstanding: string;
};

export interface RecordExpensePayload {
  category: ExpenseCategory;
  description: string;
  amount: number;
  expenseDate: string;
  /** Set to pay in full immediately from this account. Omit to raise the full amount as a `Payable`. */
  financialAccountId?: string;
  dueDate?: string;
  notes?: string;
}

/** Exactly one of `medicineId`/`feedItemId`/`equipmentId` — enforced server-side
 * (`validatePurchaseLineDetailShape`). */
export interface PurchaseLine {
  id: string;
  purchaseId: string;
  /** `GET /purchasing/purchases/:id` joins the item name / unit / kind onto every line. */
  itemKind?: "MEDICINE" | "FEED" | "EQUIPMENT";
  itemName?: string;
  itemUnit?: string | null;
  medicineId: string | null;
  feedItemId: string | null;
  equipmentId: string | null;
  quantity: number;
  unitCost: number;
  totalAmount: number;
  createdAt: string;
}

/** Raw `Payable` row as embedded on `Purchase.payable` (`PURCHASE_INCLUDE`) — **not** the derived
 * `outstanding`/`status` shape `GET /purchasing/payables` returns (see `PayableWithDerived` below).
 * A purchase/expense paid in full at creation has `payable: null`. */
export interface EmbeddedPayable {
  id: string;
  farmId: string;
  purchaseId: string | null;
  expenseId: string | null;
  supplierId: string | null;
  totalAmount: number;
  dueDate: string | null;
  closedAt: string | null;
  createdAt: string;
}

export type PurchaseStatus = "CONFIRMED" | "VOIDED";

export interface Purchase {
  id: string;
  farmId: string;
  purchaseNumber: string;
  supplierId: string | null;
  purchaseDate: string;
  totalAmount: number;
  notes: string | null;
  createdById: string;
  createdAt: string;
  /** RAKHAL-367/392 — `Purchase.status` (`@default(CONFIRMED)`). */
  status: PurchaseStatus;
  lines: PurchaseLine[];
  payable: EmbeddedPayable | null;
}

/** List-row shape — `GET /purchasing/purchases` returns the bare purchase plus its line count and the
 * server-derived payment state (`PurchaseService.findAll` -> `derivePurchasePayment`): `paymentStatus`
 * is `null` for a VOIDED purchase, `outstanding`/`paidAmount` are Decimal strings (`paidAmount`
 * includes the part paid at creation). The client never matches a purchase against the payables list. */
export type PurchaseListRow = Omit<Purchase, "lines" | "payable"> & {
  _count: { lines: number };
  supplierName: string | null;
  dueDate: string | null;
  paymentStatus: PayableStatus | null;
  outstanding: string;
  paidAmount: string;
};

/** A brand-new inventory item created inside a purchase line (`PurchaseNewItemDto`, backend Business UX
 * Phase 2) — born with zero stock, the line adds the real lot in the same transaction. `unitId` is
 * required for MEDICINE and FEED; MEDICINE also needs `medicineType` + `medicineCategory`, FEED a
 * `feedClass` + a `nutrition` profile (DM/CP/ME required; the old `ingredientId` is gone). */
export const PURCHASE_NEW_ITEM_KINDS = ["MEDICINE", "FEED", "EQUIPMENT"] as const;
export type PurchaseNewItemKind = (typeof PURCHASE_NEW_ITEM_KINDS)[number];

export interface PurchaseNewItemPayload {
  kind: PurchaseNewItemKind;
  name: string;
  unitId?: string;
  medicineType?: MedicineType;
  medicineCategory?: MedicineCategory;
  feedClass?: FeedClass;
  feedSubType?: string;
  nutrition?: NutritionInput;
  equipmentType?: EquipmentType;
}

export interface CreatePurchaseLinePayload {
  medicineId?: string;
  feedItemId?: string;
  equipmentId?: string;
  /** Exactly one of the three ids or `newItem`. */
  newItem?: PurchaseNewItemPayload;
  quantity: number;
  unitCost: number;
  /** Required for a MEDICINE line (existing or new) — the lot's own expiry. */
  expiryDate?: string;
  batchCode?: string;
}

export interface CreatePurchasePayload {
  supplierId?: string;
  purchaseDate: string;
  notes?: string;
  lines: CreatePurchaseLinePayload[];
  /** How much of the computed total is paid immediately. Omitted/0 raises the full total as a `Payable`. */
  paidAmount?: number;
  /** The `FinancialAccount` `paidAmount` is paid from. Required whenever `paidAmount` > 0. */
  financialAccountId?: string;
  dueDate?: string;
}

export const PAYABLE_STATUSES = ["UNPAID", "PARTIALLY_PAID", "PAID", "OVERDUE"] as const;
export type PayableStatus = (typeof PAYABLE_STATUSES)[number];

/** `GET /purchasing/payables` row — derived `outstanding`/`status`, never stored server-side
 * (`FINANCE_V2_DESIGN.md` §4.6). Used here only to cross-reference a purchase/expense's own payable
 * by `purchaseId`/`expenseId` (the list endpoint has no such filter — see this feature's `api.ts`
 * doc comment on `listPayablesFor`). */
export interface PayableWithDerived {
  id: string;
  farmId: string;
  purchaseId: string | null;
  expenseId: string | null;
  supplierId: string | null;
  totalAmount: number;
  outstanding: string;
  status: PayableStatus;
  dueDate: string | null;
  closedAt: string | null;
  createdAt: string;
}

/** Item type a `PurchaseLine`/inventory increment can target — mirrors the 3-way
 * `medicineId`/`feedItemId`/`equipmentId` exclusivity `validatePurchaseLineDetailShape` enforces. */
export type PurchasableItemKind = "MEDICINE" | "FEED_ITEM" | "EQUIPMENT";

/** Common shape the item picker needs, regardless of which inventory table it's really reading
 * from — `Medicine`/`FeedItem`/`Equipment` all carry `id`/`name`/`currentStock`/`unit.symbol`
 * (Equipment's `unit` is nullable — see `features/inventory/types.ts`). */
export interface PurchasableItemOption {
  id: string;
  name: string;
  currentStock: number;
  unitSymbol: string;
}

/** RAKHAL-391 (MILESTONE 22) — `GET /purchasing/purchases`/`/purchasing/expenses` v2 filters
 * (RAKHAL-375's `ListPurchasesQueryDto`/`ListExpensesQueryDto`, both `CursorPaginationQueryDto`
 * subclasses). `paymentStatus` reuses `PayableStatus` — a real SQL `WHERE`, never post-filtering. */
export interface PurchasingListFilters {
  /** Server-side search: purchase number or supplier name (purchases), description or supplier (expenses). */
  search?: string;
  from?: string;
  to?: string;
  supplierId?: string;
  paymentStatus?: PayableStatus;
}

export type ExpensesListFilters = PurchasingListFilters & { category?: ExpenseCategory };

interface PeriodMetric {
  current: number;
  previous: number;
  changePct: number | null;
}

/** `GET /purchasing/summary?from&to` (RAKHAL-375) — the AC's "This Month Summary": Total
 * Purchases / Paid Amount / Payable / Purchase Orders, each with `previous`/`changePct`. */
export interface PurchasingSummary {
  period: { from: string; to: string };
  previousPeriod: { from: string; to: string };
  kpis: {
    totalPurchases: PeriodMetric;
    paidAmount: PeriodMetric;
    payable: PeriodMetric;
    purchaseOrders: PeriodMetric;
  };
}

/** `GET /purchasing/payables/:id/payments` row — one payment's share of this payable, oldest first. */
export interface PayablePayment {
  paymentId: string;
  amount: string;
  method: string;
  transactionDate: string;
  referenceNumber: string | null;
  financialAccountId: string | null;
}

/** `POST /purchasing/payables/:id/payments` — atomic pay; the server picks the farm's account. */
export interface PayPayablePayload {
  amount: number;
  method: string;
  transactionDate: string;
  referenceNumber?: string;
}
