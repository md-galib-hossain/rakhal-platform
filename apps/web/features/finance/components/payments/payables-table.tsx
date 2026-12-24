"use client"; // columns need translation + row-action callbacks

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { ColumnDef } from "@tanstack/react-table";
import { Button } from "@rakhal/ui/ui/button";
import { DataTable } from "@rakhal/ui/shared/data-table";
import { DateText } from "@/components/shared/date-text";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { Can } from "@/lib/auth/permissions";
import { PaymentStatusBadge } from "./payment-status-badge";
import type { Payable } from "../../types-v2";

/**
 * RAKHAL-358 — Payables list, V2. Mirrors `ReceivablesTable` on the liability side: the API names the purchase (or
 * expense) and the supplier on every row.
 */
export function PayablesTable({
  items,
  isLoading,
  isError,
  onRetry,
  onMakePayment,
  onViewHistory,
}: {
  items: Payable[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onMakePayment: (payable: Payable) => void;
  onViewHistory: (payable: Payable) => void;
}) {
  const t = useTranslations("finance.settlementsV2.payables");
  const tHistory = useTranslations("finance.settlementsV2.paymentHistory");
  const columns = useMemo<ColumnDef<Payable, unknown>[]>(
    () => [
      {
        id: "reference",
        header: t("columns.reference"),
        cell: ({ row }) => (
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-foreground">{row.original.documentReference ?? t("noReference")}</span>
            <span className="text-xs text-muted-foreground">
              <DateText date={row.original.createdAt} />
            </span>
          </div>
        ),
      },
      {
        id: "supplier",
        header: t("columns.customer"),
        cell: ({ row }) => <span className="text-sm text-foreground">{row.original.partyName ?? t("noCustomer")}</span>,
      },
      {
        id: "total",
        header: t("columns.total"),
        cell: ({ row }) => <MoneyText amount={Number(row.original.totalAmount)} />,
      },
      {
        id: "outstanding",
        header: t("columns.outstanding"),
        cell: ({ row }) => <MoneyText amount={Number(row.original.outstanding)} />,
      },
      {
        id: "dueDate",
        header: t("columns.dueDate"),
        cell: ({ row }) => (row.original.dueDate ? <DateText date={row.original.dueDate} /> : "—"),
      },
      {
        id: "status",
        header: t("columns.status"),
        cell: ({ row }) => <PaymentStatusBadge status={row.original.status} />,
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => onViewHistory(row.original)}>
              {tHistory("viewAction")}
            </Button>
            {row.original.status !== "PAID" ? (
              <Can I="purchasing.create">
                <Button size="sm" variant="secondary" onClick={() => onMakePayment(row.original)}>
                  {t("makePayment")}
                </Button>
              </Can>
            ) : null}
          </div>
        ),
      },
    ],
    [t, tHistory, onMakePayment, onViewHistory],
  );

  return (
    <div
      className="overflow-hidden rounded-2xl border border-border [&_thead_tr]:border-b-0 [&_thead_tr]:bg-muted [&_thead_th]:h-[54px] [&_thead_th]:text-sm [&_thead_th]:font-medium [&_thead_th]:normal-case [&_thead_th]:tracking-normal [&_thead_th]:text-muted-foreground [&_tbody_td]:py-2"
    >
      <DataTable
        columns={columns}
        data={items}
        getRowId={(row) => row.id}
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        emptyState={{ title: t("empty.title"), description: t("empty.description") }}
      />
    </div>
  );
}
