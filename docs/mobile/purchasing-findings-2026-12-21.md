# Purchasing on mobile: phase 1 findings (2026-12-21)

Claim `T-20261221-galib-02`. Observed live: web `/purchasing` (Next dev on :3015) against this branch's API (:5015, shared dev DB, Demo Farm, owner), plus real JSON from every route below. Code read: `apps/web/features/purchasing/**`, `apps/web/features/suppliers/**`, `apps/api/src/modules/purchasing/**`, `business-reporting/.../purchasing-summary.service.ts`, `finance-v2/payments`, Prisma `purchasing/*.prisma`.

## 1. What the web page does (flows)

Tabs `Purchases | Expenses | Suppliers` (`?tab=`), summary cards and a payment-status + period filter on the first two.

| Flow | Web behaviour | Permission (web / server) |
|---|---|---|
| Summary | 4 KPI cards (total purchases, paid, payable, orders) with % change vs the previous period, `GET /purchasing/summary?from&to` | `purchasing.read` / same |
| Purchases list | cursor "load more", filter by payment status + period; row shows number, supplier (joined client-side from `/settings/suppliers`), date, total, paid, status badge, Pay + Void | read |
| Purchase detail sheet | lines (item name fetched one request per line), paid / owed / due date, payment history (on demand: loads EVERY payment of the farm, then one request per payment), Pay, Void | read; pay `finance.create` (web) vs `purchasing.create` (server); void `finance.reverse` (owner only) |
| Record purchase | supplier (required in UI, optional on server) with "+ New supplier", date (not future), 1..n lines (kind Medicine / Feed / Equipment, item search, "+ New item" typed as `newItem`, qty, unit cost, medicine expiry + batch code), payment mode Full / Part / Credit, due date, notes | `purchasing.create` |
| Pay a purchase | amount (default = outstanding), method (cash / bank / mobile), date, reference, notes; two calls: `POST /finance/payments` then `POST /finance/payments/:id/allocations` | `finance.create` |
| Void purchase / expense | confirm dialog, `POST .../:id/void`; refused by the server when a payment is allocated | `finance.reverse` |
| Expenses list | filter status + period; columns category, description, date, amount, status (looked up in `GET /purchasing/payables?limit=100`), due date, Void | read |
| Record expense | category (5 values), description, amount, date, "paid now" switch (account) or on credit + due date, notes | `purchasing.create` |
| Suppliers tab | summary (count, active, total purchases, payable), client-side search, 20 at a time, detail sheet (recent 5 purchases, Pay, Record purchase, Edit), add/edit sheet, deactivate | read; write needs `settings.update` |

No expense detail view, no pay action on an expense payable, no purchase search, no per-line batch/expiry display, no supplier on an expense.

## 2. Endpoint map (all under `/api/v1`, farm from token)

| Route | Notes (real payloads read) |
|---|---|
| `GET /purchasing/summary?from&to` | `{period, previousPeriod, kpis:{totalPurchases,paidAmount,payable,purchaseOrders:{current,previous,changePct}}}`; purchases only (no expenses), voided excluded |
| `GET /purchasing/purchases?cursor&limit&sortOrder&from&to&supplierId&paymentStatus` | rows: purchase + `_count.lines` + `paymentStatus` (null if voided) + `outstanding` + `paidAmount` (decimal strings). No supplier name, no due date, no search |
| `GET /purchasing/purchases/:id` | purchase + `lines[]` (ids only, no item name/unit) + raw `payable` (`totalAmount` = unpaid remainder at creation) |
| `POST /purchasing/purchases` | body `CreatePurchaseDto`; atomic (document, lines, lots, stock, journal, payable). No Idempotency-Key |
| `POST /purchasing/purchases/:id/void` | `finance.reverse` |
| `GET /purchasing/expenses?...&category&paymentStatus` | raw expense rows only: no payment state, no payable id, no due date, no supplier name |
| `GET /purchasing/expenses/:id`, `POST /purchasing/expenses`, `POST .../:id/void` | create has no Idempotency-Key; DTO also accepts `supplierId`, `cattleId` (web sends neither) |
| `GET /purchasing/payables`, `GET /purchasing/payables/:id` | derived `outstanding` + `status`; no `purchaseId`/`expenseId` filter |
| `POST /purchasing/payables/:id/payments` | atomic `PaySupplierUseCase` (payment + allocation in one transaction), `financialAccountId` optional, `purchasing.create`. The web does NOT use it |
| `GET /purchasing/suppliers`, `/summary` | un-paginated list with `totalPurchases`, `payable`, `lastPurchaseAt`, `status`; 242 suppliers on Demo Farm (E2E leftovers) |
| `/settings/suppliers` GET/POST/PATCH/DELETE | write side, `settings.read` / `settings.update` (owner + manager only) |
| `GET /inventory/medicines`, `/feed-items`, `/equipment` (`search`, `limit`) | item picker source |
| `GET /finance/payments`, `/finance/payments/:id` | only way to see payment history today |

## 3. Schema (Prisma `purchasing/`)

`Purchase(status CONFIRMED|VOIDED, purchaseNumber unique per farm, supplierId?, totalAmount)` 1-n `PurchaseLine(medicineId|feedItemId|equipmentId, medicineBatchId|feedItemBatchId, quantity, unitCost, totalAmount)`; `Payable(purchaseId xor expenseId, totalAmount = unpaid remainder at creation, dueDate, closedAt)` 1-n `PaymentAllocation`; `Expense(category, description, amount, voidedAt?, supplierId?, cattleId?)`. `ExpenseCategory` = SALARY, UTILITIES, BREEDING, TRANSFER_FEE, DEPRECIATION, OTHER, HEALTH (HEALTH and BREEDING rows are also posted automatically by health / reproduction).

## 4. GAPS

### Web bugs (observed on screen unless noted)
- **W1. Status says "Unpaid" for a part-paid purchase.** PUR-000871: total 30,000, paid 20,000 at creation, owes 10,000, badge "Unpaid" (the worked example in the code comments). Cause: `derivePurchasePayment` and the `?paymentStatus=` SQL look only at allocations, never at the part paid up front.
- **W2. Raw translation key on screen** for expense categories HEALTH and OTHER: `purchasing.recordExpense.categoryOptions.HEALTH`. The web's category list stops at 5 values and its comment says "no OTHER" (stale since RAKHAL-367).
- **W3. "No permission" text flashes** while permissions load (first paint of `?tab=expenses`).
- **W4. Expense payment state is guessed** from the first 100 payables: any expense beyond that shows "Paid in full" although it is owed. The purchases list was fixed server-side; expenses were not.
- **W5. Pay is two non-atomic calls** (`/finance/payments` then `/allocations`). If the second fails, money has "left" with no payable closed; a retry pays twice. The atomic `POST /purchasing/payables/:id/payments` exists and is unused.
- **W6. Payment history loads every payment of the farm plus one request each.** No per-payable endpoint.
- **W7. Voiding breeding / health expenses from Purchasing** is offered (rows auto-posted by Reproduction / Health): the document is voided but the source record is not.
- **W8.** Pay gated on `finance.create` in the UI but the route needs `purchasing.create`; supplier "+ New" is shown for `purchasing.create` but `POST /settings/suppliers` needs `settings.update` (403 for a custom role).
- **W9.** Supplier name joined from the full `/settings/suppliers` list (all 242), line names fetched one request per line. No search on purchases / expenses.

### API gaps
- **A1. No `Idempotency-Key`** on `POST /purchasing/purchases`, `POST /purchasing/expenses`, `POST /purchasing/payables/:id/payments`. A double tap or a timeout retry posts twice (money + stock). The shared `IdempotencyService` exists (ADR-006).
- **A2.** `PaySupplierUseCase` runs the audit-log write AFTER the commit without a try/catch (the purchase service already wraps it): an audit failure turns a committed payment into a 500 and the client retries into a double payment.
- **A3.** Purchase list rows lack `supplierName` and `dueDate`; detail lines lack item name / unit / kind; expense rows lack payment state, payable id, due date, supplier name. Clients fan out requests.
- **A4.** No `search` on purchases (number, supplier) or expenses (description).
- **A5.** No per-payable payment history route.
- **A6.** Expense `paymentStatus` filter does not exclude voided expenses (the purchase one does).
- **A7.** `GET /purchasing/suppliers` is un-paginated and has no search (fine for real farms, 242 here). Left as is; mobile filters client-side.

### Not done / owner calls
- ~~Part-paid-at-creation status semantics (W1)~~ **Resolved (owner option A, T-20261221-galib-04):** the server now counts the up-front payment. paid = up front + allocations, outstanding = total - paid; UNPAID = nothing paid, PARTIALLY_PAID = paid and still owed, PAID = nothing owed, OVERDUE (past due, still owed) first, VOIDED has no status. Applied to `derivePurchasePayment`, `PayableService` status, and the `?paymentStatus=` purchase filter. Aging and the summary KPIs already used money amounts (total - allocated, total - paid) and did not change. Demo Farm before/after is in the PR.
- Offline: ADR-006 section 2 does not list any purchasing write, so all purchasing writes stay online-only (stock + ledger + payable must be atomic and checked server-side). Writes still carry an `Idempotency-Key` so a retry on a flaky network never double-posts.

## 5. Resolved in this PR (T-20261221-galib-02)

- **Fixed in the API:** A1 (idempotency on the three POSTs), A2 (audit write guarded), A3 (joined names, due dates, expense payment state, detail line names), A4 (search), A5 (`GET payables/:id/payments`), A6 (expense `paymentStatus` filter excludes voided). Regenerated OpenAPI and `packages/api-client`. New e2e `purchasing-mobile-api.e2e-spec.ts`.
- **Not repeated on mobile:** W1 (Part paid from amounts), W4 (server state), W5 (atomic pay route), W6 (per-payable history), W7 (Void hidden for HEALTH/BREEDING), W8 (supplier create gated on `settings.update`, pay on `purchasing.create`), W9 (server joins and search). W2 (OTHER offered, every category labelled) and W3 (permission gate shows a loader, never "no access" while loading).
- **Web app, fixed in the same PR (commit `fix(web)`, owner approved):** W1 (Part paid badge from the amounts), W2 (OTHER and HEALTH labelled, OTHER offered), W3 (no "no permission" flash), W4 (expense state from the row), W5 (atomic pay route), W6 (per-payable history), W7 (Void hidden for HEALTH and BREEDING), W8 (Pay on `purchasing.create`, Add supplier on `settings.update`), W9 (server-joined names, server search). Idempotency keys on the three web POSTs. **Still open in the API:** A7 (suppliers un-paged), the server `PARTIALLY_PAID` semantics is now resolved (option A, see above).
- **Mobile limits:** medicine and equipment items cannot be created from the purchase sheet (feed can); add them in Inventory first. Mobile requires a supplier for credit and part-paid purchases and credit expenses (the server treats it as optional).
