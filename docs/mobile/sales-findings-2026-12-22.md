# Sales on mobile: phase 1 findings (2026-12-22)

Claim `T-20261222-galib-10`. Code read: `apps/web/features/sales/**`, `apps/api/src/modules/{sales,buyer,finance-v2}/**`, `apps/api/openapi/customer-api.json`. Web not run live in this phase.

## 1. What the web page does

Tabs `Overview | Invoices | Dispatches | Buyers` (`?tab=`).

| Tab | Behaviour | Routes |
|---|---|---|
| Overview | 4 KPIs with % change, trend chart (day/week/month), by-product donut, top buyers, recent sales | `GET /sales/summary` |
| Invoices | filter by status/period/search, detail sheet (lines, payment history), Receive payment, Cancel (unpaid) / Refund (paid) | `GET /sales`, `GET /sales/:id`, `POST /sales/:id/{cancel,refund}`, receivables + payments |
| Dispatches | summary (total, delivered, in transit, cancelled), list, confirm receipt, cancel | `GET /buyers/dispatches[/summary]`, `PATCH .../receipt`, `POST .../cancel` |
| Buyers | list, detail | `GET /buyers...` |
| New sale | milk sheet (buyer, litres, paid now / credit); wizard for animal, manure, inventory, other income | `POST /milk/dispatch`, `/sales/{animal/:id,manure,inventory}`, `/finance/income` |

## 2. Gaps

Web: **W1** receive payment is two calls (`POST /finance/payments`, then `/allocations`): a failure between them leaves money recorded and nothing closed, a retry pays twice. **W2** the invoice sheet pages up to 500 receivables to find one by `saleId`; its comments say `Receivable.customerId` is never set, which RAKHAL-364 fixed. **W3** the web gates on `finance.*`, the server on `sales.read` / `sales.create` for `/sales`.

API: **A1** no `Idempotency-Key` on the sale writes, dispatch record and receipt, payments, income. **A2** `GET /sales`, buyers and dispatch routes had no typed response in OpenAPI. **A3** no per-sale payment history, no `?saleId=` receivable filter.

## 3. Resolved in this PR (API only)

- **A1:** `Idempotency-Key` (same key + body replays the first response with `Idempotency-Replayed: true`, same key + other body is 422) on `POST /sales`, `/sales/animal/:cattleId`, `/sales/inventory`, `/sales/manure`, `POST /milk/dispatch`, `PATCH /buyers/dispatches/:id/receipt`, `POST /finance/payments`, `POST /finance/payments/:id/allocations`, `POST /finance/income`. Not added: cancel/refund (a second call is already refused by status), category create.
- **W1:** `POST /sales/:id/payments` (`sales.create`): INCOMING payment + allocation in one transaction, rejects over-payment (400, nothing written) and a sale with no balance (400), idempotent. Audit-log failure is logged, never a 500.
- **A3:** `GET /sales/:id/payments` (`sales.read`, oldest first, `[]` when the sale has no receivable); `GET /finance/receivables?saleId=`.
- **A2:** typed responses (`ApiPaginatedResponse` / `ApiEnvelopeResponse`) for `GET /sales`, `GET /sales/:id/payments`, `POST /sales/:id/payments`, `GET /buyers`, `GET /buyers/summary`, `GET /buyers/dispatches`, `GET /buyers/dispatches/summary`, `PATCH .../receipt`, `POST .../cancel`, `POST /milk/dispatch`. `SaleListRow` is pinned to its DTO by a compile-time guard.
- OpenAPI and `packages/api-client` regenerated. New e2e `sales-mobile-api.e2e-spec.ts`.

## 4. Not done (web fixes, owner call)

W1 (use the new route), W2 (use `?saleId=` and the history route), W3 (gate on `sales.*`), idempotency keys on the web POSTs. Not typed yet: `GET /milk/dispatch`, `GET /buyers/:id*`, `POST /buyers`.

## 5. Mobile plan (next PR, own claim)

Online-only (ADR-006 §2 lists no sale write), every POST sends an `Idempotency-Key`. More, Sales (`sales.read`): Overview (KPIs, trend, by-product list, top buyers), Invoices (status filter, load more, detail with payments, Receive payment, Cancel / Refund for `finance.reverse`), Dispatches (summary, list, confirm receipt, cancel), then the sell sheets (milk, manure, inventory, animal, other income). Both locales, no shadows, 48dp, 200% font, dark theme, label test, emulator run.
