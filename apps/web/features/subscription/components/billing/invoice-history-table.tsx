"use client"; // cursor-paginated invoice history

import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@rakhal/ui/ui/table";
import { DateText } from "@/components/shared/date-text";
import { useMounted } from "@/lib/hooks/use-mounted";
import { cn } from "@/lib/utils";
import { SettingsCard } from "@/features/settings/components/settings-ui";
import { useInvoices, usePlans } from "../../hooks/use-billing";
import type { InvoiceStatus } from "../../types";

/** The dot only repeats what the label says. */
const STATUS_DOT: Record<InvoiceStatus, string> = {
  PAID: "bg-success",
  REFUNDED: "bg-info",
  PENDING: "bg-warning",
  DRAFT: "bg-muted-foreground",
  FAILED: "bg-destructive",
  VOID: "bg-muted-foreground",
};

/** A receipt PDF only exists for a settled invoice. */
const DOWNLOADABLE = new Set<InvoiceStatus>(["PAID", "REFUNDED"]);

function Status({ status }: { status: InvoiceStatus }) {
  const t = useTranslations("billing");
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[status])} aria-hidden />
      {t(`status.${status}`)}
    </span>
  );
}

/**
 * Cursor-paginated `GET /billing/invoices` (`subscription.read`). The receipt is the bespoke same-origin
 * `/api/billing/invoices/[id]/receipt` route (a binary PDF can't go through the JSON proxy).
 */
export function InvoiceHistoryTable() {
  const t = useTranslations("billing");
  const { items, isLoading, isError, refetch, page, totalPages, goToPage } = useInvoices();
  const { data: plans } = usePlans();
  const mounted = useMounted();

  return (
    <SettingsCard title={t("invoices.title")}>
      <div>
        {!mounted || isLoading ? (
          <div className="flex flex-col gap-2 p-4" aria-busy="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-muted" />
            ))}
          </div>
        ) : isError ? (
          <ErrorState description={t("invoices.error")} onRetry={() => void refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title={t("invoices.empty")} description={t("invoices.emptyDescription")} className="py-10" />
        ) : (
          <>
            {/* In a narrow card the date and status move under the plan name, so nothing scrolls sideways. */}
            <Table className="[&_td]:px-3 [&_th]:px-3 @lg:[&_td]:px-4 @lg:[&_th]:px-4">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("invoices.columns.plan")}</TableHead>
                  <TableHead>{t("invoices.columns.amount")}</TableHead>
                  <TableHead className="hidden @lg:table-cell">{t("invoices.columns.date")}</TableHead>
                  <TableHead className="hidden @lg:table-cell">{t("invoices.columns.status")}</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">{t("invoices.columns.action")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((inv) => {
                  const name = plans?.find((p) => p.id === inv.plan_id)?.name ?? inv.invoice_number ?? "—";
                  const date = inv.paid_at ?? inv.created_at;
                  return (
                    <TableRow key={inv.id}>
                      <TableCell>
                        <p className="font-medium text-foreground">{name}</p>
                        <p className="text-xs text-muted-foreground">
                          {t(inv.billing_period === "YEARLY" ? "planPicker.yearly" : "planPicker.monthly")}
                        </p>
                        <div className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground @lg:hidden">
                          <DateText date={date} />
                          <Status status={inv.status} />
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        <MoneyText amount={inv.total} />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap @lg:table-cell">
                        <DateText date={date} />
                      </TableCell>
                      <TableCell className="hidden @lg:table-cell">
                        <Status status={inv.status} />
                      </TableCell>
                      <TableCell className="text-right">
                        {DOWNLOADABLE.has(inv.status) ? (
                          <Button asChild variant="outline" size="icon">
                            <a
                              href={`/api/billing/invoices/${inv.id}/receipt`}
                              download
                              aria-label={`${t("invoices.download")}: ${inv.invoice_number ?? name}`}
                              title={t("invoices.download")}
                            >
                              <Download aria-hidden />
                            </a>
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {totalPages > 1 ? (
              <div className="flex items-center justify-between gap-2 border-t border-border p-3">
                <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                  {t("invoices.prev")}
                </Button>
                <span className="text-xs text-muted-foreground">{t("invoices.page", { page })}</span>
                <Button variant="ghost" size="sm" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>
                  {t("invoices.next")}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </SettingsCard>
  );
}
