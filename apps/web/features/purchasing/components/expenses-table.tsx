"use client"; // infinite query + column defs + void dialog state

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@rakhal/ui/ui/badge";
import { Button } from "@rakhal/ui/ui/button";
import { DataTable } from "@rakhal/ui/shared/data-table";
import { DateText } from "@/components/shared/date-text";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { Can } from "@/lib/auth/permissions";
import { VoidDocumentDialog } from "@/features/finance/components/void-document-dialog";
import { useExpensesList, useVoidExpense } from "../hooks/use-purchasing";
import { canVoidExpense, paymentDisplay, type PaymentDisplay } from "../payment-display";
import type { ExpenseListRow, ExpensesListFilters } from "../types";
import { PayPayableDialog } from "./pay-payable-dialog";

const VARIANT_BY_STATUS: Record<PaymentDisplay, "warning" | "success" | "destructive"> = {
  UNPAID: "warning",
  PARTIALLY_PAID: "warning",
  PART_PAID: "warning",
  PAID: "success",
  OVERDUE: "destructive",
};

/** RAKHAL-391/392 (MILESTONE 22) — Expenses tab, same cursor "load more" shape `PurchasesTable` uses. Each row
 * carries the server-derived payment state (`paymentStatus` / `outstanding` / `paidAmount` / `dueDate` / `payableId`),
 * so the table never guesses from a page of payables; a row with something outstanding gets **Pay**
 * (`purchasing.create`), and **Void** is hidden for HEALTH / BREEDING expenses, which other modules post. Columns: `Category | Description | Date | Amount | Status | Due Date`
 * — no `Reference`/`Paid Amount` split, since an `Expense` is either fully paid at creation or raises
 * its full amount as a `Payable` (`RecordExpenseDto`'s own doc comment — no partial-expense field
 * exists server-side, unlike `Purchase`), so a separate "Paid Amount" column would just repeat
 * `Amount` or `0`. RAKHAL-392 adds a `Voided` badge (`Expense.voidedAt != null` — no `status` enum
 * exists here, unlike `Purchase`) and a `Void` row action (`POST /purchasing/expenses/:id/void`,
 * `finance.reverse`-gated). */
export function ExpensesTable({ filters }: { filters: ExpensesListFilters }) {
  const t = useTranslations("purchasing.expensesTable");
  const tCategory = useTranslations("purchasing.recordExpense.categoryOptions");
  const query = useExpensesList(filters);
  const voidExpense = useVoidExpense();
  const [voidTarget, setVoidTarget] = useState<ExpenseListRow | null>(null);
  const [payTarget, setPayTarget] = useState<ExpenseListRow | null>(null);

  const rows = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);

  const columns = useMemo<ColumnDef<ExpenseListRow, unknown>[]>(
    () => [
      {
        id: "category",
        header: t("category"),
        cell: ({ row }) => tCategory(row.original.category),
      },
      {
        id: "description",
        header: t("description"),
        cell: ({ row }) => <span className="max-w-[240px] truncate">{row.original.description}</span>,
      },
      {
        id: "date",
        header: t("date"),
        cell: ({ row }) => <DateText date={row.original.expenseDate} />,
      },
      {
        id: "amount",
        header: t("amount"),
        cell: ({ row }) => <MoneyText amount={Number(row.original.amount)} className="font-medium" />,
      },
      {
        id: "status",
        header: t("status"),
        cell: ({ row }) => {
          const display = paymentDisplay(row.original);
          return (
            <div className="flex items-center gap-1.5">
              {row.original.voidedAt ? null : !row.original.payableId ? (
                <Badge variant="success">{t("paidInFull")}</Badge>
              ) : display ? (
                <Badge variant={VARIANT_BY_STATUS[display]}>{t(`statusOptions.${display}`)}</Badge>
              ) : null}
              {row.original.voidedAt ? <Badge variant="destructive">{t("voided")}</Badge> : null}
            </div>
          );
        },
      },
      {
        id: "dueDate",
        header: t("dueDate"),
        cell: ({ row }) =>
          row.original.dueDate ? <DateText date={row.original.dueDate} /> : <span className="text-muted-foreground">—</span>,
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          row.original.voidedAt ? null : (
            <div className="flex items-center gap-1">
              {row.original.payableId && Number(row.original.outstanding) > 0 ? (
                <Can I="purchasing.create">
                  <Button size="sm" variant="secondary" onClick={() => setPayTarget(row.original)}>
                    {t("pay")}
                  </Button>
                </Can>
              ) : null}
              {canVoidExpense(row.original) ? (
                <Can I="finance.reverse">
                  <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setVoidTarget(row.original)}>
                    {t("void")}
                  </Button>
                </Can>
              ) : null}
            </div>
          ),
      },
    ],
    [t, tCategory],
  );

  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-border [&_thead_tr]:border-b-0 [&_thead_tr]:bg-muted [&_thead_th]:h-[54px] [&_thead_th]:text-sm [&_thead_th]:font-medium [&_thead_th]:normal-case [&_thead_th]:tracking-normal [&_thead_th]:text-muted-foreground [&_tbody_td]:py-2">
        <DataTable
          columns={columns}
          data={rows}
          getRowId={(row) => row.id}
          isLoading={query.isLoading}
          isError={query.isError}
          onRetry={() => void query.refetch()}
          emptyState={{ title: t("emptyTitle"), description: t("emptyDescription") }}
          hasNextPage={query.hasNextPage}
          isFetchingNextPage={query.isFetchingNextPage}
          onLoadMore={() => void query.fetchNextPage()}
        />
      </div>

      <PayPayableDialog
        payableId={payTarget?.payableId ?? null}
        outstanding={payTarget ? Number(payTarget.outstanding) : 0}
        open={payTarget !== null}
        onOpenChange={(open) => !open && setPayTarget(null)}
      />

      <VoidDocumentDialog
        open={voidTarget !== null}
        onOpenChange={(open) => !open && setVoidTarget(null)}
        variant="void"
        documentLabel={voidTarget?.description ?? ""}
        onConfirm={() => voidExpense.mutateAsync(voidTarget!.id)}
      />
    </>
  );
}
