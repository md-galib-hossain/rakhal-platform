"use client"; // live query

import Link from "next/link";
import { differenceInCalendarDays } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { CardSkeleton } from "@rakhal/ui/shared/card-skeleton";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import type { Locale } from "@/lib/constants/i18n";
import { useOpenReceivables } from "../../hooks/use-finance-v2";

const PANEL_LIMIT = 5;

/**
 * RAKHAL-383 — "Outstanding Receivables" panel: the open receivables with the earliest due date, asked for as such
 * (`open=true&sortBy=dueDate`), so an old unpaid invoice is never hidden behind newer paid sales.
 */
export function OutstandingReceivablesPanel() {
  const t = useTranslations("finance.overview.receivablesPanel");
  const locale = useLocale() as Locale;
  const query = useOpenReceivables(PANEL_LIMIT);
  const rows = query.data ?? [];

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card">
      <p className="text-base font-semibold text-foreground">{t("title")}</p>

      {query.isLoading ? (
        <CardSkeleton className="h-40" />
      ) : query.isError ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("emptyTitle")} />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((receivable) => {
            const due = dueLabel(receivable.dueDate, t);
            return (
              <li key={receivable.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate text-sm font-medium text-foreground">{receivable.partyName ?? t("unknownBuyer")}</p>
                  <p className="text-xs text-muted-foreground">{receivable.documentReference}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <MoneyText amount={Number(receivable.outstanding)} className="text-sm font-semibold text-foreground" />
                  <p className={cn("text-xs", due.overdue ? "text-destructive" : "text-muted-foreground")}>{due.text}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Link href="/finance?tab=receivables" className="text-sm font-medium text-primary hover:underline">
        {t("viewAll")}
      </Link>
    </div>
  );

  function dueLabel(dueDate: string | null, translate: typeof t): { text: string; overdue: boolean } {
    if (!dueDate) return { text: translate("noDueDate"), overdue: false };
    const days = differenceInCalendarDays(new Date(dueDate), new Date());
    if (days < 0) return { text: translate("overdueDays", { count: -days }), overdue: true };
    if (days === 0) return { text: translate("dueToday"), overdue: false };
    return { text: translate("dueOn", { date: formatDate(dueDate, locale) }), overdue: false };
  }
}
